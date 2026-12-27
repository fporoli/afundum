// The payment files a bank in Germany takes, validated against the German banks' schemas (DK, Anlage 3 des
// DFÜ-Abkommens, GBIC_5: the technical validation subsets in ../xsd, from ebics.de): a club's SEPA direct debits
// (pain.008.001.08) and a credit transfer from a German account (pain.001.001.09).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateXML } from 'xmllint-wasm';
import { pain008Xml } from './sepa-debit.ts';
import { pain001 } from './pain001.ts';
import { creditorReference } from './country/ch-qr-bill.ts';

const xsd = (name) => ({ fileName: name, contents: readFileSync(new URL(`../xsd/${name}`, import.meta.url), 'utf8') });

async function problems(xml, schema) {
  const r = await validateXML({ xml: [{ fileName: 'file.xml', contents: xml }], schema: [xsd(schema)] });
  return r.valid ? [] : r.errors.map((e) => e.message ?? e.rawMessage ?? String(e));
}

test('pain.008.001.08: a direct debit file with first and recurring debits, a foreign debtor with its BIC, fits the DK schema', async () => {
  const xml = pain008Xml({
    messageId: 'CLUB-20261223-1',
    createdAt: '2026-12-23T10:00:00+01:00',
    creditor: { name: 'Sportverein Social Köln e.V.', iban: 'DE44370501981902345678', bic: null, creditorId: 'DE98ZZZ09999999999' },
    collectionDate: '2027-01-15',
    debits: [
      { endToEndId: 'RF362026000012', amount: 120, mandateReference: 'M-2026-0001', signedOn: '2026-03-01', sequence: 'FRST', debtorName: 'Anna Müller', debtorIban: 'DE02120300000000202051', text: 'Mitgliedsbeitrag 2027 Rechnung 12' },
      { endToEndId: 'RF092026000013', amount: 60.5, mandateReference: 'M-2025-0007', signedOn: '2025-02-10', sequence: 'RCUR', debtorName: 'Familie Keller & Söhne', debtorIban: 'AT611904300234573201', debtorBic: 'BKAUATWW', text: 'Mitgliedsbeitrag 2027 Rechnung 13' },
    ],
  });
  assert.deepEqual(await problems(xml, 'pain.008.001.08_GBIC_5.xsd'), []);
});

test('pain.001.001.09 from a German account: a creditor reference without additional text, an address, plain text; fits the DK schema', async () => {
  const r = pain001({
    messageId: 'EXP-2026-12', createdAt: '2026-12-23T10:00:00Z', executionDate: '2026-12-28',
    debtor: { name: 'Acme DE GmbH', iban: 'DE89370400440532013000', bic: 'COBADEFFXXX' },
    payments: [
      { endToEndId: 'R-1', name: 'Lisa Schulz', iban: 'DE02120300000000202051', amount: 42.5, currency: 'EUR', address: { street: 'Hauptstraße 1', postalCode: '80331', town: 'München', country: 'DE' }, remittance: 'Spesenabrechnung 1' },
      { endToEndId: 'R-2', name: 'Brauerei Huber', iban: 'DE02500105170137075030', amount: 10, currency: 'EUR', address: null, remittance: 'Rechnung 4711', reference: creditorReference('2026004711') },
    ],
  });
  assert.ok(r.ok);
  assert.doesNotMatch(r.xml, /AddtlRmtInf|schemaLocation/);
  assert.deepEqual(await problems(r.xml, 'pain.001.001.09_GBIC_5.xsd'), []);
});
