import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vatIn, vatKindOfRate, vatKindsOn, vatRateOn } from './vat.ts';

test("a rate by country, kind and day: Switzerland's since 2024 and before", () => {
  assert.equal(vatRateOn('CH', 'standard', '2026-03-31'), 8.1);
  assert.equal(vatRateOn('CH', 'reduced', '2024-01-01'), 2.6);
  assert.equal(vatRateOn('CH', 'accommodation', '2023-12-31'), 3.7);
  assert.equal(vatRateOn('CH', 'standard', '2015-06-30'), 8.0);
  assert.equal(vatRateOn('US', 'standard', '2026-01-01'), null, 'a country without a pack');
});

test("a rate's kind on its day: exempt for 0, null for a rate the country does not have then", () => {
  assert.equal(vatKindOfRate('CH', 8.1, '2026-05-01'), 'standard');
  assert.equal(vatKindOfRate('CH', 7.7, '2023-05-01'), 'standard');
  assert.equal(vatKindOfRate('CH', 7.7, '2026-05-01'), null);
  assert.equal(vatKindOfRate('CH', 3.8, '2026-05-01'), 'accommodation');
  assert.equal(vatKindOfRate('CH', 0, '2026-05-01'), 'exempt');
  assert.equal(vatKindOfRate('US', 19, '2026-05-01'), null);
});

test("Germany's Umsatzsteuer: 19 and 7, 16 and 5 in the second half of 2020", () => {
  assert.equal(vatRateOn('DE', 'standard', '2026-01-01'), 19);
  assert.equal(vatRateOn('DE', 'reduced', '2026-01-01'), 7);
  assert.equal(vatRateOn('DE', 'standard', '2020-09-15'), 16);
  assert.equal(vatRateOn('DE', 'reduced', '2020-12-31'), 5);
  assert.equal(vatRateOn('DE', 'standard', '2021-01-01'), 19);
  assert.equal(vatRateOn('DE', 'accommodation', '2009-12-31'), 19);
  assert.equal(vatKindOfRate('DE', 19, '2026-05-01'), 'standard');
  assert.equal(vatKindOfRate('DE', 7, '2026-05-01'), 'reduced', 'the reduced kind before accommodation at the same rate');
  assert.equal(vatKindOfRate('DE', 16, '2026-05-01'), null);
});

test('the VAT in a gross amount, to the cent', () => {
  assert.equal(vatIn(108.1, 8.1), 8.1);
  assert.equal(vatIn(100, 2.6), 2.53);
  assert.equal(vatIn(50, 0), 0);
});

test("Austria's Umsatzsteuer: 20, 10 and 13, the 4.9 for staple foods since July 2026, accommodation's own years", () => {
  assert.deepEqual(['standard', 'reduced', 'reduced2', 'superReduced', 'accommodation'].map((k) => vatRateOn('AT', k, '2026-12-27')), [20, 10, 13, 4.9, 10]);
  assert.equal(vatRateOn('AT', 'superReduced', '2026-06-30'), null, 'not before July 2026');
  assert.equal(vatRateOn('AT', 'accommodation', '2018-10-31'), 13);
  assert.equal(vatRateOn('AT', 'accommodation', '2021-12-31'), 5);
  assert.equal(vatRateOn('AT', 'accommodation', '2022-01-01'), 10);
  assert.equal(vatKindOfRate('AT', 13, '2026-12-27'), 'reduced2');
  assert.equal(vatKindOfRate('AT', 4.9, '2026-12-27'), 'superReduced');
  assert.equal(vatKindOfRate('AT', 4.9, '2026-06-30'), null);
  assert.equal(vatKindOfRate('AT', 10, '2026-12-27'), 'reduced');
  assert.deepEqual(vatKindsOn('AT', '2026-06-30'), ['standard', 'reduced', 'accommodation', 'reduced2']);
  assert.deepEqual(vatKindsOn('CH', '2026-12-27'), ['standard', 'reduced', 'accommodation']);
  assert.deepEqual(vatKindsOn('US', '2026-12-27'), []);
  for (const k of ['standard', 'reduced', 'accommodation']) assert.equal(vatRateOn('LI', k, '2026-12-27'), vatRateOn('CH', k, '2026-12-27'), `Liechtenstein ${k}`);
  assert.equal(vatRateOn('CH', 'reduced2', '2026-12-27'), null);
});
