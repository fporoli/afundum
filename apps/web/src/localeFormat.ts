/**
 * Formatting and parsing of numbers and dates in the app's language. Values are always stored
 * in one canonical form: numbers as JS numbers, dates as 'YYYY-MM-DD', date-times as ISO UTC.
 * Kept free of JSX so Node can import it in tests.
 *
 * The app's language (`de`, `fr`, `it`, `en`) picks the texts; numbers and dates follow the conventions of that
 * language in the current organization's country (`regionalLocale`): in Switzerland 2'848.77, 17.11.2026, in Germany
 * 2.848,77. App.tsx sets the organization's country and time zone (`setFormatPlace`) when it changes.
 */

import { DEFAULT_COUNTRY, countryOf, countryPack, countryTimeZone, regionName, regionalLocale as localeOfCountry } from '@apensum/shared/country';

/** Where the current organization is: its country (how numbers and dates are written) and time zone (its days). */
export interface FormatPlace {
  country: string;
  timeZone: string;
}

let place: FormatPlace = { country: DEFAULT_COUNTRY, timeZone: countryTimeZone(DEFAULT_COUNTRY) };
const listeners = new Set<() => void>();

/** The current organization's place (`useFormatPlace` re-renders with it). */
export function formatPlace(): FormatPlace {
  return place;
}

/**
 * Sets the current organization's country and time zone; App.tsx calls it whenever the organization changes (while
 * rendering, with `notify` false, then `notifyFormatPlace` from an effect).
 */
export function setFormatPlace(country: unknown, timeZone?: string | null, notify = true): void {
  const c = countryOf(country);
  const next = { country: c, timeZone: timeZone || countryTimeZone(c) };
  if (next.country === place.country && next.timeZone === place.timeZone) return;
  place = next;
  if (notify) notifyFormatPlace();
}

/** Tells the subscribers (`useFormatPlace`) that the place changed. */
export function notifyFormatPlace(): void {
  for (const l of listeners) l();
}

/** Calls `listener` when the place changes; returns the unsubscribe. */
export function subscribeFormatPlace(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The event an organization's settings send when its country or time zone changed (App.tsx updates the session). */
export const ORG_PLACE_EVENT = 'org-place';
export interface OrgPlaceDetail extends FormatPlace {
  orgId: string;
}

/** A region of the current organization's country as people read it: its name where the pack has one (Wien, Bayern), else its code (ZH). */
export function regionText(region: string, locale: string): string {
  const pack = countryPack(place.country);
  return pack ? regionName(pack, region, locale) : region;
}

/** The current organization's time zone: its days (today, an event's day) are counted in it. */
export function orgTimeZone(): string {
  return place.timeZone;
}

/** Today's date (YYYY-MM-DD) in a time zone (the organization's: `todayInZone(orgTimeZone())`). */
export function todayInZone(timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** The formatting locale for a language in the current organization's country (`de` -> `de-CH`, `de-DE`); a full tag stays as is. */
export function regionalLocale(locale: string): string {
  return localeOfCountry(locale, place.country);
}

/** @deprecated The old name of `regionalLocale`, kept for plugins (it no longer means Switzerland only). */
export const swissLocale = regionalLocale;

/** The decimal and grouping separators `Intl` uses for a locale. */
export function numberSeparators(locale: string): { decimal: string; group: string } {
  const parts = new Intl.NumberFormat(regionalLocale(locale)).formatToParts(12345.6);
  return {
    decimal: parts.find((p) => p.type === 'decimal')?.value ?? '.',
    group: parts.find((p) => p.type === 'group')?.value ?? ',',
  };
}

/**
 * Parses a number typed in the user's language. Returns `null` for empty input and `undefined`
 * when the text is not a number.
 *
 * Accepts both `.` and `,` as decimal separator, because people mix them (a Swiss user with the
 * German UI types `12.50`, a German one `12,50`):
 * - spaces and apostrophes (`1'234.50`, `1 234,50`) are always grouping;
 * - if both `.` and `,` occur, the last one is the decimal separator;
 * - a single separator kind occurring more than once is grouping (`1.234.567`);
 * - a single separator occurring once is decimal, unless it is the locale's grouping separator
 *   followed by exactly three digits (`1.234` in German is one thousand two hundred thirty-four).
 */
export function parseLocaleNumber(text: string, locale: string): number | null | undefined {
  let s = text.trim().replace(/[\s  '’]/g, '');
  if (s === '') return null;

  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    const decimal = lastDot > lastComma ? '.' : ',';
    const group = decimal === '.' ? ',' : '.';
    s = s.split(group).join('').replace(decimal, '.');
  } else if (lastDot >= 0 || lastComma >= 0) {
    const sep = lastDot >= 0 ? '.' : ',';
    const count = s.split(sep).length - 1;
    const digitsAfter = s.length - s.lastIndexOf(sep) - 1;
    const isGrouping = count > 1 || (sep === numberSeparators(locale).group && digitsAfter === 3);
    s = isGrouping ? s.split(sep).join('') : s.replace(sep, '.');
  }

  if (!/^[-+]?\d+(\.\d+)?$/.test(s) && !/^[-+]?\.\d+$/.test(s)) return undefined;
  return Number(s);
}

/** A number as the user's language writes it in Switzerland, e.g. 1234.5 -> "1'234.5" in German. */
export function formatLocaleNumber(value: number, locale: string): string {
  return new Intl.NumberFormat(regionalLocale(locale), { maximumFractionDigits: 10 }).format(value);
}

/** A money amount with exactly two decimals, as the user's language writes it in Switzerland: 1234.5 -> "1'234.50". */
export function formatMoney(value: number, locale: string): string {
  return new Intl.NumberFormat(regionalLocale(locale), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

/** A 'YYYY-MM-DD' date in the user's language; anything else is returned unchanged. */
export function formatLocaleDate(isoDate: string, locale: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!m) return isoDate;
  const tag = regionalLocale(locale);
  // Italian in Switzerland writes 19.10.2026 (Intl's default for it-CH is 19/10/2026).
  const options: Intl.DateTimeFormatOptions | undefined = tag === 'it-CH' ? { day: '2-digit', month: '2-digit', year: 'numeric' } : undefined;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString(tag, options);
}

/** An ISO date-time in the user's language and time zone; an invalid value is returned unchanged. */
export function formatLocaleDateTime(iso: string, locale: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(regionalLocale(locale), { dateStyle: 'short', timeStyle: 'short' });
}

/** Formats non-negative minutes as "Xh YYm", e.g. 95 -> "1h 35m", 60 -> "1h 00m". */
export function formatDurationMinutes(minutes: number): string {
  if (!Number.isFinite(minutes)) return '0h 00m';
  const rounded = Math.max(0, Math.round(minutes));
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

/** Formats signed minutes with explicit +/- prefix, e.g. -65 -> "-1h 05m", 90 -> "+1h 30m". */
export function formatSignedMinutes(minutes: number): string {
  if (!Number.isFinite(minutes)) return '+0h 00m';
  const sign = minutes < 0 ? '-' : '+';
  return `${sign}${formatDurationMinutes(Math.abs(minutes))}`;
}

/** Formats byte sizes for attachments, e.g. 1536 -> "1.5 KB". */
export function formatFileSize(bytes: number, locale = 'en'): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${new Intl.NumberFormat(regionalLocale(locale), { maximumFractionDigits: 1 }).format(bytes / 1024)} KB`;
  return `${new Intl.NumberFormat(regionalLocale(locale), { maximumFractionDigits: 1 }).format(bytes / (1024 * 1024))} MB`;
}

/** Relative timestamp for notifications (falls back to localized date beyond 7 days). */
export function formatRelativeTime(iso: string, locale: string, nowMs = Date.now()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const diffSec = Math.round((d.getTime() - nowMs) / 1000);
  const absSec = Math.abs(diffSec);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  if (absSec < 60) return rtf.format(diffSec, 'second');
  const diffMin = Math.round(diffSec / 60);
  if (Math.abs(diffMin) < 60) return rtf.format(diffMin, 'minute');
  const diffHours = Math.round(diffMin / 60);
  if (Math.abs(diffHours) < 24) return rtf.format(diffHours, 'hour');
  const diffDays = Math.round(diffHours / 24);
  if (Math.abs(diffDays) <= 7) return rtf.format(diffDays, 'day');
  return d.toLocaleDateString(regionalLocale(locale));
}

/** A day with its weekday ('Mo., 17.11.2026'), in the app's Swiss locale: the heading of a day in a list. */
export function formatWeekdayDate(day: string, locale: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  if (!m) return day;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString(regionalLocale(locale), { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** A country's name (ISO 3166-1 alpha-2 code) in the app's language; the code where the browser has none. */
export function countryName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([regionalLocale(locale)], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}
