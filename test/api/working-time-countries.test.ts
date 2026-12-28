import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { workingTimeChecks } from '@apensum/shared/country';
import { LABELS_OF_CHECKS } from './helpers-checks';
import { dayContextFrom, dayFindings } from '../../apps/api/src/work-time-day';

// Austria's and Liechtenstein's checks of recorded attendance (docs/dev/COUNTRIES.md "Labour law").
/** Vienna and Vaduz in November are UTC+1. */
const z = (local: string) => new Date(`${local.replace(' ', 'T')}:00+01:00`).toISOString();
const s = (from: string, to: string) => ({ start: z(from), end: z(to) });
const day = (d: string, from = '08:00', to = '18:00') => [s(`${d} ${from}`, `${d} 12:00`), s(`${d} 13:00`, `${d} ${to}`)];
const add = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const NOV = { timeZone: 'Europe/Vienna', from: '2026-11-01', toExclusive: '2026-12-01', maxWeeklyMinutes: null, yearLimitMinutes: 0 };
const at = (x: ReturnType<typeof s>[], o = NOV) => workingTimeChecks('AT')!.check(x, o);
const li = (x: ReturnType<typeof s>[], o = NOV) => workingTimeChecks('LI')!.check(x, { ...o, timeZone: 'Europe/Vaduz' });
const lines = (f: { check: string; date: string; minutes: number }[]) => f.map((x) => `${x.check} ${x.date} ${x.minutes}`);

test('every check of every country has its texts, in the report and in the day editor', () => {
  for (const c of ['CH', 'AT', 'LI']) for (const check of workingTimeChecks(c)!.checks) assert.deepEqual(LABELS_OF_CHECKS(check), [], `${c} ${check}`);
});

test('AT: an ordinary week has no findings', () => {
  assert.deepEqual(at(['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13'].flatMap((d) => day(d))), []);
});

test('AT: rest under 11 hours, half an hour of breaks over 6 hours of work (in parts of 10 minutes), more than 12 hours a day', () => {
  assert.deepEqual(lines(at([s('2026-11-10 08:00', '2026-11-10 14:00')])), [], '6 hours need none');
  assert.deepEqual(lines(at([s('2026-11-10 08:00', '2026-11-10 14:01')])), ['breaks 2026-11-10 30']);
  const parts = [s('2026-11-10 08:00', '2026-11-10 10:00'), s('2026-11-10 10:10', '2026-11-10 12:00'), s('2026-11-10 12:10', '2026-11-10 14:00'), s('2026-11-10 14:10', '2026-11-10 16:00')];
  assert.deepEqual(at(parts), [], 'three of 10 minutes do');
  assert.deepEqual(lines(at([...day('2026-11-10', '06:00', '21:00'), ...day('2026-11-11', '07:00', '16:00')])), ['dailyMaximum 2026-11-10 120', 'dailyRest 2026-11-11 60']);
});

test('AT: over 60 hours a week, and no 36 hours of rest in it; a Saturday evening to Monday morning is enough', () => {
  const week = ['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14'];
  assert.deepEqual(lines(at(week.flatMap((d) => day(d, '08:00', '20:00')))).filter((x) => !x.startsWith('dailyRest')), ['weeklyLimit 2026-11-09 360']);
  const seven = [...week, '2026-11-15', '2026-11-16'].flatMap((d) => day(d, '08:00', '17:00'));
  assert.deepEqual(lines(at(seven)), ['weeklyRest 2026-11-09 1260', 'sundayWork 2026-11-15 480']);
  const [sat, mon] = [s('2026-11-14 08:00', '2026-11-14 13:00'), s('2026-11-16 01:00', '2026-11-16 06:00')];
  assert.deepEqual(at([...week.slice(0, 5).flatMap((d) => day(d, '08:00', '17:00')), sat, mon]), [], '36 hours exactly');
});

test('AT and LI: the average of 17 weeks above 48 hours, looked at from each week; one hard week alone is none', () => {
  const weeks = (n: number) => Array.from({ length: n }, (_, i) => add('2026-11-23', -7 * i)).flatMap((m) => [0, 1, 2, 3, 4].flatMap((d) => day(add(m, d), '07:30', '18:30')));
  assert.deepEqual(lines(at(weeks(17))), ['weeklyAverage 2026-11-23 120']);
  assert.deepEqual(at(weeks(16)), []);
  assert.deepEqual(lines(li(weeks(17))).filter((x) => x.startsWith('weeklyAverage')), ['weeklyAverage 2026-11-23 120']);
  // The day editor loads far enough back for it, in January too.
  assert.equal(dayContextFrom('2027-01-04'), add('2027-01-04', -7 * 16 - 1));
  const sessions = weeks(17).map((x, i) => ({ id: String(i), check_in: x.start, check_out: x.end }));
  const f = dayFindings(sessions, null, '2026-11-25', { checks: workingTimeChecks('AT')!, timeZone: 'Europe/Vienna', maxWeeklyMinutes: null, yearLimitMinutes: 0 });
  assert.deepEqual(lines(f), ['weeklyAverage 2026-11-25 120']);
});

test('work on a public holiday, by the country: 8 December in both, 26 October in Austria alone, 8 September in Liechtenstein alone', () => {
  const o = { ...NOV, from: '2026-09-01', toExclusive: '2027-01-01' };
  const x = [...day('2026-09-08'), ...day('2026-10-26'), ...day('2026-12-08')];
  const holidays = (f: { check: string; date: string }[]) => f.filter((y) => y.check === 'holiday').map((y) => y.date);
  assert.deepEqual(holidays(at(x, o)), ['2026-10-26', '2026-12-08']);
  assert.deepEqual(holidays(li(x, o)), ['2026-09-08', '2026-12-08']);
});

test('LI: the day within 13 hours, breaks as in Switzerland, over 48 hours a week, night and Sunday work', () => {
  assert.deepEqual(lines(li([s('2026-11-10 07:00', '2026-11-10 12:00'), s('2026-11-10 15:00', '2026-11-10 20:30')])), ['daySpan 2026-11-10 30']);
  assert.deepEqual(lines(li([s('2026-11-10 08:00', '2026-11-10 16:00')])), ['breaks 2026-11-10 30']);
  assert.deepEqual(lines(li(['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13'].flatMap((d) => day(d, '07:30', '18:30')))), ['weeklyLimit 2026-11-09 120']);
  assert.deepEqual(lines(li([s('2026-11-14 22:00', '2026-11-15 02:00')])), ['night 2026-11-14 60', 'night 2026-11-15 120', 'sunday 2026-11-15 120']);
});
