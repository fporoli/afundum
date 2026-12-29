import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { workingTimeChecks } from '@apensum/shared/country';
import { defaultSchedule, holidaysBetween, weekPlanOf } from '@apensum/shared/worktime';
import { LABELS_OF_CHECKS } from './helpers-checks';
import { dayContextFrom, dayFindings } from '../../apps/api/src/work-time-day';

// Austria's, Germany's and Liechtenstein's checks of recorded attendance (docs/dev/COUNTRIES.md "Labour law").
/** Vienna, Berlin and Vaduz in November are UTC+1. */
const z = (local: string) => new Date(`${local.replace(' ', 'T')}:00+01:00`).toISOString();
const s = (from: string, to: string) => ({ start: z(from), end: z(to) });
const day = (d: string, from = '08:00', to = '18:00') => [s(`${d} ${from}`, `${d} 12:00`), s(`${d} 13:00`, `${d} ${to}`)];
const add = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const NOV = { timeZone: 'Europe/Vienna', from: '2026-11-01', toExclusive: '2026-12-01', maxWeeklyMinutes: null, yearLimitMinutes: 0 };
const at = (x: ReturnType<typeof s>[], o = NOV) => workingTimeChecks('AT')!.check(x, o);
const li = (x: ReturnType<typeof s>[], o = NOV) => workingTimeChecks('LI')!.check(x, { ...o, timeZone: 'Europe/Vaduz' });
const lines = (f: { check: string; date: string; minutes: number }[]) => f.map((x) => `${x.check} ${x.date} ${x.minutes}`);

test('every check of every country has its texts, in the report and in the day editor', () => {
  for (const c of ['CH', 'AT', 'LI', 'DE']) for (const check of workingTimeChecks(c)!.checks) assert.deepEqual(LABELS_OF_CHECKS(check), [], `${c} ${check}`);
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
  assert.equal(dayContextFrom('2027-01-04'), add('2027-01-04', -7 * 23 - 1));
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
  assert.deepEqual(lines(li([s('2026-11-14 22:00', '2026-11-15 02:00')])), ['night 2026-11-14 60', 'night 2026-11-15 120', 'sunday 2026-11-15 180'], 'the Sunday begins at 23:00 on Saturday');
});

test('a break after midnight goes on with the night shift: no short rest, one working day, in every country', () => {
  const night = [s('2026-11-10 22:00', '2026-11-11 02:00'), s('2026-11-11 02:30', '2026-11-11 06:30')];
  for (const c of ['CH', 'AT', 'LI', 'DE']) assert.deepEqual(lines(workingTimeChecks(c)!.check(night, NOV)).filter((x) => !x.startsWith('night')), [], c);
  // More than three hours apart they are two working days, and the rest between them is told.
  const two = [s('2026-11-10 14:00', '2026-11-10 20:00'), s('2026-11-11 02:30', '2026-11-11 06:30')];
  assert.deepEqual(lines(at(two)), ['dailyRest 2026-11-11 270']);
});

test('AT: the weekly rest has a whole calendar day in it; a holiday may begin after a night shift, by 6 o\'clock', () => {
  const late = ['2026-11-13', '2026-11-14', '2026-11-15'].map((d) => s(`${d} 18:00`, `${d} 23:00`));
  const start = [s('2026-11-09 08:00', '2026-11-09 14:00'), s('2026-11-10 20:00', '2026-11-11 02:00')];
  assert.deepEqual(lines(at([...start, s('2026-11-11 04:00', '2026-11-11 06:00'), s('2026-11-12 18:00', '2026-11-12 23:00'), ...late])).filter((x) => x.startsWith('weekly')), ['weeklyRest 2026-11-09 360'], 'Wednesday 6:00 to Thursday 18:00');
  assert.deepEqual(lines(at([...start, s('2026-11-11 14:00', '2026-11-11 19:00'), s('2026-11-13 07:00', '2026-11-13 12:00'), ...late.slice(1)])).filter((x) => x.startsWith('weekly')), [], 'Wednesday 19:00 to Friday 7:00');
  const o = { ...NOV, from: '2026-12-01', toExclusive: '2027-01-01' };
  const holiday = (x: ReturnType<typeof s>[]) => lines(at(x, o)).filter((f) => f.startsWith('holiday'));
  assert.deepEqual(holiday([s('2026-12-07 22:00', '2026-12-08 06:00')]), []);
  assert.deepEqual(holiday([s('2026-12-07 22:00', '2026-12-08 06:30')]), ['holiday 2026-12-08 390']);
  assert.deepEqual(holiday([s('2026-12-07 22:00', '2026-12-08 06:00'), s('2026-12-08 22:00', '2026-12-09 05:00')]), ['holiday 2026-12-08 480']);
});

test('LI: a holiday lowers its week\'s maximum by the day\'s share (ArGV I Art. 23), an organization\'s day taken out is none', () => {
  const week = { holidays: holidaysBetween('2026-11-01', '2027-01-10', 'LI', [], 'LI'), scheduledMinutes: (d: string) => (new Date(d).getUTCDay() % 6 ? 504 : 0) };
  const o = { ...NOV, from: '2026-12-01', toExclusive: '2026-12-14', week };
  const four = ['2026-12-07', '2026-12-09', '2026-12-10', '2026-12-11'].flatMap((d) => day(d, '08:00', '19:00'));
  assert.deepEqual(lines(li(four, o)), ['weeklyLimit 2026-12-07 96'], '40 hours, 38:24 allowed');
  assert.deepEqual(lines(li([...four, ...day('2026-12-08', '08:00', '12:00').slice(0, 1)], { ...o, week: { ...week, holidays: new Map() } })), []);
});

const DE = (x: ReturnType<typeof s>[], o: object = {}) => workingTimeChecks('DE')!.check(x, { ...NOV, timeZone: 'Europe/Berlin', ...o });

test('DE: rest, breaks (30 minutes over 6 hours, 45 over 9, never more than 6 hours without), ten hours a day', () => {
  assert.deepEqual(lines(DE([s('2026-11-10 08:00', '2026-11-10 14:00')])), [], '6 hours need none');
  assert.deepEqual(lines(DE([s('2026-11-10 08:00', '2026-11-10 14:01')])), ['breaks 2026-11-10 30']);
  assert.deepEqual(lines(DE([s('2026-11-10 08:00', '2026-11-10 10:00'), s('2026-11-10 10:10', '2026-11-10 12:00'), s('2026-11-10 12:10', '2026-11-10 14:30')])), ['breaks 2026-11-10 30'], 'parts of 10 minutes are none');
  assert.deepEqual(lines(DE([s('2026-11-10 08:00', '2026-11-10 12:00'), s('2026-11-10 12:30', '2026-11-10 17:45')])), ['breaks 2026-11-10 15']);
  assert.deepEqual(lines(DE([s('2026-11-10 08:00', '2026-11-10 14:30'), s('2026-11-10 15:15', '2026-11-10 17:00')])), ['breaks 2026-11-10 15'], '6:30 without a break');
  assert.deepEqual(lines(DE([...day('2026-11-10', '08:00', '20:00'), ...day('2026-11-11', '06:30', '15:00')])), ['breaks 2026-11-10 15', 'tenHours 2026-11-10 60', 'dailyRest 2026-11-11 30'], '7 hours in the afternoon');
});

test('DE: 48 hours a week on average over 24 weeks, holidays of the Land, Sundays beyond those that leave 15 free', () => {
  const weeks = (n: number) => Array.from({ length: n }, (_, i) => add('2026-11-23', -7 * i)).flatMap((m) => [0, 1, 2, 3, 4].flatMap((d) => day(add(m, d), '08:00', '19:00')));
  assert.deepEqual(lines(DE(weeks(24))), ['halfYearAverage 2026-11-23 120']);
  assert.deepEqual(DE(weeks(23)), []);
  const week = (land: string) => ({ week: { holidays: holidaysBetween('2026-11-01', '2026-12-01', land, [], 'DE'), scheduledMinutes: () => 0 } });
  const buss = day('2026-11-18', '08:00', '16:00');
  assert.deepEqual(lines(DE(buss, week('SN'))), ['holiday 2026-11-18 420']);
  assert.deepEqual(DE(buss, week('BE')), []);
  // 2026 has 52 Sundays: 37 may be worked, the 38th is told.
  const sundays = Array.from({ length: 38 }, (_, i) => add('2026-11-29', -7 * i)).map((d) => s(`${d} 09:00`, `${d} 13:00`));
  assert.deepEqual(lines(DE(sundays)).filter((x) => x.startsWith('freeSundays')), ['freeSundays 2026-11-29 240']);
});

test('averages: a vacation or sickness counts as what would have been worked, a day off from overtime as nothing', () => {
  // 14 weeks of 52 hours, then two weeks off and one of 40 hours at the end.
  const long = Array.from({ length: 14 }, (_, w) => Array.from({ length: 5 }, (_, d) => day(add('2026-07-27', 7 * w + d), '08:00', d < 2 ? '20:00' : '19:00')).flat()).flat();
  const last = Array.from({ length: 5 }, (_, d) => day(add('2026-11-16', d), '08:00', '17:00')).flat();
  const run = (absence: object | null) => at([...long, ...last], { ...NOV, week: weekPlanOf({
    schedules: [], fallback: defaultSchedule(2310), holidays: new Map(), absences: absence ? [{ dateStart: '2026-11-02', dateEnd: '2026-11-15', halfDay: false, type: 'vacation', ...absence }] : [],
  }) } as typeof NOV).filter((f) => f.check === 'weeklyAverage');
  assert.deepEqual(run(null), []);
  assert.deepEqual(lines(run({})), ['weeklyAverage 2026-11-16 102'], '(14 × 52 + 2 × 38.5 + 40) ÷ 17 = 49:42, so 1:42 over');
  assert.deepEqual(run({ fromOvertime: true }), []);
});
