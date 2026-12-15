import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  askedIds, linksInto, loadedDbName, parseLoadedComment, partsOf, rowStatus, withDatabase, type Reference,
} from '../../apps/api/src/backup-restore';

const ORG = 'ee4993bf-1edf-4ba6-85e4-36cad089c945';
const ref = (child: string, column: string, parent: string, onDelete: string): Reference => ({ child, column, parent, onDelete });

const REFS: Reference[] = [
  ref('subprojects', 'project_id', 'projects', 'c'),
  ref('project_teams', 'project_id', 'projects', 'c'),
  ref('project_times', 'project_id', 'projects', 'n'),
  ref('project_times', 'subproject_id', 'subprojects', 'n'),
  ref('expenses', 'subproject_id', 'subprojects', 'n'),
  ref('projects', 'customer_id', 'customers', 'n'),
  ref('lists', 'organization_id', 'organizations', 'c'),
  ref('list_entries', 'list_id', 'lists', 'c'),
  ref('list_entry_interests', 'entry_id', 'list_entries', 'c'),
  ref('news_post_reads', 'post_id', 'news_posts', 'c'),
  ref('orders', 'project_id', 'projects', 'r'),
];

test('the loaded backup: its database, and its comment only for this organization and while its time is not up', () => {
  assert.equal(loadedDbName(ORG), 'worktime_org_ee4993bf');
  const now = Date.parse('2026-12-15T12:00:00Z');
  assert.deepEqual(parseLoadedComment(`org-backup ${ORG} 20261215T014002Z until 2026-12-22T02:19:02Z`, ORG, now),
    { stamp: '20261215T014002Z', until: '2026-12-22T02:19:02.000Z' });
  assert.equal(parseLoadedComment(`org-backup ${ORG} 20261215T014002Z until 2026-12-15T11:59:59Z`, ORG, now), null);
  assert.equal(parseLoadedComment(`org-backup 368dfc4a-0000-4000-8000-000000000000 20261215T014002Z until 2026-12-22T02:19:02Z`, ORG, now), null);
  assert.equal(parseLoadedComment(null, ORG, now), null);
  assert.equal(parseLoadedComment('something else', ORG, now), null);
});

test('the loaded backup is reached with the same connection, another database', () => {
  assert.equal(withDatabase('postgres://worktime:secret@pg:5432/worktime?sslmode=disable', 'worktime_org_ee4993bf'),
    'postgres://worktime:secret@pg:5432/worktime_org_ee4993bf?sslmode=disable');
});

test('a kind brings what its deletion took along, parents first, less what it leaves out', () => {
  assert.deepEqual(partsOf('projects', REFS).map((p) => p.table), ['projects', 'subprojects', 'project_teams']);
  assert.deepEqual(partsOf('lists', REFS).map((p) => p.table), ['lists', 'list_entries', 'list_entry_interests']);
  assert.deepEqual(partsOf('news_posts', REFS).map((p) => p.table), ['news_posts']);
  assert.equal(partsOf('lists', REFS)[2].via?.parent, 'list_entries');
});

test('the links its deletion cleared are set again, from tables that do not come back', () => {
  const links = linksInto(['projects', 'subprojects', 'project_teams'], REFS).map((r) => `${r.child}.${r.column}`);
  assert.deepEqual(links, ['project_times.project_id', 'project_times.subproject_id', 'expenses.subproject_id']);
});

test('a thing in the backup is missing today, changed since, or the same (keys in any order)', () => {
  assert.equal(rowStatus({ id: 1, name: 'A' }, undefined), 'missing');
  assert.equal(rowStatus({ id: 1, name: 'A', x: { b: 1, a: 2 } }, { x: { a: 2, b: 1 }, name: 'A', id: 1 }), 'same');
  assert.equal(rowStatus({ id: 1, name: 'A' }, { id: 1, name: 'B' }), 'changed');
});

test('the ids asked for are uuids, each once, not too many', () => {
  assert.deepEqual(askedIds([ORG, ORG]), [ORG]);
  assert.equal(askedIds([]), null);
  assert.equal(askedIds(['x']), null);
  assert.equal(askedIds(ORG), null);
  assert.equal(askedIds(Array.from({ length: 101 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`)), null);
});
