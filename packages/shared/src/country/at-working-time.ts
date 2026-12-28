/**
 * Austria's checks of recorded attendance against the Arbeitszeitgesetz (AZG) and the Arbeitsruhegesetz (ARG), the
 * Austrian pack's `laborLaw.workingTimeChecks`, as hints a person judges:
 *
 * - daily rest of 11 hours (`dailyRest`, § 12 AZG; a collective agreement may shorten it, down to 8);
 * - 30 minutes of breaks for more than 6 hours of work, in parts of 10 minutes at least (`breaks`, § 11 AZG);
 * - at most 12 hours of work a day (`dailyMaximum`) and 60 a week (`weeklyLimit`, § 9 Abs. 1 AZG);
 * - at most 48 hours a week on average over 17 weeks (`weeklyAverage`, § 9 Abs. 4 AZG; a collective agreement may
 *   set a longer period), looked at from each week's end;
 * - 36 hours of rest without a break in every calendar week (`weeklyRest`, §§ 2 to 4 ARG);
 * - work on a Sunday (`sundayWork`) and on a public holiday (`holiday`), which the ARG allows only by exception.
 *
 * Not looked at: the normal working time and overtime by the contract or collective agreement, the Saturday afternoon
 * (§ 3 ARG), night workers' rights (§§ 12a ff. AZG), and the special rules of single trades and of the young.
 * Pure. Erasable TypeScript; relative imports name the `.ts` file.
 */

import { addDays } from '../dates.ts';
import { zonedTime, type TimeSpan } from '../zones.ts';
import type { WorkingTimeCheckOptions, WorkingTimeChecks, WorkingTimeFinding } from './types.ts';
import { attendanceOf, averageFindings, breakFindings, dayFindingsOver, isSunday, minutesOn, restFindings, sortFindings, weekFindings, weeksOf, type Attendance } from './working-time.ts';

export const AT_CHECKS = ['dailyRest', 'breaks', 'dailyMaximum', 'weeklyLimit', 'weeklyAverage', 'weeklyRest', 'sundayWork', 'holiday'] as const;

const HOUR = 3_600_000;
const WEEKLY_REST_HOURS = 36;

/**
 * The weeks without 36 hours of rest at a stretch, with the minutes missing. A rest that runs into the next week (Saturday
 * evening to Monday) counts in full for the week that has a day of it at least; one that has not ended is long enough.
 */
function weeklyRestFindings(a: Attendance): WorkingTimeFinding[] {
  const rests: [number, number][] = [];
  let reach = -Infinity;
  for (const s of a.closed) {
    if (s.start > reach) rests.push([reach, s.start]);
    reach = Math.max(reach, s.end);
  }
  rests.push([reach, Infinity]);
  return weeksOf(a).flatMap(({ monday, date }) => {
    const from = zonedTime(monday, 0, a.o.timeZone).getTime();
    const to = zonedTime(addDays(monday, 7), 0, a.o.timeZone).getTime();
    const longest = Math.max(0, ...rests.map(([x, y]) => {
      const inWeek = Math.min(y, to) - Math.max(x, from);
      return inWeek >= 24 * HOUR ? y - x : inWeek;
    }));
    return longest < WEEKLY_REST_HOURS * HOUR ? [{ check: 'weeklyRest', date, minutes: Math.round((WEEKLY_REST_HOURS * HOUR - longest) / 60000) }] : [];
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
        ...minutesOn(a, 'holiday', (d) => !isSunday(d) && isHoliday(d)),
      ], AT_CHECKS);
    },
  };
}
