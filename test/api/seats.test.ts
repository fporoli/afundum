import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { CORE_LICENSE, SEAT_READ_ONLY_KEEPS, seatLimit, seatsFit, withSeatReadOnly } from '../../apps/api/src/seats';

// A hosted instance's free test (HOSTED_SEAT_LIMIT): up to that many active people without the license `core`.

test('the limit comes from HOSTED_SEAT_LIMIT only; without it (self-hosted, demo) there is none', () => {
  assert.equal(seatLimit({}), null);
  assert.equal(seatLimit({ HOSTED_SEAT_LIMIT: '5' }), 5);
  assert.equal(seatLimit({ HOSTED_SEAT_LIMIT: '0' }), null);
  assert.equal(seatLimit({ HOSTED_SEAT_LIMIT: 'many' }), null);
  assert.equal(CORE_LICENSE, 'core');
});

test('who fits: up to the limit, invitations sent counted when inviting; a license or no limit lets everyone in', () => {
  const s = { limit: 5, active: 4, pending: 1, licensed: false };
  assert.equal(seatsFit(s, 1), true, 'accepting the fifth');
  assert.equal(seatsFit(s, 1, true), false, 'a sixth invitation while one is out');
  assert.equal(seatsFit({ ...s, active: 5 }, 1), false);
  assert.equal(seatsFit({ ...s, active: 50, licensed: true }, 1), true);
  assert.equal(seatsFit({ limit: null, active: 50, pending: 0, licensed: false }, 1), true);
});

test('over the limit without a license everything reads only, but stamping, one\'s own time and ordering stay', () => {
  const ids = withSeatReadOnly(new Set(['nav.workTime:edit:own', 'nav.time:edit:own', 'nav.absences:edit:own', 'nav.users:edit:all', 'nav.orgSettings:edit:all', 'nav.flows:see:own']));
  assert.deepEqual([...ids].sort(), ['nav.absences:see:own', 'nav.flows:see:own', 'nav.orgSettings:edit:all', 'nav.time:edit:own', 'nav.users:see:all', 'nav.workTime:edit:own']);
  assert.ok(SEAT_READ_ONLY_KEEPS.includes('nav.workTime:edit:own'));
});
