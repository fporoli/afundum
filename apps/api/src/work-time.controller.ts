import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { and, asc, eq, getTableColumns, gt, gte, inArray, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import { DbService, runAsSystem, runInOrg, type Db } from './db.service';
import { WorkTimeService } from './work-time.service';
import { VersionsService } from './versions.service';
import { addDays, isIsoDate, isLongSession } from '@apensum/shared/worktime';
import { changeInPeriod, sessionChanges, type SessionVersionEntry } from './work-time-history';
import { callerUserId, canEditUserData, canSeeUserData, editableUserIds, isOrgMember, isPeriodLocked, listableUserIds, notExited, periodLockedSql, reachesAll } from './access';
import type { AuthenticatedRequest } from './jwt.guard';
import { isTimeNotRecorded } from './time-recording';
import { absences, organization_memberships, users, work_times } from './db/schema';
import { clientIp } from './client-ip';
import { crossesMonthEnd, dayContextFrom, dayContextTo, dayFindings, overlappingSessions, splitAtMonthEnds } from './work-time-day';
import { WorkTimeModelService } from './work-time-model.service';
import { isLateEntry, recordKeeping, workingTimeChecks } from '@apensum/shared/country';
import { orgCountry } from './country';
import { zonedDate, zonedTime } from './report-schedule';
import { clock, todayIn } from './clock';

/** A session as the API returns it: everything but `client_ip`, which is stored and never shown (085). */
const { client_ip: _hiddenIp, ...SESSION_COLUMNS } = getTableColumns(work_times);

/** A session's values for the version history, without the client's address. */
function historyValues<T extends { client_ip?: unknown }>(values: T): Omit<T, 'client_ip'> {
  const { client_ip: _ip, ...rest } = values;
  return rest;
}

/** A late change's reason as sent: trimmed, at most 500 characters (152). */
export function lateReasonOf(value: unknown): string | null | 'too-long' {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) return null;
  return text.length > 500 ? 'too-long' : text;
}

/** The refusal for a session that overlaps another of the person's (open sessions run until closed). */
function overlapError(other: { id: string; check_in: string; check_out: string | null }) {
  return { ok: false as const, error: 'overlap', overlap: { id: other.id, checkIn: other.check_in, checkOut: other.check_out } };
}

/** The permission object behind each page's time records (`time-record-people?kind=`). */
export const TIME_RECORD_OBJECTS: Record<string, string> = {
  workTime: 'nav.workTime',
  time: 'nav.time',
  timesheet: 'nav.timesheet',
  projectTimesheet: 'nav.projectTimesheet',
};

@Controller()
export class WorkTimeController {
  constructor(
    private readonly db: DbService,
    private readonly wt: WorkTimeService,
    private readonly versions: VersionsService,
    private readonly model: WorkTimeModelService,
  ) {}

  /** Starts a new session. Only one may be open (no `check_out`) per person at a time, across every org. */
  @Post('organizations/:orgId/work-time/check-in')
  async checkIn(@Param('orgId') orgId: string, @Body() body: { comment?: string; homeOffice?: boolean }, @Req() req: AuthenticatedRequest) {
    if (!this.db.getDb()) return { ok: true, offline: true };
    const pre = await runAsSystem(this.db, async (sysDb) => {
      const userId = req.user ? await callerUserId(sysDb, req.user) : null;
      if (!userId) return { ok: false as const, error: 'unknown-user' };
      // Open-session uniqueness spans every organization the user belongs to.
      const open = await this.findOpenSession(sysDb, userId);
      if (open) return { ok: false as const, error: 'already-checked-in' };
      return { ok: true as const, userId };
    });
    if (!pre || !pre.ok) return pre ?? { ok: true, offline: true };

    const result = await runInOrg(this.db, orgId, async (tx) => {
      if (!(await isOrgMember(tx, orgId, pre.userId))) return { ok: false as const, error: 'forbidden' };

      const now = clock.now().toISOString();
      if (await isPeriodLocked(tx, orgId, pre.userId, now)) return { ok: false as const, error: 'period-locked' };
      if (await isTimeNotRecorded(tx, orgId, pre.userId, now)) return { ok: false as const, error: 'time-not-recorded' };

      // A session that runs from now on must not meet one recorded later (an entry added by hand).
      const clash = await this.overlapping(tx, orgId, pre.userId, now, null);
      if (clash) return overlapError(clash);

      const values = {
        user_id: pre.userId, organization_id: orgId, check_in: now, comment: body.comment ?? null,
        home_office: body.homeOffice === true && (await this.model.settings(tx, orgId)).homeOffice, client_ip: clientIp(req),
      };
      const [row] = await tx.insert(work_times).values(values).returning({ id: work_times.id });
      return { ok: true as const, id: row.id, checkIn: now, values };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('work_times', result.id, 'insert', pre.userId, { id: result.id, ...historyValues(result.values) }).catch(() => {});
    return { ok: true, id: result.id, checkIn: result.checkIn };
  }

  /**
   * Closes the caller's one open session, wherever it is — no org param needed. A session open
   * longer than LONG_SESSION_MINUTES (usually a forgotten check-out) answers `long-session-confirm`
   * with its check-in until resent with `{ acknowledgeLongSession: true }`.
   */
  @Post('work-time/check-out')
  async checkOut(@Body() body: { acknowledgeLongSession?: boolean } | undefined, @Req() req: AuthenticatedRequest) {
    if (!this.db.getDb()) return { ok: true, offline: true };
    const pre = await runAsSystem(this.db, async (sysDb) => {
      const userId = req.user ? await callerUserId(sysDb, req.user) : null;
      if (!userId) return { ok: false as const, error: 'unknown-user' };
      const open = await this.findOpenSession(sysDb, userId);
      if (!open) return { ok: false as const, error: 'not-checked-in' };
      return { ok: true as const, userId, open };
    });
    if (!pre || !pre.ok) return pre ?? { ok: true, offline: true };

    const run = async (tx: Db) => {
      const now = clock.now().toISOString();
      if (isLongSession(pre.open.check_in, now) && !body?.acknowledgeLongSession) {
        return { ok: false as const, error: 'long-session-confirm', checkIn: pre.open.check_in };
      }
      // A session past a month end is cut there (each month is its own timesheet): the open row ends at
      // midnight of the 1st, the rest becomes a session of the new month, home office and comment kept.
      const pieces = splitAtMonthEnds(pre.open.check_in, now, await this.model.timeZone(tx, pre.userId));
      const patch = { check_out: pieces[0].end };
      await tx.update(work_times).set(patch).where(eq(work_times.id, pre.open.id));
      const splitInserts: { id: string; values: Record<string, unknown> }[] = [];
      for (const piece of pieces.slice(1)) {
        const values = {
          user_id: pre.userId, organization_id: pre.open.organization_id, check_in: piece.start, check_out: piece.end,
          comment: pre.open.comment, home_office: pre.open.home_office, client_ip: clientIp(req),
        };
        const [row] = await tx.insert(work_times).values(values).returning({ id: work_times.id });
        splitInserts.push({ id: row.id, values });
      }
      return { ok: true as const, checkOut: now, patch, splitInserts };
    };

    const result = pre.open.organization_id
      ? await runInOrg(this.db, pre.open.organization_id, run)
      : await runAsSystem(this.db, run);
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('work_times', pre.open.id, 'update_delta', pre.userId, result.patch).catch(() => {});
    for (const s of result.splitInserts) {
      void this.versions.record('work_times', s.id, 'insert', pre.userId, { id: s.id, ...historyValues(s.values) }).catch(() => {});
    }
    return {
      ok: true,
      id: pre.open.id,
      checkOut: result.checkOut,
      ...(result.splitInserts.length ? { splitAtMonthEnd: result.splitInserts.length } : {}),
    };
  }

  /** The caller's currently-open session, if any — drives the frontend button's initial state. */
  @Get('work-time/status')
  async status(@Req() req: AuthenticatedRequest) {
    return (await runAsSystem(this.db, async (sysDb) => {
      const userId = req.user ? await callerUserId(sysDb, req.user) : null;
      if (!userId) return null;
      return this.findOpenSession(sysDb, userId);
    })) ?? null;
  }

  /**
   * A completed entry added by hand (a forgotten check-in, a correction): by the person, their
   * designated manager or HR (`nav.workTime` edit beyond own), only while the month is open.
   */
  @Post('organizations/:orgId/users/:userId/work-time')
  async addEntry(
    @Param('orgId') orgId: string,
    @Param('userId') targetUserId: string,
    @Body() body: { checkIn?: string; checkOut?: string; comment?: string; homeOffice?: boolean; acknowledgeLongSession?: boolean; lateReason?: string },
    @Req() req: AuthenticatedRequest,
  ) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId) return { ok: false as const, error: 'unknown-user' };
      if (!(await isOrgMember(tx, orgId, targetUserId))) return { ok: false as const, error: 'unknown-user' };
      if (!(await canEditUserData(tx, orgId, callerId, 'nav.workTime', targetUserId))) return { ok: false as const, error: 'forbidden' };
      const checkIn = typeof body.checkIn === 'string' ? body.checkIn : '';
      const checkOut = typeof body.checkOut === 'string' ? body.checkOut : '';
      if (Number.isNaN(Date.parse(checkIn)) || Number.isNaN(Date.parse(checkOut)) || Date.parse(checkOut) <= Date.parse(checkIn)) {
        return { ok: false as const, error: 'invalid-range' };
      }
      // Every month the session touches must be open (a night shift on the 31st reaches the 1st).
      if (await isPeriodLocked(tx, orgId, targetUserId, checkIn, checkOut)) return { ok: false as const, error: 'period-locked' };
      if (await isTimeNotRecorded(tx, orgId, targetUserId, checkIn)) return { ok: false as const, error: 'time-not-recorded' };
      if (crossesMonthEnd(checkIn, checkOut, await this.model.timeZone(tx, targetUserId))) return { ok: false as const, error: 'crosses-month' };
      const clash = await this.overlapping(tx, orgId, targetUserId, checkIn, checkOut);
      if (clash) return overlapError(clash);
      if (isLongSession(checkIn, checkOut) && !body.acknowledgeLongSession) return { ok: false as const, error: 'long-session-confirm' };
      const late = await this.lateReason(tx, orgId, targetUserId, [checkIn], body.lateReason);
      if ('error' in late) return late;
      const values = {
        user_id: targetUserId, organization_id: orgId, check_in: checkIn, check_out: checkOut, comment: body.comment?.trim() || null,
        ...(late.reason ? { late_reason: late.reason } : {}),
        home_office: body.homeOffice === true && (await this.model.settings(tx, orgId)).homeOffice, client_ip: clientIp(req),
      };
      const [row] = await tx.insert(work_times).values(values).returning({ id: work_times.id });
      return { ok: true as const, id: row.id, callerId, values };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('work_times', result.id, 'insert', result.callerId, { id: result.id, ...historyValues(result.values) }).catch(() => {});
    return { ok: true, id: result.id };
  }

  /**
   * The people whose time records the caller may change on a page (`kind`: work time, project
   * time, or either monthly timesheet): themselves, their direct reports, and whoever an edit
   * grant beyond own covers (HR: everyone). Drives the person picker on those pages.
   */
  @Get('organizations/:orgId/time-record-people')
  async timeRecordPeople(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest, @Query('kind') kind?: string) {
    return (await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId || !(await isOrgMember(tx, orgId, callerId))) return { ok: false, error: 'forbidden', people: [] };
      const object = TIME_RECORD_OBJECTS[kind ?? ''];
      if (!object) return { ok: false, error: 'invalid-kind', people: [] };
      // Everyone whose records the caller may see (the whole reporting line below them, grants), each
      // flagged `editable` when they may also change them (self, direct reports, HR); the page is
      // read-only for the others.
      const [editable, visible] = await Promise.all([editableUserIds(tx, orgId, callerId, object), listableUserIds(tx, orgId, callerId, object)]);
      const conditions = [eq(organization_memberships.organization_id, orgId), eq(organization_memberships.status, 'active')];
      if (visible !== 'all' && editable !== 'all') conditions.push(inArray(organization_memberships.user_id, [...new Set([...visible, ...editable])]));
      const rows = await tx
        .select({ id: users.id, name: users.display_name, email: users.email, active: notExited(organization_memberships.exit_at).mapWith(Boolean) })
        .from(organization_memberships)
        .innerJoin(users, eq(users.id, organization_memberships.user_id))
        .where(and(...conditions))
        .orderBy(asc(users.display_name));
      // Who left stays in the list (their last months may still need a correction), flagged `exited`: the picker
      // offers them on request.
      return { ok: true, people: rows.map(({ active, ...r }) => ({ ...r, exited: !active, editable: editable === 'all' || editable.has(r.id) })) };
    })) ?? { ok: true, offline: true, people: [] };
  }

  @Get('organizations/:orgId/work-time')
  async list(
    @Param('orgId') orgId: string,
    @Req() req: AuthenticatedRequest,
    @Query('userId') userId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('view') view?: 'daily' | 'weekly' | 'monthly',
  ) {
    return (await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId || !(await isOrgMember(tx, orgId, callerId))) return { entries: [], summary: {} };

      let targetUserId = userId;
      if (targetUserId && targetUserId !== callerId) {
        if (!(await canSeeUserData(tx, orgId, callerId, 'nav.workTime', targetUserId))) {
          return { entries: [], summary: {} };
        }
      } else if (!targetUserId && !(await reachesAll(tx, orgId, callerId, 'nav.workTime'))) {
        // No person asked for: everyone's entries only for grants reaching all; otherwise one's own.
        targetUserId = callerId;
      }

      const conditions = [eq(work_times.organization_id, orgId)];
      if (targetUserId) conditions.push(eq(work_times.user_id, targetUserId));
      if (from) conditions.push(gte(work_times.check_in, from));
      if (to) conditions.push(lt(work_times.check_in, to));

      // `locked`: its month is submitted/approved or its year closed (as the writes check), so the page shows it read-only.
      const rows = await tx
        .select({ ...SESSION_COLUMNS, locked: periodLockedSql(work_times.organization_id, work_times.user_id, work_times.check_in, work_times.check_out) })
        .from(work_times)
        .where(and(...conditions))
        .orderBy(asc(work_times.check_in));

      const closed = rows.filter((r) => r.check_out);
      const summary = this.wt.bucket(
        closed.map((r) => ({ startTime: r.check_in, endTime: r.check_out as string })),
        view ?? 'daily',
      );
      return { entries: rows, summary };
    })) ?? { entries: [], summary: {} };
  }

  @Patch('work-time/:id')
  async update(
    @Param('id') id: string,
    @Body() body: { checkIn?: string; checkOut?: string | null; comment?: string; homeOffice?: boolean; acknowledgeLongSession?: boolean; lateReason?: string },
    @Req() req: AuthenticatedRequest,
  ) {
    if (!this.db.getDb()) return { ok: true, offline: true };
    const meta = await runAsSystem(this.db, async (sysDb) => {
      const [row] = await sysDb.select({ organization_id: work_times.organization_id }).from(work_times).where(eq(work_times.id, id));
      return row ?? null;
    });
    if (!meta) return { ok: false, error: 'not-found' };

    const run = async (tx: Db) => {
      const owned = await this.assertEditableEntry(tx, id, req);
      if ('error' in owned) return owned;

      const checkIn = body.checkIn ?? owned.entry.check_in;
      const checkOut = body.checkOut !== undefined ? body.checkOut : owned.entry.check_out;
      const moved = checkIn !== owned.entry.check_in || checkOut !== owned.entry.check_out;
      if (moved) {
        if (Number.isNaN(Date.parse(checkIn)) || (checkOut && (Number.isNaN(Date.parse(checkOut)) || Date.parse(checkOut) <= Date.parse(checkIn)))) {
          return { ok: false as const, error: 'invalid-range' };
        }
        // Where the session ends up must be open too, over every day it covers.
        if (owned.entry.organization_id && (await isPeriodLocked(tx, owned.entry.organization_id, owned.entry.user_id, checkIn, checkOut))) {
          return { ok: false as const, error: 'period-locked' };
        }
        if (checkOut && crossesMonthEnd(checkIn, checkOut, await this.model.timeZone(tx, owned.entry.user_id))) return { ok: false as const, error: 'crosses-month' };
        if (owned.entry.organization_id) {
          const clash = await this.overlapping(tx, owned.entry.organization_id, owned.entry.user_id, checkIn, checkOut, id);
          if (clash) return overlapError(clash);
        }
        if (checkOut && isLongSession(checkIn, checkOut) && !body.acknowledgeLongSession) return { ok: false as const, error: 'long-session-confirm' };
      }

      const patch: Partial<typeof work_times.$inferInsert> = {};
      if (body.checkIn !== undefined) patch.check_in = body.checkIn;
      if (body.checkOut !== undefined) patch.check_out = body.checkOut;
      if (body.comment !== undefined) patch.comment = body.comment;
      // The mark only changes while the organization uses it (work-time settings `homeOffice`).
      if (typeof body.homeOffice === 'boolean' && owned.entry.organization_id && (await this.model.settings(tx, owned.entry.organization_id)).homeOffice) {
        patch.home_office = body.homeOffice;
      }
      if (Object.keys(patch).length === 0) return { ok: true as const, noop: true as const };
      // A late change (the session's day, before or after it moved, past the country's deadline) needs its reason.
      if (owned.entry.organization_id) {
        const late = await this.lateReason(tx, owned.entry.organization_id, owned.entry.user_id, [owned.entry.check_in, checkIn], body.lateReason);
        if ('error' in late) return late;
        if (late.reason) patch.late_reason = late.reason;
      }
      if (patch.check_in && owned.entry.organization_id && (await isTimeNotRecorded(tx, owned.entry.organization_id, owned.userId, patch.check_in))) {
        return { ok: false as const, error: 'time-not-recorded' };
      }
      await tx.update(work_times).set({ ...patch, client_ip: clientIp(req) }).where(eq(work_times.id, id));
      return { ok: true as const, noop: false as const, userId: owned.userId, patch };
    };

    const result = meta.organization_id
      ? await runInOrg(this.db, meta.organization_id, run)
      : await runAsSystem(this.db, run);
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    if (!result.noop) void this.versions.record('work_times', id, 'update_delta', result.userId, result.patch).catch(() => {});
    return { ok: true };
  }

  /**
   * The change history of a person's sessions on the days [from, to] (their local days, at most a year): who added,
   * changed or deleted which session and when, with a late change's reason; deleted sessions included (record keeping,
   * docs/dev/COUNTRIES.md). For whoever sees the person's working time, the person too. Newest first.
   */
  @Get('organizations/:orgId/users/:userId/work-time/history')
  async history(
    @Param('orgId') orgId: string,
    @Param('userId') targetUserId: string,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Req() req: AuthenticatedRequest,
  ) {
    return (await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId || !(await isOrgMember(tx, orgId, targetUserId)) || !(await canSeeUserData(tx, orgId, callerId, 'nav.workTime', targetUserId))) {
        return { ok: false, error: 'forbidden', changes: [] };
      }
      if (!isIsoDate(from) || !isIsoDate(to) || from > to || to > addDays(from, 366)) return { ok: false, error: 'invalid-range', changes: [] };
      const timeZone = await this.model.timeZone(tx, targetUserId);
      // The person's sessions in this organization (their added or deleted record names them) that started near the
      // period at some point; a day of margin each side, the period is in the person's zone.
      const rows = (await tx.execute(sql`
        SELECT v.source_table_uuid AS id, v.history
        FROM versions v
        WHERE v.source_table = 'work_times'
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(v.history) e
                      WHERE e->'record'->>'user_id' = ${targetUserId} AND e->'record'->>'organization_id' = ${orgId})
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(v.history) e
                      WHERE (e->'record'->>'check_in')::timestamptz >= ${from}::date - interval '1 day'
                        AND (e->'record'->>'check_in')::timestamptz < ${to}::date + interval '2 days')`)).rows as { id: string; history: SessionVersionEntry[] }[];
      const dayOf = (instant: string) => zonedDate(new Date(instant), timeZone);
      const changes = rows
        .flatMap((r) => sessionChanges(r.id, Array.isArray(r.history) ? r.history : []))
        .filter((c) => changeInPeriod(c, from, to, dayOf))
        .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
      const ids = [...new Set(changes.map((c) => c.byUserId).filter((x): x is string => !!x))];
      const names = ids.length ? await tx.select({ id: users.id, name: users.display_name, email: users.email }).from(users).where(inArray(users.id, ids)) : [];
      const nameOf = new Map(names.map((n) => [n.id, n.name || n.email]));
      return { ok: true, timeZone, changes: changes.map((c) => ({ ...c, byName: c.byUserId ? nameOf.get(c.byUserId) ?? null : null })) };
    })) ?? { ok: true, offline: true, changes: [] };
  }

  /** Deletes a session; a late one (past the country's deadline) with its reason as `?lateReason=`, kept in its history. */
  @Delete('work-time/:id')
  async remove(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Query('lateReason') lateReasonParam?: string) {
    if (!this.db.getDb()) return { ok: true, offline: true };
    const meta = await runAsSystem(this.db, async (sysDb) => {
      const [row] = await sysDb.select({ organization_id: work_times.organization_id }).from(work_times).where(eq(work_times.id, id));
      return row ?? null;
    });
    if (!meta) return { ok: false, error: 'not-found' };

    const run = async (tx: Db) => {
      const owned = await this.assertEditableEntry(tx, id, req);
      if ('error' in owned) return owned;
      let lateReason: string | null = null;
      if (owned.entry.organization_id) {
        const late = await this.lateReason(tx, owned.entry.organization_id, owned.entry.user_id, [owned.entry.check_in], lateReasonParam);
        if ('error' in late) return late;
        lateReason = late.reason;
      }
      await tx.delete(work_times).where(eq(work_times.id, id));
      return { ok: true as const, userId: owned.userId, entry: owned.entry, lateReason };
    };

    const result = meta.organization_id
      ? await runInOrg(this.db, meta.organization_id, run)
      : await runAsSystem(this.db, run);
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('work_times', id, 'delete', result.userId, { ...result.entry, ...(result.lateReason ? { late_reason: result.lateReason } : {}) }).catch(() => {});
    return { ok: true };
  }

  /**
   * What the entry dialog shows under a session of `date` (the person's local day) while it is edited:
   * the day's sessions, the person's absences that day, which sessions the draft (`checkIn`/`checkOut`,
   * empty end = still running; `excludeId` = the session being edited) overlaps, which refuses a save,
   * and the Working Hours Act hints for the day with the draft in place (work-time-day.ts). Read access
   * as for the person's work time.
   */
  @Get('organizations/:orgId/users/:userId/work-time/day')
  async day(
    @Param('orgId') orgId: string,
    @Param('userId') targetUserId: string,
    @Req() req: AuthenticatedRequest,
    @Query('date') date?: string,
    @Query('checkIn') checkIn?: string,
    @Query('checkOut') checkOut?: string,
    @Query('excludeId') excludeId?: string,
  ) {
    const empty = { entries: [], absences: [], holiday: null, overlaps: [], findings: [] };
    return (await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId || !(await isOrgMember(tx, orgId, callerId))) return { ok: false, error: 'forbidden', ...empty };
      if (targetUserId !== callerId && !(await canSeeUserData(tx, orgId, callerId, 'nav.workTime', targetUserId))) return { ok: false, error: 'forbidden', ...empty };
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: 'invalid-date', ...empty };
      const draft = checkIn && !Number.isNaN(Date.parse(checkIn))
        ? { id: excludeId || null, checkIn, checkOut: checkOut && !Number.isNaN(Date.parse(checkOut)) ? checkOut : null }
        : null;

      const [settings, timeZone, holidays] = await Promise.all([
        this.model.settings(tx, orgId),
        this.model.timeZone(tx, targetUserId),
        this.model.holidays(tx, orgId, date, addDays(date, 1), { userId: targetUserId }),
      ]);
      const [sessions, dayAbsences] = await Promise.all([
        tx
          .select({ id: work_times.id, check_in: work_times.check_in, check_out: work_times.check_out, comment: work_times.comment, home_office: work_times.home_office, late_reason: work_times.late_reason })
          .from(work_times)
          .where(and(
            eq(work_times.organization_id, orgId),
            eq(work_times.user_id, targetUserId),
            gte(work_times.check_in, `${dayContextFrom(date)}T00:00:00Z`),
            lt(work_times.check_in, `${addDays(dayContextTo(date), 1)}T00:00:00Z`),
          ))
          .orderBy(asc(work_times.check_in)),
        tx
          .select({ id: absences.id, absence_type: absences.absence_type, status: absences.status, half_day: absences.half_day, date_start: absences.date_start, date_end: absences.date_end })
          .from(absences)
          .where(and(
            eq(absences.organization_id, orgId),
            eq(absences.user_id, targetUserId),
            lte(absences.date_start, date),
            gte(absences.date_end, date),
            inArray(absences.status, ['pending', 'approved']),
          )),
      ]);
      // The day's sessions: those that start on it or reach into it, in the person's zone.
      const dayStart = zonedTime(date, 0, timeZone).getTime();
      const dayEnd = zonedTime(addDays(date, 1), 0, timeZone).getTime();
      const entries = sessions.filter((x) => Date.parse(x.check_in) < dayEnd && (x.check_out === null || Date.parse(x.check_out) > dayStart) && x.id !== draft?.id);
      // An open session that began before the loaded weeks still meets the draft.
      const open = await this.findOpenSession(tx, targetUserId);
      const candidates = open && open.organization_id === orgId && !sessions.some((x) => x.id === open.id) ? [...sessions, open] : sessions;
      const overlaps = draft ? overlappingSessions(candidates, draft.checkIn, draft.checkOut, draft.id).map((x) => x.id) : [];
      // The country's working-time checks (Switzerland's, Liechtenstein's and Austria's), none where its pack has none.
      const checks = workingTimeChecks(settings.country);
      const findings = checks
        ? dayFindings(sessions, draft, date, { checks, timeZone, maxWeeklyMinutes: settings.legalMaxWeeklyMinutes, yearLimitMinutes: settings.legalOvertimeYearLimitMinutes,
            week: await this.model.weekPlan(tx, orgId, targetUserId, dayContextFrom(date), dayContextTo(date), settings) })
        : [];
      return { ok: true, timeZone, entries, absences: dayAbsences, holiday: holidays.get(date) ?? null, overlaps, findings, law: checks?.law ?? null };
    })) ?? { ok: true, offline: true, ...empty };
  }

  /** The person's first session in this organization that [start, end) overlaps (end null = still running), `excludeId` left out. */
  private async overlapping(db: Db, orgId: string, userId: string, start: string, end: string | null, excludeId?: string) {
    // Shared time of a minute or more (MIN_OVERLAP_MS): seconds from check-in/check-out don't count.
    const conditions = [
      eq(work_times.organization_id, orgId),
      eq(work_times.user_id, userId),
      or(isNull(work_times.check_out), gt(work_times.check_out, sql`${start}::timestamptz + interval '1 minute'`)),
    ];
    if (end !== null) conditions.push(lt(work_times.check_in, sql`${end}::timestamptz - interval '1 minute'`));
    conditions.push(sql`least(coalesce(${work_times.check_out}, 'infinity'::timestamptz), ${end ?? 'infinity'}::timestamptz) - greatest(${work_times.check_in}, ${start}::timestamptz) >= interval '1 minute'`);
    if (excludeId) conditions.push(ne(work_times.id, excludeId));
    const [row] = await db
      .select({ id: work_times.id, check_in: work_times.check_in, check_out: work_times.check_out })
      .from(work_times)
      .where(and(...conditions))
      .orderBy(asc(work_times.check_in))
      .limit(1);
    return row ?? null;
  }

  private async findOpenSession(db: Db, userId: string) {
    const [row] = await db
      .select(SESSION_COLUMNS)
      .from(work_times)
      .where(and(eq(work_times.user_id, userId), isNull(work_times.check_out)));
    return row ?? null;
  }

  /**
   * Entries are editable by the person they belong to, their designated manager and HR
   * (`nav.workTime` edit beyond own), and only outside a submitted/approved timesheet period:
   * a locked month has to be reopened first. Returns `{error}` when disallowed,
   * or the entry (plus caller id) when the edit may proceed.
   */
  /**
   * Record keeping (docs/dev/COUNTRIES.md): a change to a session whose day (any of `instants`, the person's local
   * days) lies more than the country's `lateAfterDays` before today needs a reason; never refused for being late.
   * `{ reason: null }` = in time (or no deadline in the country).
   */
  private async lateReason(db: Db, orgId: string, userId: string, instants: readonly string[], sent: unknown): Promise<{ reason: string | null } | { ok: false; error: string; lateAfterDays?: number }> {
    const country = await orgCountry(db, orgId);
    const after = recordKeeping(country)?.lateAfterDays;
    if (after === undefined) return { reason: null };
    const timeZone = await this.model.timeZone(db, userId);
    const today = todayIn(timeZone);
    if (!instants.some((i) => isLateEntry(country, zonedDate(new Date(i), timeZone), today))) return { reason: null };
    const reason = lateReasonOf(sent);
    if (reason === 'too-long') return { ok: false, error: 'invalid-late-reason' };
    if (!reason) return { ok: false, error: 'late-reason-required', lateAfterDays: after };
    return { reason };
  }

  private async assertEditableEntry(
    db: Db,
    id: string,
    req: AuthenticatedRequest,
  ): Promise<
    | { ok: false; error: string }
    | { userId: string; entry: { user_id: string; organization_id: string | null; check_in: string; check_out: string | null } }
  > {
    const userId = req.user ? await callerUserId(db, req.user) : null;
    if (!userId) return { ok: false, error: 'unknown-user' };
    const [row] = await db
      .select({ user_id: work_times.user_id, organization_id: work_times.organization_id, check_in: work_times.check_in, check_out: work_times.check_out })
      .from(work_times)
      .where(eq(work_times.id, id));
    if (!row) return { ok: false, error: 'not-found' };
    if (row.user_id !== userId && !(row.organization_id && (await canEditUserData(db, row.organization_id, userId, 'nav.workTime', row.user_id)))) {
      return { ok: false, error: 'forbidden' };
    }
    if (row.organization_id && (await isPeriodLocked(db, row.organization_id, row.user_id, row.check_in, row.check_out))) {
      return { ok: false, error: 'period-locked' };
    }
    return { userId, entry: row };
  }
}
