// The month grid and filter of the Termine calendar (EventsCalendar.tsx); plain TypeScript so Node tests load it.

/** Whose dates the calendar shows: teams and people (none = every date the caller sees). */
export interface CalendarFilter { teamIds: string[]; userIds: string[] }

/** The day `n` days after a day (yyyy-mm-dd). */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The days a month's grid shows: whole weeks from Monday, from the week of its first to that of its last day. */
export function monthGrid(month: string): string[] {
  const first = `${month}-01`;
  const weekday = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
  const start = addDays(first, -weekday);
  const next = new Date(`${first}T12:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const last = addDays(next.toISOString().slice(0, 10), -1);
  const days: string[] = [];
  for (let d = start; d <= last || days.length % 7 !== 0; d = addDays(d, 1)) days.push(d);
  return days;
}

/** The month (yyyy-mm) `n` months after one. */
export function addMonths(month: string, n: number): string {
  const d = new Date(`${month}-15T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
}

/**
 * Does the date belong to the filter: for one of its teams or audiences (`teamIds` holds both; a date for everyone is
 * every one's) or one of its people.
 */
export function matchesFilter(e: { teams: { id: string }[]; audiences?: { ref: string }[]; invitees?: { userId: string }[] }, f: CalendarFilter): boolean {
  if (f.teamIds.length === 0 && f.userIds.length === 0) return true;
  const targets = [...e.teams.map((x) => x.id), ...(e.audiences ?? []).map((x) => x.ref)];
  if (f.teamIds.length && (targets.length === 0 || targets.some((id) => f.teamIds.includes(id)))) return true;
  return f.userIds.length > 0 && (e.invitees ?? []).some((p) => f.userIds.includes(p.userId));
}

