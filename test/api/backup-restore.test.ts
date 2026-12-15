import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { sql } from 'drizzle-orm';
import {
  RESTORE_LEAVES_OUT, askedIds, clearRestoreSources, linksInto, loadedDbName, parseLoadedComment, partsOf, registerRestoreSource,
  restoreKind, restoreKinds, rowStatus, withDatabase, type Reference,
} from '../../apps/api/src/backup-restore';

const ORG = 'ee4993bf-1edf-4ba6-85e4-36cad089c945';
const ref = (child: string, column: string, parent: string, onDelete: string): Reference => ({ child, column, parent, onDelete });

const p = (t: string) => `public.${t}`;
const REFS: Reference[] = [
  ref(p('subprojects'), 'project_id', p('projects'), 'c'),
  ref(p('project_teams'), 'project_id', p('projects'), 'c'),
  ref(p('project_times'), 'project_id', p('projects'), 'n'),
  ref(p('project_times'), 'subproject_id', p('subprojects'), 'n'),
  ref(p('expenses'), 'subproject_id', p('subprojects'), 'n'),
  ref(p('projects'), 'customer_id', p('customers'), 'n'),
  ref(p('lists'), 'organization_id', p('organizations'), 'c'),
  ref(p('list_entries'), 'list_id', p('lists'), 'c'),
  ref(p('list_entry_interests'), 'entry_id', p('list_entries'), 'c'),
  ref(p('news_post_reads'), 'post_id', p('news_posts'), 'c'),
  ref('billing.project_rates', 'project_id', p('projects'), 'c'),
  ref('erp.orders', 'project_id', p('projects'), 'r'),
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
  const parts = (root: string) => partsOf(root, REFS, RESTORE_LEAVES_OUT).map((x) => x.table);
  assert.deepEqual(parts(p('projects')), [p('projects'), p('subprojects'), p('project_teams'), 'billing.project_rates']);
  assert.deepEqual(parts(p('lists')), [p('lists'), p('list_entries'), p('list_entry_interests')]);
  assert.deepEqual(parts(p('news_posts')), [p('news_posts')]);
  assert.equal(partsOf(p('lists'), REFS, RESTORE_LEAVES_OUT)[2].via?.parent, p('list_entries'));
  assert.deepEqual(partsOf(p('projects'), REFS, ['billing.project_rates']).map((x) => x.table), [p('projects'), p('subprojects'), p('project_teams')]);
});

test('the links its deletion cleared are set again, from tables that do not come back', () => {
  const links = linksInto([p('projects'), p('subprojects'), p('project_teams')], REFS).map((r) => `${r.child}.${r.column}`);
  assert.deepEqual(links, ['public.project_times.project_id', 'public.project_times.subproject_id', 'public.expenses.subproject_id']);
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

test('the kinds of a module: in its schema, their ids its own, beside the core ones', () => {
  clearRestoreSources();
  registerRestoreSource('cases', 'cases', 'cases', { kinds: [{ id: 'cases.case', table: 'cases', label: sql`t.reference_number`, caption: 'cases.restore.case', object: 'nav.cases', vault: 'cases.case' }], leaveOut: ['case_keys'] });
  assert.equal(restoreKind('cases.case')?.table, 'cases.cases');
  assert.equal(restoreKind('project')?.table, 'public.projects');
  assert.equal(restoreKind('nope'), null);
  assert.deepEqual(restoreKinds().map((k) => k.id), ['project', 'customer', 'list', 'news', 'flow', 'cases.case']);
  assert.throws(() => registerRestoreSource('hr', 'hr', 'hr', { kinds: [{ id: 'review', table: 'reviews', label: sql`t.year`, caption: 'x', object: 'nav.hr' }] }));
  assert.throws(() => registerRestoreSource('hr', 'hr', 'hr', { kinds: [{ id: 'hr.review', table: 'public.users', label: sql`t.year`, caption: 'x', object: 'nav.hr' }] }));
  clearRestoreSources();
});
