import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { historyEntries, historyValue, idsIn, registerHistorySource } from '../../apps/api/src/history';
import { HistoryController } from '../../apps/api/src/history.controller';
import { VersionsService } from '../../apps/api/src/versions.service';
import type { AuthenticatedRequest } from '../../apps/api/src/jwt.guard';

const ORG = '11111111-1111-4111-8111-111111111111';
const REC = '22222222-2222-4222-8222-222222222222';
const ANNA = '33333333-3333-4333-8333-333333333333';
const BEN = '44444444-4444-4444-8444-444444444444';

const entry = (version: number, action: string, by: string | null, record: unknown, at = `2026-11-0${version}T10:00:00.000Z`) =>
  ({ version, action, actioned_by_user_uuid: by, actioned_date: at, record });

test('historyEntries: newest first, only the shown fields, an update against the value before', () => {
  const entries = historyEntries([
    entry(1, 'insert', ANNA, { id: REC, name: 'Alpha', city: 'Bern', secret: 'x', notes: '' }),
    entry(2, 'update', BEN, { id: REC, name: 'Alpha', city: 'Basel', secret: 'y' }),
    entry(3, 'update_delta', ANNA, { secret: 'z' }),
    entry(4, 'update_delta', ANNA, { name: 'Beta' }),
    entry(5, 'delete', BEN, { id: REC }),
  ], ['name', 'city', 'notes']);
  assert.deepEqual(entries.map((e) => [e.version, e.action, e.by]), [[5, 'delete', BEN], [4, 'update', ANNA], [2, 'update', BEN], [1, 'insert', ANNA]]);
  // The insert lists what it set (an empty value is none); a delete changes nothing shown.
  assert.deepEqual(entries[3].changes, [{ field: 'name', from: null, to: 'Alpha' }, { field: 'city', from: null, to: 'Bern' }]);
  assert.deepEqual(entries[2].changes, [{ field: 'city', from: 'Bern', to: 'Basel' }]);
  assert.deepEqual(entries[1].changes, [{ field: 'name', from: 'Alpha', to: 'Beta' }]);
  assert.deepEqual(entries[0].changes, []);
  // Entry 3 changed only a field not shown: left out, and its value never appears.
  assert.ok(!JSON.stringify(entries).includes('"z"') && !JSON.stringify(entries).includes('secret'));
});

test('historyValue: plain values and lists as they are, objects (a sealed value) hidden', () => {
  assert.equal(historyValue('a'), 'a');
  assert.equal(historyValue(0), 0);
  assert.equal(historyValue(false), false);
  assert.equal(historyValue(''), null);
  assert.equal(historyValue(undefined), null);
  assert.deepEqual(historyValue(['a', 2]), ['a', '2']);
  assert.deepEqual(historyValue({ v: 1, ks: 'local', ct: 'secret' }), { hidden: true });
  assert.deepEqual(historyValue([{ a: 1 }]), { hidden: true });
  // A hidden value that changes still shows as a change, never with its content.
  const [e] = historyEntries([entry(1, 'insert', null, { x: { ct: 'a' } }), entry(2, 'update', null, { x: { ct: 'b' } })], ['x']);
  assert.deepEqual(e.changes, [{ field: 'x', from: { hidden: true }, to: { hidden: true } }]);
});

test('idsIn: the ids named in these fields, values and lists', () => {
  const entries = historyEntries([
    entry(1, 'insert', ANNA, { owner: ANNA, teams: [BEN], name: REC }),
    entry(2, 'update', ANNA, { owner: BEN, teams: [], name: REC }),
  ], ['owner', 'teams', 'name']);
  assert.deepEqual(idsIn(entries, ['owner', 'teams']).sort(), [ANNA, BEN].sort());
});

/** A database answering the access checks (one role here) and the record's history. */
function fakeDb(history: unknown[]) {
  const text = (q: any): string => (q?.queryChunks ?? []).map((c: any) => (Array.isArray(c?.value) ? c.value.join('') : text(c))).join('');
  return {
    execute: async (q: unknown) => {
      const s = text(q);
      if (s.includes('membership_roles')) return { rows: [{ name: 'member' }] };
      if (s.includes('FROM versions')) return { rows: [{ id: REC, history }] };
      return { rows: [] };
    },
  };
}

const req = (sub: string) => ({ user: { kind: 'local', sub } }) as unknown as AuthenticatedRequest;

function controller(history: unknown[], names: Record<string, string> = {}) {
  const db = fakeDb(history);
  const versions = new VersionsService({ getDb: () => db });
  const people = { names: async (_db: unknown, _org: string, ids: readonly string[]) => new Map(ids.filter((id) => names[id]).map((id) => [id, names[id]])) };
  return new HistoryController({ getDb: () => db } as never, versions, people as never);
}

const seen: string[] = [];
registerHistorySource({
  table: 'test_things',
  fields: ['name', 'owner'],
  people: ['owner'],
  access: async (_db, q) => { seen.push(q.id); return q.userId === ANNA; },
});

test('the endpoint shows a registered table to whom its source lets see the record, with the names it names', async () => {
  const c = controller([entry(1, 'insert', ANNA, { name: 'A', owner: BEN, hidden_field: 'no' })], { [ANNA]: 'Anna', [BEN]: 'Ben' });
  const r = await c.history(ORG, 'test_things', REC, req(ANNA));
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.entries[0].changes, [{ field: 'name', from: null, to: 'A' }, { field: 'owner', from: null, to: BEN }]);
  assert.deepEqual(r.names, { [ANNA]: 'Anna', [BEN]: 'Ben' });
  assert.ok(seen.includes(REC));
});

test('the endpoint refuses whom the source refuses, an unknown table and a bad id alike', async () => {
  const c = controller([entry(1, 'insert', ANNA, { name: 'A' })]);
  assert.deepEqual(await c.history(ORG, 'test_things', REC, req(BEN)), { ok: false, error: 'forbidden' });
  assert.deepEqual(await c.history(ORG, 'users', REC, req(ANNA)), { ok: false, error: 'forbidden' });
  assert.deepEqual(await c.history(ORG, 'test_things', 'nope', req(ANNA)), { ok: false, error: 'forbidden' });
  assert.deepEqual(await c.history(ORG, 'test_things', REC, {} as AuthenticatedRequest), { ok: false, error: 'forbidden' });
});

test('registering a table twice, or a name that is not a table, fails', () => {
  assert.throws(() => registerHistorySource({ table: 'test_things', fields: [], access: async () => true }), /twice/);
  assert.throws(() => registerHistorySource({ table: 'a; drop', fields: [], access: async () => true }), /must be/);
});
