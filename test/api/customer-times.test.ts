import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { monthRange, splitCustomerTimes, validMonth, type CustomerTimeRow } from '../../apps/api/src/customer-times';

const row = (over: Partial<CustomerTimeRow>): CustomerTimeRow => ({
  id: 'e', user_id: 'u-other', user_name: 'Other', project_id: 'p1', project_name: 'Alpha', project_owner_id: null,
  subproject_id: null, subproject_name: null, subproject_owner_id: null, day: '2026-11-03',
  start_time: '2026-11-03T08:00:00Z', end_time: '2026-11-03T10:00:00Z', minutes: '120', description: 'Analyse', comment: null, ...over,
});

test('customer times: a month and its range, December into January', () => {
  assert.equal(validMonth('2026-11'), '2026-11');
  assert.equal(validMonth('2026-13'), null);
  assert.equal(validMonth("2026-11' OR 1=1"), null);
  assert.deepEqual(monthRange('2026-11'), { from: '2026-11-01', to: '2026-12-01' });
  assert.deepEqual(monthRange('2026-12'), { from: '2026-12-01', to: '2027-01-01' });
});

test('customer times: names only for whom the caller sees, the rest summed without texts', () => {
  const rows = [
    row({ id: 'own', user_id: 'me', user_name: 'Me' }),
    row({ id: 'line', user_id: 'u-line', user_name: 'Line' }),
    row({ id: 'hidden-1', minutes: 30, description: 'Geheim' }),
    row({ id: 'hidden-2', minutes: 45, subproject_id: 's1', subproject_name: 'Teil' }),
    row({ id: 'led', project_id: 'p2', project_name: 'Beta', project_owner_id: 'me', user_name: 'Led' }),
    row({ id: 'sub-led', project_id: 'p3', project_name: 'Gamma', subproject_id: 's3', subproject_name: 'Fall', subproject_owner_id: 'me', comment: 'Notiz', description: null }),
  ];
  const r = splitCustomerTimes(rows, 'me', ['u-line']);
  assert.deepEqual(r.entries.map((e) => e.id), ['own', 'line', 'led', 'sub-led']);
  assert.equal(r.entries[3].text, 'Notiz');
  assert.deepEqual(r.others, [
    { projectId: 'p1', projectName: 'Alpha', subprojectId: null, subprojectName: null, minutes: 30, entries: 1 },
    { projectId: 'p1', projectName: 'Alpha', subprojectId: 's1', subprojectName: 'Teil', minutes: 45, entries: 1 },
  ]);
  assert.ok(!JSON.stringify(r.others).includes('Geheim') && !JSON.stringify(r.others).includes('Other'));
  assert.equal(r.minutes, 120 * 4 + 30 + 45);
  // Whoever sees everyone's project time sees every name.
  assert.equal(splitCustomerTimes(rows, 'me', 'all').others.length, 0);
});
