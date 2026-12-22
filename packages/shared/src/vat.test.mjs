import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vatIn, vatKindOfRate, vatRateOn } from './vat.ts';

test("a rate by country, kind and day: Switzerland's since 2024 and before", () => {
  assert.equal(vatRateOn('CH', 'standard', '2026-03-31'), 8.1);
  assert.equal(vatRateOn('CH', 'reduced', '2024-01-01'), 2.6);
  assert.equal(vatRateOn('CH', 'accommodation', '2023-12-31'), 3.7);
  assert.equal(vatRateOn('CH', 'standard', '2015-06-30'), 8.0);
  assert.equal(vatRateOn('DE', 'standard', '2026-01-01'), null, 'a pack without rates');
});

test("a rate's kind on its day: exempt for 0, null for a rate the country does not have then", () => {
  assert.equal(vatKindOfRate('CH', 8.1, '2026-05-01'), 'standard');
  assert.equal(vatKindOfRate('CH', 7.7, '2023-05-01'), 'standard');
  assert.equal(vatKindOfRate('CH', 7.7, '2026-05-01'), null);
  assert.equal(vatKindOfRate('CH', 3.8, '2026-05-01'), 'accommodation');
  assert.equal(vatKindOfRate('CH', 0, '2026-05-01'), 'exempt');
  assert.equal(vatKindOfRate('DE', 19, '2026-05-01'), null);
});

test('the VAT in a gross amount, to the cent', () => {
  assert.equal(vatIn(108.1, 8.1), 8.1);
  assert.equal(vatIn(100, 2.6), 2.53);
  assert.equal(vatIn(50, 0), 0);
});
