/**
 * The change history of a person's sessions (record keeping, docs/dev/COUNTRIES.md): every session added, changed or
 * deleted, by whom and when, from its entries in `versions` (written by work-time.controller.ts on every write). A
 * deleted session stays in it. Pure: the entries in, the changes out, so it is tested without a database.
 */

/** A `versions` entry of a session, as stored. */
export interface SessionVersionEntry {
  action: 'insert' | 'update' | 'update_delta' | 'delete';
  actioned_by_user_uuid: string | null;
  actioned_date: string;
  record: Record<string, unknown> | null;
}

/** What a change shows of a session. */
export interface SessionState {
  checkIn: string | null;
  checkOut: string | null;
  comment: string | null;
  homeOffice: boolean;
}

export interface SessionChange {
  sessionId: string;
  action: 'added' | 'changed' | 'deleted';
  /** When it was changed (an instant). */
  at: string;
  byUserId: string | null;
  /** The session before (none when added) and after (none when deleted). */
  before: SessionState | null;
  after: SessionState | null;
  /** The reason given for a late change (152), else null. */
  lateReason: string | null;
}

const FIELDS: Record<string, keyof SessionState> = { check_in: 'checkIn', check_out: 'checkOut', comment: 'comment', home_office: 'homeOffice' };

function applied(state: SessionState | null, record: Record<string, unknown> | null): SessionState {
  const next: SessionState = { ...(state ?? { checkIn: null, checkOut: null, comment: null, homeOffice: false }) };
  for (const [column, key] of Object.entries(FIELDS)) {
    if (!record || !(column in record)) continue;
    const v = record[column];
    if (key === 'homeOffice') next.homeOffice = v === true;
    else (next as unknown as Record<string, string | null>)[key] = typeof v === 'string' ? v : null;
  }
  return next;
}

const same = (a: SessionState | null, b: SessionState | null) => JSON.stringify(a) === JSON.stringify(b);

/** One session's changes in order, each with the state before and after. A change of nothing it shows is left out. */
export function sessionChanges(sessionId: string, entries: readonly SessionVersionEntry[]): SessionChange[] {
  const out: SessionChange[] = [];
  let state: SessionState | null = null;
  for (const e of entries) {
    const lateReason = e.record && typeof e.record.late_reason === 'string' ? e.record.late_reason : null;
    const base = { sessionId, at: e.actioned_date, byUserId: e.actioned_by_user_uuid, lateReason };
    if (e.action === 'insert') {
      state = applied(null, e.record);
      out.push({ ...base, action: 'added', before: null, after: state });
    } else if (e.action === 'delete') {
      const before: SessionState = state ?? applied(null, e.record);
      out.push({ ...base, action: 'deleted', before, after: null });
      state = null;
    } else {
      const after = applied(state, e.record);
      if (!same(after, state) || lateReason) out.push({ ...base, action: 'changed', before: state, after });
      state = after;
    }
  }
  return out;
}

/** Whether a change touches the days [from, to] (YYYY-MM-DD, inclusive): its session started on one before or after it. */
export function changeInPeriod(change: SessionChange, from: string, to: string, dayOf: (instant: string) => string): boolean {
  return [change.before?.checkIn, change.after?.checkIn].some((i) => {
    if (!i) return false;
    const day = dayOf(i);
    return day >= from && day <= to;
  });
}
