import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HttpException } from '@nestjs/common';
import { rulebooks } from '@apensum/shared/country';
import { clock } from '../../apps/api/src/clock';
import { RulebookMonthsService, monthToCheck } from '../../apps/api/src/rulebook-months.service';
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
  Object.assign(process.env, { AZURE_OPENAI_ENDPOINT: 'https://x1.openai.azure.com', AZURE_OPENAI_KEY: 'k', AZURE_OPENAI_DEPLOYMENT: 'd', AI_MONTHLY_BUDGET_CHF: '10', AZURE_TRANSCRIBE_CHF_PER_HOUR: '1', AZURE_OPENAI_CHF_PER_1M_INPUT: '1', AZURE_OPENAI_CHF_PER_1M_OUTPUT: '1' });
  try {
    const svc = service(async () => { throw new HttpException('ai-org-limit-reached', 429); });
    const r = await svc.check(db(sunday) as never, 'org', 'me', book, person, '2026-03-01', '2026-04-01', 'Lehre');
    assert.equal(r.aiError, 'ai-org-limit-reached');
    assert.equal(r.verdicts.length, 1);
  } finally {
    process.env = before;
  }
});

test('only people the caller may know the age of; the audit log says only that a check ran', async () => {
  const audits: unknown[][] = [];
  let checks = 0;
  const svc = {
    people: async () => ({ callerId: 'me', people: [person] }), savedIds: async () => new Set(['u1']),
    saved: async () => null,
    check: async () => { checks++; return { known: { training: { value: 'none', quote: 'keine Lehre' } }, aiError: null, verdicts: [], checkedDays: 1, days: [] }; },
  };
  const country = { getDb: () => ({ select: () => ({ from: () => ({ where: async () => [{ country: 'CH' }] }) }), execute: async () => ({ rows: [{ country: 'CH' }] }) }) };
  const controller = new RulebooksController(country as never, svc as never, { record: async (...a: unknown[]) => { audits.push(a); } } as never, {} as never);
  const req = {} as never;
  assert.deepEqual(await controller.list('org', req, '2026-03'), { ok: true, rulebooks: [{ key: 'youngWorkers', people: [{ id: 'u1', name: 'Lea', saved: true }] }, { key: 'maternity', people: [{ id: 'u1', name: 'Lea', saved: true }] }] });
  assert.equal((await controller.check('org', 'youngWorkers', req, { userId: 'u2', month: '2026-03' }) as { error?: string }).error, 'unknown-user');
  assert.equal((await controller.check('org', 'nope', req, { userId: 'u1', month: '2026-03' }) as { error?: string }).error, 'unknown-rulebook');
  assert.equal(checks, 0);
  assert.equal((await controller.check('org', 'youngWorkers', req, { userId: 'u1', month: '2026-03', context: 'keine Lehre' })).ok, true);
  assert.deepEqual(audits, [['org', 'me', 'rulebook.check', 'user', 'u1']]);
});

const saved = { context: 'Keine Lehre, am 15. März 2026 bewilligt', known: { training: { value: 'none', quote: 'Keine Lehre' } }, confirmedOn: '2026-02-01' };

test('the saved text asks no AI again; another one does', async () => {
  const before = { ...process.env };
  Object.assign(process.env, { AZURE_OPENAI_ENDPOINT: 'https://x1.openai.azure.com', AZURE_OPENAI_KEY: 'k', AZURE_OPENAI_DEPLOYMENT: 'd', AI_MONTHLY_BUDGET_CHF: '10', AZURE_TRANSCRIBE_CHF_PER_HOUR: '1', AZURE_OPENAI_CHF_PER_1M_INPUT: '1', AZURE_OPENAI_CHF_PER_1M_OUTPUT: '1' });
  try {
    let asked = 0;
    const svc = service(async () => { asked++; throw new HttpException('ai-org-limit-reached', 429); });
    const same = await svc.check(db(sunday) as never, 'org', 'me', book, person, '2026-03-01', '2026-04-01', saved.context, saved);
    assert.deepEqual([asked, same.saved, same.known], [0, true, saved.known]);
    const other = await svc.check(db(sunday) as never, 'org', 'me', book, person, '2026-03-01', '2026-04-01', 'Lehre', saved);
    assert.deepEqual([asked, other.saved, other.known], [1, false, {}]);
    // The monthly pass has no caller and never asks.
    await svc.check(db(sunday) as never, 'org', null, book, person, '2026-03-01', '2026-04-01', 'Lehre', saved);
    assert.equal(asked, 1);
  } finally {
    process.env = before;
  }
});

test('saving: only of people the caller may see, only what the text says, and no record of what it was', async () => {
  const kept: unknown[][] = [];
  const written: unknown[] = [];
  const svc = {
    people: async () => ({ callerId: 'me', people: [person] }), savedIds: async () => new Set(['u1']),
    save: async (_db: unknown, ...a: unknown[]) => { kept.push(a); return 'row'; },
    forget: async () => null,
  };
  const country = { getDb: () => ({ select: () => ({ from: () => ({ where: async () => [{ country: 'CH' }] }) }), execute: async () => ({ rows: [{ country: 'CH' }] }) }) };
  const record = async (...a: unknown[]) => { written.push(a); };
  const controller = new RulebooksController(country as never, svc as never, { record } as never, { record } as never);
  const req = {} as never;
  const body = { month: '2026-03', context: saved.context, known: { ...saved.known, work: { value: 'nonsense', quote: 'Keine Lehre' }, schooling: { value: 'x', quote: 'steht nicht da' } } };
  assert.equal((await controller.save('org', 'youngWorkers', 'u2', req, body) as { error?: string }).error, 'unknown-user');
  assert.equal((await controller.save('org', 'youngWorkers', 'u1', req, { ...body, context: 'anderes' }) as { error?: string }).error, 'invalid-circumstances');
  assert.equal(kept.length, 0);
  assert.equal((await controller.save('org', 'youngWorkers', 'u1', req, body)).ok, true);
  assert.deepEqual(kept[0].slice(-2), [saved.context, saved.known]);
  assert.doesNotMatch(JSON.stringify(written), /Lehre|bewilligt|youngWorkers/);
  written.length = 0;
  await controller.forget('org', 'youngWorkers', 'u1', req, '2026-03');
  assert.equal(written.length, 0);
});

test('the monthly pass: the month before, from the 5th', () => {
  assert.equal(monthToCheck('2026-03-04'), null);
  assert.deepEqual(monthToCheck('2026-03-05'), { from: '2026-02-01', toExclusive: '2026-03-01' });
  assert.deepEqual(monthToCheck('2026-01-31'), { from: '2025-12-01', toExclusive: '2026-01-01' });
});

test('the monthly pass tells only of a finding, only who may see the person, and never what it is; one failure stops nobody', async () => {
  const people = ['a', 'b', 'c'].map((id) => ({ ...person, id, name: id.toUpperCase() }));
  const marked: string[] = [];
  const told: { recipientUserIds: string[]; sourceTableUuid: string }[] = [];
  const svc = {
    dropOutgrown: async () => 0,
    unchecked: async (_d: unknown, _o: unknown, b: { key: string }) => (b.key === 'youngWorkers' ? people : []),
    saved: async (_d: unknown, _o: unknown, _b: unknown, id: string) => { if (id === 'a') throw new Error('key lost'); return null; },
    check: async (_d: unknown, _o: unknown, callerId: unknown, _b: unknown, p: { id: string }) => {
      assert.equal(callerId, null);
      return { verdicts: [{ status: p.id === 'b' ? 'excepted' : 'unclear' }] };
    },
    readers: async () => new Map([['hr', new Set(['c'])], ['other', new Set(['b'])]]),
    markChecked: async (_d: unknown, _o: unknown, _b: unknown, id: string) => { marked.push(id); },
  };
  const orgs = { getDb: () => ({ select: () => ({ from: async () => [{ id: 'org', country: 'CH', timeZone: 'Europe/Zurich' }, { id: 'us', country: 'US', timeZone: 'America/New_York' }] }) }) };
  const pass = new RulebookMonthsService(orgs as never, svc as never, { notifyMany: async (n: never) => { told.push(n); } } as never);
  const now = clock.now;
  clock.now = () => new Date('2026-03-10T10:00:00Z');
  try {
    assert.equal(await pass.run(), 2);
  } finally {
    clock.now = now;
  }
  assert.deepEqual(marked, ['b', 'c']);
  assert.deepEqual(told.map((n) => [n.sourceTableUuid, n.recipientUserIds]), [['c', ['hr']]]);
  assert.doesNotMatch(JSON.stringify(told), /unclear|sunday/);
});

test('a rulebook people are told in: the audit log names nobody, and without a date nothing is kept', async () => {
  const audits: unknown[][] = [];
  const kept: unknown[] = [];
  const svc = {
    people: async () => ({ callerId: 'me', people: [{ ...person, birthDate: null }] }), saved: async () => null, savedIds: async () => new Set(['u1']),
    check: async () => ({ known: {}, verdicts: [] }), save: async (...a: unknown[]) => { kept.push(a); return 'row'; }, forget: async () => 'row',
  };
  const country = { getDb: () => ({ select: () => ({ from: () => ({ where: async () => [{ country: 'CH' }] }) }), execute: async () => ({ rows: [{ country: 'CH' }] }) }) };
  const versions: unknown[] = [];
  const controller = new RulebooksController(country as never, svc as never, { record: async (...a: unknown[]) => { audits.push(a); } } as never, { record: async (...a: unknown[]) => { versions.push(a); } } as never);
  const req = {} as never;
  const known = { nursing: { value: 'yes', quote: 'stillt' } };
  assert.equal((await controller.save('org', 'maternity', 'u1', req, { month: '2026-03', context: 'steht den ganzen Tag', known: { standing: { value: 'mostly', quote: 'steht den ganzen Tag' } } }) as { error?: string }).error, 'rulebook-date-missing');
  assert.equal(kept.length, 0);
  const context = 'Geburt am 1. März 2026, stillt';
  assert.equal((await controller.save('org', 'maternity', 'u1', req, { month: '2026-03', context, known: { ...known, birthDate: { value: '2026-03-01', quote: 'Geburt am 1. März 2026' } } })).ok, true);
  await controller.check('org', 'maternity', req, { userId: 'u1', month: '2026-03', context });
  await controller.forget('org', 'maternity', 'u1', req, '2026-03');
  assert.deepEqual(audits.map((a) => a.slice(2)), [['rulebook.save', 'organization', 'org'], ['rulebook.check', 'organization', 'org'], ['rulebook.delete', 'organization', 'org']]);
  assert.doesNotMatch(JSON.stringify([audits, versions]), /u1|maternity|stillt/);
});
