/**
 * The booking export (docs/dev/FEATURES.md "Booking export"): what the modules hand over to the organization's
 * accounting for a period, one booking line each (a plugin's `bookings` sources, apps/api/src/bookings.service.ts),
 * written as one file: a generic CSV that Abacus' import can map, or Banana's import file.
 * Amounts are gross; the accounting software takes the VAT out by its code (the CSV also carries the VAT amount).
 * The organization's own books (the ledger provider) read a line's VAT from `vat` instead, the code being the
 * external software's.
 * Pure, used by the API and the web. Keep it erasable TypeScript.
 */
import type { VatKind } from './country/types.ts';

/**
 * The VAT in a line as the module knows it: output tax (what the organization charged: an invoice) or input tax (what
 * it paid: a receipt), its kind (`exempt` for a sale without VAT by an organization that charges VAT; null for a rate
 * the country does not have that day), the rate in percent where the line has one, and the amount in the gross.
 * `abroad`: a sale without VAT to a customer abroad, not taxed at home (`eu`: a business in another member state that
 * owes the VAT itself, its VAT number in `customerVat`; `other`: any other abroad, for a seller outside the EU every one).
 */
export interface BookingVat {
  side: 'output' | 'input';
  kind: VatKind | 'exempt' | null;
  rate?: number;
  amount: number;
  abroad?: 'eu' | 'other';
  customerVat?: string;
}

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
  /** The VAT in the line, whatever the code; absent when the module knows of none (no VAT number, a payment). */
  vat?: BookingVat;
  /**
   * The module's row the line is about (an invoice, a payment, a payment run: `billing.invoice` on `billing.invoices`),
   * so the organization's books book it once and again when it changes; the lines of one row make one entry.
   */
  cause?: { kind: string; table: string; id: string };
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
export function bookingsBanana(lines: readonly BookingLine[], baseCurrency: string): { ok: true; text: string } | { ok: false; error: 'other-currency'; currencies: string[] } {
  const others = [...new Set(lines.filter((l) => l.currency !== baseCurrency).map((l) => l.currency))].sort();
  if (others.length) return { ok: false, error: 'other-currency', currencies: others };
  const clean = (s: string) => s.replace(/[\t\r\n]+/g, ' ');
  const rows = [['Date', 'Doc', 'Description', 'AccountDebit', 'AccountCredit', 'Amount', 'VatCode', 'Cc1']];
  for (const l of lines) rows.push([l.date, l.doc, l.description, l.debit, l.credit, l.amount.toFixed(2), l.vatCode, l.costCenter].map(clean));
  return { ok: true, text: rows.map((r) => r.join('\t')).join('\r\n') + '\r\n' };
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
