import { test } from 'node:test';
import assert from 'node:assert/strict';
import { invitedTo, maySetEvent, type Rights } from '../../apps/api/src/events.controller';

const rights = (r: Partial<Rights>): Rights => ({ see: true, all: false, ownTeams: new Set(), myTeams: new Set(), ...r });

test('a date for everyone is set by `all` only; a team lead sets dates for the teams they lead, every one of them', () => {
  assert.equal(maySetEvent(rights({ all: true }), []), true);
  assert.equal(maySetEvent(rights({ ownTeams: new Set(['a']) }), []), false);
  assert.equal(maySetEvent(rights({ ownTeams: new Set(['a']) }), ['a']), true);
  assert.equal(maySetEvent(rights({ ownTeams: new Set(['a']) }), ['a', 'b']), false);
  assert.equal(maySetEvent(rights({}), ['a']), false);
});

test('a date is for everyone, or for the members of its teams', () => {
  assert.equal(invitedTo(rights({}), []), true);
  assert.equal(invitedTo(rights({ myTeams: new Set(['a']) }), ['a', 'b']), true);
  assert.equal(invitedTo(rights({ myTeams: new Set(['c']) }), ['a', 'b']), false);
});
