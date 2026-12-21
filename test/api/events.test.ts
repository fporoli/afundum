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

test('a module\'s audiences (a club\'s Gruppen): a leader sets dates for those they lead, every one of them', () => {
  const g1 = 'club:group:11111111-1111-4111-8111-111111111111';
  const g2 = 'club:group:22222222-2222-4222-8222-222222222222';
  const leader = rights({ ownRefs: new Set([g1]) });
  assert.equal(maySetEvent(leader, [], [g1]), true);
  assert.equal(maySetEvent(leader, [], [g1, g2]), false);
  // Not for everyone: a date with neither teams nor audiences is `all`'s.
  assert.equal(maySetEvent(leader, [], []), false);
  assert.equal(maySetEvent(rights({ all: true }), [], [g2]), true);
});

test('a date for an audience is for whose people are in it; a date with neither teams nor audiences for everyone', () => {
  const g1 = 'club:group:11111111-1111-4111-8111-111111111111';
  const g2 = 'club:group:22222222-2222-4222-8222-222222222222';
  const member = rights({ mine: { persons: new Set(['club:person:x']), audiences: new Set([g1]), leads: new Set() } });
  assert.equal(invitedTo(member, [], [g1]), true);
  assert.equal(invitedTo(member, [], [g2]), false);
  assert.equal(invitedTo(member, [], []), true);
  // Teams and audiences together: either one is enough.
  assert.equal(invitedTo(rights({ myTeams: new Set(['a']) }), ['a'], [g2]), true);
});
