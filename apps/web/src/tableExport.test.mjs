import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportFileName, tableCsv, tableXlsx } from './tableExport.ts';

const columns = [
  { header: 'Name', value: (r) => r.name },
  { header: 'Stunden', value: (r) => r.hours, kind: 'number' },
  { header: 'Seit', value: (r) => r.since, kind: 'date' },
  { header: 'Aktiv', value: (r) => r.active },
];
const rows = [
  { name: 'Anna; Muster', hours: 7.5, since: '2026-01-05', active: true },
  { name: 'Ueli', hours: null, since: '—', active: false },
];
const options = { yes: 'Ja', formatDate: (iso) => iso.split('-').reverse().join('.'), locale: 'de-CH' };

test('tableCsv: the heads, texts quoted when needed, numbers, dates as shown, yes or empty, a lone dash empty', () => {
  assert.equal(tableCsv(rows, columns, options), '﻿Name;Stunden;Seit;Aktiv\r\n"Anna; Muster";7.5;05.01.2026;Ja\r\nUeli;;;\r\n');
});

test('tableXlsx: a workbook with the rows, dates as real dates', () => {
  const file = Buffer.from(tableXlsx('Personen', rows, columns, options)).toString('latin1');
  assert.match(file, /<c r="C2" s="6"><v>46027<\/v><\/c>/);
  assert.match(file, /formatCode="dd\.mm\.yyyy"/);
  assert.match(file, /<sheet name="Personen"/);
});

test('exportFileName: the table, the day, no characters file systems refuse', () => {
  assert.equal(exportFileName('Personen', '2026-12-15', 'xlsx'), 'Personen 2026-12-15.xlsx');
  assert.equal(exportFileName('Ein/Aus: "Zeit"?', '2026-12-15', 'csv'), 'Ein Aus Zeit 2026-12-15.csv');
  assert.equal(exportFileName('  ', '2026-12-15', 'csv'), 'export 2026-12-15.csv');
});
