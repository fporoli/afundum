// Pure helpers for the team overview tables and the absence calendar (tested by teamOverview.test.mjs).

export interface TeamAbsence {
  id: string;
  user_id: string;
  date_start: string;
  date_end: string;
  status: string;
  absence_type: string | null;
  half_day: boolean;
  note: string | null;
}

/** 'YYYY-MM' of a date, or of today. */
export function monthOf(date: Date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/** The month `delta` months from 'YYYY-MM'. */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const index = y * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** Every 'YYYY-MM-DD' of the month. */
export function daysOfMonth(month: string): string[] {
  const [y, m] = month.split('-').map(Number);
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

/** 0 = Sunday … 6 = Saturday, independent of the browser's time zone. */
export function weekday(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function isWeekend(date: string): boolean {
  const day = weekday(date);
  return day === 0 || day === 6;
}

/** The person's absence covering `date` (approved before pending; rejected ones don't count). */
export function absenceOn(absences: TeamAbsence[], userId: string, date: string): TeamAbsence | undefined {
  const covering = absences.filter((a) => a.user_id === userId && a.status !== 'rejected' && a.date_start <= date && a.date_end >= date);
  return covering.find((a) => a.status === 'approved') ?? covering[0];
}

/**
 * Working days an absence takes within the month: weekdays that are not full holidays,
 * half a day each for a half-day absence.
 */
export function absenceDaysInMonth(absence: TeamAbsence, month: string, fullHolidays: Set<string>): number {
  const days = daysOfMonth(month).filter((d) => d >= absence.date_start && d <= absence.date_end && !isWeekend(d) && !fullHolidays.has(d));
  return days.length * (absence.half_day ? 0.5 : 1);
}

/** Sums of amounts per currency, e.g. [['CHF', 120.5], ['EUR', 30]]. */
export function totalsByCurrency(rows: { value: number | string; currency: string | null }[]): [string, number][] {
  const totals = new Map<string, number>();
  for (const r of rows) {
    const currency = r.currency ?? '';
    totals.set(currency, (totals.get(currency) ?? 0) + Number(r.value || 0));
  }
  return [...totals.entries()].sort(([a], [b]) => a.localeCompare(b));
}

/** A vacation block in the month (absence_blocks), with whom of the people shown it reaches. */
export interface TeamBlock {
  id: string;
  name: string;
  note: string | null;
  date_start: string;
  date_end: string;
  scope: 'organization' | 'department' | 'team' | 'project';
  mode: 'warn' | 'approval' | 'block';
  target_name: string | null;
  user_ids: string[];
}

/** A department, location, team or project and who of the people shown belongs to it. */
export interface TeamGroup {
  id: string;
  name: string;
  userIds: string[];
}

export interface TeamGroups {
  departments: TeamGroup[];
  locations: TeamGroup[];
  teams: TeamGroup[];
  projects: TeamGroup[];
  /** The caller's direct reports among the people shown. */
  directReports: string[];
}

export const GROUP_KINDS = ['departments', 'teams', 'projects', 'locations'] as const;

/**
 * The people a calendar filter keeps: `all` (null: everyone), `reports` (the caller's direct reports) or
 * `<kind>:<id>` for one department, team, project or location (an unknown one keeps nobody).
 */
export function peopleInFilter(groups: TeamGroups | undefined, filter: string): Set<string> | null {
  if (filter === 'all' || !groups) return null;
  if (filter === 'reports') return new Set(groups.directReports);
  const [kind, id] = filter.split(':');
  const list = (GROUP_KINDS as readonly string[]).includes(kind) ? groups[kind as (typeof GROUP_KINDS)[number]] : [];
  return new Set(list.find((g) => g.id === id)?.userIds ?? []);
}

/** How many of `userIds` are away on `date`: approved and only requested (rejected ones don't count). */
export function awayOn(absences: TeamAbsence[], userIds: string[], date: string): { approved: number; pending: number } {
  let approved = 0;
  let pending = 0;
  for (const id of userIds) {
    const a = absenceOn(absences, id, date);
    if (a?.status === 'approved') approved++;
    else if (a) pending++;
  }
  return { approved, pending };
}

/** The blocks covering `date`, strictest first (block, approval, warn). */
export function blocksOn<T extends { date_start: string; date_end: string; mode: string }>(blocks: T[], date: string): T[] {
  const rank = (m: string) => (m === 'block' ? 0 : m === 'approval' ? 1 : 2);
  return blocks.filter((b) => b.date_start <= date && b.date_end >= date).sort((a, b) => rank(a.mode) - rank(b.mode));
}

/**
 * An entry of the team calendar's band of dates: a Termin (`event`) or a module's entry for the organization or the
 * caller (`item`, e.g. a club's event), with the page that shows it.
 */
export interface DatedEntry {
  key: string;
  kind: 'event' | 'item';
  /** The module of an item (its name in the legend), '' for a Termin. */
  source: string;
  title: string;
  startsAt: string;
  allDay: boolean;
  cancelled: boolean;
  color: string | null;
  hash: string;
}

/** The entries by local day (`dayOf` gives an instant's day in the organization's time zone), each day's by time. */
export function datedByDay(entries: readonly DatedEntry[], dayOf: (iso: string) => string): Map<string, DatedEntry[]> {
  const out = new Map<string, DatedEntry[]>();
  for (const e of [...entries].sort((a, b) => a.startsAt.localeCompare(b.startsAt))) {
    const d = dayOf(e.startsAt);
    out.set(d, [...(out.get(d) ?? []), e]);
  }
  return out;
}
