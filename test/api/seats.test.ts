import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { CORE_LICENSE, SEAT_READ_ONLY_KEEPS, liftsSeatLimit, seatLicenseIds, seatLimit, seatsFit, withSeatReadOnly } from '../../apps/api/src/seats';
import { registerModule } from '../../packages/shared/src/modules';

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

test('a licensed module declared `seats` lifts the limit as `core` does; others do not', () => {
  const catalogue = [
    { id: 'club', caption: 'm', defaultEnabled: false, objects: [], licensed: true, seats: true },
    { id: 'cases', caption: 'm', defaultEnabled: false, objects: [], licensed: true },
  ];
  assert.deepEqual(seatLicenseIds(catalogue), [CORE_LICENSE, 'club']);
  assert.equal(liftsSeatLimit(['club'], catalogue), true);
  assert.equal(liftsSeatLimit(['core'], catalogue), true);
  assert.equal(liftsSeatLimit(['cases'], catalogue), false);
  assert.equal(liftsSeatLimit(null, catalogue), false);
});

test('only a licensed module may lift the limit', () => {
  assert.throws(() => registerModule({ id: 'freeSeats', caption: 'm', defaultEnabled: false, objects: [], seats: true }));
});
