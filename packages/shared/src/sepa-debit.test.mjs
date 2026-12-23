import { test } from 'node:test';
import assert from 'node:assert/strict';
import { debitFileProblems, earliestCollection, ibanHint, isTargetDay, isValidCreditorId, isValidMandateReference, pain008Xml, sepaText } from './sepa-debit.ts';
import { parseCamtMovements } from './camt.ts';

test('creditor identifier: the Bundesbank\'s example and others checked by MOD 97-10, the business code left out', () => {
  assert.equal(isValidCreditorId('DE98ZZZ09999999999'), true);
  assert.equal(isValidCreditorId('de98 zzz0 9999 9999 99'), true);
  // The business code does not count: another one keeps the check digits.
  assert.equal(isValidCreditorId('DE98ABC09999999999'), true);
  assert.equal(isValidCreditorId('DE97ZZZ09999999999'), false);
  assert.equal(isValidCreditorId('DE98ZZZ0999999999'), false);
  assert.equal(isValidCreditorId(''), false);
});

test('mandate reference, IBAN hint and SEPA text', () => {
  assert.equal(isValidMandateReference('M-2026-0012'), true);
  assert.equal(isValidMandateReference('M_2026'), false);
  assert.equal(isValidMandateReference(''), false);
  assert.equal(isValidMandateReference('x'.repeat(36)), false);
  assert.equal(ibanHint('DE89 3704 0044 0532 0130 00'), 'DE89 •••• 3000');
  assert.equal(sepaText('Müller & Söhne – Straße', 70), 'Mueller + Soehne Strasse');
  assert.equal(sepaText('Café Zoë', 70), 'Cafe Zoe');
});

test('collection day: at least two business days ahead, never a weekend or TARGET2 holiday', () => {
  assert.equal(isTargetDay('2026-12-25'), false);
  assert.equal(isTargetDay('2026-04-03'), false); // Good Friday 2026
  assert.equal(isTargetDay('2026-04-06'), false); // Easter Monday 2026
  assert.equal(isTargetDay('2026-04-07'), true);
  // Wednesday 23 December: Thursday 24 is the first business day, Monday 28 the earliest after the holidays.
  assert.equal(earliestCollection('2026-12-23', '2026-12-01'), '2026-12-28');
  assert.equal(earliestCollection('2026-12-23', '2027-01-15'), '2027-01-15');
  assert.equal(earliestCollection('2026-12-23', '2027-01-16'), '2027-01-18');
});

const file = {
  messageId: 'CLUB-20261223-1',
  createdAt: '2026-12-23T10:00:00+01:00',
  creditor: { name: 'Turnverein Musterstadt e.V.', iban: 'DE89370400440532013000', bic: null, creditorId: 'DE98ZZZ09999999999' },
  collectionDate: '2027-01-15',
  debits: [
    { endToEndId: 'RF362026000012', amount: 120, mandateReference: 'M-2026-0001', signedOn: '2026-03-01', sequence: 'FRST', debtorName: 'Anna Müller', debtorIban: 'DE02120300000000202051', text: 'Mitgliedsbeitrag 2027 Rechnung 12' },
    { endToEndId: 'RF092026000013', amount: 60.5, mandateReference: 'M-2025-0007', signedOn: '2025-02-10', sequence: 'RCUR', debtorName: 'Familie Keller', debtorIban: 'AT611904300234573201', debtorBic: 'BKAUATWW', text: 'Mitgliedsbeitrag 2027 Rechnung 13' },
    { endToEndId: 'RF792026000014', amount: 30, mandateReference: 'M-2025-0008', signedOn: '2025-02-11', sequence: 'RCUR', debtorName: 'Ben Graf', debtorIban: 'DE02500105170137075030', text: 'Rechnung 14' },
  ],
};

test('pain.008.001.08: one block per sequence, each debit with its mandate, sums and counts', () => {
  assert.deepEqual(debitFileProblems(file), []);
  const x = pain008Xml(file);
  assert.match(x, /xmlns="urn:iso:std:iso:20022:tech:xsd:pain\.008\.001\.08"/);
  assert.match(x, /<GrpHdr><MsgId>CLUB-20261223-1<\/MsgId><CreDtTm>2026-12-23T10:00:00\+01:00<\/CreDtTm><NbOfTxs>3<\/NbOfTxs><CtrlSum>210\.50<\/CtrlSum>/);
  assert.equal((x.match(/<PmtInf>/g) ?? []).length, 2);
  assert.match(x, /<NbOfTxs>1<\/NbOfTxs><CtrlSum>120\.00<\/CtrlSum>\n<PmtTpInf><SvcLvl><Cd>SEPA<\/Cd><\/SvcLvl><LclInstrm><Cd>CORE<\/Cd><\/LclInstrm><SeqTp>FRST<\/SeqTp>/);
  assert.match(x, /<NbOfTxs>2<\/NbOfTxs><CtrlSum>90\.50<\/CtrlSum>/);
  assert.match(x, /<BtchBookg>false<\/BtchBookg>/);
  assert.match(x, /<CdtrSchmeId><Id><PrvtId><Othr><Id>DE98ZZZ09999999999<\/Id><SchmeNm><Prtry>SEPA<\/Prtry>/);
  assert.match(x, /<CdtrAgt><FinInstnId><Othr><Id>NOTPROVIDED<\/Id><\/Othr><\/FinInstnId><\/CdtrAgt>/);
  assert.match(x, /<MndtId>M-2026-0001<\/MndtId><DtOfSgntr>2026-03-01<\/DtOfSgntr>/);
  assert.match(x, /<DbtrAgt><FinInstnId><BICFI>BKAUATWW<\/BICFI><\/FinInstnId><\/DbtrAgt>/);
  assert.match(x, /<Dbtr><Nm>Anna Mueller<\/Nm><\/Dbtr>/);
  assert.match(x, /<InstdAmt Ccy="EUR">60\.50<\/InstdAmt>/);
});

test('pain.008: what is wrong is named, and no file is made', () => {
  const bad = { ...file, creditor: { ...file.creditor, creditorId: 'DE00ZZZ09999999999' }, debits: [{ ...file.debits[0], debtorIban: 'BR1800360305000010009795493C1' }, { ...file.debits[1], signedOn: '2028-01-01' }] };
  assert.deepEqual(debitFileProblems(bad), ['creditor-id', 'debit-1', 'debit-2']);
  assert.throws(() => pain008Xml(bad));
  assert.deepEqual(debitFileProblems({ ...file, debits: [] }), ['no-debits']);
});

test('camt.054: a collection\'s credit found by its end-to-end id, a return with its reason (also booked as a reversal)', () => {
  const tx = (ind, rvsl, e2e, rtr) => `<Ntry><Amt Ccy="EUR">120.00</Amt><CdtDbtInd>${ind}</CdtDbtInd>${rvsl ? '<RvslInd>true</RvslInd>' : ''}<Sts><Cd>BOOK</Cd></Sts>
    <BookgDt><Dt>2027-01-15</Dt></BookgDt><AcctSvcrRef>${e2e}-${ind}</AcctSvcrRef><NtryDtls><TxDtls><Refs><EndToEndId>${e2e}</EndToEndId></Refs>
    <Amt Ccy="EUR">120.00</Amt><CdtDbtInd>${ind}</CdtDbtInd>${rtr ? `<RtrInf><Rsn><Cd>${rtr}</Cd></Rsn></RtrInf>` : ''}</TxDtls></NtryDtls></Ntry>`;
  const xml = `<Document><BkToCstmrDbtCdtNtfctn><Ntfctn><Acct><Id><IBAN>DE89370400440532013000</IBAN></Id></Acct>
    ${tx('CRDT', false, 'RF362026000012', null)}${tx('DBIT', false, 'RF362026000012', 'AC04')}${tx('DBIT', true, 'RF092026000013', 'MD06')}${tx('DBIT', true, 'RF792026000014', null)}
    </Ntfctn></BkToCstmrDbtCdtNtfctn></Document>`;
  const r = parseCamtMovements(xml);
  assert.equal(r.ok, true);
  assert.deepEqual(r.movements.map((m) => [m.direction, m.reference, m.returnReason]), [
    ['credit', 'RF362026000012', null],
    ['debit', 'RF362026000012', 'AC04'],
    ['debit', 'RF092026000013', 'MD06'],
  ]);
});
