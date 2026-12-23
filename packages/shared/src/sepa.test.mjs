import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creditorReference } from './country/ch-qr-bill.ts';
import { giroCodePayload, giroCodeProblems, isSepaIban, isSwissIban, paymentSlip } from './sepa.ts';

const DE = 'DE89 3704 0044 0532 0130 00';
const CH = 'CH93 0076 2011 6238 5295 7';

test('SEPA IBANs: valid and in the area', () => {
  assert.equal(isSepaIban(DE), true);
  assert.equal(isSepaIban(CH), true);
  assert.equal(isSepaIban('DE89 3704 0044 0532 0130 01'), false, 'check digits');
  assert.equal(isSepaIban('BR15 0000 0000 0000 1093 2840 814P 2'), false, 'outside SEPA');
  assert.equal(isSwissIban(CH), true);
  assert.equal(isSwissIban(DE), false);
});

test('the payment slip follows the account and the currency', () => {
  assert.equal(paymentSlip(CH, 'CHF'), 'qr-bill');
  assert.equal(paymentSlip(CH, 'EUR'), 'qr-bill');
  assert.equal(paymentSlip(DE, 'EUR'), 'girocode');
  assert.equal(paymentSlip(DE, 'CHF'), 'transfer');
  assert.equal(paymentSlip('', 'EUR'), 'transfer');
});

test('GiroCode: the EPC example with a text', () => {
  const p = giroCodePayload({ name: 'Wikimedia Foerdergesellschaft', iban: 'DE33100205000001194700', bic: 'BFSWDE33BER', amount: 123.45, text: 'Spende fuer Wikipedia' });
  assert.equal(p, 'BCD\n002\n1\nSCT\nBFSWDE33BER\nWikimedia Foerdergesellschaft\nDE33100205000001194700\nEUR123.45\n\n\nSpende fuer Wikipedia');
});

test('GiroCode: a creditor reference instead of a text, no BIC, the name clipped', () => {
  const ref = creditorReference('2027000042');
  const p = giroCodePayload({ name: `TSV ${'x'.repeat(80)}`, iban: DE, amount: 60, reference: ref, text: 'ignored' });
  const lines = p.split('\n');
  assert.equal(lines.length, 10);
  assert.equal(lines[4], '');
  assert.equal(lines[5].length, 70);
  assert.equal(lines[6], 'DE89370400440532013000');
  assert.equal(lines[7], 'EUR60.00');
  assert.equal(lines[9], ref);
  assert.ok(Buffer.byteLength(p) <= 331);
});

test('GiroCode problems', () => {
  assert.deepEqual(giroCodeProblems({ name: 'TSV', iban: DE, amount: 10, reference: creditorReference('1') }), []);
  assert.deepEqual(giroCodeProblems({ name: ' ', iban: 'BR1500000000000010932840814P2', amount: 0, reference: 'RF00X' }), ['name', 'iban', 'amount', 'reference']);
  assert.deepEqual(giroCodeProblems({ name: 'TSV', iban: DE, amount: null }), []);
});
