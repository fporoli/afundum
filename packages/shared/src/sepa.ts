// SEPA outside the Swiss QR bill: which IBANs are SEPA accounts, the GiroCode (EPC QR code, EPC069-12 version 2) a
// bill carries for a transfer in euro, and which payment slip a bill gets: the Swiss QR bill for a Swiss or
// Liechtenstein account (`@apensum/shared/qrBill`), the bank details with a GiroCode for another SEPA account in euro,
// else the bank details alone (docs/dev/COUNTRIES.md "Payments"). ISO 20022 and EPC rules, not one country's, so not
// in a pack. Pure and erasable TypeScript, so web, API and tests share it.

import { cleanIban, isValidCreditorReference, isValidIban } from './country/ch-qr-bill.ts';

/**
 * The countries (IBAN prefixes) in the Single Euro Payments Area, as the EPC lists them: the EU, the EEA, Switzerland,
 * the United Kingdom, Monaco, San Marino, Andorra, the Vatican and Gibraltar.
 */
export const SEPA_COUNTRIES: readonly string[] = [
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT',
  'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
  'IS', 'LI', 'NO',
  'CH', 'GB', 'MC', 'SM', 'AD', 'VA', 'GI',
];

/** A valid IBAN of an account in the SEPA area. */
export function isSepaIban(raw: string): boolean {
  const iban = cleanIban(raw);
  return isValidIban(iban) && SEPA_COUNTRIES.includes(iban.slice(0, 2));
}

/** A Swiss or Liechtenstein IBAN: its bills carry the QR bill. */
export const isSwissIban = (raw: string): boolean => /^(CH|LI)/.test(cleanIban(raw));

/** The payment slip a bill gets from the account it is paid to and its currency. */
export type PaymentSlip = 'qr-bill' | 'girocode' | 'transfer';

export function paymentSlip(iban: string, currency: string): PaymentSlip {
  if (isSwissIban(iban) && (currency === 'CHF' || currency === 'EUR')) return 'qr-bill';
  if (isSepaIban(iban) && currency === 'EUR') return 'girocode';
  return 'transfer';
}

/** What a GiroCode transfers: to whom, the amount in euro (none: the payer types it), and the reference or a text. */
export interface GiroCodeData {
  name: string;
  iban: string;
  bic?: string | null;
  amount: number | null;
  /** An ISO 11649 creditor reference (RF…), which the bank's file brings back for matching. */
  reference?: string | null;
  /** Free text when there is no reference (at most 140 characters). */
  text?: string | null;
}

/** What keeps data from being a GiroCode (empty: none): `name`, `iban`, `amount`, `reference`. */
export function giroCodeProblems(d: GiroCodeData): string[] {
  const p: string[] = [];
  if (!d.name.trim()) p.push('name');
  if (!isSepaIban(d.iban)) p.push('iban');
  if (d.amount != null && !(d.amount >= 0.01 && d.amount <= 999999999.99)) p.push('amount');
  if (d.reference && !isValidCreditorReference(d.reference)) p.push('reference');
  return p;
}

/**
 * The GiroCode's text (EPC069-12, version 002, UTF-8, SEPA credit transfer): service tag, version, character set,
 * identification, BIC (optional in the EEA), name (70), IBAN, amount `EUR12.30`, purpose, then either the structured
 * reference or the text (140); at most 331 bytes. Check `giroCodeProblems` first.
 */
export function giroCodePayload(d: GiroCodeData): string {
  const clip = (s: string, n: number) => s.replace(/\s+/g, ' ').trim().slice(0, n);
  const amount = d.amount != null ? `EUR${d.amount.toFixed(2)}` : '';
  const reference = d.reference ? d.reference.replace(/\s+/g, '') : '';
  const lines = ['BCD', '002', '1', 'SCT', (d.bic ?? '').replace(/\s+/g, '').toUpperCase(), clip(d.name, 70), cleanIban(d.iban), amount, '', reference, reference ? '' : clip(d.text ?? '', 140)];
  while (lines[lines.length - 1] === '') lines.pop();
  return lines.join('\n');
}
