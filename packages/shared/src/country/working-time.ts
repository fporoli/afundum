/**
 * The pieces of the countries' working-time checks (ch-working-time-act.ts, at-working-time.ts, de-working-time.ts,
 * li-working-time.ts): one person's closed sessions as working days and as minutes per local day, and the findings the laws share, each
 * with the country's own limit. A working day is the sessions that start on that local date (a night shift belongs to
 * the day it starts, also what follows a break after midnight); breaks are the gaps between them. The checks see what was recorded: a break taken without
 * checking out is not visible. Pure. Erasable TypeScript; relative imports name the `.ts` file.
 */

import { addDays, datesBetween, weekdayIndex } from '../dates.ts';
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
  /** The sessions by working day: the local day they start on, or the day before's where they go on with its shift; in order. */
  days: { date: string; sessions: Span[] }[];
  /** Minutes per local day, split at midnight. */
  minutes: Map<string, number>;
  inRange(day: string): boolean;
}

/** A session of the next day this soon after the last one goes on with its working day: a night shift's break after midnight. */
const SAME_SHIFT_MS = 3 * 3_600_000;
const DAY_MS = 24 * 3_600_000;

const ms = (d: Date | string) => new Date(d).getTime();

export function attendanceOf(sessions: readonly TimeSpan[], o: WorkingTimeCheckOptions): Attendance {
  const closed = sessions
    .map((s) => ({ start: ms(s.start), end: ms(s.end) }))
    .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start)
    .sort((a, b) => a.start - b.start);
  const days = new Map<string, Span[]>();
  /** The working day so far. */
  let current = { date: '', start: 0, end: -Infinity };
  for (const s of closed) {
    let date = zonedDate(new Date(s.start), o.timeZone);
    if (date > current.date && s.start - current.end <= SAME_SHIFT_MS && s.start - current.start < DAY_MS) date = current.date;
    if (current.date === date) current.end = Math.max(current.end, s.end);
    else current = { date, start: s.start, end: s.end };
    const list = days.get(date) ?? [];
    list.push(s);
    days.set(date, list);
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

/** How many weeks an average is worked out over (`weeklyAverage`); Germany's is longer (`halfYearAverage`). */
export const AVERAGE_WEEKS = 17;
/** The longest of the countries' averages: how far back the checks look. */
export const LONGEST_AVERAGE_WEEKS = 24;

/**
 * The weeks at whose end the average of the last `weeks` is above `max`, with the minutes above it per week. Vacation,
 * sickness and other approved absences count with what would have been worked (`WeekPlan.absentMinutes`), so they do not
 * make room for longer weeks (Directive 2003/88/EC art. 16 (b)). Other times without attendance (before the employment,
 * holidays, days off taken from overtime) count as zero.
 */
export function averageFindings(a: Attendance, max: number, weeks = AVERAGE_WEEKS, check = 'weeklyAverage'): WorkingTimeFinding[] {
  const week = new Map<string, number>();
  for (const [d, m] of a.minutes) week.set(weekStart(d), (week.get(weekStart(d)) ?? 0) + m);
  const absent = new Map<string, number>();
  const absentIn = (monday: string): number => {
    const known = absent.get(monday);
    if (known !== undefined) return known;
    const minutes = a.o.week?.absentMinutes ? datesBetween(monday, addDays(monday, 7)).reduce((s, d) => s + a.o.week!.absentMinutes!(d), 0) : 0;
    absent.set(monday, minutes);
    return minutes;
  };
  return weeksOf(a).flatMap(({ monday, date }) => {
    // A week without work passes no limit itself.
    if (!week.get(monday)) return [];
    let total = 0;
    for (let i = 0; i < weeks; i++) total += (week.get(addDays(monday, -7 * i)) ?? 0) + absentIn(addDays(monday, -7 * i));
    const over = Math.round(total / weeks - max);
    return over > 0 ? [{ check, date, minutes: over }] : [];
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

/**
 * The work on the days `fromHourOf` gives an hour for, on the day it belongs to, where the law has a Sunday run from
 * 23:00 to 23:00 (Switzerland, Liechtenstein): from 23:00 the evening before (or the hour the holiday begins at).
 */
export function shiftedDayFindings(a: Attendance, check: string, fromHourOf: (day: string) => number | undefined): WorkingTimeFinding[] {
  const { timeZone } = a.o;
  const minutes = new Map<string, number>();
  for (const s of a.closed) {
    const last = addDays(zonedDate(new Date(s.end), timeZone), 1);
    for (let day = zonedDate(new Date(s.start), timeZone); day <= last; day = addDays(day, 1)) {
      const fromHour = fromHourOf(day);
      if (fromHour === undefined || !a.inRange(day)) continue;
      const from = fromHour === 0 ? zonedTime(addDays(day, -1), SUNDAY_CHANGE_HOUR, timeZone) : zonedTime(day, fromHour, timeZone);
      const overlap = Math.min(zonedTime(day, SUNDAY_CHANGE_HOUR, timeZone).getTime(), s.end) - Math.max(from.getTime(), s.start);
      if (overlap > 0) minutes.set(day, (minutes.get(day) ?? 0) + overlap / 60000);
    }
  }
  return [...minutes].filter(([, m]) => m >= 1).map(([date, m]) => ({ check, date, minutes: Math.round(m) }));
}
const SUNDAY_CHANGE_HOUR = 23;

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

/** The rests at a stretch that touch the week beginning on a Monday; the one before the first session and the one after the last have no end. */
function restsOf(a: Attendance, monday: string): Span[] {
  const from = zonedTime(monday, 0, a.o.timeZone).getTime();
  const to = zonedTime(addDays(monday, 7), 0, a.o.timeZone).getTime();
  const out: Span[] = [];
  let reach = -Infinity;
  for (const s of [...a.closed, { start: Infinity, end: Infinity }]) {
    if (s.start > reach && s.start > from && reach < to) out.push({ start: reach, end: s.start });
    reach = Math.max(reach, s.end);
  }
  return out;
}

/**
 * What the week that begins on a Monday lacks, in minutes, of a rest of `minutes` at a stretch that has one of its
 * calendar days in it from midnight to midnight (Austria's Wochenruhe); 0 = it has one.
 */
export function missingRestWithDay(a: Attendance, monday: string, minutes: number): number {
  let missing = Infinity;
  const weekFrom = zonedTime(monday, 0, a.o.timeZone).getTime();
  const weekTo = zonedTime(addDays(monday, 7), 0, a.o.timeZone).getTime();
  for (const rest of restsOf(a, monday)) {
    for (let i = 0; i < 7; i++) {
      const from = zonedTime(addDays(monday, i), 0, a.o.timeZone).getTime();
      const to = zonedTime(addDays(monday, i + 1), 0, a.o.timeZone).getTime();
      if (rest.end <= from || rest.start >= to) continue;
      const ofDay = to - from - (Math.min(rest.end, to) - Math.max(rest.start, from));
      // One with a whole day of the week in it counts in full, else only what of it is in the week.
      const length = ofDay <= 0 ? rest.end - rest.start : Math.min(rest.end, weekTo) - Math.max(rest.start, weekFrom);
      missing = Math.min(missing, Math.max(minutes - length / 60000, ofDay / 60000));
    }
  }
  return Number.isFinite(missing) ? Math.max(0, missing) : minutes;
}

/** Whether a rest of 24 hours begins on the day, between midnight and `latestHour`. */
export function dayOfRestFrom(a: Attendance, day: string, latestHour: number): boolean {
  const from = zonedTime(day, 0, a.o.timeZone).getTime();
  const latest = zonedTime(day, latestHour, a.o.timeZone).getTime();
  const start = Math.max(from, ...a.closed.filter((s) => s.start < latest && s.end > from).map((s) => s.end));
  return start <= latest && !a.closed.some((s) => s.end > start && s.start < start + DAY_MS);
}
