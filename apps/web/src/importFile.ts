// What the import dialog (ImportDialog.tsx) works out from a file without the server: which of the page's columns each
// of the file's columns goes to. Plain TypeScript so Node tests import it (importFile.test.mjs).

/** A column a page imports: its key (what the page's `send` reads), its name as people read it, other names a file may give it. */
export interface ImportColumn {
  key: string;
  label: string;
  /** Without it nothing can be checked. */
  required?: boolean;
  /** Headers that also mean this column (other languages, other programs' names). */
  words?: readonly string[];
}

/** "PLZ:" and "plz" are the same header: brackets, dots, dashes, underscores, accents and case do not count. */
export function bareHeader(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/[.\-_:*]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** The column each header names (by its key, its label or one of its words), '' for none; each column once. */
export function guessTargets(headers: readonly string[], columns: readonly ImportColumn[]): string[] {
  const taken = new Set<string>();
  return headers.map((h) => {
    const b = bareHeader(h);
    if (!b) return '';
    const hit = columns.find((c) => !taken.has(c.key) && [c.key, c.label, ...(c.words ?? [])].some((w) => bareHeader(w) === b));
    if (!hit) return '';
    taken.add(hit.key);
    return hit.key;
  });
}

/** The targets after the file's column `index` was set to `key`: another file column that had it loses it. */
export function assignTarget(targets: readonly string[], index: number, key: string): string[] {
  return targets.map((x, j) => (j === index ? key : key && x === key ? '' : x));
}

/** The required columns no file column goes to. */
export function missingColumns(columns: readonly ImportColumn[], targets: readonly string[]): ImportColumn[] {
  return columns.filter((c) => c.required && !targets.includes(c.key));
}

/** A file's rows split into its header and its data rows (empty rows left out, short rows filled to the header's width). */
export function splitTable(cells: readonly (readonly string[])[]): { headers: string[]; rows: string[][] } {
  const [head = [], ...rest] = cells.filter((r) => r.some((c) => (c ?? '').trim() !== ''));
  const width = Math.max(head.length, ...rest.map((r) => r.length));
  const headers = Array.from({ length: width }, (_, i) => (head[i] ?? '').trim());
  return { headers, rows: rest.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? '')) };
}
