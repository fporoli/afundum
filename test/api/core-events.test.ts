import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { CORE_EVENT_TYPES, MAX_ATTEMPTS, clearEventHandlers, registerEventHandlers, retryDelayMinutes, subscribersOf, type CoreEvent } from '../../apps/api/src/core-events';
import { CoreEventsService } from '../../apps/api/src/core-events.service';

const dialect = new PgDialect();
const ORG = '11111111-1111-1111-1111-111111111111';
const PERIOD = '22222222-2222-2222-2222-222222222222';
const USER = '33333333-3333-3333-3333-333333333333';

beforeEach(() => clearEventHandlers());

/** A database that answers the outbox's queries: `due` for the SELECT, module switches per organization. */
function fakeDb(opts: { due?: Record<string, unknown>[]; modules?: Record<string, boolean> } = {}) {
  const queries: { sql: string; params: unknown[] }[] = [];
  const db = {
    execute: async (q: SQL) => {
      const query = dialect.sqlToQuery(q);
      queries.push(query);
      if (query.sql.includes('FROM core_events') && query.sql.trimStart().startsWith('SELECT')) return { rows: opts.due ?? [] };
      if (query.sql.includes("settings -> 'modules'")) return { rows: [{ modules: opts.modules ?? {}, licenses: null, lapsed: null }] };
      return { rows: [] };
    },
  };
  return { db, queries };
}

function service(db: unknown) {
  const ignore = {} as never;
  return new CoreEventsService({ getDb: () => db } as never, ignore, ignore, ignore);
}

const row = (pending: string[], attempts = 0) => ({
  id: 'e1', organization_id: ORG, type: 'timesheet.approved', record_table: 'timesheet_periods', record_id: PERIOD,
  user_id: USER, actor_user_id: null, occurred_at: '2026-12-03T10:00:00.000Z', pending, attempts,
});

test('a subscriber names known events only, each once', () => {
  assert.throws(() => registerEventHandlers('notes', null, { 'timesheet.aproved': async () => {} }), /unknown core event timesheet\.aproved/);
  registerEventHandlers('notes', null, { 'timesheet.approved': async () => {} });
  assert.throws(() => registerEventHandlers('notes', null, { 'timesheet.approved': async () => {} }), /twice/);
  assert.deepEqual(subscribersOf('timesheet.approved').map((s) => s.name), ['notes']);
  for (const [type, table] of Object.entries(CORE_EVENT_TYPES)) assert.match(`${type} ${table}`, /^[a-z]+\.[a-z-]+ [a-z_]+$/);
});

test('nothing is written for an event nobody subscribes to; else ids and the subscribers to tell', async () => {
  const { db, queries } = fakeDb();
  const svc = service(db);
  await svc.emit(db as never, { type: 'timesheet.submitted', organizationId: ORG, recordId: PERIOD, userId: USER, actorUserId: USER });
  assert.equal(queries.length, 0);
  registerEventHandlers('notes', 'notes', { 'timesheet.submitted': async () => {} });
  registerEventHandlers('billing', 'billing', { 'timesheet.submitted': async () => {} });
  await svc.emit(db as never, { type: 'timesheet.submitted', organizationId: ORG, recordId: PERIOD, userId: USER, actorUserId: USER });
  assert.equal(queries.length, 1);
  assert.match(queries[0].sql, /^\s*INSERT INTO core_events/);
  assert.ok(queries[0].params.includes('timesheet_periods'));
  assert.ok(queries[0].params.includes('{notes,billing}'));
});

test('delivery tells each subscriber the event and marks it done', async () => {
  const got: CoreEvent[] = [];
  registerEventHandlers('notes', 'notes', { 'timesheet.approved': async (_db, e) => { got.push(e); } });
  const { db, queries } = fakeDb({ due: [row(['notes'])] });
  assert.equal(await service(db).deliver(), '1 events, 1 delivered, 0 failed');
  assert.deepEqual(got, [{
    id: 'e1', type: 'timesheet.approved', organizationId: ORG, recordTable: 'timesheet_periods', recordId: PERIOD,
    userId: USER, actorUserId: null, occurredAt: '2026-12-03T10:00:00.000Z',
  }]);
  const update = queries.find((q) => q.sql.startsWith('UPDATE core_events'))!;
  assert.match(update.sql, /done_at = now\(\)/);
  assert.deepEqual(update.params.slice(0, 2), ['{}', 1]);
});

test('a failing subscriber is tried again later, the others are not told twice', async () => {
  let notes = 0;
  registerEventHandlers('notes', 'notes', { 'timesheet.approved': async () => { notes++; } });
  registerEventHandlers('billing', 'billing', { 'timesheet.approved': async () => { throw new Error('down'); } });
  const { db, queries } = fakeDb({ due: [row(['notes', 'billing'])] });
  assert.equal(await service(db).deliver(), '1 events, 1 delivered, 1 failed');
  assert.equal(notes, 1);
  const update = queries.find((q) => q.sql.startsWith('UPDATE core_events'))!;
  assert.match(update.sql, /next_attempt_at = now\(\) \+ make_interval/);
  assert.deepEqual(update.params, ['{billing}', 1, 1, 'e1']);
});

test('after the last try it is given up; a module that is off or a plugin gone is not told', async () => {
  registerEventHandlers('billing', 'billing', { 'timesheet.approved': async () => { throw new Error('down'); } });
  let notes = 0;
  // A module the core knows (a plugin's is registered when it loads): `news`, switched off below.
  registerEventHandlers('notes', 'news', { 'timesheet.approved': async () => { notes++; } });
  const last = fakeDb({ due: [row(['billing'], MAX_ATTEMPTS - 1)] });
  await service(last.db).deliver();
  const update = last.queries.find((q) => q.sql.startsWith('UPDATE core_events'))!;
  assert.match(update.sql, /done_at = now\(\)/);
  assert.deepEqual(update.params.slice(0, 2), ['{billing}', MAX_ATTEMPTS], 'who never got it stays named');
  const off = fakeDb({ due: [row(['notes', 'gone'])], modules: { news: false } });
  assert.equal(await service(off.db).deliver(), '1 events, 0 delivered, 0 failed');
  assert.equal(notes, 0);
});

test('retries wait 1, 2, 4, ... minutes, at most six hours', () => {
  assert.deepEqual([1, 2, 3, 4, 10, 20].map(retryDelayMinutes), [1, 2, 4, 8, 360, 360]);
});
