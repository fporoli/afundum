/**
 * Austria's checks of recorded attendance against the Arbeitszeitgesetz (AZG) and the Arbeitsruhegesetz (ARG), the
 * Austrian pack's `laborLaw.workingTimeChecks`, as hints a person judges:
 *
 * - daily rest of 11 hours (`dailyRest`, § 12 AZG; a collective agreement may shorten it, down to 8);
 * - 30 minutes of breaks for more than 6 hours of work, in parts of 10 minutes at least (`breaks`, § 11 AZG);
 * - at most 12 hours of work a day (`dailyMaximum`) and 60 a week (`weeklyLimit`, § 9 Abs. 1 AZG);
 * - at most 48 hours a week on average over 17 weeks (`weeklyAverage`, § 9 Abs. 4 AZG; a collective agreement may
 *   set a longer period), looked at from each week's end;
 * - 36 hours of rest without a break in every calendar week, with a whole calendar day in it (`weeklyRest`, §§ 2 to 4 ARG);
 * - work on a Sunday (`sundayWork`) and on a public holiday (`holiday`), which the ARG allows only by exception. A
 *   night shift may run into the holiday: 24 hours of rest that begin by 6 o'clock are enough (§ 7 Abs. 1 ARG).
 *
 * Not looked at: the normal working time and overtime by the contract or collective agreement, the Saturday afternoon
 * (§ 3 ARG), a shift plan's shorter weekly rest (§ 5 ARG), night workers' rights (§§ 12a ff. AZG), and the special rules of single trades.
 * The young, pregnant women and nursing mothers have rulebooks of their own (at-rulebooks.ts).
 * Pure. Erasable TypeScript; relative imports name the `.ts` file.
 */

import type { TimeSpan } from '../zones.ts';
import type { WorkingTimeCheckOptions, WorkingTimeChecks, WorkingTimeFinding } from './types.ts';
import { attendanceOf, averageFindings, breakFindings, dayFindingsOver, dayOfRestFrom, isSunday, minutesOn, missingRestWithDay, restFindings, sortFindings, weekFindings, weeksOf, type Attendance } from './working-time.ts';

export const AT_CHECKS = ['dailyRest', 'breaks', 'dailyMaximum', 'weeklyLimit', 'weeklyAverage', 'weeklyRest', 'sundayWork', 'holiday'] as const;

const WEEKLY_REST = 36 * 60;

/** The latest hour the rest on a public holiday may begin at. */
const HOLIDAY_REST_BY_HOUR = 6;

/** The weeks without 36 hours of rest at a stretch that have a whole calendar day in them, with the minutes missing. */
function weeklyRestFindings(a: Attendance): WorkingTimeFinding[] {
  return weeksOf(a).flatMap(({ monday, date }) => {
    const missing = Math.round(missingRestWithDay(a, monday, WEEKLY_REST));
    return missing > 0 ? [{ check: 'weeklyRest', date, minutes: missing }] : [];
  });
}

/** The checks; `isHoliday` says which days are public holidays (the pack's own). */
export function atWorkingTimeChecks(isHoliday: (day: string) => boolean): WorkingTimeChecks {
  return {
    law: { en: 'Working time law (AZG, ARG)', de: 'Arbeitszeitgesetz und Arbeitsruhegesetz', fr: 'Droit du temps de travail (AZG, ARG)', it: 'Diritto dell’orario di lavoro (AZG, ARG)' },
    checks: AT_CHECKS,
    perShift: ['sundayWork', 'holiday'],
    check(sessions: readonly TimeSpan[], o: WorkingTimeCheckOptions): WorkingTimeFinding[] {
      const a = attendanceOf(sessions, o);
      return sortFindings([
        ...restFindings(a, 11 * 60),
        ...breakFindings(a, [{ over: 6 * 60, minutes: 30 }], 10),
        ...dayFindingsOver(a, 'dailyMaximum', 'worked', 12 * 60),
        ...weekFindings(a, 'weeklyLimit', 60 * 60),
        ...averageFindings(a, 48 * 60),
        ...weeklyRestFindings(a),
        ...minutesOn(a, 'sundayWork', isSunday),
        ...minutesOn(a, 'holiday', (d) => !isSunday(d) && isHoliday(d) && !dayOfRestFrom(a, d, HOLIDAY_REST_BY_HOUR)),
      ], AT_CHECKS);
    },
  };
}
