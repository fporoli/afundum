// SEPA direct debits (SEPA Core Direct Debit, the EPC's rulebook): the creditor identifier a creditor collects with
// (the Gläubiger-Identifikationsnummer in Germany), the mandate's reference, and the pain.008 file the creditor's bank
// takes in (ISO 20022 pain.008.001.08, as the German banks' DFÜ-Abkommen Anlage 3 version 3.8 specifies it; the older
// pain.008.001.02 was accepted only until November 2026). Pure and erasable TypeScript, so web, API and tests share it
// (docs/dev/COUNTRIES.md "Payments").

import { cleanIban } from './country/ch-qr-bill.ts';
import { isSepaIban } from './sepa.ts';

/** The letters and digits of an id, upper case, without spaces. */
const compact = (raw: string) => String(raw ?? '').replace(/\s+/g, '').toUpperCase();

/** ISO 7064 MOD 97-10 of letters and digits (A = 10 … Z = 35), as the IBAN and the creditor identifier compute it. */
function mod97(text: string): number {
  let rest = 0;
  for (const ch of text) {
    const n = ch >= 'A' && ch <= 'Z' ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of n) rest = (rest * 10 + Number(d)) % 97;
  }
  return rest;
}

/**
 * A valid SEPA creditor identifier: the country, two check digits, a business code of three characters the check
 * leaves out (ZZZ when the creditor has none), and the national id (in Germany eleven digits: DE98ZZZ09999999999).
 */
export function isValidCreditorId(raw: string): boolean {
  const id = compact(raw);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{3}[A-Z0-9]{1,28}$/.test(id) || id.length > 35) return false;
  if (id.startsWith('DE') && !/^DE\d{2}[A-Z0-9]{3}\d{11}$/.test(id)) return false;
  return mod97(`${id.slice(7)}${id.slice(0, 2)}${id.slice(2, 4)}`) === 1;
}

export const cleanCreditorId = (raw: string): string => compact(raw);

/** A mandate's reference: up to 35 of the characters SEPA allows (letters, digits, + ? / - : ( ) . , ' and space). */
export function isValidMandateReference(raw: string): boolean {
  return typeof raw === 'string' && /^[A-Za-z0-9+?/\-:().,' ]{1,35}$/.test(raw) && raw.trim() === raw;
}

/** An IBAN shown without most of its digits: "DE89 •••• 3000". */
export function ibanHint(raw: string): string {
  const iban = cleanIban(raw);
  return iban.length > 8 ? `${iban.slice(0, 4)} •••• ${iban.slice(-4)}` : iban;
}

/** A mandate's first collection (FRST) or a later one (RCUR); a one-off mandate collects once (OOFF). */
export type DebitSequence = 'FRST' | 'RCUR' | 'OOFF';

export interface DebitCreditor {
  name: string;
  iban: string;
  /** The creditor's bank's BIC; without one, NOTPROVIDED (allowed in the SEPA area by IBAN only). */
  bic?: string | null;
  creditorId: string;
}

export interface Debit {
  /** The creditor's id of the collection, given back in the bank's notification and with a return (max 35). */
  endToEndId: string;
  amount: number;
  mandateReference: string;
  /** The day the debtor signed (or gave online) the mandate. */
  signedOn: string;
  sequence: DebitSequence;
  debtorName: string;
  debtorIban: string;
  debtorBic?: string | null;
  /** What the debtor reads on their statement (max 140). */
  text: string;
}

export interface DebitFile {
  messageId: string;
  /** When the file is made, ISO with time zone ("2026-12-23T10:00:00+01:00"). */
  createdAt: string;
  creditor: DebitCreditor;
  /** The day the money is to be collected (a TARGET2 business day). */
  collectionDate: string;
  debits: readonly Debit[];
}

/** SEPA's character set: what a bank must take; other letters become their closest one (ä → ae), the rest a space. */
export function sepaText(raw: string, max: number): string {
  const map: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue', ß: 'ss', '&': '+' };
  const text = String(raw ?? '').replace(/[äöüÄÖÜß&]/g, (c) => map[c])
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9/\-?:().,'+ ]/g, ' ').replace(/\s+/g, ' ').trim();
  return text.slice(0, max).trim();
}

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const amount = (n: number) => (Math.round(n * 100) / 100).toFixed(2);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const BIC = /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/;

/** What keeps a file from being made: `creditor-name`, `creditor-iban`, `creditor-id`, `collection-date`, `no-debits`, `debit-<n>` (from 1). */
export function debitFileProblems(f: DebitFile): string[] {
  const out: string[] = [];
  if (!sepaText(f.creditor.name, 70)) out.push('creditor-name');
  if (!isSepaIban(f.creditor.iban)) out.push('creditor-iban');
  if (!isValidCreditorId(f.creditor.creditorId)) out.push('creditor-id');
  if (f.creditor.bic && !BIC.test(compact(f.creditor.bic))) out.push('creditor-bic');
  if (!DAY.test(f.collectionDate)) out.push('collection-date');
  if (!f.debits.length) out.push('no-debits');
  f.debits.forEach((d, i) => {
    const ok = /^[A-Za-z0-9+?/\-:().,' ]{1,35}$/.test(d.endToEndId) && d.amount >= 0.01 && d.amount <= 999_999_999.99
      && isValidMandateReference(d.mandateReference) && DAY.test(d.signedOn) && d.signedOn <= f.collectionDate
      && !!sepaText(d.debtorName, 70) && isSepaIban(d.debtorIban) && (!d.debtorBic || BIC.test(compact(d.debtorBic)));
    if (!ok) out.push(`debit-${i + 1}`);
  });
  return out;
}

const agent = (bic: string | null | undefined) => (bic
  ? `<FinInstnId><BICFI>${xml(compact(bic))}</BICFI></FinInstnId>`
  : '<FinInstnId><Othr><Id>NOTPROVIDED</Id></Othr></FinInstnId>');

/**
 * The pain.008.001.08 file of a collection (CORE scheme): one payment information block per sequence (FRST, RCUR,
 * OOFF), each debit booked on its own (`BtchBookg` false), so the bank's notification (camt.054) names each with its
 * end-to-end id and a return finds its bill. Texts are reduced to SEPA's characters. Throws on what
 * `debitFileProblems` names: the caller checks first.
 */
export function pain008Xml(f: DebitFile): string {
  const problems = debitFileProblems(f);
  if (problems.length) throw new Error(`pain.008: ${problems.join(', ')}`);
  const total = (list: readonly Debit[]) => amount(list.reduce((s, d) => s + Math.round(d.amount * 100), 0) / 100);
  const creditorName = xml(sepaText(f.creditor.name, 70));
  const groups = (['FRST', 'RCUR', 'OOFF'] as const).map((seq) => ({ seq, list: f.debits.filter((d) => d.sequence === seq) })).filter((g) => g.list.length);
  const blocks = groups.map(({ seq, list }, i) => [
    '<PmtInf>',
    `<PmtInfId>${xml(`${f.messageId}-${i + 1}`.slice(0, 35))}</PmtInfId>`,
    '<PmtMtd>DD</PmtMtd><BtchBookg>false</BtchBookg>',
    `<NbOfTxs>${list.length}</NbOfTxs><CtrlSum>${total(list)}</CtrlSum>`,
    `<PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl><LclInstrm><Cd>CORE</Cd></LclInstrm><SeqTp>${seq}</SeqTp></PmtTpInf>`,
    `<ReqdColltnDt>${f.collectionDate}</ReqdColltnDt>`,
    `<Cdtr><Nm>${creditorName}</Nm></Cdtr>`,
    `<CdtrAcct><Id><IBAN>${cleanIban(f.creditor.iban)}</IBAN></Id></CdtrAcct>`,
    `<CdtrAgt>${agent(f.creditor.bic)}</CdtrAgt>`,
    '<ChrgBr>SLEV</ChrgBr>',
    `<CdtrSchmeId><Id><PrvtId><Othr><Id>${xml(compact(f.creditor.creditorId))}</Id><SchmeNm><Prtry>SEPA</Prtry></SchmeNm></Othr></PrvtId></Id></CdtrSchmeId>`,
    ...list.map((d) => [
      '<DrctDbtTxInf>',
      `<PmtId><EndToEndId>${xml(d.endToEndId)}</EndToEndId></PmtId>`,
      `<InstdAmt Ccy="EUR">${amount(d.amount)}</InstdAmt>`,
      `<DrctDbtTx><MndtRltdInf><MndtId>${xml(d.mandateReference)}</MndtId><DtOfSgntr>${d.signedOn}</DtOfSgntr></MndtRltdInf></DrctDbtTx>`,
      `<DbtrAgt>${agent(d.debtorBic)}</DbtrAgt>`,
      `<Dbtr><Nm>${xml(sepaText(d.debtorName, 70))}</Nm></Dbtr>`,
      `<DbtrAcct><Id><IBAN>${cleanIban(d.debtorIban)}</IBAN></Id></DbtrAcct>`,
      sepaText(d.text, 140) ? `<RmtInf><Ustrd>${xml(sepaText(d.text, 140))}</Ustrd></RmtInf>` : '',
      '</DrctDbtTxInf>',
    ].join('')),
    '</PmtInf>',
  ].join('\n'));
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.008.001.08" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">',
    '<CstmrDrctDbtInitn>',
    `<GrpHdr><MsgId>${xml(f.messageId.slice(0, 35))}</MsgId><CreDtTm>${f.createdAt}</CreDtTm><NbOfTxs>${f.debits.length}</NbOfTxs>`
      + `<CtrlSum>${total(f.debits)}</CtrlSum><InitgPty><Nm>${creditorName}</Nm></InitgPty></GrpHdr>`,
    ...blocks,
    '</CstmrDrctDbtInitn>',
    '</Document>',
    '',
  ].join('\n');
}

/**
 * The first day a collection may be asked for: SEPA Core takes a file up to the business day before the collection
 * (D-1); a day later still leaves the bank its cut-off. TARGET2 holidays (1 January, Good Friday, Easter Monday,
 * 1 May, 25 and 26 December) and weekends are no business days.
 */
export function earliestCollection(today: string, wanted: string): string {
  let day = addDay(today, 1);
  while (!isTargetDay(day)) day = addDay(day, 1);
  day = addDay(day, 1);
  while (!isTargetDay(day)) day = addDay(day, 1);
  let out = wanted > day ? wanted : day;
  while (!isTargetDay(out)) out = addDay(out, 1);
  return out;
}

function addDay(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function easter(year: number): string {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** A TARGET2 business day: a weekday that is none of its holidays. */
export function isTargetDay(day: string): boolean {
  const wd = new Date(`${day}T00:00:00Z`).getUTCDay();
  if (wd === 0 || wd === 6) return false;
  const md = day.slice(5);
  if (['01-01', '05-01', '12-25', '12-26'].includes(md)) return false;
  const e = easter(Number(day.slice(0, 4)));
  return day !== addDay(e, -2) && day !== addDay(e, 1);
}

/** A return's reason (camt RtrInf/Rsn/Cd) after which the mandate cannot collect again: the account is gone, blocked or the mandate is not valid. */
export const MANDATE_ENDING_RETURNS: readonly string[] = ['AC01', 'AC04', 'AC06', 'AG01', 'MD01', 'MD07'];
