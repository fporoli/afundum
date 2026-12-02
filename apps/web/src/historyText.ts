// A record's history as the API answers it (apps/api/src/history.ts) and its values as people read them; pure, for the
// tests and RecordHistory.tsx.
import { formatLocaleDate, formatLocaleDateTime, formatLocaleNumber } from './localeFormat.ts';

export type HistoryValue = string | number | boolean | null | string[] | { hidden: true };
export interface HistoryChange { field: string; from: HistoryValue; to: HistoryValue }
export interface HistoryEntry { version: number; action: 'insert' | 'update' | 'delete'; at: string; by: string | null; changes: HistoryChange[] }

export interface HistoryTexts {
  /** An empty value, a yes, a no, and a value the history does not show. */
  none: string; yes: string; no: string; hidden: string;
}

/**
 * A value as text: a name for an id the answer names (a person, a team), a date or a date-time in the user's language, a
 * number with the Swiss separators, a list joined; `own` (the page's, e.g. an enum's label) goes first.
 */
export function historyValueText(
  value: HistoryValue, opts: { names: Record<string, string>; locale: string; texts: HistoryTexts; own?: (v: string | number | boolean) => string | undefined },
): string {
  const { names, locale, texts, own } = opts;
  if (value === null) return texts.none;
  if (typeof value === 'object' && !Array.isArray(value)) return texts.hidden;
  const one = (v: string | number | boolean): string => {
    const mine = own?.(v);
    if (mine !== undefined) return mine;
    if (typeof v === 'boolean') return v ? texts.yes : texts.no;
    if (typeof v === 'number') return formatLocaleNumber(v, locale);
    if (names[v]) return names[v];
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return formatLocaleDate(v, locale);
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return formatLocaleDateTime(v, locale);
    return v;
  };
  if (Array.isArray(value)) return value.length ? value.map(one).join(', ') : texts.none;
  return one(value);
}
