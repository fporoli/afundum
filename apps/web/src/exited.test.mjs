import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { exitedCount, withoutExited } from './exited.ts';

const people = [{ id: 'a' }, { id: 'b', exited: true }, { id: 'c', exited: false }, { id: 'd', exited: true }];

test('who left leaves the list unless asked for', () => {
  assert.deepEqual(withoutExited(people, false).map((p) => p.id), ['a', 'c']);
  assert.deepEqual(withoutExited(people, true).map((p) => p.id), ['a', 'b', 'c', 'd']);
  assert.equal(exitedCount(people), 2);
});

test('the person a picker shows stays, even after they left', () => {
  assert.deepEqual(withoutExited(people, false, (p) => p.id === 'd').map((p) => p.id), ['a', 'c', 'd']);
});
