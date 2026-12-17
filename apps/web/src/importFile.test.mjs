import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CUSTOMER_FILE_COLUMNS } from '@apensum/shared/customers';
import { assignTarget, bareHeader, decodeText, guessTargets, missingColumns, splitTable } from './importFile.ts';
import { excelDayIso } from './readXlsx.ts';

const columns = [
  { key: 'name', label: 'Name', required: true, words: ['Firma', 'Company'] },
  { key: 'zip', label: 'PLZ', words: ['Postleitzahl', 'Zip'] },
  { key: 'city', label: 'Ort', words: ['Localité'] },
];

test('bareHeader: case, accents, brackets and punctuation do not count', () => {
  assert.equal(bareHeader(' PLZ: '), 'plz');
  assert.equal(bareHeader('Localité (CH)'), 'localite');
  assert.equal(bareHeader('E-Mail*'), 'e mail');
  // A header all in brackets counts by what is inside.
  assert.equal(bareHeader('[Gruppen]'), 'gruppen');
  assert.equal(bareHeader('[Erstellt am]'), 'erstellt am');
});

test('guessTargets and assignTarget: a column that takes several keeps every file column', () => {
  const cols = [{ key: 'phone', label: 'Telefon', several: true, words: ['Telefon Privat', 'Telefon Mobil'] }, ...columns];
  assert.deepEqual(guessTargets(['Telefon Privat', 'PLZ', 'Telefon Mobil'], cols), ['phone', 'zip', 'phone']);
  assert.deepEqual(assignTarget(['phone', 'zip', ''], 2, 'phone', true), ['phone', 'zip', 'phone']);
});

test('decodeText: UTF-8, else Windows-1252', () => {
  assert.equal(decodeText(new TextEncoder().encode('Zürich')), 'Zürich');
  assert.equal(decodeText(new Uint8Array([0x5a, 0xfc, 0x72, 0x69, 0x63, 0x68])), 'Zürich');
});

test('guessTargets: by key, label or word, each column once, unknown headers left out', () => {
  assert.deepEqual(guessTargets(['Firma', 'zip', 'LOCALITE', 'Name', 'Telefon', ''], columns), ['name', 'zip', 'city', '', '', '']);
});

test('assignTarget: a column goes to one file column only; empty frees it', () => {
  assert.deepEqual(assignTarget(['name', 'zip', ''], 2, 'zip'), ['name', '', 'zip']);
  assert.deepEqual(assignTarget(['name', 'zip', ''], 0, ''), ['', 'zip', '']);
});

test('missingColumns: the required ones not assigned', () => {
  assert.deepEqual(missingColumns(columns, ['zip', 'city']).map((c) => c.key), ['name']);
  assert.deepEqual(missingColumns(columns, ['name']), []);
});

test('splitTable: header and rows, empty rows out, rows filled to the width', () => {
  assert.deepEqual(splitTable([['Name', 'PLZ '], ['', ''], ['Anna'], ['Beat', '3000', 'x']]), {
    headers: ['Name', 'PLZ', ''],
    rows: [['Anna', '', ''], ['Beat', '3000', 'x']],
  });
  assert.deepEqual(splitTable([]), { headers: [], rows: [] });
});

test('guessTargets with the customer columns: their words in other languages', () => {
  const label = (k) => ({ number: 'Nr.', name: 'Name', zip: 'PLZ', city: 'Ort' })[k] ?? k;
  const cols = CUSTOMER_FILE_COLUMNS.map((c) => ({ key: c.key, label: label(c.key), required: c.required, words: c.words }));
  assert.deepEqual(guessTargets(['Kunden-Nr.', 'Firma', 'PLZ', 'Ort', 'Name', 'E-Mail', 'Foo'], cols), ['number', 'name', 'zip', 'city', '', 'email', '']);
});

test('excelDayIso: an Excel day number as an ISO date, anything else unchanged', () => {
  assert.equal(excelDayIso('46371'), '2026-12-15');
  assert.equal(excelDayIso('46371.5'), '2026-12-15');
  assert.equal(excelDayIso('2026-12-15'), '2026-12-15');
  assert.equal(excelDayIso('15.12.2026'), '15.12.2026');
  assert.equal(excelDayIso('12'), '12');
  assert.equal(excelDayIso('1985'), '1985', 'a year stays a year');
  assert.equal(excelDayIso('9999'), '9999');
});
