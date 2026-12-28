/**
 * Liechtenstein's checks of recorded attendance against its Arbeitsgesetz (ArG, LR 822.10), the pack's
 * `laborLaw.workingTimeChecks`, as hints a person judges:
 *
 * - daily rest of 11 hours (`dailyRest`, Art. 15a; once a week 8 are allowed if 11 are kept on average over two weeks);
 * - breaks of 15, 30 and 60 minutes for more than 5½, 7 and 9 hours of work (`breaks`, Art. 15; as in Switzerland);
 * - a person's day within 13 hours, breaks and overtime included (`daySpan`, Art. 10; Switzerland: 14);
 * - more than 48 hours in a week (`weeklyLimit`, Art. 9: the higher of the two weekly maximums. For industry, offices,
 *   technical staff and large shops it is 45: the hours between are Überzeit there, which is not told);
 * - at most 48 hours a week on average within four months, Überzeit included (`weeklyAverage`, Art. 12), worked out over
 *   17 weeks, a few days less than four months;
 * - night work (23:00 to 06:00, `night`, Art. 16 and 17) and work on a Sunday (`sunday`) or on a holiday set equal to it
 *   (`holiday`, Art. 18), which need a permit unless the business is exempt.
 *
 * Not looked at: the two hours of Überzeit a day at most (Art. 12). Pure. Erasable TypeScript; relative imports name
 * the `.ts` file.
 */

import type { TimeSpan } from '../zones.ts';
import { BREAK_RULES, MIN_BREAK_PART_MINUTES } from './ch-working-time-act.ts';
import type { WorkingTimeCheckOptions, WorkingTimeChecks, WorkingTimeFinding } from './types.ts';
import { attendanceOf, averageFindings, breakFindings, dayFindingsOver, isSunday, minutesOn, nightFindings, restFindings, sortFindings, weekFindings } from './working-time.ts';

export const LI_CHECKS = ['dailyRest', 'breaks', 'daySpan', 'weeklyLimit', 'weeklyAverage', 'night', 'sunday', 'holiday'] as const;

/** The checks; `isHoliday` says which days the law sets equal to Sundays (the pack's own). */
export function liWorkingTimeChecks(isHoliday: (day: string) => boolean): WorkingTimeChecks {
  return {
    law: { en: 'Working Hours Act (Liechtenstein)', de: 'Arbeitsgesetz (Liechtenstein)', fr: 'Loi sur le travail (Liechtenstein)', it: 'Legge sul lavoro (Liechtenstein)' },
    checks: LI_CHECKS,
    perShift: ['night', 'sunday', 'holiday'],
    check(sessions: readonly TimeSpan[], o: WorkingTimeCheckOptions): WorkingTimeFinding[] {
      const a = attendanceOf(sessions, o);
      return sortFindings([
        ...restFindings(a, 11 * 60),
        ...breakFindings(a, BREAK_RULES, MIN_BREAK_PART_MINUTES),
        ...dayFindingsOver(a, 'daySpan', 'span', 13 * 60),
        ...weekFindings(a, 'weeklyLimit', 48 * 60),
        ...averageFindings(a, 48 * 60),
        ...nightFindings(a, 23, 6),
        ...minutesOn(a, 'sunday', isSunday),
        ...minutesOn(a, 'holiday', (d) => !isSunday(d) && isHoliday(d)),
      ], LI_CHECKS);
    },
  };
}
