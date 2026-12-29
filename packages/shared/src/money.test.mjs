import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asSettled, cents, centsBefore } from './money.ts';
import { vatIn } from './vat.ts';
import { vatTax } from './ledger.ts';

test('half a cent goes up, below zero down, and nothing is minus zero', () => {
  assert.deepEqual([0.35 * 95.5, 8.075, 1.005, 0.015, -8.075, 2.344999].map(cents), [33.43, 8.08, 1.01, 0.02, -8.08, 2.34]);
  assert.ok(Object.is(cents(-0.001), 0));
  assert.ok(Object.is(cents(0), 0));
});

test('VAT on top and contained, every amount to 3000.00 against whole numbers', () => {
  for (const rate of [81, 26, 38, 77, 25, 37, 190, 70, 200, 100, 130, 49, 1, 62]) {
    for (let c = 1; c <= 300_000; c++) {
      const on = Math.floor((2 * c * rate + 1000) / 2000) / 100, inside = Math.floor((2 * c * rate + 1000 + rate) / (2 * (1000 + rate))) / 100;
      if (vatTax(c / 100, rate / 10) !== on || vatIn(c / 100, rate / 10) !== inside) assert.fail(`${c / 100} at ${rate / 10} %`);
    }
  }
});

test('what was settled keeps its amount', () => {
  const make = (round) => round(8.075);
  const same = (x) => x;
  assert.equal(centsBefore(8.075), 8.07);
  assert.equal(asSettled(make, same, null), 8.08);
  assert.equal(asSettled(make, same, 8.08), 8.08);
  assert.equal(asSettled(make, same, 8.07), 8.07);
  // Changed since: neither fits, so it is as it is now.
  assert.equal(asSettled(make, same, 9), 8.08);
});
