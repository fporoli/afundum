import { test } from 'node:test';
import assert from 'node:assert/strict';
import { balanced, groupOf, groupsHolding, keepCostCentres, openingLines, vatPeriods, vatTax, vatTurnover } from './ledger.ts';

test('an entry balances with two lines at least, each one side, debits equal to credits', () => {
  assert.equal(balanced([{ accountId: 'a', debit: 10.1, credit: 0 }, { accountId: 'b', debit: 0, credit: 10.1 }]), true);
  assert.equal(balanced([{ accountId: 'a', debit: 10, credit: 0 }]), false);
  assert.equal(balanced([{ accountId: 'a', debit: 10, credit: 0 }, { accountId: 'b', debit: 0, credit: 9.99 }]), false);
  assert.equal(balanced([{ accountId: 'a', debit: 10, credit: 10 }, { accountId: 'b', debit: 0, credit: 0 }]), false);
});

test('a line written anew keeps its account\'s cost centre, else the one its side shared', () => {
  const types = { income: 'income', bank: 'asset', exp: 'expense' };
  const old = [{ accountId: 'bank', debit: 50, credit: 0, costCentreId: null }, { accountId: 'income', debit: 0, credit: 50, costCentreId: 'c1' }];
  const out = keepCostCentres([{ accountId: 'bank', debit: 60, credit: 0 }, { accountId: 'income', debit: 0, credit: 60 }], old, (id) => types[id]);
  assert.deepEqual(out.map((l) => l.costCentreId), [null, 'c1']);
  const moved = keepCostCentres([{ accountId: 'bank', debit: 60, credit: 0 }, { accountId: 'exp', debit: 0, credit: 60 }], old, (id) => types[id]);
  assert.deepEqual(moved.map((l) => l.costCentreId), [null, 'c1']);
  assert.deepEqual(keepCostCentres([{ accountId: 'income', debit: 0, credit: 1, costCentreId: null }], old, (id) => types[id])[0].costCentreId, null);
});

test('an opening balance against the equity account, a negative one the other way round', () => {
  assert.deepEqual(openingLines('a', 'e', 100), [{ accountId: 'a', debit: 100, credit: 0 }, { accountId: 'e', debit: 0, credit: 100 }]);
  assert.deepEqual(openingLines('a', 'e', -5), [{ accountId: 'a', debit: 0, credit: 5 }, { accountId: 'e', debit: 5, credit: 0 }]);
  assert.deepEqual(openingLines('a', 'e', 0), []);
});

test('VAT periods: two halves or four quarters of a year', () => {
  assert.deepEqual(vatPeriods(2026, 'half'), [{ from: '2026-01-01', to: '2026-06-30' }, { from: '2026-07-01', to: '2026-12-31' }]);
  assert.equal(vatPeriods(2026, 'quarter').length, 4);
  assert.deepEqual(vatPeriods(2026, 'quarter')[2], { from: '2026-07-01', to: '2026-09-30' });
  assert.equal(vatPeriods(2026, 'month').length, 12);
  assert.deepEqual(vatPeriods(2028, 'month')[1], { from: '2028-02-01', to: '2028-02-29' });
  assert.deepEqual(vatPeriods(2026, 'month')[1], { from: '2026-02-01', to: '2026-02-28' });
});

test('VAT turnover per class in a period: income only, credits less debits, opening balances left out', () => {
  const accounts = [
    { id: 'bar', type: 'income', vat: 'rate1' }, { id: 'fees', type: 'income', vat: 'exempt' }, { id: 'gift', type: 'income', vat: 'donation' },
    { id: 'other', type: 'income', vat: null }, { id: 'bank', type: 'asset', vat: null },
  ];
  const line = (accountId, bookedOn, debit, credit, opening = false) => ({ entryId: 'e', accountId, bookedOn, debit, credit, opening });
  const lines = [
    line('bar', '2026-03-01', 0, 1000.1), line('bar', '2026-04-01', 0.1, 0), line('bar', '2026-07-01', 0, 500),
    line('fees', '2026-02-01', 0, 3000), line('gift', '2026-05-05', 0, 200), line('other', '2026-01-10', 0, 50), line('bank', '2026-03-01', 1000, 0),
  ];
  assert.deepEqual(vatTurnover(accounts, lines, '2026-01-01', '2026-06-30'), { rate1: 1000, rate2: 0, exempt: 3000, subsidy: 0, donation: 200, unmarked: 50 });
  // The entries to skip (the returns' own).
  assert.equal(vatTurnover(accounts, [...lines, { ...line('other', '2026-06-30', 62, 0), entryId: 'return' }], '2026-01-01', '2026-06-30', new Set(['return'])).unmarked, 50);
  assert.equal(vatTax(1000, 6.2), 62);
  assert.equal(vatTax(1234.55, 5.1), 62.96);
});

test("the groups that hold an account: by its number's start; in a Swiss chart the balance sheet's main groups reach over several numbers", () => {
  const chart = (...numbers) => numbers.map((number) => ({ number }));
  const held = (n, groups) => groupsHolding(n, groups).map((g) => g.number);
  const kmu = chart('1', '10', '14', '2', '20', '24', '28', '3', '34');
  assert.deepEqual(['1020', '1100', '1300', '1400', '1500', '1999'].map((n) => groupOf(n, kmu).number), ['10', '10', '10', '14', '14', '14']);
  assert.deepEqual(['2000', '2200', '2300', '2400', '2600', '2800', '2900'].map((n) => groupOf(n, kmu).number), ['20', '20', '20', '24', '24', '28', '28']);
  assert.deepEqual(held('1100', kmu), ['1', '10']);
  // Not in the income statement, and a group is in none of the same level.
  assert.equal(groupOf('3600', kmu).number, '3');
  assert.deepEqual(held('14', kmu), ['1']);
  // The club's chart has 15 for its fixed assets.
  const club = chart('1', '10', '15', '2', '20', '28');
  assert.deepEqual(['1100', '1300', '1500', '2300'].map((n) => groupOf(n, club).number), ['10', '10', '15', '20']);
  // A chart that splits the reach itself, and one that is not Swiss, by the numbers alone.
  assert.equal(groupOf('1300', chart('1', '10', '11', '20', '28')).number, '1');
  assert.equal(groupOf('1500', chart('1', '10', '14')).number, '1');
  assert.equal(groupOf(null, kmu), null);
});
