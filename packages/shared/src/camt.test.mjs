import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizePaymentRef, parseCamtXml } from './camt.ts';
import { creditorReference, paymentReference } from './country/ch-qr-bill.ts';

const QRR = paymentReference('CH4431999123000889012', '2026000001').reference;
const RF = creditorReference('2026000002');

const entry = (inner) => `<Ntry>${inner}</Ntry>`;
const camt054 = (entries) => `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.054.001.04">
  <BkToCstmrDbtCdtNtfctn><Ntfctn><Acct><Id><IBAN>CH93 0076 2011 6238 5295 7</IBAN></Id></Acct>${entries.join('')}</Ntfctn></BkToCstmrDbtCdtNtfctn>
</Document>`;

test('camt.054: booked credits with their reference, debtor and the bank’s id; debits, reversals and pending ones left out', () => {
  const xml = camt054([
    entry(`<Amt Ccy="CHF">180.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>2027-01-20</Dt></BookgDt><AcctSvcrRef>B1</AcctSvcrRef>
      <NtryDtls><TxDtls><Refs><AcctSvcrRef>T1</AcctSvcrRef></Refs><AmtDtls><TxAmt><Amt Ccy="CHF">180.00</Amt></TxAmt></AmtDtls>
      <RltdPties><Dbtr><Nm>Marco Keller</Nm></Dbtr></RltdPties><RmtInf><Strd><CdtrRefInf><Ref>${QRR}</Ref></CdtrRefInf></Strd></RmtInf></TxDtls></NtryDtls>`),
    entry(`<Amt Ccy="CHF">120.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>2027-01-21</Dt></BookgDt><AcctSvcrRef>B2</AcctSvcrRef>
      <NtryDtls><TxDtls><Refs><AcctSvcrRef>T2</AcctSvcrRef></Refs><RmtInf><Ustrd>Beitrag ${RF.replace(/(.{4})/g, '$1 ')} Familie Muster</Ustrd></RmtInf></TxDtls></NtryDtls>`),
    entry(`<Amt Ccy="CHF">50.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>2027-01-21</Dt></BookgDt>`),
    entry(`<Amt Ccy="CHF">60.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><RvslInd>true</RvslInd><Sts>BOOK</Sts><BookgDt><Dt>2027-01-21</Dt></BookgDt>`),
    entry(`<Amt Ccy="CHF">70.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts>PDNG</Sts><BookgDt><Dt>2027-01-22</Dt></BookgDt>`),
    entry(`<Amt Ccy="CHF">25.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>2027-01-23</Dt></BookgDt><RmtInf><Ustrd>Spende Grillfest</Ustrd></RmtInf>`),
  ]);
  const r = parseCamtXml(xml);
  assert.ok(r.ok);
  assert.equal(r.format, 'camt054');
  assert.deepEqual(r.entries.map((e) => [e.amount, e.bookingDate, e.reference, e.debtorName]), [
    [180, '2027-01-20', QRR, 'Marco Keller'],
    [120, '2027-01-21', RF, null],
    [25, '2027-01-23', null, null],
  ]);
  assert.equal(r.entries[0].accountIban, 'CH9300762011623852957');
  assert.equal(r.entries[0].externalId, 'camt054:B1:T1');
  // Without the bank's id, a fingerprint: the same when the file is read again.
  const again = parseCamtXml(xml);
  assert.ok(again.ok);
  assert.equal(again.entries[2].externalId, r.entries[2].externalId);
});

test('not a camt file; references compared without spaces', () => {
  assert.deepEqual(parseCamtXml('<Document/>'), { ok: false, error: 'invalid-camt-xml' });
  assert.deepEqual(parseCamtXml(''), { ok: false, error: 'invalid-camt-xml' });
  assert.equal(normalizePaymentRef(' rf18 5390-0754 7034 '), 'RF18539007547034');
});
