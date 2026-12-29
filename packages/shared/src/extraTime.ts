// Statutory extra time (Switzerland: Überzeit) counted per calendar week, and the week's Monday. Here rather than in
// worktime.ts so the country packs' checks can use them without a cycle (worktime.ts reads the packs). Re-exported by
// worktime.ts. Erasable TypeScript; relative imports name the `.ts` file.

import { addDays, datesBetween, weekdayIndex } from './dates.ts';

/** Monday of the date's week. */
export function weekStart(date: string): string {
  return addDays(date, -weekdayIndex(date));
}

/** What a week's maximum depends on: a person's holidays by day and the minutes they usually work on a day. */
export interface WeekPlan {
  holidays: ReadonlyMap<string, { sundayFromHour?: number }>;
  scheduledMinutes(day: string): number;
  /**
   * The minutes the person would have worked on a day of approved absence (vacation, sickness; not a day off taken from
   * overtime): the averages leave such times out by counting them as worked. Unset = none known.
   */
  absentMinutes?(day: string): number;
}

/** A weekly maximum: the same every week, or by the week's Monday (`weekMaximum`). */
export type WeeklyMaximum = number | ((monday: string) => number);

/** Work on a holiday beyond this earns a substitute day of rest (ArG art. 20 para. 2). */
const SUBSTITUTE_REST_OVER_MINUTES = 5 * 60;

/**
 * The weekly maximum by week. A holiday set equal to a Sunday (`sundayFromHour`) on a day the person usually works
 * lowers its week's maximum by that day's share of the week's planned minutes (ArGV 1 art. 23 para. 1: 8.5 of 41.5
 * hours off leave 35.8 of 45). Who works more than five hours on the holiday gets a substitute day of rest, and the law
 * lowers the maximum in that day's week instead (para. 2): it is not recorded which one, so nothing is lowered then.
 */
export function weekMaximum(max: number, plan: WeekPlan | undefined, attendance: ReadonlyMap<string, number>): WeeklyMaximum {
  if (!plan) return max;
  const known = new Map<string, number>();
  return (monday) => {
    let result = known.get(monday);
    if (result === undefined) {
      let week = 0;
      let off = 0;
      for (const day of datesBetween(monday, addDays(monday, 7))) {
        const scheduled = plan.scheduledMinutes(day);
        week += scheduled;
        const fromHour = plan.holidays.get(day)?.sundayFromHour;
        if (fromHour === undefined) continue;
        const share = fromHour === 0 ? 1 : 0.5;
        const workedOnIt = (attendance.get(day) ?? 0) - scheduled * (1 - share);
        if (workedOnIt <= SUBSTITUTE_REST_OVER_MINUTES) off += scheduled * share;
      }
      known.set(monday, (result = week > 0 ? Math.round(max * (1 - off / week)) : max));
    }
    return result;
  };
}

/**
 * Überzeit per day in [from, to): minutes of each day's attendance that lie beyond the weekly
 * maximum. Weeks starting before `from` count their earlier days from `attendance` too, so it
 * should cover from `weekStart(from)`.
 */
export function legalOvertimeByDay(attendance: ReadonlyMap<string, number>, from: string, toExclusive: string, maximum: WeeklyMaximum): Map<string, number> {
  const out = new Map<string, number>();
  if (from >= toExclusive) return out;
  const maxOf = (monday: string) => (typeof maximum === 'number' ? maximum : maximum(monday));
  const first = weekStart(from);
  let max = maxOf(first);
  let cumulative = 0;
  // From a Monday on, day by day: every seventh day starts a new week.
  let weekday = 0;
  for (const date of datesBetween(first, toExclusive)) {
    if (weekday === 7) {
      weekday = 0;
      cumulative = 0;
      max = maxOf(date);
    }
    weekday++;
    const before = Math.max(0, cumulative - max);
    cumulative += attendance.get(date) ?? 0;
    const excess = Math.max(0, cumulative - max) - before;
    if (date >= from && excess > 0) out.set(date, excess);
  }
  return out;
}

/** Total Überzeit in [from, to). */
export function legalOvertimeBetween(attendance: ReadonlyMap<string, number>, from: string, toExclusive: string, maximum: WeeklyMaximum): number {
  let total = 0;
  for (const minutes of legalOvertimeByDay(attendance, from, toExclusive, maximum).values()) total += minutes;
  return total;
}
