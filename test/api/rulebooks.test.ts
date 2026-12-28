import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HttpException } from '@nestjs/common';
import { rulebooks } from '@apensum/shared/country';
import { RulebooksController, monthRange } from '../../apps/api/src/rulebooks.controller';
import { RulebooksService } from '../../apps/api/src/rulebooks.service';

const book = rulebooks('CH')[0];
const person = { id: 'u1', name: 'Lea', birthDate: '2009-05-01' };

/** A database whose every query answers with `rows`. */
function db(rows: unknown[]) {
  const query: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve(rows).then(ok) };
  for (const step of ['from', 'where']) query[step] = () => query;
  return { select: () => query };
}

function service(chatTarget: () => Promise<never>) {
  const workTime = {
    settings: async () => ({ legalMaxWeeklyMinutes: 2700 }),
    timeZone: async () => 'Europe/Zurich',
    weekPlan: async () => ({ holidays: new Map(), scheduledMinutes: () => 0 }),
  };
  return new RulebooksService({ chatTarget } as never, {} as never, workTime as never);
}

const sunday = [{ start: '2026-03-15T09:00:00Z', end: '2026-03-15T13:00:00Z' }];

test('monthRange: whole months only', () => {
  assert.deepEqual(monthRange('2026-12'), { from: '2026-12-01', toExclusive: '2027-01-01' });
  for (const bad of ['2026-13', '2026-1', '', undefined, 5]) assert.equal(monthRange(bad), null);
});

test('without a text no AI is asked, and the Sunday stays unclear', async () => {
  const svc = service(async () => assert.fail('asked the AI'));
  const r = await svc.check(db(sunday) as never, 'org', 'me', book, person, '2026-03-01', '2026-04-01', '');
  assert.equal(r.aiError, null);
  assert.deepEqual(r.verdicts.map((v) => [v.rule, v.status, v.days]), [['arg31-4-sunday', 'unclear', ['2026-03-15']]]);
  assert.deepEqual(r.days, [{ date: '2026-03-15', sessions: [{ start: '10:00', end: '14:00' }], worked: 240 }]);
});

test('a refusal of the AI or its budget: the times are judged all the same, with the reason', async () => {
  const before = { ...process.env };
  Object.assign(process.env, { AZURE_OPENAI_ENDPOINT: 'https://x1.openai.azure.com', AZURE_OPENAI_KEY: 'k', AZURE_OPENAI_DEPLOYMENT: 'd' });
  try {
    const svc = service(async () => { throw new HttpException('ai-org-limit-reached', 429); });
    const r = await svc.check(db(sunday) as never, 'org', 'me', book, person, '2026-03-01', '2026-04-01', 'Lehre');
    assert.ok(r.aiError);
    assert.equal(r.verdicts.length, 1);
  } finally {
    process.env = before;
  }
});

test('only people the caller may know the age of; the audit log says only that a check ran', async () => {
  const audits: unknown[][] = [];
  let checks = 0;
  const svc = {
    people: async () => ({ callerId: 'me', people: [person] }),
    check: async () => { checks++; return { known: { training: { value: 'none', quote: 'keine Lehre' } }, aiError: null, verdicts: [], checkedDays: 1, days: [] }; },
  };
  const country = { getDb: () => ({ select: () => ({ from: () => ({ where: async () => [{ country: 'CH' }] }) }), execute: async () => ({ rows: [{ country: 'CH' }] }) }) };
  const controller = new RulebooksController(country as never, svc as never, { record: async (...a: unknown[]) => { audits.push(a); } } as never);
  const req = {} as never;
  assert.deepEqual(await controller.list('org', req, '2026-03'), { ok: true, rulebooks: [{ key: 'youngWorkers', people: [{ id: 'u1', name: 'Lea' }] }] });
  assert.equal((await controller.check('org', 'youngWorkers', req, { userId: 'u2', month: '2026-03' }) as { error?: string }).error, 'unknown-user');
  assert.equal((await controller.check('org', 'nope', req, { userId: 'u1', month: '2026-03' }) as { error?: string }).error, 'unknown-rulebook');
  assert.equal(checks, 0);
  assert.equal((await controller.check('org', 'youngWorkers', req, { userId: 'u1', month: '2026-03', context: 'keine Lehre' })).ok, true);
  assert.deepEqual(audits, [['org', 'me', 'rulebook.check', 'user', 'u1']]);
});
