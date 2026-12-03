// Time zones: the calendar date and wall-clock time of an instant in a zone, and back. Used by the API (balances,
// reports, schedules) and by country packs whose rules count local days (Switzerland's working-time checks).
// Erasable TypeScript; relative imports name the `.ts` file.

import { addDays } from './dates.ts';

/**
 * Cached `Intl.DateTimeFormat`s per time zone. Building a formatter is expensive (about 600 µs on the VPS against
 * 5 µs for using one) and the balance code formats every attendance session's day and midnight, so the formatters
 * are made once per zone and reused. An unknown zone throws, as the constructor does, and is not cached.
 */
const OPTIONS = {
  /** 'YYYY-MM-DD' (Swedish formats dates as ISO). */
  date: { locale: 'sv-SE', options: { year: 'numeric', month: '2-digit', day: '2-digit' } },
  /** Every field of the wall-clock time, for `formatToParts`. */
  parts: {
    locale: 'en-US',
    options: { hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' },
  },
} as const satisfies Record<string, { locale: string; options: Intl.DateTimeFormatOptions }>;

export type ZoneFormat = keyof typeof OPTIONS;

const cache = new Map<string, Intl.DateTimeFormat>();

export function zoneFormatter(format: ZoneFormat, timeZone: string): Intl.DateTimeFormat {
  const key = `${format}|${timeZone}`;
  let formatter = cache.get(key);
  if (!formatter) {
    const { locale, options } = OPTIONS[format];
    formatter = new Intl.DateTimeFormat(locale, { ...options, timeZone });
    cache.set(key, formatter);
  }
  return formatter;
}

/** Whether Intl knows the zone (an IANA name such as `Europe/Zurich`). */
export function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value === '' || value.length > 64) return false;
  try {
    zoneFormatter('date', value);
    return true;
  } catch {
    return false;
  }
}

/** The zone itself when Intl knows it, else UTC. */
export function validZone(timeZone: string): string {
  return isTimeZone(timeZone) ? timeZone : 'UTC';
}

/** Minutes the zone is ahead of UTC at `instant` (e.g. 60 for Zurich in winter). */
export function zoneOffsetMinutes(instant: Date, timeZone: string): number {
  const parts = Object.fromEntries(
    zoneFormatter('parts', timeZone)
      .formatToParts(instant)
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60_000);
}

/** The instant of a wall-clock time (date yyyy-mm-dd, hour) in a zone. */
export function zonedTime(date: string, hour: number, timeZone: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, hour);
  const first = guess - zoneOffsetMinutes(new Date(guess), timeZone) * 60_000;
  // Once more with the offset in force at the result (differs around a daylight saving switch).
  return new Date(guess - zoneOffsetMinutes(new Date(first), timeZone) * 60_000);
}

/** The calendar date (yyyy-mm-dd) of an instant in a zone. */
export function zonedDate(instant: Date, timeZone: string): string {
  return zoneFormatter('date', timeZone).format(instant);
}

/** 'YYYY-MM-DD' of an instant in a time zone (falls back to UTC for an unknown zone). */
export function localDate(instant: Date | string, timeZone: string): string {
  const d = typeof instant === 'string' ? new Date(instant) : instant;
  try {
    return zoneFormatter('date', timeZone).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/** A stretch of time: a check-in/check-out session or a project-time entry. */
export interface TimeSpan {
  start: Date | string;
  end: Date | string;
}

/**
 * Minutes per local day ('YYYY-MM-DD' in `timeZone`) of `spans`, each split at local midnight, so a night shift from
 * 22:00 to 06:00 counts 2 hours on its first day and 6 on the next. Only days from `from` to `toExclusive` are kept;
 * days with no time are left out. Midnight is taken from the zone, so the split stays right across a daylight saving
 * switch.
 */
export function minutesByLocalDay(spans: readonly TimeSpan[], from: string, toExclusive: string, zone: string): Map<string, number> {
  const timeZone = validZone(zone);
  const ms = new Map<string, number>();
  for (const span of spans) {
    const end = new Date(span.end).getTime();
    let start = new Date(span.start).getTime();
    if (Number.isNaN(start) || Number.isNaN(end)) continue;
    let day = zonedDate(new Date(start), timeZone);
    while (start < end) {
      const nextMidnight = zonedTime(addDays(day, 1), 0, timeZone).getTime();
      const pieceEnd = Math.min(end, nextMidnight);
      if (day >= from && day < toExclusive && pieceEnd > start) ms.set(day, (ms.get(day) ?? 0) + (pieceEnd - start));
      start = nextMidnight;
      day = addDays(day, 1);
      if (day >= toExclusive) break;
    }
  }
  const out = new Map<string, number>();
  for (const [day, total] of ms) {
    const minutes = Math.round(total / 60000);
    if (minutes > 0) out.set(day, minutes);
  }
  return out;
}
