import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitRef } from '../../apps/api/src/event-audiences';
import { moveModuleRef } from '../../apps/api/src/org-move-sources';

test('a module\'s reference names the module and its key', () => {
  assert.deepEqual(splitRef('club:group:11111111-1111-4111-8111-111111111111'), { module: 'club', key: 'group:11111111-1111-4111-8111-111111111111' });
  assert.equal(splitRef('club:group:nope'), null);
  assert.equal(splitRef('group:11111111-1111-4111-8111-111111111111'), null);
});

test('moving an organization maps a reference to the new row of the module\'s table', () => {
  const old = '11111111-1111-4111-8111-111111111111';
  const now = '33333333-3333-4333-8333-333333333333';
  const asked: string[] = [];
  const id = (table: string, v: string) => { asked.push(`${table}/${v}`); return v === old ? now : null; };
  assert.equal(moveModuleRef(`club:group:${old}`, id), `club:group:${now}`);
  assert.equal(moveModuleRef(`club:person:${old}`, id), `club:person:${now}`);
  assert.deepEqual(asked, [`club.groups/${old}`, `club.persons/${old}`]);
  // One whose row did not move keeps its old id; anything else stays as it is.
  assert.equal(moveModuleRef('club:group:44444444-4444-4444-8444-444444444444', id), 'club:group:44444444-4444-4444-8444-444444444444');
  assert.equal(moveModuleRef(null, id), null);
});
