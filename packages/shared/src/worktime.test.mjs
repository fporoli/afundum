import { CH } from './country/ch.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  creditedAttendance,
  forfeitedAttendance,
  datesBetween,
  CANTONS,
  legalOvertimeByDay,
  weekMaximum,
  weekStart,
  HOLIDAY_KEYS,
  HOLIDAY_NAMES,
  cantonHolidays,
  dayMinutesFor,
  dayTarget,
  dayTargets,
  defaultSchedule,
  easterSunday,
  holidayName,
  holidaysBetween,
  monthStart,
  monthsBetween,
  nextMonth,
  roundDays,
  summarizeDays,
  holidayEveMinutes,
  holidayEveId,
  vacationEntitlement,
  projectTimeWithinAttendance,
  scheduleOn,
  sumTargets,
  validateSchedule,
  weekdayIndex,
} from './worktime.ts';

test('easterSunday matches known dates', () => {
  assert.equal(easterSunday(2024), '2024-03-31');
  assert.equal(easterSunday(2025), '2025-04-20');
  assert.equal(easterSunday(2026), '2026-04-05');
  assert.equal(easterSunday(2027), '2027-03-28');
});

test('weekdayIndex is Monday-based', () => {
  assert.equal(weekdayIndex('2026-11-09'), 0); // Monday
  assert.equal(weekdayIndex('2026-11-15'), 6); // Sunday
});

test('dayMinutesFor spreads a workload over the working days', () => {
  assert.deepEqual(dayMinutesFor(2520, 100, [true, true, true, true, true, false, false]), [504, 504, 504, 504, 504, 0, 0]);
  assert.deepEqual(dayMinutesFor(2520, 80, [true, true, true, true, false, false, false]), [504, 504, 504, 504, 0, 0, 0]);
  // 2400 * 50% = 1200 over 3 days: 400 each.
  assert.deepEqual(dayMinutesFor(2400, 50, [true, false, true, false, true, false, false]), [400, 0, 400, 0, 400, 0, 0]);
  // Remainder goes to the first working days: 100 minutes over 3 days = 34, 33, 33.
  assert.deepEqual(dayMinutesFor(100, 100, [true, true, true, false, false, false, false]), [34, 33, 33, 0, 0, 0, 0]);
  assert.deepEqual(dayMinutesFor(2400, 100, [false, false, false, false, false, false, false]), [0, 0, 0, 0, 0, 0, 0]);
});

test('scheduleOn picks the latest schedule starting on or before the date', () => {
  const fallback = defaultSchedule(2400);
  const full = { validFrom: '2026-01-01', workloadPercent: 100, dayMinutes: [480, 480, 480, 480, 480, 0, 0] };
  const part = { validFrom: '2026-03-01', workloadPercent: 80, dayMinutes: [480, 480, 480, 480, 0, 0, 0] };
  assert.equal(scheduleOn('2025-12-31', [part, full], fallback), fallback);
  assert.equal(scheduleOn('2026-02-28', [part, full], fallback), full);
  assert.equal(scheduleOn('2026-03-01', [part, full], fallback), part);
});

test('validateSchedule checks date, workload and minutes', () => {
  const ok = validateSchedule({ validFrom: '2026-03-01', workloadPercent: 80, dayMinutes: [480, 480, 480, 480, 0, 0, 0] });
  assert.equal(ok.ok, true);
  assert.deepEqual(validateSchedule({ validFrom: '2026-02-30', workloadPercent: 80, dayMinutes: [0, 0, 0, 0, 0, 0, 0] }), { ok: false, error: 'invalid-date' });
  assert.deepEqual(validateSchedule({ validFrom: '2026-03-01', workloadPercent: 120, dayMinutes: [0, 0, 0, 0, 0, 0, 0] }), { ok: false, error: 'invalid-workload' });
  assert.deepEqual(validateSchedule({ validFrom: '2026-03-01', workloadPercent: 80, dayMinutes: [0, 0, 0] }), { ok: false, error: 'invalid-day-minutes' });
  assert.deepEqual(validateSchedule({ validFrom: '2026-03-01', workloadPercent: 80, dayMinutes: [2000, 0, 0, 0, 0, 0, 0] }), { ok: false, error: 'invalid-day-minutes' });
});

test('cantonHolidays: Zurich 2026', () => {
  const zh = cantonHolidays(2026, 'ZH').map((h) => `${h.date} ${h.key}`);
  assert.deepEqual(zh, [
    '2026-01-01 newYear',
    '2026-01-02 berchtold',
    '2026-04-03 goodFriday',
    '2026-04-06 easterMonday',
    '2026-05-01 labourDay',
    '2026-05-14 ascension',
    '2026-05-25 whitMonday',
    '2026-08-01 nationalDay',
    '2026-12-25 christmas',
    '2026-12-26 stStephen',
  ]);
});

test('cantonHolidays: canton-specific days', () => {
  const keys = (c, y = 2026) => cantonHolidays(y, c).map((h) => h.key);
  assert.ok(!keys('VS').includes('goodFriday'));
  assert.ok(keys('TI').includes('epiphany') && keys('TI').includes('peterPaul'));
  assert.ok(keys('GE').includes('genevaRestoration') && !keys('GE').includes('stStephen'));
  // Jeûne genevois: Thursday after the first Sunday of September (2026-09-06) -> 2026-09-10.
  assert.ok(cantonHolidays(2026, 'GE').some((h) => h.key === 'genevaFast' && h.date === '2026-09-10'));
  // Lundi du Jeûne: Monday after the third Sunday of September (2026-09-20) -> 2026-09-21.
  assert.ok(cantonHolidays(2026, 'VD').some((h) => h.key === 'federalFastMonday' && h.date === '2026-09-21'));
  // Näfelser Fahrt 2026: first Thursday of April is 2026-04-02 = Maundy Thursday -> 2026-04-09.
  assert.ok(cantonHolidays(2026, 'GL').some((h) => h.key === 'naefelserFahrt' && h.date === '2026-04-09'));
  // Every canton has the national day and every key has names in all four languages.
  for (const c of CANTONS) assert.ok(keys(c).includes('nationalDay'), c);
  for (const k of HOLIDAY_KEYS) for (const l of ['en', 'de', 'fr', 'it']) assert.ok(HOLIDAY_NAMES[k]?.[l], `${k}.${l}`);
});

test('cantonHolidays: days that apply in some years or from noon only', () => {
  const day = (c, y, key) => cantonHolidays(y, c).find((h) => h.key === key);
  // 26 December in both Appenzell: not after a Christmas on a Friday (2026) or Monday (2028), but on a Wednesday (2029).
  for (const c of ['AR', 'AI']) assert.deepEqual([2026, 2028, 2029].map((y) => !!day(c, y, 'stStephen')), [false, false, true], c);
  assert.ok(day('UR', 2026, 'stStephen'), 'Uri keeps it in every year (LSG art. 9)');
  // Neuchatel (RSN 941.02 art. 3): 2 January and 26 December only on a Monday; no Easter or Whit Monday.
  assert.deepEqual([!!day('NE', 2026, 'berchtold'), !!day('NE', 2034, 'berchtold'), !!day('NE', 2033, 'stStephen'), !!day('NE', 2026, 'stStephen')], [false, true, true, false]);
  assert.ok(!day('NE', 2027, 'easterMonday') && !day('NE', 2027, 'whitMonday') && day('NE', 2027, 'goodFriday'));
  assert.deepEqual(day('SO', 2027, 'labourDay'), { date: '2027-05-01', key: 'labourDay', fraction: 0.5, sundayFromHour: 12 });
});

test('cantonHolidays: the days set equal to Sundays, at most eight a canton could choose at once beside 1 August', () => {
  const equal = (c) => cantonHolidays(2027, c).filter((h) => h.sundayFromHour !== undefined).map((h) => h.key);
  assert.deepEqual(equal('ZH'), ['newYear', 'goodFriday', 'easterMonday', 'labourDay', 'ascension', 'whitMonday', 'nationalDay', 'christmas', 'stStephen']);
  assert.deepEqual(equal('UR'), ['newYear', 'goodFriday', 'ascension', 'corpusChristi', 'nationalDay', 'assumption', 'allSaints', 'immaculateConception', 'christmas']);
  // Aargau and Fribourg choose by district, so their lists together are longer.
  for (const c of CANTONS) if (c !== 'AG' && c !== 'FR') assert.ok(equal(c).length <= 9, `${c}: ${equal(c)}`);
  // An organization's own fraction keeps the day the law's; a name of its own makes it the organization's day.
  const row = { date: '2027-05-06', name: null, fraction: 1, observed: true };
  assert.equal(holidaysBetween('2027-05-01', '2027-06-01', 'ZH', [row]).get('2027-05-06').sundayFromHour, 0);
  assert.equal(holidaysBetween('2027-05-01', '2027-06-01', 'ZH', [{ ...row, name: 'Bridge' }]).get('2027-05-06').sundayFromHour, undefined);
});

test('weekMaximum: a holiday equal to a Sunday lowers its week by its share (ArGV 1 art. 23)', () => {
  // SECO's example: Monday to Thursday 8.5 hours, Friday 7.5; Ascension Day (Thursday) off: 35.8 of 45 hours.
  const minutes = [510, 510, 510, 510, 450, 0, 0];
  const plan = (holidays) => ({ holidays: new Map(holidays), scheduledMinutes: (d) => minutes[(new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7] });
  const of = (holidays, att = {}) => weekMaximum(2700, plan(holidays), new Map(Object.entries(att)))('2027-05-03');
  assert.equal(of([['2027-05-06', { sundayFromHour: 0 }]]), 2147);
  assert.equal(of([['2027-05-06', {}]]), 2700, 'a holiday not set equal to a Sunday');
  assert.equal(of([['2027-05-08', { sundayFromHour: 0 }]]), 2700, 'on a day off');
  assert.equal(of([['2027-05-06', { sundayFromHour: 12 }]]), 2423, 'from noon: half the day');
  // More than five hours of work on it: the substitute day of rest's week is lowered instead.
  assert.equal(of([['2027-05-06', { sundayFromHour: 0 }]], { '2027-05-06': 300 }), 2147);
  assert.equal(of([['2027-05-06', { sundayFromHour: 0 }]], { '2027-05-06': 301 }), 2700);
  assert.equal(weekMaximum(2700, undefined, new Map()), 2700);
  // The excess counts from the lowered maximum on.
  const att = new Map([['2027-05-03', 570], ['2027-05-04', 570], ['2027-05-05', 570], ['2027-05-07', 570]]);
  assert.deepEqual([...legalOvertimeByDay(att, '2027-05-03', '2027-05-17', weekMaximum(2700, plan([['2027-05-06', { sundayFromHour: 0 }]]), att))], [['2027-05-07', 133]]);
});

test('holidaysBetween applies organization rows on top of the canton', () => {
  const rows = [
    { date: '2026-12-24', name: 'Christmas Eve', fraction: 0.5, observed: true },
    { date: '2026-01-02', name: null, fraction: 1, observed: false },
    { date: '2026-05-01', name: null, fraction: 0.5, observed: true },
  ];
  const h = holidaysBetween('2026-01-01', '2027-01-01', 'ZH', rows);
  assert.equal(h.has('2026-01-02'), false);
  assert.deepEqual(h.get('2026-12-24'), { date: '2026-12-24', name: 'Christmas Eve', fraction: 0.5, source: 'organization' });
  assert.deepEqual(h.get('2026-05-01'), { date: '2026-05-01', key: 'labourDay', country: 'CH', fraction: 0.5, sundayFromHour: 0, source: 'organization' });
  assert.deepEqual(h.get('2026-12-25'), { date: '2026-12-25', key: 'christmas', country: 'CH', fraction: 1, sundayFromHour: 0, source: 'region' });
  assert.equal(holidayName(h.get('2026-05-01'), 'de'), 'Tag der Arbeit');
  // No canton: only the organization's days.
  assert.deepEqual([...holidaysBetween('2026-01-01', '2027-01-01', null, rows).keys()].sort(), ['2026-05-01', '2026-12-24']);
  // A country without a pack, or a region its pack doesn't have: only the organization's days.
  assert.deepEqual([...holidaysBetween('2026-01-01', '2027-01-01', 'ZH', rows, 'US').keys()].sort(), ['2026-05-01', '2026-12-24']);
  assert.deepEqual([...holidaysBetween('2026-01-01', '2027-01-01', 'XX', rows, 'CH').keys()].sort(), ['2026-05-01', '2026-12-24']);
  // Range spanning a year boundary.
  assert.deepEqual([...holidaysBetween('2026-12-20', '2027-01-03', 'ZH', []).keys()], ['2026-12-25', '2026-12-26', '2027-01-01', '2027-01-02']);
});

test('dayTarget subtracts holidays and absences', () => {
  const s = { validFrom: '2026-01-01', workloadPercent: 100, dayMinutes: [504, 504, 504, 504, 504, 0, 0] };
  assert.deepEqual(dayTarget('2026-11-09', s, undefined, []), { date: '2026-11-09', scheduled: 504, holiday: 0, absence: 0, target: 504 });
  assert.equal(dayTarget('2026-11-14', s, undefined, []).target, 0); // Saturday
  assert.equal(dayTarget('2026-11-09', s, { fraction: 1 }, []).target, 0);
  assert.deepEqual(dayTarget('2026-11-09', s, { fraction: 0.5 }, []), { date: '2026-11-09', scheduled: 504, holiday: 252, absence: 0, target: 252 });
  const vacation = { dateStart: '2026-11-09', dateEnd: '2026-11-10', halfDay: false };
  assert.equal(dayTarget('2026-11-10', s, undefined, [vacation]).target, 0);
  assert.equal(dayTarget('2026-11-11', s, undefined, [vacation]).target, 504);
  const half = { dateStart: '2026-11-09', dateEnd: '2026-11-09', halfDay: true };
  assert.deepEqual(dayTarget('2026-11-09', s, undefined, [half]), { date: '2026-11-09', scheduled: 504, holiday: 0, absence: 252, target: 252 });
  // Half-day absence on a half-day holiday: nothing left to work.
  assert.equal(dayTarget('2026-11-09', s, { fraction: 0.5 }, [half]).target, 0);
});

test('dayTargets over a month follows schedule changes and holidays', () => {
  const model = {
    schedules: [{ validFrom: '2026-05-18', workloadPercent: 50, dayMinutes: [240, 240, 240, 240, 240, 0, 0] }],
    fallback: defaultSchedule(2400),
    holidays: holidaysBetween('2026-05-01', '2026-06-01', 'ZH', []),
    absences: [],
  };
  const days = dayTargets('2026-05-01', '2026-06-01', model);
  assert.equal(days.length, 31);
  // May 2026, ZH: 21 weekdays; holidays 1 (Fri), 14 (Thu), 25 (Mon). Until the 15th: 11 weekdays - 2 holidays = 9 x 480;
  // from the 18th: 10 weekdays - 1 holiday = 9 x 240.
  assert.equal(sumTargets(days), 9 * 480 + 9 * 240);
});

test('projectTimeWithinAttendance allows the tolerance', () => {
  assert.equal(projectTimeWithinAttendance(240, 240, 15), true);
  assert.equal(projectTimeWithinAttendance(255, 240, 15), true);
  assert.equal(projectTimeWithinAttendance(256, 240, 15), false);
  assert.equal(projectTimeWithinAttendance(60, 0, 15), false);
  assert.equal(projectTimeWithinAttendance(10, 0, 15), true);
});

test('dayTarget records the absence type', () => {
  const s = defaultSchedule(2400);
  const day = dayTarget('2026-11-10', s, undefined, [{ dateStart: '2026-11-10', dateEnd: '2026-11-10', halfDay: true, type: 'vacation' }]);
  assert.equal(day.absence, 240);
  assert.equal(day.absenceType, 'vacation');
  assert.equal(dayTarget('2026-11-11', s, undefined, []).absenceType, undefined);
});

test('month helpers', () => {
  assert.equal(monthStart('2026-11-30'), '2026-11-01');
  assert.equal(nextMonth('2026-12-01'), '2027-01-01');
  assert.deepEqual(monthsBetween('2026-11-15', '2027-02-01'), ['2026-11-01', '2026-12-01', '2027-01-01']);
});

test('summarizeDays totals targets, absences per type and vacation in full-time days', () => {
  const s = defaultSchedule(2400);
  const days = dayTargets('2026-11-09', '2026-11-14', {
    schedules: [],
    fallback: s,
    holidays: new Map(),
    absences: [
      { dateStart: '2026-11-10', dateEnd: '2026-11-11', halfDay: false, type: 'vacation' },
      { dateStart: '2026-11-13', dateEnd: '2026-11-13', halfDay: false, type: 'sick' },
    ],
  });
  const summary = summarizeDays(days, new Map([['2026-11-09', 500], ['2026-11-12', 470]]), 2400);
  assert.equal(summary.scheduled, 5 * 480);
  assert.equal(summary.target, 2 * 480);
  assert.equal(summary.actual, 970);
  assert.equal(summary.delta, 10);
  assert.deepEqual(summary.absenceByType, { vacation: 960, sick: 480 });
  assert.equal(summary.vacationDays, 2);
});

test('summarizeDays: a part-timer half day off is half a vacation day', () => {
  const half = { validFrom: '2026-01-01', workloadPercent: 50, dayMinutes: dayMinutesFor(2400, 50, [true, true, true, true, true, false, false]) };
  const days = dayTargets('2026-11-10', '2026-11-11', { schedules: [half], fallback: defaultSchedule(2400), holidays: new Map(), absences: [{ dateStart: '2026-11-10', dateEnd: '2026-11-10', halfDay: false, type: 'vacation' }] });
  assert.equal(summarizeDays(days, new Map(), 2400).vacationDays, 0.5);
});

test('vacationEntitlement prorates by workload and membership', () => {
  const full = defaultSchedule(2400);
  assert.equal(vacationEntitlement(2026, 25, [], full), 25);
  const half = { validFrom: '2026-01-01', workloadPercent: 50, dayMinutes: dayMinutesFor(2400, 50, [true, true, true, true, true, false, false]) };
  assert.equal(vacationEntitlement(2026, 25, [half], full), 12.5);
  // joins 1 July (184 of 365 days)
  assert.equal(vacationEntitlement(2026, 25, [], full, '2026-07-01'), roundDays((25 * 184) / 365));
  // leaves end of March
  assert.equal(vacationEntitlement(2026, 25, [], full, null, '2026-04-01'), roundDays((25 * 90) / 365));
  assert.equal(vacationEntitlement(2026, 25, [], full, '2027-01-01'), 0);
});

test('legalOvertimeByDay: the excess lands on the day the week passes its maximum', () => {
  // Mon 2026-10-05 … : 10 h, 10 h, 10 h, 10 h, 10 h → 50 h, 5 h beyond 45 h, all on Friday.
  const att = new Map(['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09'].map((d) => [d, 600]));
  assert.deepEqual([...legalOvertimeByDay(att, '2026-10-05', '2026-10-12', 2700)], [['2026-10-09', 300]]);
  // Starting mid-week still counts the earlier days of that week.
  assert.deepEqual([...legalOvertimeByDay(att, '2026-10-09', '2026-10-12', 2700)], [['2026-10-09', 300]]);
  // Saturday work in the same week adds fully.
  att.set('2026-10-10', 120);
  assert.equal(legalOvertimeByDay(att, '2026-10-05', '2026-10-12', 2700).get('2026-10-10'), 120);
  // A new week starts from zero.
  att.set('2026-10-12', 600);
  assert.equal(legalOvertimeByDay(att, '2026-10-05', '2026-10-19', 2700).has('2026-10-12'), false);
  assert.equal(weekStart('2026-10-11'), '2026-10-05');
});

test("Switzerland's Überzeit limit: 170 h at 45 h a week, 140 h at 50 h", () => {
  assert.equal(CH.laborLaw.extraTime.yearlyLimit(2700), 170 * 60);
  assert.equal(CH.laborLaw.extraTime.yearlyLimit(3000), 140 * 60);
});

test('a published shift plan sets the target of its days; absence days keep the schedule', async () => {
  const { dayTargets: targets, defaultSchedule: schedule } = await import('./worktime.ts');
  const holidays = new Map([['2026-12-25', { key: 'christmas', name: 'Weihnachten', fraction: 1 }]]);
  const model = {
    schedules: [],
    fallback: schedule(2400),
    holidays,
    absences: [{ dateStart: '2026-12-23', dateEnd: '2026-12-23', halfDay: false, type: 'vacation' }],
    // Monday 21: an early shift; Tuesday 22: off; Wednesday 23: on vacation (a shift planned anyway); Friday 25: a
    // night on Christmas; Saturday 26: not in the plan (the schedule: a Saturday, no target).
    planned: new Map([['2026-12-21', 480], ['2026-12-22', 0], ['2026-12-23', 480], ['2026-12-25', 450]]),
  };
  const days = targets('2026-12-21', '2026-12-27', model);
  const by = Object.fromEntries(days.map((d) => [d.date, d]));
  assert.equal(by['2026-12-21'].target, 480);
  assert.equal(by['2026-12-22'].target, 0, 'a planned day off');
  assert.deepEqual([by['2026-12-23'].absence, by['2026-12-23'].target, by['2026-12-23'].absenceType], [480, 0, 'vacation'], 'vacation credited by the schedule');
  assert.equal(by['2026-12-24'].target, 480, 'not in the plan: the schedule');
  assert.deepEqual([by['2026-12-25'].holiday, by['2026-12-25'].target], [0, 450], 'a shift planned on a holiday is worked');
  assert.equal(by['2026-12-26'].target, 0);
  const plain = targets('2026-12-21', '2026-12-27', { ...model, planned: undefined });
  assert.equal(plain.find((d) => d.date === '2026-12-25').target, 0, 'without a plan the holiday is off');
});

test('date helpers: across months, leap days, years and centuries, both ways', () => {
  assert.equal(addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(addDays('2023-02-28', 1), '2023-03-01');
  assert.equal(addDays('1900-02-28', 1), '1900-03-01', '1900 had no 29 February');
  assert.equal(addDays('2000-02-28', 1), '2000-02-29');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2027-01-01', -1), '2026-12-31');
  assert.equal(addDays('2026-03-29', 0), '2026-03-29', 'a DST change day is just a day');
  assert.equal(addDays('2026-01-10', -400), '2024-12-06');
  assert.equal(weekdayIndex('2026-11-23'), 0, 'a Monday');
  assert.equal(weekdayIndex('2026-11-29'), 6, 'a Sunday');
  assert.equal(weekdayIndex('1969-12-29'), 0, 'before 1970 too');
  assert.equal(weekStart('2026-11-27'), '2026-11-23');
  assert.deepEqual(datesBetween('2024-02-27', '2024-03-02'), ['2024-02-27', '2024-02-28', '2024-02-29', '2024-03-01']);
  assert.deepEqual(datesBetween('2026-05-01', '2026-05-01'), []);
  assert.deepEqual(datesBetween('2026-05-02', '2026-05-01'), []);
  assert.equal(datesBetween('2026-01-01', '2027-01-01').length, 365);
});

test('an absence taken from overtime (compensation) keeps the target: the day off uses up overtime', () => {
  const s = { validFrom: '2026-01-01', workloadPercent: 100, dayMinutes: [504, 504, 504, 504, 504, 0, 0] };
  const comp = { dateStart: '2026-11-09', dateEnd: '2026-11-09', halfDay: false, type: 'compensation', fromOvertime: true };
  assert.deepEqual(dayTarget('2026-11-09', s, undefined, [comp]), {
    date: '2026-11-09', scheduled: 504, holiday: 0, absence: 504, absenceType: 'compensation', fromOvertime: true, target: 504,
  });
  // Half a day of compensation: still the whole target; vacation is credited as before.
  assert.equal(dayTarget('2026-11-09', s, undefined, [{ ...comp, halfDay: true }]).target, 504);
  assert.equal(dayTarget('2026-11-09', s, undefined, [{ ...comp, type: 'vacation', fromOvertime: undefined }]).target, 0);
  // A holiday is still a holiday: only what is left of the day stays as target.
  assert.equal(dayTarget('2026-11-09', s, { fraction: 0.5 }, [comp]).target, 252);
  // The month: the compensation shows by its type and the delta falls by the day.
  const summary = summarizeDays([dayTarget('2026-11-09', s, undefined, [comp])], new Map(), 2520);
  assert.deepEqual([summary.absenceByType, summary.target, summary.delta, summary.vacationDays], [{ compensation: 504 }, 504, -504, 0]);
});

test('the eve of a holiday: minutes off on the last working day before it, by workload, holidays left out by id', () => {
  const full = { validFrom: '2026-01-01', workloadPercent: 100, dayMinutes: [504, 504, 504, 504, 504, 0, 0] };
  const part = { validFrom: '2026-01-01', workloadPercent: 60, dayMinutes: [504, 504, 504, 0, 0, 0, 0] }; // Mon-Wed
  const holidays = new Map([
    ['2026-04-03', { date: '2026-04-03', key: 'goodFriday', fraction: 1, source: 'region' }],
    ['2026-04-06', { date: '2026-04-06', key: 'easterMonday', fraction: 1, source: 'region' }],
    ['2026-12-24', { date: '2026-12-24', name: 'Heiligabend', fraction: 0.5, source: 'organization' }],
    ['2026-12-25', { date: '2026-12-25', key: 'christmas', fraction: 1, source: 'region' }],
    ['2026-08-01', { date: '2026-08-01', key: 'nationalDay', fraction: 1, source: 'region' }], // a Saturday
  ]);
  const model = (schedule, excluded = []) => ({ schedules: [schedule], fallback: schedule, holidays: new Map(), absences: [], holidayEves: { minutes: 60, excluded, holidays } });
  const eves = (schedule, excluded) => Object.fromEntries(holidayEveMinutes('2026-01-01', '2027-01-01', model(schedule, excluded)));
  // Easter: Thursday before Good Friday, once (Easter Monday's eve is the same Thursday); Christmas: none, the 24th is
  // half a holiday itself, and half a holiday has no eve of its own (nothing on the 23rd); 1 August on a Saturday: the
  // Friday before.
  assert.deepEqual(eves(full), { '2026-04-02': 60, '2026-07-31': 60 });
  // A part-timer working Mon-Wed: the Wednesday before, 60% of the hour; not for Christmas, though the half 24th is no
  // working day of theirs: half a holiday before it ends the search for everyone.
  assert.deepEqual(eves(part), { '2026-04-01': 36, '2026-07-29': 36 });
  // Left out: the built-in by its key; Easter Monday still has its eve.
  assert.deepEqual(eves(full, ['goodFriday', 'nationalDay']), { '2026-04-02': 60 });
  assert.equal(holidayEveId({ key: 'christmas', date: '2026-12-25' }), 'christmas');
  assert.equal(holidayEveId({ date: '2026-12-24' }), '2026-12-24');
  // In the day target: the eve counts as holiday minutes; a range ending on the eve still finds its holiday.
  const [thursday] = dayTargets('2026-04-02', '2026-04-03', model(full));
  assert.deepEqual([thursday.holiday, thursday.holidayEve, thursday.target], [60, 60, 444]);
  // None given: nothing changes.
  assert.equal(dayTargets('2026-04-02', '2026-04-03', { ...model(full), holidayEves: undefined })[0].target, 504);
});

test('a sick day earns no overtime: attendance counts up to the target, the rest is forfeited', () => {
  const s = { validFrom: '2026-01-01', workloadPercent: 100, dayMinutes: [480, 480, 480, 480, 480, 0, 0] };
  const sick = { dateStart: '2026-11-18', dateEnd: '2026-11-18', halfDay: true, type: 'sickness', noOvertime: true };
  const day = dayTarget('2026-11-18', s, undefined, [sick]);
  assert.deepEqual(day, { date: '2026-11-18', scheduled: 480, holiday: 0, absence: 240, absenceType: 'sickness', noOvertime: true, target: 240 });
  // 8 h planned, 4 h sick, 6:30 worked: 4 h credited, 2:30 forfeited; less than the target is short as ever.
  assert.deepEqual([creditedAttendance(day, 390), forfeitedAttendance(day, 390)], [240, 150]);
  assert.deepEqual([creditedAttendance(day, 180), forfeitedAttendance(day, 180)], [180, 0]);
  const summary = summarizeDays([day], new Map([['2026-11-18', 390]]), 2400);
  assert.deepEqual([summary.actual, summary.forfeited, summary.delta], [390, 150, 0]);
  // A full day sick: nothing worked counts; without the attribute it all does.
  const full = dayTarget('2026-11-18', s, undefined, [{ ...sick, halfDay: false }]);
  assert.deepEqual([full.target, creditedAttendance(full, 120), forfeitedAttendance(full, 120)], [0, 0, 120]);
  const plain = dayTarget('2026-11-18', s, undefined, [{ ...sick, noOvertime: undefined }]);
  assert.equal(plain.noOvertime, undefined);
  assert.equal(summarizeDays([plain], new Map([['2026-11-18', 390]]), 2400).delta, 150);
});
