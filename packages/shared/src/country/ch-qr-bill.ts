// The Swiss QR bill (Swiss Payment Standards, "Implementation Guidelines for the QR-bill", version 2.x): IBAN and
// QR-IBAN checks, the references (QRR: QR reference with a QR-IBAN; SCOR: ISO 11649 creditor reference with a plain
// IBAN), the QR code's text (Swiss Payment Code 0200) and what keeps data from being a valid bill. Part of the CH
// country pack (docs/dev/COUNTRIES.md); a module that bills uses it (`@apensum/shared/qrBill`), and the API draws the
// payment part (`drawQrBill`, apps/api/src/qr-bill-pdf.ts). Pure and erasable TypeScript, so web, API and tests share it.

/** The currencies a QR bill may carry. */
export const QR_BILL_CURRENCIES = ['CHF', 'EUR'] as const;
export type QrBillCurrency = (typeof QR_BILL_CURRENCIES)[number];

// ---------------------------------------------------------------- IBAN and references

export function cleanIban(iban: string): string {
  return iban.replace(/\s+/g, '').toUpperCase();
}

/** Remainder of a long number (as text) modulo 97. */
function mod97(digits: string): number {
  let r = 0;
  for (const ch of digits) r = (r * 10 + Number(ch)) % 97;
  return r;
}

/** Letters to numbers as ISO 13616 / 11649 do (A = 10 ... Z = 35). */
function lettersToDigits(s: string): string {
  return [...s].map((c) => (/[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c)).join('');
}

export function isValidIban(raw: string): boolean {
  const iban = cleanIban(raw);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  if ((iban.startsWith('CH') || iban.startsWith('LI')) && iban.length !== 21) return false;
  return mod97(lettersToDigits(iban.slice(4) + iban.slice(0, 4))) === 1;
}

/** A QR-IBAN: a Swiss or Liechtenstein IBAN whose bank number (IID) lies in 30000-31999. It needs a QR reference. */
export function isQrIban(raw: string): boolean {
  const iban = cleanIban(raw);
  if (!isValidIban(iban) || !/^(CH|LI)/.test(iban)) return false;
  const iid = Number(iban.slice(4, 9));
  return iid >= 30000 && iid <= 31999;
}

const MOD10_TABLE = [0, 9, 4, 6, 8, 2, 7, 1, 3, 5];

/** The check digit of a QR reference (modulo 10, recursive). */
export function mod10Recursive(digits: string): number {
  let carry = 0;
  for (const ch of digits) carry = MOD10_TABLE[(carry + Number(ch)) % 10];
  return (10 - carry) % 10;
}

/** A QR reference (27 digits): the digits of `base` padded to 26, plus the check digit. */
export function qrReference(base: string): string {
  const digits = base.replace(/\D/g, '').slice(-26).padStart(26, '0');
  return digits + String(mod10Recursive(digits));
}

export function isValidQrReference(ref: string): boolean {
  return /^\d{27}$/.test(ref) && mod10Recursive(ref.slice(0, 26)) === Number(ref[26]);
}

/** A creditor reference (ISO 11649, "RF" + 2 check digits + up to 21 letters or digits). */
export function creditorReference(base: string): string {
  const ref = base.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 21) || '0';
  const check = 98 - mod97(lettersToDigits(`${ref}RF00`));
  return `RF${String(check).padStart(2, '0')}${ref}`;
}

export function isValidCreditorReference(ref: string): boolean {
  return /^RF\d{2}[A-Z0-9]{1,21}$/.test(ref) && mod97(lettersToDigits(ref.slice(4) + ref.slice(0, 4))) === 1;
}

/**
 * The reference a bill gets from the account it is paid to: QRR with a QR-IBAN, SCOR with a plain IBAN. `base` is
 * what identifies the bill (its number, digits for QRR; a prefix may tell one module's bills from another's).
 */
export function paymentReference(iban: string, base: number | string): { type: 'QRR' | 'SCOR'; reference: string } {
  return isQrIban(iban) ? { type: 'QRR', reference: qrReference(String(base)) } : { type: 'SCOR', reference: creditorReference(String(base)) };
}

/** A reference as it comes back from the bank, without spaces, upper case (to compare with a stored one). */
export function bankReference(ref: string): string {
  return ref.replace(/\s+/g, '').toUpperCase();
}

/** A reference in groups as printed on the payment part (QRR: 2 + 5x5 digits; SCOR: groups of 4). */
export function formatReference(ref: string): string {
  if (/^\d{27}$/.test(ref)) return `${ref.slice(0, 2)} ${ref.slice(2).replace(/(\d{5})(?=\d)/g, '$1 ')}`;
  return ref.replace(/(.{4})(?=.)/g, '$1 ');
}

export function formatIban(iban: string): string {
  return cleanIban(iban).replace(/(.{4})(?=.)/g, '$1 ');
}

/** The payment part's amount: groups of three with a space, two decimals (1 234.50). */
export function formatQrAmount(n: number): string {
  const [int, dec] = n.toFixed(2).split('.');
  return `${int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}.${dec}`;
}

// ---------------------------------------------------------------- QR bill payload

export interface QrAddress {
  name: string;
  street: string;
  houseNumber: string;
  zip: string;
  city: string;
  country: string;
}

export interface QrBillData {
  iban: string;
  creditor: QrAddress;
  /** Null = an open amount (filled in by the payer). */
  amount: number | null;
  currency: QrBillCurrency;
  debtor: QrAddress | null;
  referenceType: 'QRR' | 'SCOR' | 'NON';
  reference: string;
  message: string;
}

/** Characters the QR bill allows (Latin, its extensions and the Swiss specials); anything else becomes a dot. */
function qrText(s: string, max: number): string {
  return s.replace(/[\r\n\t]+/g, ' ').replace(/[^\x20-\x7E -ſȘ-ț€]/g, '.').trim().slice(0, max);
}

function addressLines(a: QrAddress | null): string[] {
  if (!a) return ['', '', '', '', '', '', ''];
  return ['S', qrText(a.name, 70), qrText(a.street, 70), qrText(a.houseNumber, 16), qrText(a.zip, 16), qrText(a.city, 35), a.country];
}

/** The text in the QR code (Swiss Payment Code, version 0200, UTF-8, lines separated by LF). */
export function qrPayload(d: QrBillData): string {
  const amount = d.amount == null ? '' : d.amount.toFixed(2);
  return [
    'SPC', '0200', '1',
    cleanIban(d.iban),
    ...addressLines(d.creditor),
    '', '', '', '', '', '', '', // ultimate creditor (reserved)
    amount, d.currency,
    ...addressLines(d.debtor),
    d.referenceType, d.referenceType === 'NON' ? '' : d.reference,
    qrText(d.message, 140),
    'EPD',
  ].join('\n');
}

/** What keeps data from being a valid QR bill (empty = fine): `iban`, `creditor`, `amount`, `reference`, `debtor`. */
export function qrBillProblems(d: QrBillData): string[] {
  const problems: string[] = [];
  if (!isValidIban(d.iban) || !/^(CH|LI)/.test(cleanIban(d.iban))) problems.push('iban');
  if (!d.creditor.name || !d.creditor.zip || !d.creditor.city || !/^[A-Z]{2}$/.test(d.creditor.country)) problems.push('creditor');
  if (d.amount != null && !(d.amount >= 0.01 && d.amount <= 999999999.99)) problems.push('amount');
  const qr = isQrIban(d.iban);
  if (qr && (d.referenceType !== 'QRR' || !isValidQrReference(d.reference))) problems.push('reference');
  if (!qr && d.referenceType === 'QRR') problems.push('reference');
  if (d.referenceType === 'SCOR' && !isValidCreditorReference(d.reference)) problems.push('reference');
  if (d.debtor && (!d.debtor.name || !d.debtor.zip || !d.debtor.city || !/^[A-Z]{2}$/.test(d.debtor.country))) problems.push('debtor');
  return problems;
}

/** A street line split into street and house number ("Seeweg 4a" → "Seeweg", "4a"), as the QR bill's address wants. */
export function splitStreet(line: string): { street: string; houseNumber: string } {
  const m = /^(.*\D)\s+(\d+\s?[a-zA-Z]?)$/.exec(line.trim());
  return m ? { street: m[1].trim(), houseNumber: m[2].replace(/\s/g, '') } : { street: line.trim(), houseNumber: '' };
}
