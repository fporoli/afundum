/**
 * The booking export (docs/dev/FEATURES.md "Booking export"): what the modules hand over to the organization's
 * accounting for a period, one booking line each (a plugin's `bookings` sources, apps/api/src/bookings.service.ts),
 * written as one file: a generic CSV that Abacus' import can map, Banana's import file, or the import file for Bexio
 * (Bexio reads no booking file itself: importly.ch takes this one into it).
 * Amounts are gross; the accounting software takes the VAT out by its code (the CSV also carries the VAT amount).
 * Pure, used by the API and the web. Keep it erasable TypeScript.
 */

export interface BookingLine {
  /** YYYY-MM-DD. */
  date: string;
  /** The document number (an invoice's number, an expense report's). */
  doc: string;
  description: string;
  debit: string;
  credit: string;
  /** Gross (with VAT). */
  amount: number;
  currency: string;
  /** The accounting's VAT code; empty without VAT. */
  vatCode: string;
  /** The VAT in `amount` (0 without a code). */
  vatAmount: number;
  /** Cost centre; empty when none. */
  costCenter: string;
}

/** A line with the source it came from (a source's key, e.g. `billing`). */
export interface SourcedBookingLine extends BookingLine {
  source: string;
}

/** Lines by date, then source, then document (numbers as numbers). */
export function sortBookings<L extends SourcedBookingLine>(lines: readonly L[]): L[] {
  const collator = new Intl.Collator('en', { numeric: true });
  return [...lines].sort((a, b) => a.date.localeCompare(b.date) || a.source.localeCompare(b.source) || collator.compare(a.doc, b.doc));
}

/** The lines' sums per currency (amounts and VAT), for the preview. */
export function bookingTotals(lines: readonly BookingLine[]): { currency: string; amount: number; vatAmount: number; count: number }[] {
  const by = new Map<string, { currency: string; amount: number; vatAmount: number; count: number }>();
  for (const l of lines) {
    const t = by.get(l.currency) ?? { currency: l.currency, amount: 0, vatAmount: 0, count: 0 };
    t.amount = cents(t.amount + l.amount);
    t.vatAmount = cents(t.vatAmount + l.vatAmount);
    t.count++;
    by.set(l.currency, t);
  }
  return [...by.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export const BOOKINGS_CSV_HEADER = ['Date', 'Doc', 'Description', 'DebitAccount', 'CreditAccount', 'Amount', 'Currency', 'VatCode', 'VatAmount', 'CostCenter', 'Source'];

function csvCell(v: string): string {
  return /[;"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** Generic CSV: semicolon-separated, amounts with a dot, dates YYYY-MM-DD, CRLF. */
export function bookingsCsv(lines: readonly SourcedBookingLine[]): string {
  const rows = [BOOKINGS_CSV_HEADER, ...lines.map((l) => [l.date, l.doc, l.description, l.debit, l.credit, l.amount.toFixed(2), l.currency, l.vatCode, l.vatAmount.toFixed(2), l.costCenter, l.source])];
  return rows.map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}

/**
 * Banana Accounting's import ("Import to accounting" -> Transactions, text file with column headers): tab-separated,
 * its column names, amounts in the accounting's base currency. A line in another currency can't be imported this
 * way: the file is refused, naming the currencies; the CSV carries them.
 */
export function bookingsBanana(lines: readonly BookingLine[], baseCurrency: string): BookingFile {
  const others = otherCurrencies(lines, baseCurrency);
  if (others.length) return { ok: false, error: 'other-currency', currencies: others };
  const clean = (s: string) => s.replace(/[\t\r\n]+/g, ' ');
  const rows = [['Date', 'Doc', 'Description', 'AccountDebit', 'AccountCredit', 'Amount', 'VatCode', 'Cc1']];
  for (const l of lines) rows.push([l.date, l.doc, l.description, l.debit, l.credit, l.amount.toFixed(2), l.vatCode, l.costCenter].map(clean));
  return { ok: true, text: rows.map((r) => r.join('\t')).join('\r\n') + '\r\n' };
}

export type BookingFile = { ok: true; text: string } | { ok: false; error: 'other-currency'; currencies: string[] };

/** The currencies other than the base one, sorted: a file that takes the base currency only is refused naming them. */
function otherCurrencies(lines: readonly BookingLine[], baseCurrency: string): string[] {
  return [...new Set(lines.filter((l) => l.currency !== baseCurrency).map((l) => l.currency))].sort();
}

export const BOOKINGS_BEXIO_HEADER = ['Document number', 'Date', 'Description', 'Amount', 'Currency', 'Exchange Rate', 'Debit', 'Credit', 'VAT Code', 'VAT Account'];

/**
 * The account a line's VAT is on: the income or expense side (classes 3 to 9 of the Swiss KMU chart), the debit when
 * both or neither are; empty without a VAT code.
 */
export function vatAccountOf(l: BookingLine): string {
  if (!l.vatCode) return '';
  const pl = (a: string) => /^[3-9]/.test(a);
  return pl(l.credit) && !pl(l.debit) ? l.credit : l.debit;
}

/**
 * The import file for Bexio, which reads none itself: importly.ch's template "Bookings with VAT" (comma-separated,
 * its English column names, dates DD.MM.YYYY, amounts with a dot), gross amounts as Bexio books them, the VAT code
 * as the organization set it for Bexio's tax codes. The base currency only, as Banana's (no exchange rate is known).
 */
export function bookingsBexio(lines: readonly BookingLine[], baseCurrency: string): BookingFile {
  const others = otherCurrencies(lines, baseCurrency);
  if (others.length) return { ok: false, error: 'other-currency', currencies: others };
  const cell = (v: string) => (/[,"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const day = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
  const rows = [BOOKINGS_BEXIO_HEADER, ...lines.map((l) => [l.doc, day(l.date), l.description, l.amount.toFixed(2), l.currency, '', l.debit, l.credit, l.vatCode, vatAccountOf(l)])];
  return { ok: true, text: rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n' };
}

/** A period the export takes: both dates YYYY-MM-DD, from not after to, at most 366 days. */
export function bookingPeriodError(from: unknown, to: unknown): string | null {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (typeof from !== 'string' || typeof to !== 'string' || !day.test(from) || !day.test(to)) return 'invalid-period';
  const a = Date.parse(`${from}T00:00:00Z`), b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a > b) return 'invalid-period';
  if ((b - a) / 86_400_000 > 366) return 'period-too-long';
  return null;
}
