/**
 * Germany's checks of recorded attendance against the Arbeitszeitgesetz (ArbZG), the German pack's
 * `laborLaw.workingTimeChecks`, as hints a person judges:
 *
 * - daily rest of 11 hours (`dailyRest`, § 5 Abs. 1);
 * - 30 minutes of breaks for more than 6 hours of work, 45 for more than 9, in parts of 15 minutes at least, and never
 *   more than 6 hours without one (`breaks`, § 4);
 * - at most 10 hours of work a day (`tenHours`, § 3);
 * - 8 hours on average per working day within 24 weeks, Monday to Saturday: 48 a week (`halfYearAverage`, § 3), looked
 *   at from each week's end;
 * - work on a Sunday (`sundayWork`) and on a public holiday of the person's Land (`holiday`), which the law allows only
 *   by exception (§§ 9, 10), and the Sundays beyond those that leave 15 a year free (`freeSundays`, § 11 Abs. 1), told
 *   for the Sunday that goes beyond.
 *
 * Not looked at: the six calendar months the average may be taken over instead, the shorter average of night workers
 * (§ 6 Abs. 2), the substitute day of rest (§ 11 Abs. 3), the hour less of rest in hospitals, restaurants and others
 * (§ 5 Abs. 2), collective agreements (§ 7), a Sunday moved by up to six hours in shift work (§ 9 Abs. 2). The young,
 * pregnant women and nursing mothers have rulebooks of their own (de-rulebooks.ts).
 * Pure. Erasable TypeScript; relative imports name the `.ts` file.
 */

import { addDays, datesBetween } from '../dates.ts';
import type { TimeSpan } from '../zones.ts';
import type { WorkingTimeCheckOptions, WorkingTimeChecks, WorkingTimeFinding } from './types.ts';
import { attendanceOf, averageFindings, dayFindingsOver, isSunday, minutesOn, requiredBreak, restFindings, sortFindings, type Attendance, type BreakRule, type Span } from './working-time.ts';

export const DE_CHECKS = ['dailyRest', 'breaks', 'tenHours', 'halfYearAverage', 'sundayWork', 'holiday', 'freeSundays'] as const;

/** Required break for more than `over` minutes of work. */
export const DE_BREAK_RULES: readonly BreakRule[] = [{ over: 9 * 60, minutes: 45 }, { over: 6 * 60, minutes: 30 }];
export const DE_DAILY_REST_MINUTES = 11 * 60;
export const DE_DAILY_MAXIMUM_MINUTES = 10 * 60;
export const DE_AVERAGE = { weeks: 24, minutes: 48 * 60 } as const;
export const DE_FREE_SUNDAYS = 15;
const MIN_BREAK_PART = 15;
const MAX_STRETCH = 6 * 60;

/** The minutes of break missing on a working day; `sessions` in order. */
export function deMissingBreak(sessions: readonly Span[]): number {
  let worked = 0;
  let breaks = 0;
  let stretch = 0;
  let longestStretch = 0;
  let reach = sessions[0].start;
  for (const s of sessions) {
    const gap = (s.start - reach) / 60000;
    if (gap >= MIN_BREAK_PART) {
      breaks += gap;
      stretch = 0;
    }
    stretch += (s.end - s.start) / 60000;
    worked += (s.end - s.start) / 60000;
    longestStretch = Math.max(longestStretch, stretch);
    reach = Math.max(reach, s.end);
  }
  return Math.max(requiredBreak(DE_BREAK_RULES, worked) - breaks, longestStretch > MAX_STRETCH ? MIN_BREAK_PART : 0, 0);
}

/** The Sundays with work that leave fewer than 15 of their year free, each with its work. */
function freeSundayFindings(a: Attendance): WorkingTimeFinding[] {
  const years = new Set([a.o.from.slice(0, 4), addDays(a.o.toExclusive, -1).slice(0, 4)]);
  return [...years].flatMap((year) => {
    const sundays = datesBetween(`${year}-01-01`, `${Number(year) + 1}-01-01`).filter(isSunday);
    const worked = sundays.filter((d) => (a.minutes.get(d) ?? 0) >= 1);
    return worked.slice(sundays.length - DE_FREE_SUNDAYS).filter(a.inRange).map((date) => ({ check: 'freeSundays', date, minutes: Math.round(a.minutes.get(date)!) }));
  });
}

export const DE_WORKING_TIME_CHECKS: WorkingTimeChecks = {
  law: { en: 'Working Hours Act (ArbZG)', de: 'Arbeitszeitgesetz', fr: 'Loi sur le temps de travail (ArbZG)', it: 'Legge sull’orario di lavoro (ArbZG)' },
  checks: DE_CHECKS,
  perShift: ['sundayWork', 'holiday'],
  check(sessions: readonly TimeSpan[], o: WorkingTimeCheckOptions): WorkingTimeFinding[] {
    const a = attendanceOf(sessions, o);
    return sortFindings([
      ...restFindings(a, DE_DAILY_REST_MINUTES),
      ...a.days.filter((d) => a.inRange(d.date)).flatMap((d) => {
        const missing = Math.round(deMissingBreak(d.sessions));
        return missing > 0 ? [{ check: 'breaks', date: d.date, minutes: missing }] : [];
      }),
      ...dayFindingsOver(a, 'tenHours', 'worked', DE_DAILY_MAXIMUM_MINUTES),
      ...averageFindings(a, DE_AVERAGE.minutes, DE_AVERAGE.weeks, 'halfYearAverage'),
      ...minutesOn(a, 'sundayWork', isSunday),
      ...minutesOn(a, 'holiday', (d) => !isSunday(d) && o.week?.holidays.get(d)?.sundayFromHour !== undefined),
      ...freeSundayFindings(a),
    ], DE_CHECKS);
  },
};
