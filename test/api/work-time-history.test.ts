import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { changeInPeriod, sessionChanges, type SessionVersionEntry } from '../../apps/api/src/work-time-history';
import { lateReasonOf } from '../../apps/api/src/work-time.controller';

const added: SessionVersionEntry = {
  action: 'insert', actioned_by_user_uuid: 'ueli', actioned_date: '2026-11-03T08:00:00.000Z',
  record: { user_id: 'ueli', organization_id: 'org', check_in: '2026-11-02T07:00:00.000Z', check_out: '2026-11-02T16:00:00.000Z', comment: null, home_office: false },
};

test('a session\'s history: added, changed (before and after), deleted, with the late reasons', () => {
  const changes = sessionChanges('s1', [
    added,
    { action: 'update_delta', actioned_by_user_uuid: 'marco', actioned_date: '2026-11-12T09:00:00.000Z', record: { check_out: '2026-11-02T17:00:00.000Z', late_reason: 'Forgot to check out' } },
    { action: 'update_delta', actioned_by_user_uuid: 'ueli', actioned_date: '2026-11-12T09:05:00.000Z', record: { comment: null } },
    { action: 'delete', actioned_by_user_uuid: 'marco', actioned_date: '2026-11-20T10:00:00.000Z', record: { ...added.record, check_out: '2026-11-02T17:00:00.000Z', late_reason: 'Booked twice' } },
  ]);
  assert.deepEqual(changes.map((c) => [c.action, c.byUserId, c.lateReason]), [
    ['added', 'ueli', null],
    ['changed', 'marco', 'Forgot to check out'],
    ['deleted', 'marco', 'Booked twice'],
  ], 'a change of nothing shown is left out');
  assert.equal(changes[1].before?.checkOut, '2026-11-02T16:00:00.000Z');
  assert.equal(changes[1].after?.checkOut, '2026-11-02T17:00:00.000Z');
  assert.equal(changes[2].after, null);
  assert.equal(changes[2].before?.checkOut, '2026-11-02T17:00:00.000Z', 'the deleted session as it was');
});

test('a change belongs to the days its session started on, before or after it moved', () => {
  const [moved] = sessionChanges('s2', [added, { action: 'update_delta', actioned_by_user_uuid: 'ueli', actioned_date: '2026-12-02T08:00:00.000Z', record: { check_in: '2026-12-01T07:00:00.000Z', check_out: '2026-12-01T16:00:00.000Z' } }]).slice(1);
  const day = (i: string) => i.slice(0, 10);
  assert.equal(changeInPeriod(moved, '2026-11-01', '2026-11-30', day), true, 'November: where it was');
  assert.equal(changeInPeriod(moved, '2026-12-01', '2026-12-31', day), true, 'December: where it went');
  assert.equal(changeInPeriod(moved, '2026-10-01', '2026-10-31', day), false);
});

test('a late reason is trimmed, at most 500 characters', () => {
  assert.equal(lateReasonOf('  Forgot  '), 'Forgot');
  assert.equal(lateReasonOf('   '), null);
  assert.equal(lateReasonOf(undefined), null);
  assert.equal(lateReasonOf('x'.repeat(501)), 'too-long');
});
