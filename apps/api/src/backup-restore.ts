/**
 * Taking things back from an organization's backup (docs/dev/BACKUP.md "Taking things back"): the pure part.
 *
 * An operator loads one of the organization's backups beside the instance's database (`backup.yml orgload`, as
 * `worktime_org_<the id's first 8>`, its comment `org-backup <organization> <stamp> until <iso>`). Its owners then see
 * what it holds of a kind (projects, customers, lists, news) and take back what is missing today: the row, the rows
 * that hang on it (those its deletion took along: `ON DELETE CASCADE`, followed down) and the links its deletion
 * cleared (`ON DELETE SET NULL`), only where they are still empty. Nothing that is there today is changed.
 */
import { sql, type SQL } from 'drizzle-orm';

/** A kind of thing to take back: its table (schema public) and how its rows are named in the list. */
export interface RestoreKind {
  table: string;
  /** SQL over the row `t` that names it. */
  label: SQL;
}

export const RESTORE_KINDS = {
  project: { table: 'projects', label: sql`t.name` },
  customer: { table: 'customers', label: sql`t.name` },
  list: { table: 'lists', label: sql`t.name` },
  news: { table: 'news_posts', label: sql`(SELECT e.value->>'title' FROM jsonb_each(t.texts) e ORDER BY e.key LIMIT 1)` },
} as const satisfies Record<string, RestoreKind>;

export type RestoreKindId = keyof typeof RESTORE_KINDS;

export function isRestoreKind(value: unknown): value is RestoreKindId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(RESTORE_KINDS, value);
}

/**
 * Rows that hang on a kind but do not come back with it: who read a post and the newsletters sent (they would say
 * something happened again), the reminders of a flow. Everything else its deletion took along comes back.
 */
export const RESTORE_LEAVES_OUT: readonly string[] = ['news_post_reads', 'newsletter_deliveries', 'notifications'];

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

/** A reference between two tables of schema public, as the database describes it. */
export interface Reference {
  child: string;
  column: string;
  parent: string;
  /** c: the child's row goes with the parent's; n: the column is cleared; others: the parent can't go while it is there. */
  onDelete: string;
}

/** The tables that come back with a kind: its own, then those hanging on it by ON DELETE CASCADE, parents first. */
export function partsOf(root: string, refs: readonly Reference[], leaveOut: readonly string[] = RESTORE_LEAVES_OUT): { table: string; via: Reference | null }[] {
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
