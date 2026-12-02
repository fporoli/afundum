import type { Db } from './db.service';

/**
 * Record history for people (docs/dev/FEATURES.md "Record history"): what `VersionsService.record` wrote about a record,
 * shown as who changed which field from what to what (`GET organizations/:orgId/history/:table/:id`, the web's
 * RecordHistory). A table shows its history only when the core or a module registered it here: the source names the
 * fields people may read (anything else recorded stays out) and decides who may see a record's history.
 */
export interface HistorySource {
  /** The table as recorded (`versions.source_table`): `customers`, a module's `notes.notes`. */
  table: string;
  /** The module that must be on in the organization (a plugin's: its module, else its id; the core's: none). */
  module?: string;
  /** The recorded fields shown, as the records name them (`name`, `owner_user_id`); everything else is left out. */
  fields: readonly string[];
  /** Fields holding a person's id (or a list of them): shown with the person's name. */
  people?: readonly string[];
  /** Fields holding ids of other records (or lists of them): their names, only of this organization's records. */
  refs?: Record<string, (db: Db, orgId: string, ids: readonly string[]) => Promise<Map<string, string>>>;
  /**
   * Whether the caller may see this record's history: it must be one of the organization's (checked here, the id comes
   * from the request) and one the caller may see. A deleted record is no longer there: its history is not shown.
   */
  access: (db: Db, q: { orgId: string; userId: string; id: string }) => Promise<boolean>;
}

const SOURCES = new Map<string, HistorySource>();

export function registerHistorySource(source: HistorySource): void {
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)?$/.test(source.table)) throw new Error(`history table ${source.table} must be <table> or <schema>.<table>`);
  if (SOURCES.has(source.table)) throw new Error(`history table ${source.table} is registered twice`);
  SOURCES.set(source.table, source);
}

export function historySource(table: string): HistorySource | undefined {
  return SOURCES.get(table);
}

/** A value as the history shows it: plain values as they are, anything else (an object, a sealed value) only as changed. */
export type HistoryValue = string | number | boolean | null | string[] | { hidden: true };

export interface HistoryChange { field: string; from: HistoryValue; to: HistoryValue }

export interface HistoryEntry {
  version: number;
  action: 'insert' | 'update' | 'delete';
  /** When (ISO), and who (a user id, null: the system). */
  at: string;
  by: string | null;
  /** The shown fields it changed (an insert: those it set; a delete: none). */
  changes: HistoryChange[];
}

/** A recorded entry (versions.history[]). */
interface RecordedEntry { version?: unknown; action?: unknown; actioned_by_user_uuid?: unknown; actioned_date?: unknown; record?: unknown }

/** A recorded value as shown: a list of plain values stays a list, an object is hidden. */
export function historyValue(v: unknown): HistoryValue {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v;
  if (Array.isArray(v) && v.every((x) => typeof x === 'string' || typeof x === 'number')) return v.map(String);
  return { hidden: true };
}

/**
 * The entries of a record's history, newest first, with the changes of the shown fields only. An update records either
 * the whole row (`update`) or what it changed (`update_delta`); either way a field counts as changed when its value
 * differs from the one before. Entries that change no shown field are left out, except the insert and the delete.
 */
export function historyEntries(recorded: readonly unknown[], fields: readonly string[]): HistoryEntry[] {
  // What each field held before, as recorded (compared as recorded: a hidden value that changed counts as changed).
  const state = new Map<string, unknown>();
  const out: HistoryEntry[] = [];
  recorded.forEach((raw, i) => {
    const e = (raw && typeof raw === 'object' ? raw : {}) as RecordedEntry;
    const kind = e.action === 'insert' || e.action === 'delete' ? e.action : 'update';
    const record = e.record && typeof e.record === 'object' && !Array.isArray(e.record) ? (e.record as Record<string, unknown>) : {};
    const changes: HistoryChange[] = [];
    if (kind !== 'delete') {
      for (const field of fields) {
        if (!(field in record)) continue;
        const before = state.get(field);
        state.set(field, record[field]);
        const from = historyValue(before);
        const to = historyValue(record[field]);
        const changed = kind === 'insert' ? to !== null : from === null && to === null ? false : JSON.stringify(before ?? null) !== JSON.stringify(record[field] ?? null);
        if (changed) changes.push({ field, from: kind === 'insert' ? null : from, to });
      }
    }
    if (kind === 'update' && !changes.length) return;
    out.push({
      version: typeof e.version === 'number' ? e.version : i + 1,
      action: kind,
      at: typeof e.actioned_date === 'string' ? e.actioned_date : '',
      by: typeof e.actioned_by_user_uuid === 'string' ? e.actioned_by_user_uuid : null,
      changes,
    });
  });
  return out.reverse();
}

/** The ids a history's entries name in these fields (a value or a list of them). */
export function idsIn(entries: readonly HistoryEntry[], fields: readonly string[]): string[] {
  const want = new Set(fields);
  const ids = new Set<string>();
  const add = (v: HistoryValue) => {
    if (typeof v === 'string') ids.add(v);
    else if (Array.isArray(v)) v.forEach((x) => ids.add(x));
  };
  for (const e of entries) for (const c of e.changes) if (want.has(c.field)) { add(c.from); add(c.to); }
  return [...ids].filter((id) => /^[0-9a-f-]{36}$/i.test(id));
}
