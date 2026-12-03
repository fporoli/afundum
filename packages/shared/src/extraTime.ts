// Statutory extra time (Switzerland: Überzeit) counted per calendar week, and the week's Monday. Here rather than in
// worktime.ts so the country packs' checks can use them without a cycle (worktime.ts reads the packs). Re-exported by
// worktime.ts. Erasable TypeScript; relative imports name the `.ts` file.

import { addDays, datesBetween, weekdayIndex } from './dates.ts';

/** Monday of the date's week. */
export function weekStart(date: string): string {
  return addDays(date, -weekdayIndex(date));
}

/**
 * Überzeit per day in [from, to): minutes of each day's attendance that lie beyond the weekly
 * maximum. Weeks starting before `from` count their earlier days from `attendance` too, so it
 * should cover from `weekStart(from)`.
 */
export function legalOvertimeByDay(attendance: ReadonlyMap<string, number>, from: string, toExclusive: string, maxWeeklyMinutes: number): Map<string, number> {
  const out = new Map<string, number>();
  if (from >= toExclusive) return out;
  let cumulative = 0;
  // From a Monday on, day by day: every seventh day starts a new week.
  let weekday = 0;
  for (const date of datesBetween(weekStart(from), toExclusive)) {
    if (weekday === 7) {
      weekday = 0;
      cumulative = 0;
    }
    weekday++;
    const before = Math.max(0, cumulative - maxWeeklyMinutes);
    cumulative += attendance.get(date) ?? 0;
    const excess = Math.max(0, cumulative - maxWeeklyMinutes) - before;
    if (date >= from && excess > 0) out.set(date, excess);
  }
  return out;
}

/** Total Überzeit in [from, to). */
export function legalOvertimeBetween(attendance: ReadonlyMap<string, number>, from: string, toExclusive: string, maxWeeklyMinutes: number): number {
  let total = 0;
  for (const minutes of legalOvertimeByDay(attendance, from, toExclusive, maxWeeklyMinutes).values()) total += minutes;
  return total;
}
