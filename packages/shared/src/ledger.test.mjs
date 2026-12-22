import { test } from 'node:test';
import assert from 'node:assert/strict';
import { balanced, keepCostCentres, openingLines } from './ledger.ts';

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
