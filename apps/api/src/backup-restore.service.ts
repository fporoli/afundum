import { Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import * as schema from './db/schema';
import { DbService, type Db } from './db.service';
import { VersionsService } from './versions.service';
import { AuditService } from './audit.service';
import { modulesOf } from './modules-of';
import {
  RESTORE_LEAVES_OUT, RESTORE_MAX_ROWS, VAULT_KEY_TABLES, linksInto, loadedDbName, parseLoadedComment, partsOf, restoreSources,
  rowStatus, tableName, withDatabase, type Reference, type RestoreKind,
} from './backup-restore';

/** Something the request can't have: its code is the answer's error. */
export class RestoreRefusal extends Error {}

type Row = Record<string, unknown>;

interface Table {
  /** Columns one can write (no generated ones), in order. */
  columns: string[];
  nullable: Set<string>;
  /** The primary key's columns. */
  key: string[];
}

interface Structure {
  at: number;
  tables: Map<string, Table>;
  refs: Reference[];
}

/** What a request works with: the tables of public and of the modules that take part and are on, less what never comes back. */
interface Scope {
  tables: Map<string, Table>;
  refs: Reference[];
  leaveOut: string[];
}

/** What a kind's things bring along from the backup: each table's rows, parents first, and the links to set again. */
interface Gathered {
  parts: { table: string; rows: Row[] }[];
  links: { ref: Reference; rows: Row[] }[];
}

export interface TableCount {
  table: string;
  rows: number;
  /** Preview: there today; restore: not written (there today, or another row holds its place). */
  already: number;
  /** Restore: written. */
  inserted?: number;
  /** Restore: could not be written (what it refers to is gone). */
  skipped?: number;
}

export interface LinkCount {
  table: string;
  column: string;
  /** Links that are empty today and are set again. */
  rows: number;
}

const id = (name: string) => sql.identifier(name);
/** `schema.table` as SQL. */
const pub = (qualified: string) => {
  const { schema, table } = tableName(qualified);
  return sql`${id(schema)}.${id(table)}`;
};
const json = (rows: unknown[]) => sql`${JSON.stringify(rows)}::jsonb`;
const keyMatch = (key: string[], a: string, b: string): SQL =>
  sql.join(key.map((k) => sql`${id(a)}.${id(k)} IS NOT DISTINCT FROM ${id(b)}.${id(k)}`), sql` AND `);

/**
 * Taking things back from the organization's loaded backup (backup-restore.ts, docs/dev/BACKUP.md "Taking things
 * back"). The loaded backup is read in a read-only transaction as app_tenant with the organization's app.org_id, so
 * Row-Level Security shows it that organization's rows only; what comes back is written in the organization's own
 * transaction (DbService.withOrg), so RLS checks every row written.
 */
@Injectable()
export class BackupRestoreService {
  private structure: Structure | null = null;

  constructor(
    private readonly db: DbService,
    private readonly versions: VersionsService,
    private readonly audit: AuditService,
  ) {}

  /** The organization's loaded backup (its stamp, until when), or null. */
  async loaded(db: Db, orgId: string): Promise<{ stamp: string; until: string } | null> {
    const rows = await db.execute(sql`SELECT shobj_description(oid, 'pg_database') AS comment FROM pg_database WHERE datname = ${loadedDbName(orgId)}`);
    return parseLoadedComment(rows.rows[0]?.comment, orgId, Date.now()); // real time: the loaded backup's end, as backup.sh orgexpire reads it
  }

  /** Each thing of the kind in the backup, named, with what it is beside today. */
  async list(db: Db, orgId: string, kind: RestoreKind) {
    const { table, person } = kind;
    const label = person
      ? sql`concat_ws(' · ', (SELECT u.display_name FROM public.users u WHERE u.id = t.${id(person)}), ${kind.label})`
      : kind.label;
    const backup = await this.side(orgId, (b) =>
      b.execute(sql`SELECT t.id::text AS id, ${label} AS label, to_jsonb(t) AS row FROM ${pub(table)} t ORDER BY 2, 1 LIMIT ${RESTORE_MAX_ROWS}`));
    const rows = backup.rows as { id: string; label: string | null; row: Row }[];
    const today = new Map<string, Row>();
    if (rows.length) {
      const live = await db.execute(sql`SELECT t.id::text AS id, to_jsonb(t) AS row FROM ${pub(table)} t
        WHERE t.id IN (SELECT (jsonb_array_elements_text(${json(rows.map((r) => r.id))}))::uuid)`);
      for (const r of live.rows as { id: string; row: Row }[]) today.set(r.id, r.row);
    }
    return rows.map((r) => ({ id: r.id, label: r.label ?? '', status: rowStatus(r.row, today.get(r.id)) }));
  }

  /** What taking these things back would write: rows per table (and how many are there today), links set again. */
  async preview(db: Db, orgId: string, kind: RestoreKind, ids: string[]): Promise<{ tables: TableCount[]; links: LinkCount[] }> {
    const s = await this.scope(db, orgId);
    const g = await this.gather(db, s, orgId, kind, ids);
    const tables: TableCount[] = [];
    for (const p of g.parts) {
      const key = s.tables.get(p.table)!.key;
      let already = 0;
      if (p.rows.length) {
        const r = await db.execute(sql`SELECT count(*)::int AS n FROM jsonb_populate_recordset(NULL::${pub(p.table)}, ${json(p.rows)}) b
          WHERE EXISTS (SELECT 1 FROM ${pub(p.table)} l WHERE ${keyMatch(key, 'l', 'b')})`);
        already = Number(r.rows[0]?.n ?? 0);
      }
      tables.push({ table: p.table, rows: p.rows.length, already });
    }
    const links: LinkCount[] = [];
    for (const l of g.links) {
      const n = l.rows.length ? await this.relink(db, s, l.ref, l.rows, false) : 0;
      if (n) links.push({ table: l.ref.child, column: l.ref.column, rows: n });
    }
    return { tables, links };
  }

  /**
   * Takes the things back: writes the rows missing today (parents first; a row whose reference is gone is written
   * without it if the reference may be empty, else left out), then sets the cleared links that are still empty.
   */
  async restore(orgId: string, callerId: string, kind: RestoreKind, ids: string[]): Promise<{ tables: TableCount[]; links: LinkCount[] }> {
    const written: { table: string; row: Row }[] = [];
    const result = await this.db.withOrg(orgId, async (tx) => {
      const s = await this.scope(tx, orgId);
      const g = await this.gather(tx, s, orgId, kind, ids);
      const counts = new Map<string, TableCount>(g.parts.map((p) => [p.table, { table: p.table, rows: p.rows.length, already: 0, inserted: 0, skipped: 0 }]));
      // A row that failed waits for the next pass: what it refers to may come later (a table referring to itself).
      let pending = g.parts.map((p) => ({ table: p.table, rows: p.rows }));
      for (let pass = 0; pass < 3 && pending.some((p) => p.rows.length); pass++) {
        const lastPass = pass === 2;
        const next: typeof pending = [];
        for (const p of pending) {
          const t = s.tables.get(p.table)!;
          const c = counts.get(p.table)!;
          const failed: Row[] = [];
          if (!p.rows.length) continue;
          const bulk = await this.insert(tx, p.table, t, p.rows);
          if (bulk) {
            c.inserted! += bulk.length;
            for (const row of bulk) written.push({ table: p.table, row });
          } else {
            for (const row of p.rows) {
              const one = (await this.insert(tx, p.table, t, [row])) ?? (lastPass ? await this.insert(tx, p.table, t, [await this.withoutLostRefs(tx, s, p.table, row)]) : null);
              if (one) {
                c.inserted! += one.length;
                for (const r of one) written.push({ table: p.table, row: r });
              } else failed.push(row);
            }
          }
          if (failed.length) next.push({ table: p.table, rows: failed });
        }
        pending = next;
      }
      for (const p of pending) counts.get(p.table)!.skipped = p.rows.length;
      for (const c of counts.values()) c.already = c.rows - c.inserted! - c.skipped!;
      const links: LinkCount[] = [];
      for (const l of g.links) {
        const n = l.rows.length ? await this.relink(tx, s, l.ref, l.rows, true) : 0;
        if (n) links.push({ table: l.ref.child, column: l.ref.column, rows: n });
      }
      return { tables: [...counts.values()], links };
    });
    // The history names the core's tables bare and a module's as `schema.table` (VersionsService, HistorySource).
    const history = kind.table.startsWith('public.') ? tableName(kind.table).table : kind.table;
    for (const w of written) {
      if (w.table === kind.table && typeof w.row.id === 'string') this.versions.record(history, w.row.id, 'insert', callerId, w.row).catch(() => {});
    }
    const inserted = result.tables.reduce((n, t) => n + (t.inserted ?? 0), 0);
    void this.audit.record(orgId, callerId, 'backup.restore', kind.id, orgId, { things: ids.length, rows: inserted }).catch(() => {});
    return result;
  }

  /** Writes the rows, those there today left alone; the rows written, or null when one could not be (nothing written). */
  private async insert(tx: Db, table: string, t: Table, rows: Row[]): Promise<Row[] | null> {
    const cols = sql.join(t.columns.map((c) => id(c)), sql`, `);
    try {
      return await tx.transaction(async (sp) => {
        const r = await sp.execute(sql`INSERT INTO ${pub(table)} AS x (${cols})
          SELECT ${cols} FROM jsonb_populate_recordset(NULL::${pub(table)}, ${json(rows)})
          ON CONFLICT DO NOTHING RETURNING to_jsonb(x.*) AS row`);
        return (r.rows as { row: Row }[]).map((x) => x.row);
      });
    } catch {
      return null;
    }
  }

  /** The row without the references it may be without whose rows are gone today (a customer, a person no longer here). */
  private async withoutLostRefs(tx: Db, s: Scope, table: string, row: Row): Promise<Row> {
    const t = s.tables.get(table)!;
    const copy = { ...row };
    for (const r of s.refs) {
      if (r.child !== table || !t.nullable.has(r.column) || copy[r.column] == null) continue;
      const there = await tx.execute(sql`SELECT 1 FROM ${pub(r.parent)} WHERE id::text = ${String(copy[r.column])}`);
      if (!there.rows.length) copy[r.column] = null;
    }
    return copy;
  }

  /** The cleared links that are still empty today: counted, or set again. */
  private async relink(db: Db, s: Scope, ref: Reference, rows: Row[], write: boolean): Promise<number> {
    const t = s.tables.get(ref.child)!;
    const slim = rows.map((r) => Object.fromEntries([...t.key, ref.column].map((k) => [k, r[k]])));
    const b = sql`jsonb_populate_recordset(NULL::${pub(ref.child)}, ${json(slim)}) b`;
    const r = write
      ? await db.execute(sql`UPDATE ${pub(ref.child)} l SET ${id(ref.column)} = b.${id(ref.column)} FROM ${b}
          WHERE ${keyMatch(t.key, 'l', 'b')} AND l.${id(ref.column)} IS NULL
            AND EXISTS (SELECT 1 FROM ${pub(ref.parent)} p WHERE p.id = b.${id(ref.column)})`)
      : await db.execute(sql`SELECT count(*)::int AS n FROM ${pub(ref.child)} l JOIN ${b} ON ${keyMatch(t.key, 'l', 'b')}
          WHERE l.${id(ref.column)} IS NULL`);
    return write ? Number(r.rowCount ?? 0) : Number(r.rows[0]?.n ?? 0);
  }

  /** The things' rows in the backup and those hanging on them, less what must not come back (backup_tombstones). */
  private async gather(db: Db, s: Scope, orgId: string, kind: RestoreKind, ids: string[]): Promise<Gathered> {
    const parts = partsOf(kind.table, s.refs, s.leaveOut).filter((p) => s.tables.get(p.table)?.key.length);
    const buried = new Map<string, Set<string>>();
    for (const r of (await db.execute(sql`SELECT table_name, row_id::text AS id FROM backup_tombstones WHERE organization_id = ${orgId}::uuid`)).rows as { table_name: string; id: string }[]) {
      if (!buried.has(r.table_name)) buried.set(r.table_name, new Set());
      buried.get(r.table_name)!.add(r.id);
    }
    return this.side(orgId, async (b) => {
      const byTable = new Map<string, Row[]>();
      const read = async (table: string, where: SQL): Promise<Row[]> => {
        const r = await b.execute(sql`SELECT to_jsonb(t) AS row FROM ${pub(table)} t WHERE ${where} LIMIT ${RESTORE_MAX_ROWS + 1}`);
        if (r.rows.length > RESTORE_MAX_ROWS) throw new RestoreRefusal('restore-too-large');
        const gone = buried.get(table);
        return (r.rows as { row: Row }[]).map((x) => x.row).filter((row) => !gone || typeof row.id !== 'string' || !gone.has(row.id));
      };
      const among = (column: string, values: unknown[]) => sql`t.${id(column)}::text IN (SELECT jsonb_array_elements_text(${json(values)}))`;
      const idsOf = (table: string) => (byTable.get(table) ?? []).map((r) => r.id).filter((v) => v != null);
      const out: Gathered = { parts: [], links: [] };
      for (const p of parts) {
        const values = p.via ? idsOf(p.via.parent) : ids;
        const rows = values.length ? await read(p.table, among(p.via ? p.via.column : 'id', values)) : [];
        byTable.set(p.table, rows);
        out.parts.push({ table: p.table, rows });
      }
      // The keys of an end-to-end encrypted thing (docs/VAULT.md): wrapped as they were, for those who held them then.
      if (kind.vault) {
        const things = idsOf(kind.table);
        for (const table of VAULT_KEY_TABLES) {
          if (!s.tables.get(table)?.key.length) continue;
          const rows = things.length ? await read(table, sql`t.object_kind = ${kind.vault} AND ${among('object_id', things)}`) : [];
          out.parts.push({ table, rows });
        }
      }
      for (const ref of linksInto(parts.map((p) => p.table), s.refs)) {
        if (!s.tables.get(ref.child)?.key.length) continue;
        const values = idsOf(ref.parent);
        out.links.push({ ref, rows: values.length ? await read(ref.child, among(ref.column, values)) : [] });
      }
      return out;
    });
  }

  /** The tables of public and of the modules that take part and are on here; what never comes back. */
  private async scope(db: Db, orgId: string): Promise<Scope> {
    const all = await this.describe(db);
    const on = await modulesOf(db, orgId);
    const sources = restoreSources().filter((src) => on[src.module]);
    const schemas = new Set(['public', ...sources.map((src) => src.schema)]);
    const inScope = (t: string) => schemas.has(tableName(t).schema);
    return {
      tables: new Map([...all.tables].filter(([t]) => inScope(t))),
      refs: all.refs.filter((r) => inScope(r.child) && inScope(r.parent)),
      leaveOut: [...RESTORE_LEAVES_OUT, ...sources.flatMap((src) => src.leaveOut)],
    };
  }

  /** The instance's tables (`schema.table`): writable columns, keys, references to `id` (as the database says; kept 5 minutes). */
  private async describe(db: Db): Promise<Structure> {
    const now = Date.now(); // real time: a cache
    if (this.structure && now - this.structure.at < 300_000) return this.structure;
    const cols = (await db.execute(sql`
      SELECT n.nspname || '.' || c.relname AS "table", a.attname AS "column", NOT a.attnotnull AS nullable
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_attribute a ON a.attrelid = c.oid
      WHERE n.nspname NOT IN ('auth', 'information_schema') AND n.nspname !~ '^pg_' AND c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
      ORDER BY c.relname, a.attnum`)).rows as { table: string; column: string; nullable: boolean }[];
    const keys = (await db.execute(sql`
      SELECT n.nspname || '.' || c.relname AS "table", a.attname AS "column"
      FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY(k.conkey)
      WHERE n.nspname NOT IN ('auth', 'information_schema') AND n.nspname !~ '^pg_' AND k.contype = 'p'`)).rows as { table: string; column: string }[];
    const refs = (await db.execute(sql`
      SELECT n.nspname || '.' || c.relname AS child, a.attname AS "column", rn.nspname || '.' || rc.relname AS parent, k.confdeltype AS "onDelete"
      FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_class rc ON rc.oid = k.confrelid JOIN pg_namespace rn ON rn.oid = rc.relnamespace
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.conkey[1]
      JOIN pg_attribute ra ON ra.attrelid = rc.oid AND ra.attnum = k.confkey[1]
      WHERE k.contype = 'f' AND n.nspname <> 'auth' AND rn.nspname <> 'auth' AND array_length(k.conkey, 1) = 1 AND ra.attname = 'id'
      ORDER BY 1, 2`)).rows as unknown as Reference[];
    const tables = new Map<string, Table>();
    for (const c of cols) {
      let t = tables.get(c.table);
      if (!t) tables.set(c.table, (t = { columns: [], nullable: new Set(), key: [] }));
      t.columns.push(c.column);
      if (c.nullable) t.nullable.add(c.column);
    }
    for (const k of keys) tables.get(k.table)?.key.push(k.column);
    this.structure = { at: now, tables, refs };
    return this.structure;
  }

  /** Runs `fn` on the loaded backup: read only, as app_tenant with the organization's app.org_id. */
  private async side<T>(orgId: string, fn: (b: Db) => Promise<T>): Promise<T> {
    const url = process.env.DATABASE_URL;
    if (!url) throw new RestoreRefusal('backup-not-loaded');
    const client = new Client({ connectionString: withDatabase(url, loadedDbName(orgId)), connectionTimeoutMillis: 5000 });
    // The loaded backup can be dropped while it is read (its time is up): the query fails, the process goes on.
    client.on('error', () => {});
    try {
      await client.connect();
    } catch {
      throw new RestoreRefusal('backup-not-loaded');
    }
    try {
      await client.query('BEGIN READ ONLY');
      await client.query('SET LOCAL ROLE app_tenant');
      await client.query("SELECT set_config('app.org_id', $1, true)", [orgId]);
      return await fn(drizzle(client, { schema }) as unknown as Db);
    } finally {
      await client.query('ROLLBACK').catch(() => {});
      await client.end().catch(() => {});
    }
  }
}
