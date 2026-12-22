import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pain001 } from './pain001.ts';
import { creditorReference, paymentReference } from './country/ch-qr-bill.ts';

const base = { messageId: 'M1', createdAt: '2027-01-20T10:00:00Z', executionDate: '2027-01-21', debtor: { name: 'Acme AG', iban: 'CH9300762011623852957', bic: '' } };
const payment = { endToEndId: 'E1', name: 'Druckerei Muster AG', iban: 'CH4431999123000889012', amount: 100, currency: 'CHF', address: null, remittance: 'Rechnung 17' };

test('pain.001: a QR reference goes as QRR, a creditor reference as SCOR, the text beside it; without a reference the text alone', () => {
  const qrr = paymentReference('CH4431999123000889012', '2027000017').reference;
  const rf = creditorReference('2027000018');
  const r = pain001({ ...base, payments: [{ ...payment, reference: qrr }, { ...payment, endToEndId: 'E2', reference: rf }, { ...payment, endToEndId: 'E3' }] });
  assert.ok(r.ok);
  assert.match(r.xml, new RegExp(`<Strd><CdtrRefInf><Tp><CdOrPrtry><Prtry>QRR</Prtry></CdOrPrtry></Tp><Ref>${qrr}</Ref></CdtrRefInf><AddtlRmtInf>Rechnung 17</AddtlRmtInf></Strd>`));
  assert.match(r.xml, new RegExp(`<Cd>SCOR</Cd></CdOrPrtry></Tp><Ref>${rf}</Ref>`));
  assert.match(r.xml, /<EndToEndId>E3<\/EndToEndId>.*?<RmtInf><Ustrd>Rechnung 17<\/Ustrd><\/RmtInf>/);
});
