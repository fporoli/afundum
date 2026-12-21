import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanAnswer, cleanEvent, eventOccurrences, wallTimeToUtc } from './events.ts';

const base = { title: 'Training', date: '2026-03-19', start: '18:30', end: '20:00' };

test('a date is checked: a title, a day, times in order, a repetition after its day, teams as ids', () => {
  const ok = cleanEvent({ ...base, location: ' Sportplatz ', teamIds: ['11111111-1111-4111-8111-111111111111'] });
  assert.equal(ok.ok, true);
  assert.equal(ok.ok && ok.value.location, 'Sportplatz');
  assert.equal(ok.ok && ok.value.askResponse, true);
  // Mailed by default; answers seen by those it is for only when asked for.
  assert.equal(ok.ok && ok.value.mailInvite, true);
  assert.equal(ok.ok && ok.value.answersPublic, false);
  const pub = cleanEvent({ title: 'Training', date: '2026-12-03', start: '18:30', end: '', answersPublic: true, mailInvite: false });
  assert.deepEqual(pub.ok && [pub.value.answersPublic, pub.value.mailInvite], [true, false]);
  assert.deepEqual(cleanEvent({ ...base, title: ' ' }), { ok: false, error: 'event-title-required' });
  assert.deepEqual(cleanEvent({ ...base, date: '2026-02-30' }), { ok: false, error: 'invalid-date' });
  assert.deepEqual(cleanEvent({ ...base, start: '25:00' }), { ok: false, error: 'invalid-time' });
  assert.deepEqual(cleanEvent({ ...base, end: '17:00' }), { ok: false, error: 'end-before-start' });
  assert.deepEqual(cleanEvent({ ...base, repeatUntil: '2026-03-01' }), { ok: false, error: 'invalid-repeat' });
  assert.deepEqual(cleanEvent({ ...base, teamIds: ['x'] }), { ok: false, error: 'invalid-team' });
  // An all-day date has no times.
  const day = cleanEvent({ title: 'Turnier', date: '2026-05-02', allDay: true, start: 'x' });
  assert.equal(day.ok && day.value.start, '00:00');
});

test('local Swiss time to UTC, in winter and summer', () => {
  assert.equal(wallTimeToUtc('2026-01-15', '18:30', 'Europe/Zurich'), '2026-01-15T17:30:00.000Z');
  assert.equal(wallTimeToUtc('2026-07-15', '18:30', 'Europe/Zurich'), '2026-07-15T16:30:00.000Z');
});

test('a weekly series keeps its local time across the change to summer time', () => {
  // Summer time starts on 29 March 2026.
  const o = eventOccurrences({ date: '2026-03-19', start: '18:30', end: '20:00', allDay: false, repeatUntil: '2026-04-02' }, 'Europe/Zurich');
  assert.deepEqual(o?.map((x) => [x.day, x.startsAt, x.endsAt]), [
    ['2026-03-19', '2026-03-19T17:30:00.000Z', '2026-03-19T19:00:00.000Z'],
    ['2026-03-26', '2026-03-26T17:30:00.000Z', '2026-03-26T19:00:00.000Z'],
    ['2026-04-02', '2026-04-02T16:30:00.000Z', '2026-04-02T18:00:00.000Z'],
  ]);
  assert.equal(eventOccurrences({ date: '2026-03-19', start: '18:30', end: '', allDay: false, repeatUntil: '' }, 'Europe/Zurich')?.length, 1);
  // More than 60 a series refuses.
  assert.equal(eventOccurrences({ date: '2026-01-01', start: '18:00', end: '', allDay: false, repeatUntil: '2028-01-01' }, 'Europe/Zurich'), null);
});

test('an answer: yes, no or maybe; a reason only with no or maybe', () => {
  assert.deepEqual(cleanAnswer({ answer: 'no', reason: ' krank ' }), { ok: true, answer: 'no', reason: 'krank' });
  assert.deepEqual(cleanAnswer({ answer: 'yes', reason: 'x' }), { ok: true, answer: 'yes', reason: '' });
  assert.deepEqual(cleanAnswer({ answer: 'perhaps' }), { ok: false, error: 'invalid-answer' });
});

test('a date for a module\'s audiences: references checked, duplicates dropped', () => {
  const base = { title: 'Match', date: '2027-01-09', start: '14:00', end: '' };
  const g = 'club:group:11111111-1111-4111-8111-111111111111';
  const ok = cleanEvent({ ...base, audienceRefs: [g, g] });
  assert.ok(ok.ok);
  assert.deepEqual(ok.value.audienceRefs, [g]);
  assert.deepEqual(cleanEvent(base).value.audienceRefs, []);
  assert.deepEqual(cleanEvent({ ...base, audienceRefs: ['group:x'] }), { ok: false, error: 'invalid-audience' });
  assert.deepEqual(cleanEvent({ ...base, audienceRefs: [42] }), { ok: false, error: 'invalid-audience' });
});
