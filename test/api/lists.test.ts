import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inListAudience, listRights } from '../../apps/api/src/lists.controller';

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
