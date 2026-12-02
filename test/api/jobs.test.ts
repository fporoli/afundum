import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { JobsService, jobSwitchedOn, resultText } from '../../apps/api/src/jobs.service';

/** A pool whose advisory lock is free (or held elsewhere); counts locks and unlocks. */
function fakePool(free = true) {
  const calls = { lock: 0, unlock: 0, released: 0 };
  const pool = {
    connect: async () => ({
      query: async (text: string) => {
        if (text.includes('pg_try_advisory_lock')) { calls.lock++; return { rows: [{ locked: free }] }; }
        if (text.includes('pg_advisory_unlock')) { calls.unlock++; return { rows: [] }; }
        return { rows: [] };
      },
      release: () => { calls.released++; },
    }),
  };
  return { pool, calls };
}

/** A JobsService that schedules nothing (no database), with the pool for runs started by hand. */
function service(pool: unknown) {
  return new JobsService({ getDb: () => null, getPool: () => pool } as never);
}

test('a job runs under its lock, and its status says what it did', async () => {
  const { pool, calls } = fakePool();
  const jobs = service(pool);
  jobs.register({ name: 'core.sample', everyMs: 60_000, run: async () => 3 });
  assert.equal(await jobs.runNow('core.sample'), 'done');
  const [s] = jobs.list();
  assert.equal(s.scheduled, false); // offline: never on its own
  assert.equal(s.runs, 1);
  assert.equal(s.lastResult, '3');
  assert.equal(s.lastError, null);
  assert.ok(s.lastStartedAt && s.lastFinishedAt);
  assert.deepEqual(calls, { lock: 1, unlock: 1, released: 1 });
});

test('a lock held by another instance skips the turn without running', async () => {
  const { pool, calls } = fakePool(false);
  const jobs = service(pool);
  let ran = 0;
  jobs.register({ name: 'core.sample', everyMs: 60_000, run: async () => { ran++; } });
  assert.equal(await jobs.runNow('core.sample'), 'busy');
  assert.equal(ran, 0);
  assert.equal(jobs.list()[0].skipped, 1);
  assert.equal(calls.unlock, 0);
  assert.equal(calls.released, 1);
});

test('an instance job runs without a lock; a failure is recorded and cleared by the next success', async () => {
  const { pool, calls } = fakePool();
  const jobs = service(pool);
  let fail = true;
  jobs.register({ name: 'core.local', everyMs: 60_000, everyInstance: true, run: async () => { if (fail) throw new Error('disk gone'); return 'ok'; } });
  assert.equal(await jobs.runNow('core.local'), 'failed');
  assert.equal(jobs.list()[0].lastError, 'disk gone');
  assert.equal(jobs.list()[0].failures, 1);
  fail = false;
  assert.equal(await jobs.runNow('core.local'), 'done');
  assert.equal(jobs.list()[0].lastError, null);
  assert.equal(calls.lock, 0);
});

test('a job never runs twice at once', async () => {
  const jobs = service(null);
  let release!: () => void;
  jobs.register({ name: 'core.slow', everyMs: 60_000, run: () => new Promise<void>((r) => { release = r; }) });
  const first = jobs.runNow('core.slow');
  await new Promise((r) => setImmediate(r));
  assert.equal(await jobs.runNow('core.slow'), 'busy');
  release();
  assert.equal(await first, 'done');
});

test('names, intervals and duplicates are checked', async () => {
  const jobs = service(null);
  assert.throws(() => jobs.register({ name: 'nomodule', everyMs: 60_000, run: async () => {} }), /<module>\.<job>/);
  assert.throws(() => jobs.register({ name: 'core.fast', everyMs: 10, run: async () => {} }), /everyMs/);
  jobs.register({ name: 'core.once', everyMs: 60_000, run: async () => {} });
  assert.throws(() => jobs.register({ name: 'core.once', everyMs: 60_000, run: async () => {} }), /twice/);
  assert.equal(await jobs.runNow('core.unknown'), 'unknown');
});

test('switches: JOBS=off, JOBS_OFF by name, a job\'s own variable', () => {
  const def = { name: 'core.triggers', envSwitch: 'TRIGGERS' };
  assert.equal(jobSwitchedOn(def, {}), true);
  assert.equal(jobSwitchedOn(def, { JOBS: 'off' }), false);
  assert.equal(jobSwitchedOn(def, { JOBS_OFF: 'core.monitor, core.triggers' }), false);
  assert.equal(jobSwitchedOn(def, { JOBS_OFF: 'core.monitor' }), true);
  assert.equal(jobSwitchedOn(def, { TRIGGERS: 'off' }), false);
});

test('a result as the status shows it', () => {
  assert.equal(resultText(2), '2');
  assert.equal(resultText([1, 2]), '2');
  assert.equal(resultText({ a: 1 }), null);
  assert.equal(resultText(undefined), null);
  assert.equal(resultText('x'.repeat(200))?.length, 120);
});
