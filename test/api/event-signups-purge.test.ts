import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { purgeCounts, purgeCutoffs } from '../../apps/api/src/event-signups-purge.service';

test('sign-ups go 30 days after their date, unconfirmed ones once their link ended', () => {
  const at = purgeCutoffs(new Date('2026-12-16T12:00:00Z'));
  assert.equal(at.ended, '2026-11-16T12:00:00.000Z');
  assert.equal(at.pending, '2026-12-14T12:00:00.000Z');
});

test('the audit log counts per date only those that had a seat or waited', () => {
  const counts = purgeCounts([
    { id: '1', organization_id: 'o', event_id: 'a', status: 'confirmed' },
    { id: '2', organization_id: 'o', event_id: 'a', status: 'waiting' },
    { id: '3', organization_id: 'o', event_id: 'a', status: 'pending' },
    { id: '4', organization_id: 'o', event_id: 'b', status: 'pending' },
    { id: '5', organization_id: 'p', event_id: 'c', status: 'cancelled' },
  ]);
  assert.deepEqual([...counts], [['a', { orgId: 'o', count: 2 }], ['c', { orgId: 'p', count: 1 }]]);
});
