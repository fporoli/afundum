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
  /** Several file columns may go to it (three phone numbers, remarks from several columns): the page joins them. */
  several?: boolean;
}

/**
 * "PLZ:" and "plz" are the same header: brackets, dots, dashes, underscores, accents and case do not count; a header
 * that is all brackets ("[Gruppen]", as some programs mark their own columns) counts by what is inside.
 */
export function bareHeader(s: string): string {
  const plain = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[.\-_:*]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  const outside = plain(s.replace(/\([^)]*\)|\[[^\]]*\]/g, ' '));
  return outside || plain(s.replace(/[()[\]]/g, ' '));
}

/** The column each header names (by its key, its label or one of its words), '' for none; each column once, unless it takes several. */
export function guessTargets(headers: readonly string[], columns: readonly ImportColumn[]): string[] {
  const taken = new Set<string>();
  return headers.map((h) => {
    const b = bareHeader(h);
    if (!b) return '';
    const hit = columns.find((c) => !taken.has(c.key) && [c.key, c.label, ...(c.words ?? [])].some((w) => bareHeader(w) === b));
    if (!hit) return '';
    if (!hit.several) taken.add(hit.key);
    return hit.key;
  });
}

/** The targets after the file's column `index` was set to `key`: another file column that had it loses it, unless the column takes several. */
export function assignTarget(targets: readonly string[], index: number, key: string, several = false): string[] {
  return targets.map((x, j) => (j === index ? key : key && !several && x === key ? '' : x));
}

/**
 * A file's text: UTF-8, else Windows-1252, as older programs and Excel on Windows still write CSV ("Zürich" would
 * otherwise read "Z�rich").
 */
export function decodeText(bytes: ArrayBuffer | Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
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
