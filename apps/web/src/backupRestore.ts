// Taking things back from the organization's loaded backup (docs/dev/BACKUP.md "Taking things back", the API's
// backup-restore.ts): what the web needs of it. Pure, tested in backupRestore.test.mjs.

/** At most this many things at once (the API's RESTORE_MAX_ITEMS). */
export const RESTORE_MAX = 100;

/** A thing in the backup: missing today, changed since, or the same. */
export interface RestoreItem {
  id: string;
  label: string;
  status: 'missing' | 'changed' | 'same';
}

/** What a preview or a restore answers: rows per table (`already`: there today), links set again. */
export interface RestoreCounts {
  tables: { table: string; rows: number; already: number; inserted?: number; skipped?: number }[];
  links: { table: string; column: string; rows: number }[];
}

/** The sums: rows missing today (preview), written and left out (restore), links set again. */
export function restoreTotals(c: RestoreCounts): { missing: number; inserted: number; skipped: number; links: number } {
  const sum = (f: (x: RestoreCounts['tables'][number]) => number) => c.tables.reduce((n, x) => n + f(x), 0);
  return {
    missing: sum((x) => x.rows - x.already),
    inserted: sum((x) => x.inserted ?? 0),
    skipped: sum((x) => x.skipped ?? 0),
    links: c.links.reduce((n, l) => n + l.rows, 0),
  };
}
