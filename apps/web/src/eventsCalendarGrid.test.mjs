import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, matchesFilter, monthGrid } from './eventsCalendarGrid.ts';

test('a month is whole weeks from Monday', () => {
  const dec = monthGrid('2026-12');
  assert.equal(dec[0], '2026-11-30');
  assert.equal(dec.at(-1), '2027-01-03');
  assert.equal(dec.length, 35);
  // February 2027 starts on a Monday and ends on a Sunday: four weeks.
  assert.deepEqual([monthGrid('2027-02')[0], monthGrid('2027-02').length], ['2027-02-01', 28]);
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(addMonths('2027-01', -1), '2026-12');
});

test('the filter: a team sees its dates and everyone\'s, a person the dates they are for', () => {
  const forTeam = { teams: [{ id: 't1' }], invitees: [{ userId: 'u1' }] };
  const forAll = { teams: [], invitees: [{ userId: 'u1' }, { userId: 'u2' }] };
  const none = { teamIds: [], userIds: [] };
  assert.ok(matchesFilter(forTeam, none));
  assert.ok(matchesFilter(forTeam, { teamIds: ['t1'], userIds: [] }));
  assert.ok(!matchesFilter(forTeam, { teamIds: ['t2'], userIds: [] }));
  assert.ok(matchesFilter(forAll, { teamIds: ['t2'], userIds: [] }));
  assert.ok(matchesFilter(forTeam, { teamIds: [], userIds: ['u1'] }));
  assert.ok(!matchesFilter(forTeam, { teamIds: [], userIds: ['u2'] }));
  // Without invitees (a date the caller may not edit) a person's filter does not show it.
  assert.ok(!matchesFilter({ teams: [] }, { teamIds: [], userIds: ['u1'] }));
});

test('the filter: a module\'s audience (a club\'s Gruppe) filters as a team does', () => {
  const forGroup = { teams: [], audiences: [{ ref: 'club:group:g1' }] };
  assert.ok(matchesFilter(forGroup, { teamIds: ['club:group:g1'], userIds: [] }));
  assert.ok(!matchesFilter(forGroup, { teamIds: ['club:group:g2'], userIds: [] }));
  // A date for everyone (no teams, no audiences) is every group's.
  assert.ok(matchesFilter({ teams: [], audiences: [] }, { teamIds: ['club:group:g2'], userIds: [] }));
});
