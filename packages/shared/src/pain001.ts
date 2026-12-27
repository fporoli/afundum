/**
 * A payment file: an ISO 20022 credit transfer (pain.001.001.09), uploaded to the organization's e-banking, in the
 * format of the debtor account's bank: from a Swiss or Liechtenstein account as the Swiss Payment Standards describe it,
 * from any other as the German banks' subset does (DK, Anlage 3 des DFÜ-Abkommens, GBIC_5: a structured reference
 * without additional text; `pain001.test.mjs` validates against its schema); one payment block per currency (CHF and EUR only). The expenses module pays its
 * reports with it (one payment per report and currency, the report's number as the end-to-end reference), the
 * accounting module its supplier invoices (a QR bill's QRR or a creditor reference as structured reference).
 * Pure, used by the API (it holds the people's bank details); `@apensum/shared/pain001`. Keep it erasable TypeScript.
 */

export interface PainAddress {
  street: string;
  postalCode: string;
  town: string;
  /** ISO 3166 alpha-2. */
  country: string;
}

export interface PainPayment {
  /** The reference shown to both sides and in the bank's reports (the report's number). */
  endToEndId: string;
  name: string;
  iban: string;
  amount: number;
  currency: string;
  /** Without town and country there is no address in the file (structured addresses only). */
  address: PainAddress | null;
  /** The text the person sees on their statement. */
  remittance: string;
  /** A structured reference the creditor asked for: a QR reference (27 digits, to a QR-IBAN) or a creditor reference (RF). */
  reference?: string | null;
}

export interface PainInput {
  messageId: string;
  /** ISO timestamp of the file. */
  createdAt: string;
  /** The day the bank pays, YYYY-MM-DD. */
  executionDate: string;
  debtor: { name: string; iban: string; bic: string };
  payments: readonly PainPayment[];
}

export const PAYABLE_CURRENCIES = ['CHF', 'EUR'] as const;

/** An IBAN without spaces, upper case, with a valid check sum; null otherwise. */
export function cleanIban(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(v)) return null;
  const digits = (v.slice(4) + v.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rest = 0;
  for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  return rest === 1 ? v : null;
}

/** A person's first valid IBAN of their basic data (`bankAccounts`, shared by their organizations). */
export function ibanOf(basicdata: unknown): string | null {
  const accounts = (basicdata as { bankAccounts?: unknown } | null)?.bankAccounts;
  if (!Array.isArray(accounts)) return null;
  for (const a of accounts) {
    const iban = cleanIban((a as { iban?: unknown } | null)?.iban);
    if (iban) return iban;
  }
  return null;
}

/** A person's address from their basic data (the organization's section over the shared one), for the payment file. */
export function addressOf(personalien: Record<string, unknown>): PainAddress | null {
  const b = personalien;
  const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const country = s(b.country).toUpperCase();
  if (!s(b.city) || !/^[A-Z]{2}$/.test(country)) return null;
  return { street: s(b.street), postalCode: s(b.postalCode), town: s(b.city), country };
}

/** A BIC (8 or 11 characters), upper case; null otherwise. */
export function cleanBic(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.replace(/\s/g, '').toUpperCase();
  return /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(v) ? v : null;
}

/**
 * The characters the Swiss Payment Standards accept (Latin with the usual accents); others become a dot, and the text
 * is cut to `max` characters.
 */
export function painText(value: string, max: number): string {
  const allowed = /[A-Za-z0-9 .,:'+\-/()?ÄÖÜäöüàáâçèéêëìíîïñòóôùúûÿÀÁÂÇÈÉÊËÌÍÎÏÑÒÓÔÙÚÛ&*%;!=@_]/;
  const clean = [...value.replace(/\s+/g, ' ').trim()].map((c) => (allowed.test(c) ? c : '.')).join('');
  return clean.slice(0, max);
}

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

/** The debtor's bank: its BIC, else (Swiss and Liechtenstein IBANs) the institution id in the IBAN. */
function debtorAgent(iban: string, bic: string): string | null {
  if (bic) return `<FinInstnId><BICFI>${bic}</BICFI></FinInstnId>`;
  if (/^(CH|LI)/.test(iban)) return `<FinInstnId><ClrSysMmbId><ClrSysId><Cd>CHBCC</Cd></ClrSysId><MmbId>${iban.slice(4, 9)}</MmbId></ClrSysMmbId></FinInstnId>`;
  return null;
}

function address(a: PainAddress | null): string {
  if (!a || !a.town.trim() || !/^[A-Z]{2}$/.test(a.country)) return '';
  const part = (tag: string, v: string, max: number) => (v.trim() ? `<${tag}>${xml(painText(v, max))}</${tag}>` : '');
  return `<PstlAdr>${part('StrtNm', a.street, 70)}${part('PstCd', a.postalCode, 16)}${part('TwnNm', a.town, 35)}<Ctry>${a.country}</Ctry></PstlAdr>`;
}

/**
 * The remittance: a structured reference (QRR or SCOR), with the text as additional information only from a Swiss
 * account (the German banks' schema has no room for it), else the text alone.
 */
function remittanceOf(p: PainPayment, swiss: boolean): string {
  const ref = (p.reference ?? '').replace(/\s/g, '').toUpperCase();
  if (!ref) return `<RmtInf><Ustrd>${xml(painText(p.remittance, 140))}</Ustrd></RmtInf>`;
  const type = /^\d{27}$/.test(ref) ? '<Prtry>QRR</Prtry>' : '<Cd>SCOR</Cd>';
  const extra = swiss && p.remittance.trim() ? `<AddtlRmtInf>${xml(painText(p.remittance, 140))}</AddtlRmtInf>` : '';
  return `<RmtInf><Strd><CdtrRefInf><Tp><CdOrPrtry>${type}</CdOrPrtry></Tp><Ref>${xml(ref)}</Ref></CdtrRefInf>${extra}</Strd></RmtInf>`;
}

export type PainResult =
  | { ok: true; xml: string; count: number; totals: { currency: string; amount: number }[] }
  | { ok: false; error: 'invalid-debtor-iban' | 'debtor-bic-missing' | 'nothing-to-pay' | 'invalid-execution-date' }
  | { ok: false; error: 'currency-not-payable'; currencies: string[] };

/** The pain.001 file of the payments (amounts of 0 or less are left out). */
export function pain001(input: PainInput): PainResult {
  const iban = cleanIban(input.debtor.iban);
  if (!iban) return { ok: false, error: 'invalid-debtor-iban' };
  const agent = debtorAgent(iban, cleanBic(input.debtor.bic) ?? '');
  if (!agent) return { ok: false, error: 'debtor-bic-missing' };
  const swiss = /^(CH|LI)/.test(iban);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.executionDate) || Number.isNaN(Date.parse(`${input.executionDate}T00:00:00Z`))) return { ok: false, error: 'invalid-execution-date' };
  const payments = input.payments.filter((p) => Math.round(p.amount * 100) > 0);
  if (payments.length === 0) return { ok: false, error: 'nothing-to-pay' };
  const other = [...new Set(payments.map((p) => p.currency).filter((c) => !(PAYABLE_CURRENCIES as readonly string[]).includes(c)))].sort();
  if (other.length) return { ok: false, error: 'currency-not-payable', currencies: other };

  const sum = (list: readonly PainPayment[]) => list.reduce((n, p) => n + Math.round(p.amount * 100), 0) / 100;
  const msgId = painText(input.messageId, 35);
  const blocks = PAYABLE_CURRENCIES.map((currency) => ({ currency, list: payments.filter((p) => p.currency === currency) })).filter((b) => b.list.length > 0);
  const tx = (p: PainPayment) =>
    `<CdtTrfTxInf><PmtId><EndToEndId>${xml(painText(p.endToEndId, 35))}</EndToEndId></PmtId>`
    + `<Amt><InstdAmt Ccy="${p.currency}">${money(p.amount)}</InstdAmt></Amt>`
    + `<Cdtr><Nm>${xml(painText(p.name, 70))}</Nm>${address(p.address)}</Cdtr>`
    + `<CdtrAcct><Id><IBAN>${p.iban}</IBAN></Id></CdtrAcct>`
    + remittanceOf(p, swiss) + '</CdtTrfTxInf>';
  const block = (b: { currency: string; list: PainPayment[] }, i: number) =>
    `<PmtInf><PmtInfId>${xml(painText(`${msgId}-${i + 1}`, 35))}</PmtInfId><PmtMtd>TRF</PmtMtd><BtchBookg>true</BtchBookg>`
    + `<NbOfTxs>${b.list.length}</NbOfTxs><CtrlSum>${money(sum(b.list))}</CtrlSum>`
    + `<ReqdExctnDt><Dt>${input.executionDate}</Dt></ReqdExctnDt>`
    + `<Dbtr><Nm>${xml(painText(input.debtor.name, 70))}</Nm></Dbtr>`
    + `<DbtrAcct><Id><IBAN>${iban}</IBAN></Id></DbtrAcct><DbtrAgt>${agent}</DbtrAgt>`
    + b.list.map(tx).join('') + '</PmtInf>';
  const text = '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.09" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"'
    + (swiss ? ' xsi:schemaLocation="urn:iso:std:iso:20022:tech:xsd:pain.001.001.09 pain.001.001.09.ch.03.xsd">' : '>')
    + `<CstmrCdtTrfInitn><GrpHdr><MsgId>${xml(msgId)}</MsgId><CreDtTm>${input.createdAt.slice(0, 19)}</CreDtTm>`
    + `<NbOfTxs>${payments.length}</NbOfTxs><CtrlSum>${money(sum(payments))}</CtrlSum>`
    + `<InitgPty><Nm>${xml(painText(input.debtor.name, 70))}</Nm></InitgPty></GrpHdr>`
    + blocks.map(block).join('') + '</CstmrCdtTrfInitn></Document>\n';
  return { ok: true, xml: text, count: payments.length, totals: blocks.map((b) => ({ currency: b.currency, amount: sum(b.list) })) };
}
