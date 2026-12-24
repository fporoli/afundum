import { Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import { mkdtemp, rm, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Db } from './db.service';
import { DOCUMENTS_ROOT, DocumentsService } from './documents.service';
import { AuditService } from './audit.service';
import { modulesOf as modulesOn } from './modules-of';
import { can, reachesAll } from './access';
import { suppressRemovedTemplateKeys } from './static-data-templates';
import { FieldsService } from './fields.service';
import { BASICDATA_GROUPS, BASICDATA_USER_COLUMNS, filterBasicDataBySections, orgOwnedKeys } from './basicdata.controller';
import { scopeToOrg } from './basicdata.service';
import { BASICDATA_FORM, basicdataGroupOfKey, mergeForm } from '@apensum/shared/fields';
import { seatState, seatsFit } from './seats';
import { clock, todayIn } from './clock';
import { orgTimeZone } from './country';
import { isSealed, readValue, sealValue } from './sealed';
import { inviteExistingAccount, mailInvitations } from './import-export.service';
import { PERSONNEL_FILE_PART, moveSources, type MoveSource } from './org-move-sources';
import {
  IdMap, MOVE_FORMAT, MOVE_README, MOVE_VERSION, ZipWriter, columnMismatch, documentPerson, invitesUser, mapKey, moveCipher,
  MoveRefusal, movedBasicdata, movedStaticData, splitBasicdata, type MovedEmployment, type MovedStaticData, moveOrder, openMoveFile, planUsers, readZip, refTarget, remapRow, tableOrder,
  type MoveManifest, type MoveTable, type MovedDocument, type MovedRole, type MovedTeam, type MovedUser, type RefTarget, type ZipFile,
} from './org-move';

export { MoveRefusal };

const id = (name: string) => sql.identifier(name);
/** Who sees (to export) or edits (to import) everyone's employment details. */
const EMPLOYMENT_OBJECT = 'section.people.employment';
const PERMIT_NOTE = 'organization_memberships.permit_note';
const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const tableSql = (schema: string, table: string) => sql`${id(schema)}.${id(table)}`;

/** The tables of a schema as the database describes them: columns, primary key, references. */
export async function describeSchema(db: Db, schema: string, only?: readonly string[]): Promise<MoveTable[]> {
  const columns = (await db.execute(sql`
    SELECT c.relname AS "table", a.attname AS "column", format_type(a.atttypid, a.atttypmod) AS type,
      NOT a.attnotnull AS nullable, a.atthasdef AS "hasDefault"
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_attribute a ON a.attrelid = c.oid
    WHERE n.nspname = ${schema} AND c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
    ORDER BY c.relname, a.attnum`)).rows as { table: string; column: string; type: string; nullable: boolean; hasDefault: boolean }[];
  const keys = (await db.execute(sql`
    SELECT c.relname AS "table", k.contype AS kind, array_length(k.conkey, 1) AS n, a.attname AS "column",
      format_type(a.atttypid, a.atttypmod) AS type, rn.nspname || '.' || rc.relname AS target
    FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.conkey[1]
    LEFT JOIN pg_class rc ON rc.oid = k.confrelid LEFT JOIN pg_namespace rn ON rn.oid = rc.relnamespace
    WHERE n.nspname = ${schema} AND k.contype IN ('p', 'f')`)).rows as { table: string; kind: 'p' | 'f'; n: number; column: string; type: string; target: string | null }[];
  const tables = new Map<string, MoveTable>();
  const wanted = (table: string) => !only || only.includes(table);
  for (const c of columns) {
    if (!wanted(c.table)) continue;
    let t = tables.get(c.table);
    if (!t) tables.set(c.table, (t = { name: c.table, columns: [], idColumn: null, refs: {} }));
    t.columns.push({ name: c.column, type: c.type, nullable: c.nullable, hasDefault: c.hasDefault });
  }
  for (const k of keys) {
    const t = tables.get(k.table);
    if (!t) continue;
    if (k.kind === 'p' && k.n === 1 && k.type === 'uuid') t.idColumn = k.column;
    if (k.kind === 'f') {
      if (k.n !== 1) throw new MoveRefusal('move-unsupported-reference', { table: `${schema}.${k.table}` });
      if (k.target) t.refs[k.column] = k.target;
    }
  }
  // A key that names another row (a module's settings, one per organization) is no id of its own.
  for (const t of tables.values()) if (t.idColumn && t.refs[t.idColumn]) t.idColumn = null;
  return [...tables.values()];
}

/** A part's tables to move: its schema's (or those it names), less those it leaves, with the references it declares. */
async function moduleTables(db: Db, source: MoveSource, movable: ReadonlySet<string> = new Set()): Promise<MoveTable[]> {
  const skip = new Set(source.skip ?? []);
  const tables = (await describeSchema(db, source.schema, source.tables)).filter((t) => !skip.has(t.name));
  for (const [key, to] of Object.entries(source.refs ?? {})) {
    const [table, column] = key.split('.');
    const t = tables.find((x) => x.name === table);
    if (!t || !t.columns.some((c) => c.name === column)) throw new Error(`move: ${source.id} names ${key}, which is not there`);
    t.refs[column] = to === 'users' ? 'public.users' : to === 'documents' ? 'public.documents' : to.includes('.') ? to : `${source.schema}.${to}`;
  }
  for (const t of tables) {
    const via = source.scopedVia?.[t.name];
    if (!t.columns.some((c) => c.name === 'organization_id') && !(via && t.refs[via])) {
      throw new MoveRefusal('move-table-unscoped', { table: `${source.schema}.${t.name}` });
    }
    for (const target of Object.values(t.refs)) {
      if (!refTarget(target, source.schema, movable)) throw new MoveRefusal('move-unsupported-reference', { table: `${source.schema}.${t.name}`, target });
    }
  }
  return tables;
}

/** Every table a registered part may move (`schema.table`): what the parts' references may name besides their own. */
async function movableTables(db: Db, sources: readonly MoveSource[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (const source of sources) {
    const skip = new Set(source.skip ?? []);
    for (const t of await describeSchema(db, source.schema, source.tables)) if (!skip.has(t.name)) out.add(`${source.schema}.${t.name}`);
  }
  return out;
}

/**
 * Which rows of a part's table are the organization's: its `organization_id`, or its parent's (`scopedVia`); of those
 * only the ones that move (`kept`).
 */
/** The modules on in the organization, the personnel file and the plugins with no module of their own (always there). */
async function modulesOf(db: Db, orgId: string): Promise<Record<string, boolean>> {
  const always = Object.fromEntries(moveSources().filter((s) => s.always).map((s) => [s.module, true]));
  return { ...(await modulesOn(db, orgId)), [PERSONNEL_FILE_PART]: true, ...always };
}

function orgRows(source: MoveSource, table: MoveTable, orgId: string, tables: readonly MoveTable[] = []): SQL {
  const via = source.scopedVia?.[table.name];
  const kept = keptRows(source, table, tables, 't', 0);
  if (!via || table.columns.some((c) => c.name === 'organization_id')) return sql`t.organization_id = ${orgId}::uuid${kept ? sql` AND ${kept}` : sql``}`;
  const [schema, parent] = table.refs[via].split('.');
  return sql`t.${id(via)} IN (SELECT p.id FROM ${tableSql(schema, parent)} p WHERE p.organization_id = ${orgId}::uuid)${kept ? sql` AND ${kept}` : sql``}`;
}

/**
 * The rows of a table that move, beyond the organization's (null: all): where its `onlyWhereNull` column is empty, and
 * whose NOT NULL references to the part's tables name rows that move (a private list's entries stay with it).
 */
function keptRows(source: MoveSource, table: MoveTable, tables: readonly MoveTable[], alias: string, depth: number): SQL | null {
  if (depth > 8) return null;
  const conds: SQL[] = [];
  const only = source.onlyWhereNull?.[table.name];
  if (only) conds.push(sql`${id(alias)}.${id(only)} IS NULL`);
  for (const [column, target] of Object.entries(table.refs)) {
    if (table.columns.find((c) => c.name === column)?.nullable !== false) continue;
    const parent = tables.find((t) => `${source.schema}.${t.name}` === target && t !== table);
    if (!parent?.idColumn) continue;
    const p = `p${depth}`;
    const inner = keptRows(source, parent, tables, p, depth + 1);
    if (inner) conds.push(sql`${id(alias)}.${id(column)} IN (SELECT ${id(p)}.${id(parent.idColumn)} FROM ${tableSql(source.schema, parent.name)} ${id(p)} WHERE ${inner})`);
  }
  return conds.length ? sql.join(conds, sql` AND `) : null;
}

function refsOf(t: MoveTable, schema: string, movable: ReadonlySet<string>): Record<string, RefTarget> {
  return Object.fromEntries(Object.entries(t.refs).map(([c, target]) => [c, refTarget(target, schema, movable) as RefTarget]));
}

/**
 * Whether the caller reaches all of each module's data (its permission objects, `see` to export, `edit` to import):
 * the owner role alone shows nobody's data, so a move takes what its owner may read anyway. Answers the modules short of it.
 */
export async function modulesBeyondReach(db: Db, orgId: string, callerId: string, sources: readonly MoveSource[], action: 'see' | 'edit'): Promise<string[]> {
  const short: string[] = [];
  // An object nobody may hold for everyone (one's own self-service page, the club's nav.clubMe) is nobody's to reach.
  const forAll = new Set(((await db.execute(sql`SELECT id FROM permissions WHERE id LIKE '%:all'`)).rows as { id: string }[])
    .map((r) => r.id.slice(0, r.id.indexOf(':'))));
  // A part that is always there counts the objects of the modules on here only (its own module's, the requiring ones').
  const on = sources.some((s) => s.objectsOf) ? await modulesOn(db, orgId) : {};
  for (const s of sources) {
    const objects = s.objectsOf ? Object.entries(s.objectsOf).filter(([m]) => on[m] === true).flatMap(([, o]) => o) : s.objects;
    for (const object of objects) {
      if (!forAll.has(object)) continue;
      if (!(await reachesAll(db, orgId, callerId, object, action))) {
        short.push(s.module);
        break;
      }
    }
  }
  return short;
}

/** What the owner sees before an import: what the file holds and what becomes of it here. */
export interface MoveSummary {
  organization: string;
  exportedAt: string;
  users: { existing: number; created: number; invited: number; elsewhere: number };
  /**
   * People whose basic data or employment details the file brings: `taken` where the importer edits some of it for
   * everyone, `left` where some of it stays out (sections the importer does not edit for everyone).
   */
  basicdata: { taken: number; left: number };
  /** Static data lists the file brings (the absence types): `taken` where the importer edits them (`nav.admin`), else `left`. */
  staticData: { taken: number; left: number };
  roles: { mapped: number; created: number; missing: string[] };
  teams: number;
  documents: number;
  modules: { id: string; rows: number }[];
  notMoved: string[];
}

@Injectable()
export class OrgMoveService {
  constructor(
    private readonly documents: DocumentsService,
    private readonly audit: AuditService,
    private readonly fields: FieldsService,
  ) {}

  /** The modules that are on here and whether they move (the settings' list). */
  async modules(db: Db, orgId: string): Promise<{ id: string; moves: boolean }[]> {
    const on = await modulesOf(db, orgId);
    const sources = new Set(moveSources().map((s) => s.module));
    // A part that is always there (the books) moves along, listed only when its own module is on.
    const always = new Set(moveSources().filter((s) => s.always).map((s) => s.module));
    const real = await modulesOn(db, orgId);
    return Object.entries(on).filter(([m, v]) => v && (!always.has(m) || real[m] === true)).map(([m]) => ({ id: m, moves: sources.has(m) }));
  }

  /**
   * The export, written through `write` (the response): the header line, the encrypted ZIP, the tag. Everything it
   * reads from the database is read first; a refusal is thrown before the first byte.
   */
  async export(db: Db, orgId: string, callerId: string, passphrase: string, write: (chunk: Buffer) => Promise<void>): Promise<void> {
    const on = await modulesOf(db, orgId);
    const sources = moveSources().filter((s) => on[s.module]);
    const movable = await movableTables(db, moveSources());
    const beyond = await modulesBeyondReach(db, orgId, callerId, sources, 'see');
    if (beyond.length) throw new MoveRefusal('move-needs-access', { modules: beyond });
    const notMoved = (await this.modules(db, orgId)).filter((m) => !m.moves).map((m) => m.id);
    const [org] = (await db.execute(sql`SELECT name, settings FROM organizations WHERE id = ${orgId}::uuid`)).rows as { name: string; settings: Record<string, unknown> | null }[];
    const settingsOf = (source: MoveSource) => source.settings
      ? Object.fromEntries(source.settings.filter((k) => org?.settings?.[k] !== undefined).map((k) => [k, org?.settings?.[k]]))
      : undefined;

    const users = (await db.execute(sql`
      SELECT u.id, u.email::text AS email, u.display_name AS "displayName", u.first_name AS "firstName", u.middle_name AS "middleName",
        u.last_name AS "lastName", u.locale, u.timezone, m.status, m.is_active AS "isActive", m.joined_at AS "joinedAt",
        to_char(m.start_date, 'YYYY-MM-DD') AS "startDate", m.exit_at AS "exitAt",
        COALESCE((SELECT array_agg(mr.role_id::text) FROM membership_roles mr WHERE mr.membership_id = m.id), '{}') AS roles,
        m.id AS "membershipId", u.basicdata AS "rawBasicdata", to_char(m.probation_until, 'YYYY-MM-DD') AS "probationUntil",
        m.deputy_user_id AS "deputyUserId", m.permit_note AS "permitNote"
      FROM organization_memberships m JOIN users u ON u.id = m.user_id
      WHERE m.organization_id = ${orgId}::uuid ORDER BY u.email`)).rows as unknown as (MovedUser & {
        membershipId?: string; rawBasicdata?: unknown; probationUntil?: string | null; deputyUserId?: string | null; permitNote?: unknown;
      })[];
    // The basic data as the organization sees it, the sections the exporter sees for everyone; the employment details
    // (the permit note opened) for who sees everyone's.
    const form = (await this.fields.resolved(orgId, BASICDATA_FORM.id, db)) ?? mergeForm(BASICDATA_FORM);
    const seen = new Set<string>();
    for (const g of BASICDATA_GROUPS) if (await reachesAll(db, orgId, callerId, `section.basicdata.${g}`, 'see')) seen.add(g);
    const employment = await reachesAll(db, orgId, callerId, EMPLOYMENT_OBJECT, 'see');
    for (const u of users) {
      const scoped = scopeToOrg(isPlain(u.rawBasicdata) ? u.rawBasicdata : {}, orgId);
      for (const key of Object.keys(BASICDATA_USER_COLUMNS)) delete scoped[key];
      const visible = filterBasicDataBySections(scoped, form, (g) => seen.has(g));
      if (Object.keys(visible).length) u.basicdata = visible;
      if (employment) {
        const e: MovedEmployment = {};
        if (u.probationUntil) e.probationUntil = u.probationUntil;
        if (u.deputyUserId) e.deputy = u.deputyUserId;
        if (u.permitNote !== null && u.permitNote !== undefined && u.membershipId) {
          e.permitNote = isSealed(u.permitNote) ? await readValue(orgId, { table: PERMIT_NOTE, id: u.membershipId }, u.permitNote) : u.permitNote;
        }
        if (Object.keys(e).length) u.employment = e;
      }
      delete u.membershipId; delete u.rawBasicdata; delete u.probationUntil; delete u.deputyUserId; delete u.permitNote;
    }
    const roles = (await db.execute(sql`
      SELECT r.id, r.name, r.description, r.is_system_role AS "isSystem", r.settings, r.translations,
        COALESCE((SELECT array_agg(p.permission_id ORDER BY p.permission_id) FROM role_permissions p WHERE p.role_id = r.id), '{}') AS permissions,
        COALESCE(r.admin_user_ids::text[], '{}') AS "adminUserIds"
      FROM roles r WHERE r.organization_id = ${orgId}::uuid ORDER BY r.name`)).rows as unknown as MovedRole[];
    const teams = (await db.execute(sql`
      SELECT t.id, t.name, t.description, t.code, t.lead_user_id AS "leadUserId",
        COALESCE((SELECT jsonb_agg(jsonb_build_object('userId', m.user_id, 'teamRoleId', tm.team_role_id))
          FROM team_members tm JOIN organization_memberships m ON m.id = tm.membership_id WHERE tm.team_id = t.id), '[]') AS members
      FROM teams t WHERE t.organization_id = ${orgId}::uuid ORDER BY t.name`)).rows as unknown as MovedTeam[];

    // The modules' rows, their sealed values opened.
    const parts: { source: MoveSource; tables: { table: MoveTable; rows: Record<string, unknown>[] }[]; staticData: MovedStaticData[] }[] = [];
    const documentIds = new Set<string>();
    for (const source of sources) {
      const tables = await moduleTables(db, source, movable);
      const byName = new Map(tables.map((t) => [t.name, t]));
      const out: { table: MoveTable; rows: Record<string, unknown>[] }[] = [];
      for (const name of tableOrder(tables, source.schema)) {
        const table = byName.get(name) as MoveTable;
        const rows = ((await db.execute(sql`SELECT to_jsonb(t) AS r FROM ${tableSql(source.schema, name)} t WHERE ${orgRows(source, table, orgId, tables)}`)).rows as { r: Record<string, unknown> }[]).map((x) => x.r);
        // The documents that belong to a moving row without a column naming them (a list entry's photos).
        if (table.idColumn && rows.length) {
          const docs = (await db.execute(sql`SELECT d.id FROM documents d WHERE d.organization_id = ${orgId}::uuid
            AND d.source_table IN (${source.schema === 'public' ? name : `${source.schema}.${name}`}, ${`${source.schema}.${name}`})
            AND d.source_table_id IN (SELECT t.${id(table.idColumn)} FROM ${tableSql(source.schema, name)} t WHERE ${orgRows(source, table, orgId, tables)})`)).rows as { id: string }[];
          for (const d of docs) documentIds.add(d.id);
        }
        for (const [key, where] of Object.entries(source.sealed ?? {})) {
          const [t, column] = key.split('.');
          if (t !== name) continue;
          for (const row of rows) if (isSealed(row[column])) row[column] = await readValue(orgId, where(row, orgId), row[column]);
        }
        const refs = refsOf(table, source.schema, movable);
        for (const [column, ref] of Object.entries(refs)) {
          if (ref.kind !== 'document') continue;
          for (const row of rows) for (const v of [row[column]].flat()) if (typeof v === 'string') documentIds.add(v);
        }
        out.push({ table, rows });
      }
      // The static data lists its rows name by key (the absence types).
      const lists = (source.staticData ?? []).map((n) => n.split('.'));
      const staticData = lists.length ? (await db.execute(sql`
        SELECT entity, enum_name AS "enumName", values, translation, description, dialog_width AS "dialogWidth"
        FROM static_data WHERE organization_id = ${orgId}::uuid AND entity_uuid IS NULL
          AND (${sql.join(lists.map(([e, n]) => sql`(entity = ${e} AND enum_name = ${n})`), sql` OR `)})
        ORDER BY entity, enum_name`)).rows as unknown as MovedStaticData[] : [];
      parts.push({ source, tables: out, staticData });
    }

    const docRows = await this.documents.rowsOf(db, orgId, [...documentIds]);
    const documents: MovedDocument[] = [];
    const zip = new ZipWriter();
    const { header, cipher } = moveCipher(passphrase);
    await write(header);
    const put = async (name: string, data: Buffer) => {
      for (const b of zip.add(name, data)) {
        const enc = cipher.update(b);
        if (enc.length) await write(enc);
      }
    };
    const json = (value: unknown) => Buffer.from(JSON.stringify(value, null, 1));
    for (const doc of docRows) {
      if (DocumentsService.isConfidential(doc)) continue;
      let content: Buffer;
      try {
        content = await this.documents.read(doc);
      } catch {
        continue; // a file gone from the disk: its rows keep no document there
      }
      await put(`documents/${doc.id}`, content);
      documents.push({
        id: doc.id, fileName: doc.file_name, mimeType: doc.mime_type, person: documentPerson(doc.key_id),
        sourceTable: doc.source_table, sourceTableId: doc.source_table_id, createdAt: doc.created_at,
      });
    }
    // A row that cannot be without a document that stays (a confidential one in the personnel file) stays with it, and
    // so do the rows that cannot be without that row.
    const exported = new Set(documents.map((d) => d.id));
    const dropped = new Set<string>();
    for (let changed = true; changed;) {
      changed = false;
      for (const p of parts) for (const t of p.tables) {
        const required = Object.entries(refsOf(t.table, p.source.schema, movable))
          .filter(([column]) => t.table.columns.find((c) => c.name === column)?.nullable === false);
        if (!required.length) continue;
        const kept = t.rows.filter((row) => required.every(([column, ref]) => {
          const v = row[column];
          if (typeof v !== 'string') return true;
          if (ref.kind === 'document') return exported.has(v);
          return ref.kind !== 'own' || !dropped.has(`${ref.table}:${v}`);
        }));
        if (kept.length === t.rows.length) continue;
        const idColumn = t.table.idColumn;
        if (idColumn) for (const row of t.rows) if (!kept.includes(row)) dropped.add(`${p.source.schema}.${t.table.name}:${String(row[idColumn])}`);
        t.rows = kept;
        changed = true;
      }
    }
    const manifest: MoveManifest = {
      format: MOVE_FORMAT,
      v: MOVE_VERSION,
      exportedAt: clock.now().toISOString(),
      organization: { name: org?.name ?? '' },
      counts: { users: users.length, roles: roles.length, teams: teams.length, documents: documents.length },
      modules: parts.map((p) => ({
        id: p.source.id, module: p.source.module, schema: p.source.schema,
        tables: p.tables.map((t) => ({ name: t.table.name, columns: t.table.columns.map((c) => c.name), rows: t.rows.length })),
        settings: settingsOf(p.source),
        staticData: p.staticData.length ? p.staticData : undefined,
      })),
      notMoved,
    };
    await put('README.txt', Buffer.from(MOVE_README));
    await put('manifest.json', json(manifest));
    await put('core/users.json', json(users));
    await put('core/roles.json', json(roles));
    await put('core/teams.json', json(teams));
    await put('documents.json', json(documents));
    for (const p of parts) for (const t of p.tables) await put(`modules/${p.source.id}/${t.table.name}.json`, json(t.rows));
    const tail = cipher.update(zip.finish());
    if (tail.length) await write(tail);
    const last = cipher.final();
    if (last.length) await write(last);
    await write(cipher.getAuthTag());
    await this.audit.record(orgId, callerId, 'organization.move.export', 'organization', orgId, {
      users: users.length, documents: documents.length, modules: parts.map((p) => p.source.id),
    }).catch(() => {});
  }

  /**
   * Opens an uploaded package (`path`) and checks it against this organization; with `apply`, imports it in one
   * transaction (`db` is the organization's, `system` sees the instance's addresses). Answers what it holds or did.
   */
  async import(db: Db, system: Db, orgId: string, callerId: string, path: string, passphrase: string, apply: boolean): Promise<MoveSummary> {
    const dir = await mkdtemp(join(tmpdir(), 'org-move-'));
    const plain = join(dir, 'package.zip');
    let zip: ZipFile | null = null;
    try {
      const opened = await openMoveFile(path, passphrase, plain);
      if (opened) throw new MoveRefusal(opened);
      try {
        zip = await readZip(plain);
      } catch {
        throw new MoveRefusal('move-not-a-package');
      }
      const z = zip;
      const readJson = async <T>(name: string): Promise<T> => {
        const b = await z.read(name).catch(() => null);
        if (!b) throw new MoveRefusal('move-not-a-package');
        return JSON.parse(b.toString('utf8')) as T;
      };
      const manifest = await readJson<MoveManifest>('manifest.json');
      if (manifest.format !== MOVE_FORMAT || manifest.v !== MOVE_VERSION) throw new MoveRefusal('move-not-a-package');
      const users = await readJson<MovedUser[]>('core/users.json');
      const roles = await readJson<MovedRole[]>('core/roles.json');
      const teams = await readJson<MovedTeam[]>('core/teams.json');
      const documents = await readJson<MovedDocument[]>('documents.json');

      // The modules: on here, moving, with the tables and columns the package holds, and nothing in them yet.
      const on = await modulesOf(db, orgId);
      const off = manifest.modules.filter((m) => !on[m.module]).map((m) => m.module);
      if (off.length) throw new MoveRefusal('move-module-off', { modules: off });
      const plans: { source: MoveSource; tables: Map<string, MoveTable>; names: string[] }[] = [];
      const movable = await movableTables(db, moveSources());
      for (const m of manifest.modules) {
        const source = moveSources().find((s) => s.id === m.id);
        if (!source || source.schema !== m.schema) throw new MoveRefusal('move-module-off', { modules: [m.module] });
        const tables = new Map((await moduleTables(db, source, movable)).map((t) => [t.name, t]));
        const mismatch = m.tables.flatMap((t) => {
          const target = tables.get(t.name);
          return target ? columnMismatch(t.columns, target) : [`${t.name}`];
        });
        if (mismatch.length) throw new MoveRefusal('move-schema-mismatch', { module: m.module, columns: mismatch.slice(0, 20) });
        const starters = new Set(source.starters ?? []);
        for (const t of m.tables) {
          if (starters.has(t.name)) continue;
          const [row] = (await db.execute(sql`SELECT EXISTS (SELECT 1 FROM ${tableSql(source.schema, t.name)} t WHERE ${orgRows(source, tables.get(t.name) as MoveTable, orgId, [...tables.values()])}) AS has`)).rows as { has: boolean }[];
          if (row?.has) throw new MoveRefusal('move-target-not-empty', { module: m.module, table: t.name });
        }
        if ((await modulesBeyondReach(db, orgId, callerId, [source], 'edit')).length) throw new MoveRefusal('move-needs-access', { modules: [m.module] });
        plans.push({ source, tables, names: m.tables.map((t) => t.name).filter((n) => tables.has(n)) });
      }
      // Every part's tables in one order: a module's rows may name the core's (a lead its customer), the core's each other's.
      const steps = moveOrder(plans.flatMap((p) => p.names.map((n) => ({ name: `${p.source.schema}.${n}`, refs: Object.values(p.tables.get(n)!.refs) }))))
        .map((q) => {
          const plan = plans.find((p) => p.names.some((n) => `${p.source.schema}.${n}` === q))!;
          return { plan, table: plan.tables.get(q.slice(plan.source.schema.length + 1))! };
        });

      // The people: by address, here or elsewhere on this instance.
      const addresses = users.map((u) => u.email.trim().toLowerCase());
      const inTarget = new Map(((await db.execute(sql`
        SELECT lower(u.email::text) AS email, u.id FROM users u JOIN organization_memberships m ON m.user_id = u.id AND m.organization_id = ${orgId}::uuid
        WHERE u.organization_id = ${orgId}::uuid`)).rows as { email: string; id: string }[]).map((r) => [r.email, r.id]));
      const elsewhere = new Set(addresses.length ? ((await system.execute(sql`
        SELECT DISTINCT lower(email::text) AS email FROM users
        WHERE lower(email::text) IN (${sql.join(addresses.map((a) => sql`${a}`), sql`, `)}) AND organization_id IS DISTINCT FROM ${orgId}::uuid`)).rows as { email: string }[]).map((r) => r.email) : []);
      const rowsHere = new Map(((await db.execute(sql`SELECT lower(email::text) AS email, id FROM users WHERE organization_id = ${orgId}::uuid`)).rows as { email: string; id: string }[]).map((r) => [r.email, r.id]));
      const userPlans = planUsers(users, inTarget, elsewhere);
      // An address with a row here that is no member (it left): taken as an account elsewhere would be, by invitation.
      for (const u of users) if (userPlans.get(u.id)?.kind === 'new' && rowsHere.has(u.email.trim().toLowerCase())) userPlans.set(u.id, { kind: 'elsewhere' });
      const today = todayIn(await orgTimeZone(db, orgId));
      const targetRoles = new Map(((await db.execute(sql`SELECT id, name FROM roles WHERE organization_id = ${orgId}::uuid`)).rows as { id: string; name: string }[]).map((r) => [r.name, r.id]));
      const missingRoles = roles.filter((r) => r.isSystem && !targetRoles.has(r.name)).map((r) => r.name);
      const count = (kind: string) => [...userPlans.values()].filter((p) => p.kind === kind).length;
      const created = users.filter((u) => userPlans.get(u.id)?.kind === 'new');
      // The basic data: the sections the importer edits for everyone, in the target's form (its own keys under orgs.<orgId>).
      const targetForm = (await this.fields.resolved(orgId, BASICDATA_FORM.id, db)) ?? mergeForm(BASICDATA_FORM);
      const edited = new Set<string>();
      for (const g of BASICDATA_GROUPS) if (await reachesAll(db, orgId, callerId, `section.basicdata.${g}`, 'edit')) edited.add(g);
      const allEdited = BASICDATA_GROUPS.every((g) => edited.has(g));
      const ownKeys = orgOwnedKeys(targetForm);
      const editsEmployment = await reachesAll(db, orgId, callerId, EMPLOYMENT_OBJECT, 'edit');
      const basicdata = new Map(users.map((u) => [u.id, splitBasicdata(movedBasicdata(u),
        (k) => basicdataGroupOfKey(targetForm, k) ?? null, (g) => (g ? edited.has(g) : allEdited), ownKeys)]));
      const brings = (u: MovedUser) => Object.keys(movedBasicdata(u)).length > 0 || (!!u.employment && Object.keys(u.employment).length > 0);
      const takes = (u: MovedUser) => {
        const b = basicdata.get(u.id);
        return (!!b && Object.keys(b.flat).length + Object.keys(b.own).length > 0) || (editsEmployment && !!u.employment && Object.keys(u.employment).length > 0);
      };
      const leaves = (u: MovedUser) => !!basicdata.get(u.id)?.left || (!editsEmployment && !!u.employment && Object.keys(u.employment).length > 0);
      const lists = plans.flatMap((p) => movedStaticData(manifest.modules.find((m) => m.id === p.source.id)?.staticData, p.source.staticData));
      const takesLists = lists.length > 0 && (await can(db, orgId, callerId, 'nav.admin', 'edit'));
      const summary: MoveSummary = {
        organization: manifest.organization.name,
        exportedAt: manifest.exportedAt,
        users: {
          existing: count('existing'),
          created: created.length,
          invited: users.filter((u) => userPlans.get(u.id)?.kind !== 'existing' && invitesUser(u, today)).length,
          elsewhere: count('elsewhere'),
        },
        basicdata: { taken: users.filter((u) => brings(u) && takes(u)).length, left: users.filter((u) => brings(u) && leaves(u)).length },
        staticData: { taken: takesLists ? lists.length : 0, left: takesLists ? 0 : lists.length },
        roles: { mapped: roles.filter((r) => targetRoles.has(r.name)).length, created: roles.filter((r) => !r.isSystem && !targetRoles.has(r.name)).length, missing: missingRoles },
        teams: teams.length,
        documents: documents.length,
        // Per module (two parts may be one module's: projects and project times).
        modules: [...manifest.modules.reduce((by, m) => by.set(m.module, (by.get(m.module) ?? 0) + m.tables.reduce((n, t) => n + t.rows, 0)), new Map<string, number>())]
          .map(([id, rows]) => ({ id, rows })),
        notMoved: manifest.notMoved,
      };
      const newMembers = created.filter((u) => u.status === 'active' && u.isActive && (!u.exitAt || u.exitAt.slice(0, 10) > today)).length;
      if (newMembers && !seatsFit(await seatState(db, orgId), newMembers)) throw new MoveRefusal('seat-limit');
      if (!apply) return summary;

      const ids = new IdMap();
      const invitations: { email: string; token: string }[] = [];
      const writtenFiles: string[] = [];
      try {
        await db.transaction(async (tx) => {
          await this.importCore(tx, orgId, callerId, { users, roles, teams, userPlans, targetRoles, rowsHere, today, ids, invitations, basicdata, editsEmployment });
          for (const doc of documents) {
            const content = await z.read(`documents/${doc.id}`);
            if (!content) continue;
            const newId = await this.documents.store(tx, orgId, callerId, { name: doc.fileName, mimeType: doc.mimeType, buffer: content },
              { table: doc.sourceTable ?? 'organization.move', id: orgId }, doc.person ? ids.get('user', doc.person) : null);
            const [stored] = (await tx.execute(sql`SELECT storage_path FROM documents WHERE id = ${newId}::uuid`)).rows as { storage_path: string }[];
            if (stored) writtenFiles.push(stored.storage_path);
            ids.set('document', doc.id, newId);
            await tx.execute(sql`UPDATE documents SET created_at = ${doc.createdAt}::timestamptz WHERE id = ${newId}::uuid`);
          }
          // Later parts first: a module's starters may name those of a plugin it requires (the club's settings its accounts).
          for (const plan of [...plans].reverse()) await this.clearStarters(tx, orgId, plan.source, plan.names);
          // The static data lists the moved rows name by key: the source's replaces the target's (its rows are new here).
          if (takesLists) {
            for (const l of lists) {
              await tx.execute(sql`
                INSERT INTO static_data (organization_id, entity, enum_name, values, translation, description, dialog_width)
                VALUES (${orgId}::uuid, ${l.entity}, ${l.enumName}, ${JSON.stringify(l.values)}::jsonb, ${JSON.stringify(l.translation)}::jsonb,
                  ${JSON.stringify(l.description)}::jsonb, ${l.dialogWidth})
                ON CONFLICT (organization_id, entity, enum_name) DO UPDATE SET values = EXCLUDED.values, translation = EXCLUDED.translation,
                  description = CASE WHEN EXCLUDED.description = '{}'::jsonb THEN static_data.description ELSE EXCLUDED.description END,
                  dialog_width = COALESCE(EXCLUDED.dialog_width, static_data.dialog_width)`);
              // A template's key the source had removed stays removed here (the templates' sync would bring it back).
              await suppressRemovedTemplateKeys(tx, orgId, l.entity, l.enumName, l.values);
            }
          }
          // Every row's new id first: a row may name one of a table that comes later (a mail its files, in JSON).
          const rowsOf = new Map<(typeof steps)[number], Record<string, unknown>[]>();
          for (const step of steps) {
            const rows = await readJson<Record<string, unknown>[]>(`modules/${step.plan.source.id}/${step.table.name}.json`);
            rowsOf.set(step, rows);
            const column = step.table.idColumn;
            if (column) for (const row of rows) if (row[column]) ids.fresh(`own:${step.plan.source.schema}.${step.table.name}`, String(row[column]));
          }
          // The rules the moved records are counted by (vacation, holidays, full time): the source's, only the keys the part
          // names, the ids in them mapped (every row has its new id by now).
          const idOf = (t: string, old: string) => ids.get(t === 'users' ? 'user' : t === 'teams' ? 'team' : t === 'documents' ? 'document' : `own:${t}`, old);
          for (const m of manifest.modules) {
            const source = plans.find((p) => p.source.id === m.id)?.source;
            const settings = Object.fromEntries(Object.entries(m.settings ?? {}).filter(([k]) => source?.settings?.includes(k))
              .map(([k, v]) => [k, source?.settingsJson?.[k] ? source.settingsJson[k](v, idOf) : v]));
            if (Object.keys(settings).length) {
              await tx.execute(sql`UPDATE organizations SET settings = COALESCE(settings, '{}'::jsonb) || ${JSON.stringify(settings)}::jsonb WHERE id = ${orgId}::uuid`);
            }
          }
          for (const step of steps) await this.importTable(tx, orgId, step.plan.source, step.table, rowsOf.get(step) ?? [], ids, movable);
          // The documents' pointers to what they belong to, now that those rows have their new ids.
          for (const doc of documents) {
            const newId = ids.get('document', doc.id);
            if (!newId || !doc.sourceTable || !doc.sourceTableId) continue;
            const table = doc.sourceTable.includes('.') ? doc.sourceTable : `public.${doc.sourceTable}`;
            const mapped = ids.get(`own:${table}`, doc.sourceTableId);
            if (mapped) await tx.execute(sql`UPDATE documents SET source_table_id = ${mapped}::uuid WHERE id = ${newId}::uuid`);
          }
        });
      } catch (err) {
        for (const p of writtenFiles) await unlink(join(DOCUMENTS_ROOT, p)).catch(() => {});
        throw err;
      }
      await this.audit.record(orgId, callerId, 'organization.move.import', 'organization', orgId, {
        users: users.length, documents: documents.length, modules: manifest.modules.map((m) => m.module),
      }).catch(() => {});
      await mailInvitations(db, orgId, invitations);
      return summary;
    } finally {
      await zip?.close().catch(() => {});
      await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  }

  /** Roles, people with their memberships and roles, teams. */
  private async importCore(
    tx: Db,
    orgId: string,
    callerId: string,
    c: {
      users: MovedUser[]; roles: MovedRole[]; teams: MovedTeam[]; userPlans: ReturnType<typeof planUsers>;
      targetRoles: Map<string, string>; rowsHere: Map<string, string>; today: string; ids: IdMap; invitations: { email: string; token: string }[];
      basicdata: Map<string, ReturnType<typeof splitBasicdata>>; editsEmployment: boolean;
    },
  ): Promise<void> {
    const { ids } = c;
    const known = new Set(((await tx.execute(sql`SELECT id FROM permissions`)).rows as { id: string }[]).map((r) => r.id));
    for (const r of c.roles) {
      const existing = c.targetRoles.get(r.name);
      if (existing) {
        ids.set('role', r.id, existing);
        continue;
      }
      if (r.isSystem) continue;
      const [row] = (await tx.execute(sql`
        INSERT INTO roles (organization_id, name, description, is_system_role, settings, translations)
        VALUES (${orgId}::uuid, ${r.name}, ${r.description}, false, ${JSON.stringify(r.settings ?? {})}::jsonb, ${JSON.stringify(r.translations ?? {})}::jsonb)
        RETURNING id`)).rows as { id: string }[];
      ids.set('role', r.id, row.id);
      const permissions = r.permissions.filter((p) => known.has(p));
      if (permissions.length) {
        await tx.execute(sql`INSERT INTO role_permissions (role_id, permission_id)
          SELECT ${row.id}::uuid, p FROM unnest(${`{${permissions.join(',')}}`}::text[]) p ON CONFLICT DO NOTHING`);
      }
    }

    for (const u of c.users) {
      const plan = c.userPlans.get(u.id);
      const email = u.email.trim().toLowerCase();
      if (!plan) continue;
      // Someone's account elsewhere: their row here (without a login) holds what is theirs, and their membership is
      // `invited` until they accept (auth/accept-invitation makes it active): until then it opens nothing.
      const elsewhere = plan.kind === 'elsewhere';
      let userId: string;
      if (plan.kind === 'existing') {
        userId = plan.userId;
      } else if (elsewhere && c.rowsHere.has(email)) {
        userId = c.rowsHere.get(email) as string;
      } else {
        const [row] = (await tx.execute(sql`
          INSERT INTO users (organization_id, email, display_name, first_name, middle_name, last_name, locale, timezone)
          VALUES (${orgId}::uuid, ${email}, ${u.displayName || email}, ${u.firstName}, ${u.middleName}, ${u.lastName}, ${u.locale || 'en'}, ${u.timezone || 'UTC'})
          RETURNING id`)).rows as { id: string }[];
        userId = row.id;
      }
      ids.set('user', u.id, userId);
      // The basic data, each key only where the person has none here yet (an existing member keeps theirs); the
      // organization's own keys under orgs.<orgId>.
      const data = c.basicdata.get(u.id);
      if (data && Object.keys(data.flat).length + Object.keys(data.own).length > 0) {
        await tx.execute(sql`UPDATE users SET basicdata = (${JSON.stringify(data.flat)}::jsonb || COALESCE(basicdata, '{}'::jsonb))
            || jsonb_build_object('orgs', COALESCE(basicdata -> 'orgs', '{}'::jsonb) || jsonb_build_object(${orgId}::text,
              ${JSON.stringify(data.own)}::jsonb || COALESCE(basicdata -> 'orgs' -> ${orgId}::text, '{}'::jsonb)))
          WHERE id = ${userId}::uuid`);
      }
      const [membership] = (await tx.execute(sql`
        INSERT INTO organization_memberships (organization_id, user_id, status, is_active, joined_at, start_date, exit_at)
        VALUES (${orgId}::uuid, ${userId}::uuid, ${elsewhere ? 'invited' : u.status}::membership_status, ${u.isActive}, ${u.joinedAt}::timestamptz, ${u.startDate}::date, ${u.exitAt}::timestamptz)
        ON CONFLICT (organization_id, user_id) DO UPDATE SET organization_id = EXCLUDED.organization_id
        RETURNING id`)).rows as { id: string }[];
      ids.set('membership', u.id, membership.id);
      for (const role of u.roles) {
        const roleId = ids.get('role', role);
        if (roleId) await tx.execute(sql`INSERT INTO membership_roles (membership_id, role_id, granted_at, granted_by_user_id)
          VALUES (${membership.id}::uuid, ${roleId}::uuid, ${clock.now().toISOString()}::timestamptz, ${callerId}::uuid) ON CONFLICT DO NOTHING`);
      }
      if (plan.kind !== 'existing' && invitesUser(u, c.today)) {
        const invitation = await inviteExistingAccount(tx, orgId, callerId, email);
        if (invitation) c.invitations.push(invitation);
      }
    }

    // The employment details (the deputy once everyone has their id; the permit note sealed for the new membership).
    if (c.editsEmployment) {
      for (const u of c.users) {
        const e = u.employment;
        const membershipId = ids.get('membership', u.id);
        if (!e || !membershipId) continue;
        const probation = typeof e.probationUntil === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.probationUntil) ? e.probationUntil : null;
        const deputy = typeof e.deputy === 'string' ? ids.get('user', e.deputy) : null;
        const note = e.permitNote === undefined || e.permitNote === null ? null
          : ((await sealValue(orgId, { table: PERMIT_NOTE, id: membershipId }, e.permitNote)) ?? e.permitNote);
        await tx.execute(sql`UPDATE organization_memberships SET probation_until = COALESCE(probation_until, ${probation}::date),
            deputy_user_id = COALESCE(deputy_user_id, ${deputy}::uuid),
            permit_note = COALESCE(permit_note, ${note === null ? null : JSON.stringify(note)}::jsonb)
          WHERE id = ${membershipId}::uuid`);
      }
    }

    // Who administers a role (its own admins), now that the people have their ids.
    for (const r of c.roles) {
      const roleId = ids.get('role', r.id);
      const admins = (r.adminUserIds ?? []).map((a) => ids.get('user', a)).filter((a): a is string => !!a);
      if (roleId && admins.length && !c.targetRoles.has(r.name)) {
        await tx.execute(sql`UPDATE roles SET admin_user_ids = ${`{${admins.join(',')}}`}::uuid[] WHERE id = ${roleId}::uuid`);
      }
    }

    const teamsHere = new Map(((await tx.execute(sql`SELECT id, name FROM teams WHERE organization_id = ${orgId}::uuid`)).rows as { id: string; name: string }[]).map((t) => [t.name, t.id]));
    for (const t of c.teams) {
      let teamId = teamsHere.get(t.name);
      if (!teamId) {
        const [row] = (await tx.execute(sql`
          INSERT INTO teams (organization_id, name, description, code, lead_user_id)
          VALUES (${orgId}::uuid, ${t.name}, ${t.description}, ${t.code}, ${ids.get('user', t.leadUserId)}::uuid)
          ON CONFLICT DO NOTHING RETURNING id`)).rows as { id: string }[];
        if (!row) continue;
        teamId = row.id;
      }
      ids.set('team', t.id, teamId);
      for (const m of t.members) {
        const membershipId = ids.get('membership', m.userId);
        if (!membershipId) continue;
        await tx.execute(sql`INSERT INTO team_members (team_id, membership_id, team_role_id)
          VALUES (${teamId}::uuid, ${membershipId}::uuid, ${ids.get('role', m.teamRoleId)}::uuid) ON CONFLICT DO NOTHING`);
      }
    }
  }

  /** A part's starter rows here make way (its tables in reverse order of their references). */
  private async clearStarters(tx: Db, orgId: string, source: MoveSource, names: readonly string[]): Promise<void> {
    const starters = new Set(source.starters ?? []);
    if (!starters.size) return;
    const tables = await moduleTables(tx, source, await movableTables(tx, moveSources()));
    for (const name of [...tableOrder(tables.filter((t) => names.includes(t.name)), source.schema)].reverse()) {
      if (starters.has(name)) await tx.execute(sql`DELETE FROM ${tableSql(source.schema, name)} WHERE organization_id = ${orgId}::uuid`);
    }
  }

  /** One table of a part: each row with a new id and its references mapped (those to its own table set afterwards). */
  private async importTable(
    tx: Db,
    orgId: string,
    source: MoveSource,
    table: MoveTable,
    rows: Record<string, unknown>[],
    ids: IdMap,
    movable: ReadonlySet<string>,
  ): Promise<void> {
    const name = table.name;
    const qualified = (t: string) => (t.includes('.') ? t : `${source.schema}.${t}`);
    const idOf = (t: string, old: string) => ids.get(t === 'users' ? 'user' : t === 'teams' ? 'team' : t === 'documents' ? 'document' : `own:${qualified(t)}`, old);
    const refs = refsOf(table, source.schema, movable);
    const ownKind = `own:${source.schema}.${name}`;
    if (!rows.length) return;
    const out: Record<string, unknown>[] = [];
    const later: { id: string; column: string; old: unknown }[] = [];
    // Every row's id first (import() gives them all before the first table), so a row naming another finds it.
    if (table.idColumn) for (const row of rows) if (row[table.idColumn] && !ids.get(ownKind, String(row[table.idColumn]))) ids.fresh(ownKind, String(row[table.idColumn]));
    for (const row of rows) {
      const mapped = remapRow(row, table, refs, ids, orgId, ownKind);
      if (mapped.missing.length) throw new MoveRefusal('move-reference-missing', { table: `${source.schema}.${name}`, columns: mapped.missing });
      for (const [key, fn] of Object.entries(source.json ?? {})) {
        const [t, column] = key.split('.');
        if (t === name && mapped.row[column] !== undefined && mapped.row[column] !== null) {
          mapped.row[column] = fn(mapped.row[column], idOf, mapped.row);
          // An id the part names in a required column whose row did not move (a billed project time).
          if (mapped.row[column] === null && table.columns.find((c) => c.name === column)?.nullable === false) {
            throw new MoveRefusal('move-reference-missing', { table: `${source.schema}.${name}`, columns: [column] });
          }
        }
      }
      for (const [key, where] of Object.entries(source.sealed ?? {})) {
        const [t, column] = key.split('.');
        if (t === name && mapped.row[column] !== undefined && mapped.row[column] !== null) {
          mapped.row[column] = (await sealValue(orgId, where(mapped.row, orgId), mapped.row[column])) ?? mapped.row[column];
        }
      }
      if (table.idColumn) for (const [column, old] of Object.entries(mapped.deferred)) later.push({ id: String(mapped.row[table.idColumn]), column, old });
      out.push(mapped.row);
    }
    const columns = Object.keys(rows[0]).filter((c) => table.columns.some((x) => x.name === c));
    const columnList = sql.join(columns.map((c) => id(c)), sql`, `);
    for (let i = 0; i < out.length; i += 500) {
      const batch = out.slice(i, i + 500);
      await tx.execute(sql`INSERT INTO ${tableSql(source.schema, name)} (${columnList})
        SELECT ${columnList} FROM jsonb_populate_recordset(NULL::${tableSql(source.schema, name)}, ${JSON.stringify(batch)}::jsonb)`);
    }
    for (const l of later) {
      const value = ids.get(ownKind, String(l.old));
      if (value && table.idColumn) await tx.execute(sql`UPDATE ${tableSql(source.schema, name)} SET ${id(l.column)} = ${value}::uuid WHERE ${id(table.idColumn)} = ${l.id}::uuid`);
    }
  }
}
