// A table's rows as an Excel or CSV file (TableView.tsx: TableExport): the columns as the table shows them, the rows
// as it shows them (searched and sorted). Plain TypeScript so Node tests import it (tableExport.test.mjs).
import { buildCsv, buildXlsx, excelDateFormat, type Cell, type SheetColumn } from '@apensum/shared/xlsx';

export interface ExportColumn<R> {
  /** The column's head, as the table shows it. */
  header: string;
  /**
   * The cell: a text as the table shows it, a number, a boolean (yes/empty) or an ISO date ('YYYY-MM-DD', with
   * `kind: 'date'`); null/undefined = empty.
   */
  value: (row: R) => string | number | boolean | null | undefined;
  /** `number` two decimals, `integer` none, `date` a real date in Excel (the CSV writes it as the table does). Default text. */
  kind?: 'text' | 'number' | 'integer' | 'date';
  /** Width in Excel's characters. */
  width?: number;
}

export interface ExportOptions {
  /** The text of a true cell (`common.yes`). */
  yes: string;
  /** A date as the table shows it (`formatLocaleDate` with the user's language). */
  formatDate: (iso: string) => string;
  /** The regional locale (`regionalLocale(locale)`), for the date format in Excel. */
  locale: string;
}

/** The cells of the rows: empty or a lone dash as empty, booleans as yes/empty, numbers kept, dates as ISO for Excel or as shown for CSV. */
function cells<R>(rows: readonly R[], columns: readonly ExportColumn<R>[], options: ExportOptions, forCsv: boolean): Cell[][] {
  return rows.map((row) => columns.map((c) => {
    const v = c.value(row);
    // A dash alone is how a table shows an empty cell: empty in the file.
    if (v === null || v === undefined || (typeof v === 'string' && /^\s*[—–-]?\s*$/.test(v))) return null;
    if (typeof v === 'boolean') return v ? options.yes : null;
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (c.kind === 'date' && forCsv) return options.formatDate(v);
    return v;
  }));
}

/** The rows as an .xlsx workbook with one sheet named after the table. */
export function tableXlsx<R>(name: string, rows: readonly R[], columns: readonly ExportColumn<R>[], options: ExportOptions): Uint8Array<ArrayBuffer> {
  const sheet: SheetColumn[] = columns.map((c) => ({ header: c.header, kind: c.kind ?? 'text', width: c.width }));
  return buildXlsx(name, sheet, cells(rows, columns, options, false), undefined, { dateFormat: excelDateFormat(options.locale) });
}

/** The rows as CSV (`buildCsv`: UTF-8 with BOM, semicolons). */
export function tableCsv<R>(rows: readonly R[], columns: readonly ExportColumn<R>[], options: ExportOptions): string {
  return buildCsv(columns.map((c) => c.header), cells(rows, columns, options, true));
}

/** The file's name: the table's name without characters file systems refuse, and the day ('Personen 2026-12-15.xlsx'). */
export function exportFileName(name: string, today: string, extension: 'xlsx' | 'csv'): string {
  const base = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim() || 'export';
  return `${base} ${today}.${extension}`;
}

/** Saves a file the page made (the browser's download). */
export function saveFile(data: BlobPart, type: string, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
