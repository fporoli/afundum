/**
 * Taking things back from an organization's backup (docs/dev/BACKUP.md "Taking things back"): the pure part.
 *
 * An operator loads one of the organization's backups beside the instance's database (`backup.yml orgload`, as
 * `worktime_org_<the id's first 8>`, its comment `org-backup <organization> <stamp> until <iso>`). Who may edit a kind
 * for everyone sees what it holds of it (the core's projects, customers, lists, news, flows; the modules' through
 * ApiPlugin.restore) and takes back what is missing today: the row, the rows
 * that hang on it (those its deletion took along: `ON DELETE CASCADE`, followed down) and the links its deletion
 * cleared (`ON DELETE SET NULL`), only where they are still empty. Nothing that is there today is changed.
 */
import { sql, type SQL } from 'drizzle-orm';
import { sqlToday } from './clock';

/** A kind of thing to take back: its table, how its rows are named in the list, and who may take it back. */
export interface RestoreKind {
  /** `project`, ... for the core's; `<plugin>.<thing>` for a module's (`cases.case`). */
  id: string;
  /** `schema.table`. */
  table: string;
  /** SQL over the row `t` that names it (in the loaded backup: other tables of its own schema may be read). */
  label: SQL;
  /** A column naming the person it is about (`user_id`): the core puts the person's name before the label. */
  person?: string;
  /** The text key of its name (the web's dictionaries; a module's own). */
  caption: string;
  /** Who takes it back: who may edit it for everyone (`reachesAll(object, 'edit')`, so also only while its module is on). */
  object: string;
  /** Its end-to-end encrypted object kind (docs/VAULT.md): the wrapped keys of a thing taken back come back with it. */
  vault?: string;
}

/** A module's part in taking things back (ApiPlugin.restore, docs/PLUGINS.md "Taking things back"). */
export interface ApiPluginRestore {
  /** Its things one takes back by themselves (`table`: of its schema, without the schema). */
  kinds?: RestoreKind[];
  /**
   * Tables of its schema that never come back with a thing: what says something happened (mails sent, reminders), what
   * serves a link of this moment. Everything else hanging on a thing (ON DELETE CASCADE) comes back with it.
   */
  leaveOut?: string[];
}

/** A module that takes part: its tables come back with things (its own and the core's) while its module is on. */
export interface RestoreSource {
  plugin: string;
  module: string;
  schema: string;
  kinds: RestoreKind[];
  leaveOut: string[];
}

export const CORE_RESTORE_KINDS: readonly RestoreKind[] = [
  { id: 'project', table: 'public.projects', label: sql`t.name`, caption: 'backupRestore.kind.project', object: 'nav.management' },
  { id: 'customer', table: 'public.customers', label: sql`t.name`, caption: 'backupRestore.kind.customer', object: 'nav.customers' },
  { id: 'list', table: 'public.lists', label: sql`t.name`, caption: 'backupRestore.kind.list', object: 'nav.lists' },
  { id: 'news', table: 'public.news_posts', label: sql`(SELECT e.value->>'title' FROM jsonb_each(t.texts) e ORDER BY e.key LIMIT 1)`, caption: 'backupRestore.kind.news', object: 'nav.news' },
  { id: 'flow', table: 'public.flows', label: sql`t.subject`, caption: 'backupRestore.kind.flow', object: 'nav.flows' },
];

/**
 * Rows that hang on a thing but do not come back with it: who read a post and the newsletters sent (they would say
 * something happened again), a flow's reminders, and documents (their files are not in reach of the API: a reference
 * to one may be empty, else the row stays out); the old table project_teams (219: `projects.team_ids` holds it now).
 */
export const RESTORE_LEAVES_OUT: readonly string[] = ['public.news_post_reads', 'public.newsletter_deliveries', 'public.notifications', 'public.documents', 'public.project_teams'];

/** The core's tables of the end-to-end encrypted objects' keys (docs/VAULT.md), by object kind and id. */
export const VAULT_KEY_TABLES: readonly string[] = ['public.vault_object_keys', 'public.vault_object_escrow', 'public.vault_object_group_keys'];

const SOURCES = new Map<string, RestoreSource>();

/** A module's part (plugins.ts): its kinds' tables in its schema, their ids starting with the plugin's. */
export function registerRestoreSource(plugin: string, module: string, schema: string, restore: ApiPluginRestore): void {
  const kinds = (restore.kinds ?? []).map((k) => {
    if (!k.id.startsWith(`${plugin}.`)) throw new Error(`Plugin ${plugin}: restore kind ${k.id} must start with ${plugin}.`);
    if (k.table.includes('.')) throw new Error(`Plugin ${plugin}: restore kind ${k.id} names a table of its schema without it`);
    return { ...k, table: `${schema}.${k.table}` };
  });
  const leaveOut = (restore.leaveOut ?? []).map((t) => `${schema}.${t}`);
  SOURCES.set(plugin, { plugin, module, schema, kinds, leaveOut });
}

export function restoreSources(): RestoreSource[] {
  return [...SOURCES.values()];
}

/** For tests. */
export function clearRestoreSources(): void {
  SOURCES.clear();
}

/** Every kind: the core's, then the modules'. */
export function restoreKinds(): RestoreKind[] {
  return [...CORE_RESTORE_KINDS, ...restoreSources().flatMap((s) => s.kinds)];
}

export function restoreKind(id: unknown): RestoreKind | null {
  return typeof id === 'string' ? restoreKinds().find((k) => k.id === id) ?? null : null;
}

/** `schema.table` split. */
export function tableName(qualified: string): { schema: string; table: string } {
  const i = qualified.indexOf('.');
  return { schema: qualified.slice(0, i), table: qualified.slice(i + 1) };
}

/** At most this many things at once, and this many rows of one table. */
export const RESTORE_MAX_ITEMS = 100;
export const RESTORE_MAX_ROWS = 20_000;

/** The loaded backup's database for an organization. */
export function loadedDbName(orgId: string): string {
  return `worktime_org_${orgId.slice(0, 8)}`;
}

/** The loaded backup as its database's comment names it, if it is this organization's and its time is not up. */
export function parseLoadedComment(comment: unknown, orgId: string, nowMs: number): { stamp: string; until: string } | null {
  if (typeof comment !== 'string') return null;
  const m = /^org-backup ([0-9a-f-]{36}) (\d{8}T\d{6}Z) until (\S+)$/.exec(comment.trim());
  if (!m || m[1] !== orgId) return null;
  const until = Date.parse(m[3]);
  if (!Number.isFinite(until) || until <= nowMs) return null;
  return { stamp: m[2], until: new Date(until).toISOString() };
}

/** DATABASE_URL with another database's name. */
export function withDatabase(url: string, name: string): string {
  const u = new URL(url);
  u.pathname = `/${name}`;
  return u.toString();
}

/** A reference between two tables (`schema.table`), as the database describes it. */
export interface Reference {
  child: string;
  column: string;
  parent: string;
  /** c: the child's row goes with the parent's; n: the column is cleared; others: the parent can't go while it is there. */
  onDelete: string;
}

/** The tables that come back with a kind: its own, then those hanging on it by ON DELETE CASCADE, parents first. */
export function partsOf(root: string, refs: readonly Reference[], leaveOut: readonly string[]): { table: string; via: Reference | null }[] {
  const parts: { table: string; via: Reference | null }[] = [{ table: root, via: null }];
  const seen = new Set([root]);
  for (let i = 0; i < parts.length; i++) {
    for (const r of refs) {
      if (r.parent !== parts[i].table || r.onDelete !== 'c' || seen.has(r.child) || leaveOut.includes(r.child)) continue;
      seen.add(r.child);
      parts.push({ table: r.child, via: r });
    }
  }
  return parts;
}

/** The links the kind's deletion cleared: SET NULL references into its tables from tables that do not come back. */
export function linksInto(parts: readonly string[], refs: readonly Reference[]): Reference[] {
  return refs.filter((r) => r.onDelete === 'n' && parts.includes(r.parent) && !parts.includes(r.child));
}

/** The same JSON (keys in any order). */
export function sameJson(a: unknown, b: unknown): boolean {
  return stable(a) === stable(b);
}

function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

/** What the backup's row is beside today's: gone today, there but changed since, or the same. */
export function rowStatus(backup: unknown, today: unknown | undefined): 'missing' | 'changed' | 'same' {
  if (today === undefined) return 'missing';
  return sameJson(backup, today) ? 'same' : 'changed';
}

/** The ids asked for: uuids, each once, at most RESTORE_MAX_ITEMS. */
export function askedIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > RESTORE_MAX_ITEMS) return null;
  const ids = [...new Set(value)];
  return ids.every((id) => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) ? (ids as string[]) : null;
}

/**
 * Marks rows erased for good (a person's data deleted on request, a dossier purged after its time): taking things back
 * from a backup leaves them out (backup_tombstones). `table` is `schema.table`; call it in the transaction that erases.
 */
export async function buryRows(db: { execute: (q: SQL) => Promise<unknown> }, orgId: string, table: string, ids: readonly string[]): Promise<void> {
  if (!/^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$/.test(table)) throw new Error(`buryRows: ${table} is no schema.table`);
  if (!ids.length) return;
  await db.execute(sql`INSERT INTO backup_tombstones (organization_id, table_name, row_id, erased_on)
    SELECT ${orgId}::uuid, ${table}, x::uuid, ${sqlToday(orgId)} FROM jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb) x
    ON CONFLICT DO NOTHING`);
}
