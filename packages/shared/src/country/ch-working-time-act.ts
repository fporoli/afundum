/**
 * Switzerland's checks of recorded attendance against the Working Hours Act (ArG), the Swiss pack's
 * `laborLaw.workingTimeChecks`: the "Working Hours Act" report (reports.ts, id `workingTimeAct`) and
 * the day editor's hints. Pure: sessions in, findings
 * out, so it is tested without a database. Rules as SECO summarises them ("Arbeits- und
 * Ruhezeiten – das Wichtigste in Kürze", 710.224.d, 2016):
 *
 * - daily rest of at least 11 hours between two working days (`dailyRest`; once a week 8 hours are
 *   allowed if 11 hours are kept on average over two weeks, so every shorter rest is listed for a
 *   person to judge, not called a breach);
 * - breaks of at least 15 / 30 / 60 minutes for more than 5½ / 7 / 9 hours of work, the half hour in one piece, and
 *   another 15 minutes for each stretch of more than 5½ hours before or after a break (`breaks`, ArGV 1 art. 18);
 * - day and evening work within 14 hours, breaks included (`span`);
 * - the weekly maximum (45 or 50 hours, the organization's `legalMaxWeeklyMinutes`): every week
 *   above it is Überzeit (`weeklyMaximum`); a holiday set equal to a Sunday lowers its week's (ArGV 1 art. 23,
 *   `weekMaximum` in extraTime.ts);
 * - Überzeit per calendar year at most 170 or 140 hours (`legalOvertimeYearLimitMinutes`):
 *   `yearlyOvertime` once the year's total goes beyond it;
 * - night work (23:00 to 06:00) and Sunday work need a permit unless ArGV 2 exempts the business:
 *   listed as `night` and `sunday` for a person to check against the permits. A Sunday runs from Saturday 23:00 to
 *   Sunday 23:00 (ArG art. 18); 1 August and the cantonal days set equal to Sundays count the same (art. 20a).
 *
 * A working day is the sessions that start on that local date (a night shift belongs to the day it
 * starts); breaks are the gaps between them. Only closed sessions count. The checks see what was
 * recorded: a break taken without checking out is not visible.
 *
 * Erasable TypeScript; relative imports name the `.ts` file.
 */

import { addDays } from '../dates.ts';
import { legalOvertimeByDay, weekMaximum } from '../extraTime.ts';
import { zonedDate, zonedTime, type TimeSpan } from '../zones.ts';
import type { WorkingTimeCheckOptions, WorkingTimeChecks, WorkingTimeFinding } from './types.ts';
import { attendanceOf, dayFindingsOver, isSunday, nightFindings, requiredBreak, restFindings, sortFindings, weekFindings, type Attendance, type BreakRule, type Span } from './working-time.ts';

export type ActCheck = 'dailyRest' | 'breaks' | 'span' | 'weeklyMaximum' | 'yearlyOvertime' | 'night' | 'sunday';
export const ACT_CHECKS: readonly ActCheck[] = ['dailyRest', 'breaks', 'span', 'weeklyMaximum', 'yearlyOvertime', 'night', 'sunday'];

export const MIN_DAILY_REST_MINUTES = 11 * 60;
export const MAX_DAY_SPAN_MINUTES = 14 * 60;
/** Required break for more than `over` minutes of work. */
export const BREAK_RULES: readonly BreakRule[] = [
  { over: 9 * 60, minutes: 60 },
  { over: 7 * 60, minutes: 30 },
  { over: 5.5 * 60, minutes: 15 },
];
/** Gaps shorter than this are not breaks (switching tasks, a forgotten click). */
export const MIN_BREAK_PART_MINUTES = 15;
/** Beside the half hour of a day over nine hours, short breaks count too (ArGV 1 art. 18 para. 3), from this length on. */
const MIN_SHORT_BREAK_MINUTES = 10;
/** The part of the hour that may not be split up. */
const MAIN_BREAK_MINUTES = 30;
/** More work than this before or after a break needs a break of its own (ArGV 1 art. 18 para. 2). */
const MAX_STRETCH_MINUTES = 5.5 * 60;
const NIGHT_START_HOUR = 23;
const NIGHT_END_HOUR = 6;

export interface ActFinding extends WorkingTimeFinding {
  check: ActCheck;
}

export type ActOptions = WorkingTimeCheckOptions;

/** The minimum break for `workedMinutes` of work in a day. */
export function requiredBreakMinutes(workedMinutes: number): number {
  return requiredBreak(BREAK_RULES, workedMinutes);
}

/** The minutes of break missing on a working day (ArG art. 15, ArGV 1 art. 18); `sessions` in order. */
export function missingBreakMinutes(sessions: readonly Span[]): number {
  const worked = sessions.reduce((sum, s) => sum + (s.end - s.start) / 60000, 0);
  const required = requiredBreakMinutes(worked);
  if (required === 0) return 0;
  // Only a break of more than half an hour may be split up: below it one break has to be long enough.
  const maySplit = required > MAIN_BREAK_MINUTES;
  let longest = 0;
  let breaks = 0;
  let stretches = 0;
  let stretch = 0;
  let shortInStretch = 0;
  let reach = sessions[0].start;
  const endStretch = () => {
    if (stretch > MAX_STRETCH_MINUTES) stretches += Math.max(0, MIN_BREAK_PART_MINUTES - (maySplit ? shortInStretch : 0));
    stretch = 0;
    shortInStretch = 0;
  };
  for (const s of sessions) {
    const gap = Math.max(0, (s.start - reach) / 60000);
    if (gap >= MIN_BREAK_PART_MINUTES) endStretch();
    else if (gap >= MIN_SHORT_BREAK_MINUTES) shortInStretch += gap;
    if (gap >= (maySplit ? MIN_SHORT_BREAK_MINUTES : MIN_BREAK_PART_MINUTES)) breaks += gap;
    if (gap >= MIN_BREAK_PART_MINUTES) longest = Math.max(longest, gap);
    stretch += (s.end - s.start) / 60000;
    reach = Math.max(reach, s.end);
  }
  endStretch();
  return Math.max(Math.min(required, MAIN_BREAK_MINUTES) - longest, maySplit ? required - breaks : 0, stretches, 0);
}

/**
 * Work on Sundays and on holidays set equal to them, on the Sunday or holiday it belongs to: from 23:00 the evening
 * before (or the hour the holiday begins at) to 23:00.
 */
function sundayFindings(a: Attendance): WorkingTimeFinding[] {
  const { timeZone, week } = a.o;
  const minutes = new Map<string, number>();
  for (const s of a.closed) {
    const last = addDays(zonedDate(new Date(s.end), timeZone), 1);
    for (let day = zonedDate(new Date(s.start), timeZone); day <= last; day = addDays(day, 1)) {
      const fromHour = isSunday(day) ? 0 : week?.holidays.get(day)?.sundayFromHour;
      if (fromHour === undefined || !a.inRange(day)) continue;
      const from = fromHour === 0 ? zonedTime(addDays(day, -1), NIGHT_START_HOUR, timeZone) : zonedTime(day, fromHour, timeZone);
      const overlap = Math.min(zonedTime(day, NIGHT_START_HOUR, timeZone).getTime(), s.end) - Math.max(from.getTime(), s.start);
      if (overlap > 0) minutes.set(day, (minutes.get(day) ?? 0) + overlap / 60000);
    }
  }
  return [...minutes].filter(([, m]) => m >= 1).map(([date, m]) => ({ check: 'sunday', date, minutes: Math.round(m) }));
}

/**
 * Findings for one person's sessions. Pass the sessions from the Monday of the year's first week
 * (for the yearly Überzeit) or at least from the day before `from` (for the daily rest) up to
 * `toExclusive`.
 */
export function checkWorkingTimeAct(sessions: readonly TimeSpan[], o: ActOptions): ActFinding[] {
  const a = attendanceOf(sessions, o);
  const out: WorkingTimeFinding[] = [
    ...restFindings(a, MIN_DAILY_REST_MINUTES),
    ...a.days.filter((d) => a.inRange(d.date)).flatMap((d) => {
      const missing = missingBreakMinutes(d.sessions);
      return missing > 0 ? [{ check: 'breaks', date: d.date, minutes: Math.round(missing) }] : [];
    }),
    ...dayFindingsOver(a, 'span', 'span', MAX_DAY_SPAN_MINUTES),
    ...nightFindings(a, NIGHT_START_HOUR, NIGHT_END_HOUR),
    ...sundayFindings(a),
  ];
  const { maxWeeklyMinutes, yearLimitMinutes } = o;
  if (maxWeeklyMinutes === null) return sortFindings(out as ActFinding[], ACT_CHECKS);

  // Weekly maximum: one finding per week (on its Monday) with the minutes above it.
  const maximum = weekMaximum(maxWeeklyMinutes, o.week, a.minutes);
  out.push(...weekFindings(a, 'weeklyMaximum', maximum));

  // Yearly Überzeit: the day each calendar year's total goes beyond the limit, with the minutes
  // above it by the end of the period (or of that year).
  const years = new Set<string>();
  for (let d = o.from; d < o.toExclusive; d = addDays(d, 1)) years.add(d.slice(0, 4));
  for (const year of years) {
    const yearFrom = `${year}-01-01`;
    const yearTo = `${Number(year) + 1}-01-01` < o.toExclusive ? `${Number(year) + 1}-01-01` : o.toExclusive;
    const byDay = legalOvertimeByDay(a.minutes, yearFrom, yearTo, maximum);
    let total = 0;
    let passedOn: string | null = null;
    for (const d of [...byDay.keys()].sort()) {
      total += byDay.get(d) ?? 0;
      if (passedOn === null && total > yearLimitMinutes) passedOn = d;
    }
    if (passedOn !== null && passedOn < o.toExclusive) {
      out.push({ check: 'yearlyOvertime', date: passedOn < o.from ? o.from : passedOn, minutes: Math.round(total - yearLimitMinutes) });
    }
  }

  return sortFindings(out as ActFinding[], ACT_CHECKS);
}

/** The pack's entry: night and Sunday work are counted per shift in the day editor. */
export const CH_WORKING_TIME_CHECKS: WorkingTimeChecks = {
  law: { en: 'Working Hours Act (SECO)', de: 'Arbeitsgesetz (SECO)', fr: 'Loi sur le travail (SECO)', it: 'Legge sul lavoro (SECO)' },
  checks: ACT_CHECKS,
  perShift: ['night', 'sunday'],
  check: checkWorkingTimeAct,
};
