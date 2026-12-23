// ISO 20022 bank messages: the booked credits of a camt.054 (Debit/Credit Notification) or camt.053 (Bank Statement),
// as Swiss banks send them (Swiss Payment Standards; v04 and v08). Pure, dependency-free and erasable TypeScript, so the
// API, the web and the tests share it (`@apensum/shared/camt`). Each credit carries an id that stays the same when the
// same file or an overlapping one is read again (the bank's AcctSvcrRef, else a fingerprint), so an import is
// idempotent; its reference (QRR or RF, structured or found in the free text) matches it to a bill
// (`@apensum/shared/qrBill`). The modules that take payments (Billing, Verein) match the credits to their own bills.
import { isValidCreditorReference } from './country/ch-qr-bill.ts';

export type CamtFormat = 'camt054' | 'camt053';

export interface CamtCreditEntry {
  format: CamtFormat;
  externalId: string;
  accountIban: string | null;
  bookingDate: string;
  amount: number;
  currency: string;
  reference: string | null;
  unstructured: string | null;
  debtorName: string | null;
}

function decodeXml(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .trim();
}

/** All blocks matching `<prefix:tag ...>...</prefix:tag>` or `<tag ...>...</tag>` (non-nested within same tag). */
function allBlocks(xml: string, tag: string): { attrs: string; body: string }[] {
  const re = new RegExp(`<(?:[\\w-]+:)?${tag}(\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[\\w-]+:)?${tag}>`, 'g');
  const out: { attrs: string; body: string }[] = [];
  for (const m of xml.matchAll(re)) out.push({ attrs: m[1] ?? '', body: m[2] });
  return out;
}

function firstBlock(xml: string, tag: string): { attrs: string; body: string } | null {
  return allBlocks(xml, tag)[0] ?? null;
}

function tagText(xml: string, tag: string): string | null {
  const b = firstBlock(xml, tag);
  if (!b) return null;
  const cleaned = decodeXml(b.body.replace(/<[^>]+>/g, ''));
  return cleaned || null;
}

function parseAmt(xml: string): { amount: number; currency: string } | null {
  const b = firstBlock(xml, 'Amt');
  if (!b) return null;
  const ccy = /\bCcy\s*=\s*["']([A-Z]{3})["']/.exec(b.attrs)?.[1] ?? null;
  const n = Number(decodeXml(b.body).replace(/\s+/g, ''));
  if (!ccy || !Number.isFinite(n) || n <= 0) return null;
  return { amount: Math.round(n * 100) / 100, currency: ccy };
}

export function normalizePaymentRef(raw: string | null | undefined): string {
  return (raw ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

/**
 * Finds a Swiss QRR (27 digits) or ISO 11649 RF reference inside unstructured remittance text, also as people type it
 * from a bill, in groups with spaces ("RF18 5390 0754 7034"): after "RF", the longest run of letters and digits (spaces
 * between them dropped) whose check digits are right.
 */
function refFromUnstructured(text: string | null): string | null {
  if (!text) return null;
  const compact = text.replace(/\s+/g, '');
  const qrr = /(?<!\d)\d{27}(?!\d)/.exec(compact);
  if (qrr) return qrr[0];
  for (const m of text.matchAll(/\bRF\d{2}/gi)) {
    const rest = text.slice(m.index + m[0].length);
    const chars = (/^(?:\s?[A-Za-z0-9]){1,21}/.exec(rest)?.[0] ?? '').replace(/\s/g, '').toUpperCase();
    for (let n = chars.length; n >= 1; n--) {
      const candidate = `${m[0].toUpperCase()}${chars.slice(0, n)}`;
      if (isValidCreditorReference(candidate)) return candidate;
    }
  }
  return null;
}

/** The ISO reason code of a return (RtrInf/Rsn/Cd), or null. */
function returnReason(xml: string): string | null {
  const rtr = firstBlock(xml, 'RtrInf');
  if (!rtr) return null;
  const rsn = firstBlock(rtr.body, 'Rsn');
  return (rsn ? tagText(rsn.body, 'Cd') ?? tagText(rsn.body, 'Prtry') : null)?.slice(0, 4) ?? 'NARR';
}

/** Deterministic lightweight 64-bit hex fingerprint (FNV-1a double pass) for fallback external IDs. */
function fingerprint(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x01000193) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

/**
 * A booked movement of a camt.053 or camt.054, credit or debit: what a bank import books (the accounting module). Its
 * counterparty is the debtor of a credit and the creditor of a debit; a credit's id is the one `parseCamtXml` gives it.
 */
export interface CamtMovement extends CamtCreditEntry {
  direction: 'credit' | 'debit';
  counterpartyName: string | null;
  counterpartyIban: string | null;
  /** The end-to-end id the payer gave (a pain.001's payment: the reference the payment file set). */
  endToEndId: string | null;
  /** The bank's own text (AddtlTxInf / AddtlNtryInf: "Kontoführungsgebühr", "Dauerauftrag Miete"). */
  info: string | null;
  /** A returned direct debit or transfer: the reason's ISO code (RtrInf/Rsn/Cd: AC04 account closed, MD06 refund, …). */
  returnReason: string | null;
}

/** Parses a Swiss ISO 20022 camt.054 or camt.053 XML string into booked credit entries. */
export function parseCamtXml(xml: string): { ok: true; format: CamtFormat; entries: CamtCreditEntry[] } | { ok: false; error: string } {
  const r = parseCamtMovements(xml);
  if (!r.ok) return r;
  return {
    ok: true, format: r.format,
    entries: r.movements.filter((m) => m.direction === 'credit').map((m) => ({
      format: m.format, externalId: m.externalId, accountIban: m.accountIban, bookingDate: m.bookingDate, amount: m.amount,
      currency: m.currency, reference: m.reference, unstructured: m.unstructured, debtorName: m.debtorName,
    })),
  };
}

/** Parses a Swiss ISO 20022 camt.054 or camt.053 XML string into its booked movements, credits and debits. */
export function parseCamtMovements(xml: string): { ok: true; format: CamtFormat; movements: CamtMovement[] } | { ok: false; error: string } {
  if (typeof xml !== 'string' || !xml.trim()) return { ok: false, error: 'invalid-camt-xml' };
  const is054 = /<(?:[\w-]+:)?BkToCstmrDbtCdtNtfctn[\s>]/i.test(xml);
  const is053 = /<(?:[\w-]+:)?BkToCstmrStmt[\s>]/i.test(xml);
  if (!is054 && !is053) return { ok: false, error: 'invalid-camt-xml' };
  const format: CamtFormat = is054 ? 'camt054' : 'camt053';
  const containerTag = is054 ? 'Ntfctn' : 'Stmt';
  const containers = allBlocks(xml, containerTag);
  if (!containers.length) return { ok: false, error: 'invalid-camt-xml' };

  const movements: CamtMovement[] = [];
  for (const container of containers) {
    const acct = firstBlock(container.body, 'Acct');
    const accountIban = acct ? normalizePaymentRef(tagText(acct.body, 'IBAN')) || null : null;

    for (const ntry of allBlocks(container.body, 'Ntry')) {
      // A reversal is left out, unless it is a return (some banks book a returned direct debit as the collection's reversal).
      const rvsl = tagText(ntry.body, 'RvslInd');
      if (rvsl?.toLowerCase() === 'true' && !firstBlock(ntry.body, 'RtrInf')) continue;

      const stsBlock = firstBlock(ntry.body, 'Sts');
      const stsCode = stsBlock ? (tagText(stsBlock.body, 'Cd') ?? tagText(ntry.body, 'Sts')) : null;
      if (stsCode && stsCode !== 'BOOK') continue;

      const ntryInd = tagText(ntry.body, 'CdtDbtInd');
      const bookg = firstBlock(ntry.body, 'BookgDt') ?? firstBlock(ntry.body, 'ValDt');
      const rawDate = bookg ? (tagText(bookg.body, 'Dt') ?? tagText(bookg.body, 'DtTm')) : null;
      const bookingDate = rawDate && /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : '';
      if (!bookingDate) continue;

      const ntryAmt = parseAmt(ntry.body.replace(/<(?:[\w-]+:)?NtryDtls[\s>][\s\S]*$/i, ''));
      const ntryRef = tagText(ntry.body, 'AcctSvcrRef') ?? tagText(ntry.body, 'NtryRef');
      const txList = allBlocks(ntry.body, 'TxDtls');

      if (!txList.length) {
        if ((ntryInd !== 'CRDT' && ntryInd !== 'DBIT') || !ntryAmt) continue;
        const rmt = firstBlock(ntry.body, 'RmtInf');
        const strdRef = rmt ? tagText(firstBlock(rmt.body, 'CdtrRefInf')?.body ?? '', 'Ref') : null;
        const ustrd = rmt ? allBlocks(rmt.body, 'Ustrd').map((u) => decodeXml(u.body)).filter(Boolean).join(' ') || null : null;
        const ref = normalizePaymentRef(strdRef ?? refFromUnstructured(ustrd)) || null;
        const debit = ntryInd === 'DBIT';
        // A credit's id stays as it was before debits were read (imports made then are found again).
        const ext = ntryRef ? `${format}:${ntryRef}` : `${format}:${fingerprint(`${debit ? 'D|' : ''}${accountIban ?? ''}|${bookingDate}|${ntryAmt.amount}|${ntryAmt.currency}|${ref ?? ''}|${ustrd ?? ''}`)}`;
        movements.push({
          format, externalId: ext, accountIban, bookingDate, amount: ntryAmt.amount, currency: ntryAmt.currency,
          reference: ref, unstructured: ustrd, debtorName: null,
          direction: debit ? 'debit' : 'credit', counterpartyName: null, counterpartyIban: null, endToEndId: null,
          info: tagText(ntry.body, 'AddtlNtryInf'), returnReason: returnReason(ntry.body),
        });
        continue;
      }

      let txIndex = 0;
      for (const tx of txList) {
        txIndex += 1;
        const txInd = tagText(tx.body, 'CdtDbtInd') ?? ntryInd;
        if (txInd !== 'CRDT' && txInd !== 'DBIT') continue;
        const debit = txInd === 'DBIT';

        const amtDtls = firstBlock(tx.body, 'AmtDtls');
        const txAmt = (amtDtls && (parseAmt(firstBlock(amtDtls.body, 'TxAmt')?.body ?? '') ?? parseAmt(firstBlock(amtDtls.body, 'InstdAmt')?.body ?? '')))
          ?? parseAmt(tx.body)
          ?? (txList.length === 1 ? ntryAmt : null);
        if (!txAmt) continue;

        const refs = firstBlock(tx.body, 'Refs');
        const txAcctSvcrRef = refs ? (tagText(refs.body, 'AcctSvcrRef') ?? tagText(refs.body, 'EndToEndId') ?? tagText(refs.body, 'TxId')) : null;
        const e2e = refs ? tagText(refs.body, 'EndToEndId') : null;
        const rmt = firstBlock(tx.body, 'RmtInf');
        const strdRef = rmt ? tagText(firstBlock(rmt.body, 'CdtrRefInf')?.body ?? '', 'Ref') : null;
        const ustrd = rmt ? allBlocks(rmt.body, 'Ustrd').map((u) => decodeXml(u.body)).filter(Boolean).join(' ') || null : null;
        // A direct debit's end-to-end id is the creditor's: a reference there (RF) names the bill it collected.
        const ref = normalizePaymentRef(strdRef ?? refFromUnstructured(ustrd) ?? refFromUnstructured(e2e)) || null;
        const parties = firstBlock(tx.body, 'RltdPties')?.body ?? '';
        const dbtr = firstBlock(tx.body, 'Dbtr');
        const debtorName = dbtr ? tagText(dbtr.body, 'Nm') : null;
        const cdtr = firstBlock(parties, 'Cdtr');
        const other = debit ? cdtr : dbtr;
        const otherAcct = firstBlock(parties, debit ? 'CdtrAcct' : 'DbtrAcct');

        const rawKey = txAcctSvcrRef && txAcctSvcrRef !== 'NOTPROVIDED'
          ? `${ntryRef ?? ''}:${txAcctSvcrRef}`
          : fingerprint(`${debit ? 'D|' : ''}${accountIban ?? ''}|${bookingDate}|${txAmt.amount}|${txAmt.currency}|${ref ?? ''}|${debtorName ?? ''}|${txIndex}`);
        movements.push({
          format, externalId: `${format}:${rawKey}`, accountIban, bookingDate, amount: txAmt.amount, currency: txAmt.currency,
          reference: ref, unstructured: ustrd, debtorName,
          direction: debit ? 'debit' : 'credit',
          counterpartyName: other ? tagText(other.body, 'Nm') : null,
          counterpartyIban: otherAcct ? normalizePaymentRef(tagText(otherAcct.body, 'IBAN')) || null : null,
          endToEndId: e2e && e2e !== 'NOTPROVIDED' ? e2e : null,
          info: tagText(tx.body, 'AddtlTxInf') ?? tagText(ntry.body, 'AddtlNtryInf'),
          returnReason: returnReason(tx.body),
        });
      }
    }
  }
  return { ok: true, format, movements };
}
