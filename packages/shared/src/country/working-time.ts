/**
 * The pieces of the countries' working-time checks (ch-working-time-act.ts, at-working-time.ts, li-working-time.ts):
 * one person's closed sessions as working days and as minutes per local day, and the findings the laws share, each
 * with the country's own limit. A working day is the sessions that start on that local date (a night shift belongs to
 * the day it starts); breaks are the gaps between them. The checks see what was recorded: a break taken without
 * checking out is not visible. Pure. Erasable TypeScript; relative imports name the `.ts` file.
 */

import { addDays, weekdayIndex } from '../dates.ts';
import { legalOvertimeByDay, weekStart, type WeeklyMaximum } from '../extraTime.ts';
import { minutesByLocalDay, zonedDate, zonedTime, type TimeSpan } from '../zones.ts';
import type { WorkingTimeCheckOptions, WorkingTimeFinding } from './types.ts';

export interface Span { start: number; end: number }
export interface BreakRule { over: number; minutes: number }

/** A person's sessions, prepared for the checks. */
export interface Attendance {
  o: WorkingTimeCheckOptions;
  /** Closed sessions in order. */
  closed: Span[];
  /** The sessions by the local day they start on, the days in order. */
  days: { date: string; sessions: Span[] }[];
  /** Minutes per local day, split at midnight. */
  minutes: Map<string, number>;
  inRange(day: string): boolean;
}

const ms = (d: Date | string) => new Date(d).getTime();

export function attendanceOf(sessions: readonly TimeSpan[], o: WorkingTimeCheckOptions): Attendance {
  const closed = sessions
    .map((s) => ({ start: ms(s.start), end: ms(s.end) }))
    .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start)
    .sort((a, b) => a.start - b.start);
  const days = new Map<string, Span[]>();
  for (const s of closed) {
    const d = zonedDate(new Date(s.start), o.timeZone);
    const list = days.get(d) ?? [];
    list.push(s);
    days.set(d, list);
  }
  const earliest = closed.length ? zonedDate(new Date(closed[0].start), o.timeZone) : o.from;
  return {
    o,
    closed,
    days: [...days].map(([date, list]) => ({ date, sessions: list })).sort((a, b) => a.date.localeCompare(b.date)),
    minutes: minutesByLocalDay(
      closed.map((s) => ({ start: new Date(s.start), end: new Date(s.end) })),
      earliest < o.from ? earliest : o.from,
      o.toExclusive,
      o.timeZone,
    ),
    inRange: (d) => d >= o.from && d < o.toExclusive,
  };
}

/** The rest before each working day, short of `minutes` (`dailyRest`). */
export function restFindings(a: Attendance, minutes: number): WorkingTimeFinding[] {
  const out: WorkingTimeFinding[] = [];
  a.days.forEach((day, i) => {
    if (i === 0 || !a.inRange(day.date)) return;
    const rest = (day.sessions[0].start - Math.max(...a.days[i - 1].sessions.map((s) => s.end))) / 60000;
    if (rest >= 0 && rest < minutes) out.push({ check: 'dailyRest', date: day.date, minutes: Math.round(minutes - rest) });
  });
  return out;
}

/** Each working day in the period: the minutes worked, the breaks (gaps of `minPart` minutes at least) and the span from the first start to the last end. */
export function workedDays(a: Attendance, minPart: number): { date: string; worked: number; breaks: number; span: number }[] {
  return a.days.filter((d) => a.inRange(d.date)).map(({ date, sessions }) => {
    let breaks = 0;
    let reach = sessions[0].end;
    for (const s of sessions.slice(1)) {
      const gap = (s.start - reach) / 60000;
      if (gap >= minPart) breaks += gap;
      reach = Math.max(reach, s.end);
    }
    return { date, worked: sessions.reduce((sum, s) => sum + (s.end - s.start) / 60000, 0), breaks, span: (reach - sessions[0].start) / 60000 };
  });
}

/** The break the first rule that applies asks for (`rules` from the longest day down). */
export function requiredBreak(rules: readonly BreakRule[], workedMinutes: number): number {
  return rules.find((r) => workedMinutes > r.over)?.minutes ?? 0;
}

/** Breaks shorter than the rules ask (`breaks`). */
export function breakFindings(a: Attendance, rules: readonly BreakRule[], minPart: number): WorkingTimeFinding[] {
  return workedDays(a, minPart).flatMap((d) => {
    const required = requiredBreak(rules, d.worked);
    return d.breaks < required ? [{ check: 'breaks', date: d.date, minutes: Math.round(required - d.breaks) }] : [];
  });
}

/** The working days whose `of` (work, or the span with its breaks) is above `limit`. */
export function dayFindingsOver(a: Attendance, check: string, of: 'worked' | 'span', limit: number): WorkingTimeFinding[] {
  return workedDays(a, 0).filter((d) => d[of] > limit).map((d) => ({ check, date: d.date, minutes: Math.round(d[of] - limit) }));
}

/** The Mondays whose week touches the period, and the day a finding about that week is given on: its Monday, or the period's first day. */
export function weeksOf(a: Attendance): { monday: string; date: string }[] {
  const out: { monday: string; date: string }[] = [];
  for (let monday = weekStart(a.o.from); monday < a.o.toExclusive; monday = addDays(monday, 7)) out.push({ monday, date: monday < a.o.from ? a.o.from : monday });
  return out;
}

/** The weeks (Monday to Sunday) above `max` minutes of attendance, with the minutes above it. */
export function weekFindings(a: Attendance, check: string, max: WeeklyMaximum): WorkingTimeFinding[] {
  const perWeek = new Map<string, number>();
  for (const [d, m] of legalOvertimeByDay(a.minutes, weekStart(a.o.from), a.o.toExclusive, max)) perWeek.set(weekStart(d), (perWeek.get(weekStart(d)) ?? 0) + m);
  return weeksOf(a).flatMap(({ monday, date }) => {
    const m = perWeek.get(monday) ?? 0;
    return m > 0 ? [{ check, date, minutes: Math.round(m) }] : [];
  });
}

/** How many weeks an average is worked out over (`weeklyAverage`). */
export const AVERAGE_WEEKS = 17;

/**
 * The weeks at whose end the average of the last 17 is above `max`, with the minutes above it per week. A week without
 * attendance (vacation, sickness, before the employment) counts as zero, so what is found is above the limit in any
 * case, and what lies just above it only without the absences is not found.
 */
export function averageFindings(a: Attendance, max: number): WorkingTimeFinding[] {
  const week = new Map<string, number>();
  for (const [d, m] of a.minutes) week.set(weekStart(d), (week.get(weekStart(d)) ?? 0) + m);
  return weeksOf(a).flatMap(({ monday, date }) => {
    // A week without work passes no limit itself.
    if (!week.get(monday)) return [];
    let total = 0;
    for (let i = 0; i < AVERAGE_WEEKS; i++) total += week.get(addDays(monday, -7 * i)) ?? 0;
    const over = Math.round(total / AVERAGE_WEEKS - max);
    return over > 0 ? [{ check: 'weeklyAverage', date, minutes: over }] : [];
  });
}

/** The minutes between `fromHour` in the evening and `toHour` in the morning, per local day they fall on (`night`). */
export function nightFindings(a: Attendance, fromHour: number, toHour: number): WorkingTimeFinding[] {
  const { timeZone } = a.o;
  const night = new Map<string, number>();
  for (const s of a.closed) {
    for (let day = zonedDate(new Date(s.start), timeZone); ; day = addDays(day, 1)) {
      const dayStart = zonedTime(day, 0, timeZone).getTime();
      if (dayStart >= s.end) break;
      for (const [from, to] of [
        [dayStart, zonedTime(day, toHour, timeZone).getTime()],
        [zonedTime(day, fromHour, timeZone).getTime(), zonedTime(addDays(day, 1), 0, timeZone).getTime()],
      ]) {
        const overlap = Math.min(to, s.end) - Math.max(from, s.start);
        if (overlap > 0) night.set(day, (night.get(day) ?? 0) + overlap / 60000);
      }
    }
  }
  return [...night].filter(([day, m]) => a.inRange(day) && m >= 1).map(([date, m]) => ({ check: 'night', date, minutes: Math.round(m) }));
}

/** The minutes worked on the days `is` picks (Sundays, public holidays), by local calendar day. */
export function minutesOn(a: Attendance, check: string, is: (day: string) => boolean): WorkingTimeFinding[] {
  return [...a.minutes].filter(([day, m]) => a.inRange(day) && m > 0 && is(day)).map(([date, m]) => ({ check, date, minutes: m }));
}

export const isSunday = (day: string): boolean => weekdayIndex(day) === 6;

/** By day, one day's findings in the order of `checks`. */
export function sortFindings<T extends WorkingTimeFinding>(findings: T[], checks: readonly string[]): T[] {
  return findings.sort((a, b) => (a.date === b.date ? checks.indexOf(a.check) - checks.indexOf(b.check) : a.date < b.date ? -1 : 1));
}

/**
 * The longest rest at a stretch of the week that begins on a Monday, in minutes. One that runs into the next week
 * (Saturday evening to Monday) counts in full for the week that has a day of it at least; one that has not ended is
 * long enough.
 */
export function longestWeeklyRest(a: Attendance, monday: string): number {
  const from = zonedTime(monday, 0, a.o.timeZone).getTime();
  const to = zonedTime(addDays(monday, 7), 0, a.o.timeZone).getTime();
  let longest = 0;
  let reach = -Infinity;
  for (const s of [...a.closed, { start: Infinity, end: Infinity }]) {
    if (s.start > reach) {
      const inWeek = Math.min(s.start, to) - Math.max(reach, from);
      longest = Math.max(longest, inWeek >= 24 * 3_600_000 ? s.start - reach : inWeek);
    }
    reach = Math.max(reach, s.end);
  }
  return longest / 60000;
}
