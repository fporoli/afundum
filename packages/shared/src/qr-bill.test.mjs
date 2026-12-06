import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bankReference, creditorReference, formatQrAmount, formatReference, isQrIban, isValidCreditorReference, isValidIban, isValidQrReference,
  mod10Recursive, paymentReference, qrBillProblems, qrPayload, qrReference, splitStreet,
} from './country/ch-qr-bill.ts';

// Examples from the Swiss Payment Standards (QR-bill guidelines and ISO 11649).
const QR_IBAN = 'CH4431999123000889012';
const IBAN = 'CH9300762011623852957';

test('IBAN: checksum, Swiss length, QR-IBAN by its bank number', () => {
  assert.equal(isValidIban('CH93 0076 2011 6238 5295 7'), true);
  assert.equal(isValidIban('CH9300762011623852958'), false);
  assert.equal(isValidIban('CH930076201162385295'), false);
  assert.equal(isQrIban(QR_IBAN), true);
  assert.equal(isQrIban(IBAN), false);
});

test('QR reference: modulo 10 recursive, 27 digits', () => {
  assert.equal(isValidQrReference('210000000003139471430009017'), true);
  assert.equal(isValidQrReference('210000000003139471430009018'), false);
  assert.equal(mod10Recursive('21000000000313947143000901'), 7);
  const ref = qrReference('1042');
  assert.equal(ref.length, 27);
  assert.equal(isValidQrReference(ref), true);
  assert.equal(formatReference('210000000003139471430009017'), '21 00000 00003 13947 14300 09017');
});

test('creditor reference (RF): ISO 11649', () => {
  assert.equal(isValidCreditorReference('RF18539007547034'), true);
  assert.equal(isValidCreditorReference('RF19539007547034'), false);
  assert.equal(creditorReference('539007547034'), 'RF18539007547034');
  assert.equal(isValidCreditorReference(creditorReference('1042')), true);
});

test('the reference follows the IBAN: QRR with a QR-IBAN, SCOR with a plain one; a text base keeps its letters for SCOR', () => {
  assert.equal(paymentReference(QR_IBAN, 7).type, 'QRR');
  assert.equal(paymentReference(IBAN, 7).type, 'SCOR');
  assert.equal(paymentReference(IBAN, 'V2026000123').reference, creditorReference('V2026000123'));
  assert.equal(bankReference(' rf18 5390 0754 7034 '), 'RF18539007547034');
});

test('QR bill payload: 0200, structured addresses, 31 lines up to EPD', () => {
  const creditor = { name: 'FC Muster', street: 'Sportweg', houseNumber: '1', zip: '8001', city: 'Zürich', country: 'CH' };
  const debtor = { name: 'Familie Keller', street: 'Seeweg', houseNumber: '4', zip: '6000', city: 'Luzern', country: 'CH' };
  const { type, reference } = paymentReference(QR_IBAN, 1042);
  const data = { iban: QR_IBAN, creditor, amount: 1234.5, currency: 'CHF', debtor, referenceType: type, reference, message: 'Mitgliederbeitrag 2027' };
  assert.deepEqual(qrBillProblems(data), []);
  const lines = qrPayload(data).split('\n');
  assert.deepEqual([lines[0], lines[1], lines[3], lines[4], lines[18], lines[19], lines[20], lines[27], lines[30], lines.length],
    ['SPC', '0200', QR_IBAN, 'S', '1234.50', 'CHF', 'S', 'QRR', 'EPD', 31]);
  assert.deepEqual(qrBillProblems({ ...data, referenceType: 'SCOR', reference: creditorReference('1042') }), ['reference']);
  assert.deepEqual(qrBillProblems({ ...data, iban: IBAN, referenceType: 'QRR' }), ['reference']);
  assert.deepEqual(qrBillProblems({ ...data, amount: 0 }), ['amount']);
  assert.equal(formatQrAmount(1234567.5), '1 234 567.50');
});

test('splitStreet: the house number apart', () => {
  assert.deepEqual(splitStreet('Seeweg 4a'), { street: 'Seeweg', houseNumber: '4a' });
  assert.deepEqual(splitStreet('Rue du Lac 12'), { street: 'Rue du Lac', houseNumber: '12' });
  assert.deepEqual(splitStreet('Postfach'), { street: 'Postfach', houseNumber: '' });
});
