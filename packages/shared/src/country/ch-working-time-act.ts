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
 * - breaks of at least 15 / 30 / 60 minutes for more than 5½ / 7 / 9 hours of work (`breaks`);
 * - day and evening work within 14 hours, breaks included (`span`);
 * - the weekly maximum (45 or 50 hours, the organization's `legalMaxWeeklyMinutes`): every week
 *   above it is Überzeit (`weeklyMaximum`);
 * - Überzeit per calendar year at most 170 or 140 hours (`legalOvertimeYearLimitMinutes`):
 *   `yearlyOvertime` once the year's total goes beyond it;
 * - night work (23:00 to 06:00) and Sunday work need a permit unless ArGV 2 exempts the business:
 *   listed as `night` and `sunday` for a person to check against the permits.
 *
 * A working day is the sessions that start on that local date (a night shift belongs to the day it
 * starts); breaks are the gaps between them. Only closed sessions count. The checks see what was
 * recorded: a break taken without checking out is not visible.
 *
 * Erasable TypeScript; relative imports name the `.ts` file.
 */

import { addDays } from '../dates.ts';
import { legalOvertimeByDay } from '../extraTime.ts';
import type { TimeSpan } from '../zones.ts';
import type { WorkingTimeCheckOptions, WorkingTimeChecks, WorkingTimeFinding } from './types.ts';
import { attendanceOf, breakFindings, dayFindingsOver, isSunday, minutesOn, nightFindings, requiredBreak, restFindings, sortFindings, weekFindings, type BreakRule } from './working-time.ts';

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

/**
 * Findings for one person's sessions. Pass the sessions from the Monday of the year's first week
 * (for the yearly Überzeit) or at least from the day before `from` (for the daily rest) up to
 * `toExclusive`.
 */
export function checkWorkingTimeAct(sessions: readonly TimeSpan[], o: ActOptions): ActFinding[] {
  const a = attendanceOf(sessions, o);
  const out: WorkingTimeFinding[] = [
    ...restFindings(a, MIN_DAILY_REST_MINUTES),
    ...breakFindings(a, BREAK_RULES, MIN_BREAK_PART_MINUTES),
    ...dayFindingsOver(a, 'span', 'span', MAX_DAY_SPAN_MINUTES),
    ...nightFindings(a, NIGHT_START_HOUR, NIGHT_END_HOUR),
    ...minutesOn(a, 'sunday', isSunday),
  ];
  const { maxWeeklyMinutes, yearLimitMinutes } = o;
  if (maxWeeklyMinutes === null) return sortFindings(out as ActFinding[], ACT_CHECKS);

  // Weekly maximum: one finding per week (on its Monday) with the minutes above it.
  out.push(...weekFindings(a, 'weeklyMaximum', maxWeeklyMinutes));

  // Yearly Überzeit: the day each calendar year's total goes beyond the limit, with the minutes
  // above it by the end of the period (or of that year).
  const years = new Set<string>();
  for (let d = o.from; d < o.toExclusive; d = addDays(d, 1)) years.add(d.slice(0, 4));
  for (const year of years) {
    const yearFrom = `${year}-01-01`;
    const yearTo = `${Number(year) + 1}-01-01` < o.toExclusive ? `${Number(year) + 1}-01-01` : o.toExclusive;
    const byDay = legalOvertimeByDay(a.minutes, yearFrom, yearTo, maxWeeklyMinutes);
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
