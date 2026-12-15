import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkListImport, inListAudience, listRights, type ListRow } from '../../apps/api/src/lists.controller';

test('rights: see from either action, use from edit, manage from edit all', () => {
  assert.deepEqual(listRights(new Set(['nav.lists:see:own'])), { see: true, use: false, manage: false });
  assert.deepEqual(listRights(new Set(['nav.lists:edit:own'])), { see: true, use: true, manage: false });
  assert.deepEqual(listRights(new Set(['nav.lists:edit:all'])), { see: true, use: true, manage: true });
  assert.deepEqual(listRights(new Set(['nav.library:edit:all'])), { see: false, use: false, manage: false });
});

test('a list without departments is for everyone; with some, for who is in or leads one', () => {
  assert.equal(inListAudience([], new Set()), true);
  assert.equal(inListAudience(['d1'], new Set()), false);
  assert.equal(inListAudience(['d1', 'd2'], new Set(['d2'])), true);
});

const importList = (over: Partial<ListRow> = {}): ListRow => ({
  id: 'l1', owner_user_id: null, name: 'Material', description: '', icon: 'list', department_ids: [], entries_by: 'all',
  fields: [{ key: 'value', label: 'Wert', type: 'number' }, { key: 'bought', label: 'Gekauft', type: 'date', required: true }],
  categories: ['Zelte'], functions: {}, template: null, ...over,
} as ListRow);

test('an import is checked without the database: the rows refused named by row and column, the others counted', () => {
  const r = checkListImport(importList(), [
    { title: 'Zelt', category: 'Zelte', values: { value: 120, bought: '2026-03-01' } },
    { title: '', values: { bought: '2026-03-01' } },
    { title: 'Grill', values: { value: 'viel', bought: '2026-03-01' } },
    { title: 'Tisch', category: 'Möbel', values: { bought: '2026-03-01' } },
    { title: 'Bank', values: {} },
  ], { canChange: false });
  assert.ok(r.ok);
  assert.equal(r.clean.length, 1);
  assert.equal(r.refused, 4);
  assert.equal(r.changesList, false);
  assert.deepEqual(r.errors, [
    { row: 2, error: 'list-title-required', column: 'title' },
    { row: 3, error: 'invalid-list-value', field: 'value', column: 'f.value' },
    { row: 4, error: 'invalid-list-category', column: 'category' },
    { row: 5, error: 'list-value-required', field: 'bought', column: 'f.bought' },
  ]);
});

test('an import with new categories: only for who may change the list, which then has them', () => {
  const rows = [{ title: 'Tisch', category: 'Möbel', values: { bought: '2026-03-01' } }];
  assert.deepEqual(checkListImport(importList(), rows, { newCategories: ['Möbel'], canChange: false }), { ok: false, error: 'list-import-new-names' });
  const r = checkListImport(importList(), rows, { newCategories: ['Möbel', 'zelte'], canChange: true });
  assert.ok(r.ok);
  assert.deepEqual(r.list.categories, ['Zelte', 'Möbel']);
  assert.equal(r.changesList, true);
  assert.equal(r.refused, 0);
});
