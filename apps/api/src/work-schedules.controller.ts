import { Body, Controller, Delete, Get, Param, Post, Put, Query, Req } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { DbService, runInOrg, type Db } from './db.service';
import { callerUserId, can, isOrgMember, canEditBeyondOwn } from './access';
import type { AuthenticatedRequest } from './jwt.guard';
import { VersionsService } from './versions.service';
import { MAX_HOLIDAY_EVE_MINUTES, WorkTimeModelService, isHolidayEveId, localDate } from './work-time-model.service';
import { locations, org_holidays, organizations, work_schedules } from './db/schema';
import { addDays, forfeitedAttendance, isIsoDate, validateSchedule } from '@apensum/shared/worktime';
import { exemptionReasons, extraTimeRules, isRegionOf } from '@apensum/shared/country';
import { clock } from './clock';

/** Whether a submitted or approved timesheet of this person ends after `date` (its target is settled). */
export async function hasLockedPeriodFrom(db: Db, orgId: string, userId: string, date: string): Promise<boolean> {
  const rows = await db.execute(sql`
    SELECT 1 FROM timesheet_periods
    WHERE organization_id = ${orgId} AND user_id = ${userId}
      AND status IN ('submitted', 'approved') AND period_end > ${date}::date
    LIMIT 1`);
  return rows.rows.length > 0;
}

/** First and last+1 day of a calendar year. */
function yearRange(year: number): [string, string] {
  return [`${year}-01-01`, `${year + 1}-01-01`];
}

/**
 * The work-time model's REST side: a person's work schedule (section.workTime.schedule), the organization's work-time settings and holiday calendar
 * (Organization settings), and day-by-day targets.
 */
@Controller()
export class WorkSchedulesController {
  constructor(
    private readonly db: DbService,
    private readonly workTime: WorkTimeModelService,
    private readonly versions: VersionsService,
  ) {}

  // -------------------------------------------------------------------------------------------
  // A person's schedule

  @Get('organizations/:orgId/users/:userId/work-schedule')
  async getSchedule(@Param('orgId') orgId: string, @Param('userId') userId: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true, schedules: [] };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await can(db, orgId, callerId, 'section.workTime.schedule', 'see', userId))) return { ok: false, error: 'forbidden', schedules: [] };
    const [settings, schedules] = await Promise.all([this.workTime.settings(db, orgId), this.workTime.schedules(db, orgId, userId)]);
    return {
      ok: true,
      schedules,
      holidayRegion: settings.holidayRegion,
      country: settings.country,
      fullTimeWeeklyMinutes: settings.fullTimeWeeklyMinutes,
      canEdit: await canEditBeyondOwn(db, orgId, callerId, 'section.workTime.schedule', userId),
    };
  }

  /** Adds a schedule from a date (or replaces the one starting that day). */
  @Post('organizations/:orgId/users/:userId/work-schedules')
  async saveSchedule(@Param('orgId') orgId: string, @Param('userId') userId: string, @Body() body: unknown, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await canEditBeyondOwn(db, orgId, callerId, 'section.workTime.schedule', userId))) return { ok: false, error: 'forbidden' };
    if (!(await isOrgMember(db, orgId, userId))) return { ok: false, error: 'unknown-user' };
    // Only the reasons for not recording time that the organization's country allows (its pack's; none without).
    const result = validateSchedule(body, exemptionReasons((await this.workTime.settings(db, orgId)).country));
    if (!result.ok) return result;
    const { schedule } = result;
    // Months already submitted or approved keep the target they were settled with.
    if (await hasLockedPeriodFrom(db, orgId, userId, schedule.validFrom)) return { ok: false, error: 'period-locked' };

    const values = {
      organization_id: orgId,
      user_id: userId,
      valid_from: schedule.validFrom,
      workload_percent: String(schedule.workloadPercent),
      day_minutes: schedule.dayMinutes,
      time_recording: schedule.timeRecording ?? 'full',
      exemption_reason: schedule.exemptionReason ?? null,
    };
    const [row] = await db
      .insert(work_schedules)
      .values(values)
      .onConflictDoUpdate({
        target: [work_schedules.organization_id, work_schedules.user_id, work_schedules.valid_from],
        set: { workload_percent: values.workload_percent, day_minutes: values.day_minutes, time_recording: values.time_recording, exemption_reason: values.exemption_reason },
      })
      .returning({ id: work_schedules.id });
    void this.versions.record('work_schedules', row.id, 'update', callerId, { id: row.id, ...values }).catch(() => {});
    return { ok: true, id: row.id };
  }

  @Delete('organizations/:orgId/work-schedules/:id')
  async deleteSchedule(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };
    const [row] = await db
      .select({ user_id: work_schedules.user_id, valid_from: work_schedules.valid_from })
      .from(work_schedules)
      .where(and(eq(work_schedules.id, id), eq(work_schedules.organization_id, orgId)));
    if (!row) return { ok: false, error: 'not-found' };
    if (!(await canEditBeyondOwn(db, orgId, callerId, 'section.workTime.schedule', row.user_id))) return { ok: false, error: 'forbidden' };
    if (await hasLockedPeriodFrom(db, orgId, row.user_id, row.valid_from)) return { ok: false, error: 'period-locked' };
    await db.delete(work_schedules).where(eq(work_schedules.id, id));
    void this.versions.record('work_schedules', id, 'delete', callerId, row).catch(() => {});
    return { ok: true };
  }

  /**
   * Day by day from `from` to `to` (inclusive, at most a year): target breakdown, holiday and
   * attended minutes. For the caller, or for `userId` when the caller may see their schedule.
   */
  @Get('organizations/:orgId/day-targets')
  async dayTargets(
    @Param('orgId') orgId: string,
    @Query('from') from: string,
    @Query('to') to: string,
    @Req() req: AuthenticatedRequest,
    @Query('userId') userId?: string,
  ) {
    return (await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId) return { ok: false, error: 'unauthenticated', days: [] };
      const target = userId ?? callerId;
      if (!(await isOrgMember(tx, orgId, callerId))) return { ok: false, error: 'forbidden', days: [] };
      if (target !== callerId && !(await can(tx, orgId, callerId, 'section.workTime.schedule', 'see', target))) return { ok: false, error: 'forbidden', days: [] };
      if (!isIsoDate(from) || !isIsoDate(to) || to < from || to > addDays(from, 366)) return { ok: false, error: 'invalid-range', days: [] };

      const toExclusive = addDays(to, 1);
      const timeZone = await this.workTime.timeZone(tx, target);
      const [targets, holidays, attendance] = await Promise.all([
        this.workTime.targets(tx, orgId, target, from, toExclusive),
        this.workTime.holidays(tx, orgId, from, toExclusive, { userId: target }),
        this.workTime.attendanceByDay(tx, orgId, target, from, toExclusive, timeZone, true),
      ]);
      return {
        ok: true,
        today: localDate(clock.now(), timeZone),
        days: targets.map((d) => {
          const attended = d.notRecorded ? 0 : attendance.get(d.date) ?? 0;
          // Worked beyond the target on a day that earns no overtime (sickness): not credited (creditedAttendance).
          const forfeited = forfeitedAttendance(d, attended);
          return { ...d, holidayInfo: holidays.get(d.date) ?? null, attended, ...(forfeited > 0 ? { forfeited } : {}) };
        }),
      };
    })) ?? { ok: true, offline: true, days: [] };
  }

  // -------------------------------------------------------------------------------------------
  // Organization: work-time settings and holiday calendar

  /**
   * Settings and the year's holidays (built-in and the organization's), for any member: the organization's,
   * or with `locationId` that location's (its canton, the rows for everyone and its own rows). `rows` are
   * all of the year's own rows, each with its `locationId` (null = everyone); `locations` the organization's.
   */
  @Get('organizations/:orgId/work-time-settings')
  async getOrgSettings(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest, @Query('year') yearParam?: string, @Query('locationId') locationId?: string) {
    return (await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId || !(await isOrgMember(tx, orgId, callerId))) return { ok: false, error: 'forbidden', holidays: [], rows: [] };
      const year = /^\d{4}$/.test(yearParam ?? '') ? Number(yearParam) : clock.now().getFullYear();
      const [from, toExclusive] = yearRange(year);
      const locs = await this.workTime.locations(tx, orgId);
      const location = locationId ? locs.find((l) => l.id === locationId) ?? null : null;
      const [settings, holidays, rows] = await Promise.all([
        this.workTime.settings(tx, orgId),
        this.workTime.holidays(tx, orgId, from, toExclusive, { locationId: location?.id ?? null }),
        this.workTime.orgHolidayRows(tx, orgId, from, toExclusive),
      ]);
      return {
        ok: true,
        year,
        settings,
        locations: locs,
        locationId: location?.id ?? null,
        holidays: [...holidays.values()].sort((a, b) => a.date.localeCompare(b.date)),
        rows,
        canEdit: await can(tx, orgId, callerId, 'nav.orgSettings', 'edit'),
      };
    })) ?? { ok: true, offline: true, holidays: [], rows: [] };
  }

  @Put('organizations/:orgId/work-time-settings')
  async setOrgSettings(
    @Param('orgId') orgId: string,
    @Body()
    body: {
      fullTimeWeeklyMinutes?: number;
      holidayRegion?: string | null;
      projectTimeToleranceMinutes?: number;
      overtimeAlertMinutes?: number;
      undertimeAlertMinutes?: number;
      balancesStartDate?: string | null;
      legalMaxWeeklyMinutes?: number;
      legalOvertimeYearLimitMinutes?: number | null;
      homeOffice?: boolean;
      holidayEveMinutes?: number;
      holidayEveExcluded?: string[];
    },
    @Req() req: AuthenticatedRequest,
  ) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await can(db, orgId, callerId, 'nav.orgSettings', 'edit'))) return { ok: false, error: 'forbidden' };

    const patch: Record<string, unknown> = {};
    const remove: string[] = [];
    if (body.fullTimeWeeklyMinutes !== undefined) {
      const w = body.fullTimeWeeklyMinutes;
      if (!Number.isInteger(w) || w <= 0 || w > 7 * 24 * 60) return { ok: false, error: 'invalid-full-time' };
      patch.fullTimeWeeklyMinutes = w;
    }
    if (body.projectTimeToleranceMinutes !== undefined) {
      const t = body.projectTimeToleranceMinutes;
      if (!Number.isInteger(t) || t < 0 || t > 24 * 60) return { ok: false, error: 'invalid-tolerance' };
      patch.projectTimeToleranceMinutes = t;
    }
    for (const key of ['overtimeAlertMinutes', 'undertimeAlertMinutes'] as const) {
      const v = body[key];
      if (v === undefined) continue;
      if (!Number.isInteger(v) || v < 0 || v > 100000 * 60) return { ok: false, error: 'invalid-alert' };
      patch[key] = v;
    }
    // Statutory extra time only where the country has it, its weekly maximum one the law knows (the pack's).
    const extraTime = body.legalMaxWeeklyMinutes !== undefined || body.legalOvertimeYearLimitMinutes !== undefined
      ? extraTimeRules((await this.workTime.settings(db, orgId)).country)
      : null;
    if (body.legalMaxWeeklyMinutes !== undefined) {
      const m = body.legalMaxWeeklyMinutes;
      if (!extraTime || !extraTime.weeklyMaximums.some((x) => x.minutes === m)) return { ok: false, error: 'invalid-legal-max' };
      patch.legalMaxWeeklyMinutes = m;
    }
    if (body.legalOvertimeYearLimitMinutes !== undefined && !extraTime) return { ok: false, error: 'invalid-legal-limit' };
    if (body.legalOvertimeYearLimitMinutes !== undefined) {
      const l = body.legalOvertimeYearLimitMinutes;
      if (l === null) remove.push('legalOvertimeYearLimitMinutes');
      else if (!Number.isInteger(l) || l < 0 || l > 500 * 60) return { ok: false, error: 'invalid-legal-limit' };
      else patch.legalOvertimeYearLimitMinutes = l;
    }
    if (body.homeOffice !== undefined) {
      if (typeof body.homeOffice !== 'boolean') return { ok: false, error: 'invalid-home-office' };
      patch.homeOffice = body.homeOffice;
    }
    if (body.holidayEveMinutes !== undefined) {
      const m = body.holidayEveMinutes;
      if (!Number.isInteger(m) || m < 0 || m > MAX_HOLIDAY_EVE_MINUTES) return { ok: false, error: 'invalid-holiday-eve' };
      if (m === 0) remove.push('holidayEveMinutes');
      else patch.holidayEveMinutes = m;
    }
    if (body.holidayEveExcluded !== undefined) {
      const ids = body.holidayEveExcluded;
      if (!Array.isArray(ids) || ids.length > 200 || !ids.every(isHolidayEveId)) return { ok: false, error: 'invalid-holiday-eve' };
      patch.holidayEveExcluded = [...new Set(ids)].sort();
    }
    if (body.balancesStartDate !== undefined) {
      if (body.balancesStartDate === null) remove.push('balancesStartDate');
      else if (isIsoDate(body.balancesStartDate)) patch.balancesStartDate = body.balancesStartDate;
      else return { ok: false, error: 'invalid-start-date' };
    }
    if (body.holidayRegion !== undefined) {
      if (body.holidayRegion === null) remove.push('holidayRegion');
      else if (isRegionOf((await this.workTime.settings(db, orgId)).country, body.holidayRegion)) patch.holidayRegion = body.holidayRegion;
      else return { ok: false, error: 'invalid-region' };
    }
    if (Object.keys(patch).length === 0 && remove.length === 0) return { ok: true };

    let settings = sql`${organizations.settings} || ${JSON.stringify(patch)}::jsonb`;
    for (const key of remove) settings = sql`(${settings}) - ${key}::text`;
    await db.update(organizations).set({ settings }).where(eq(organizations.id, orgId));
    void this.versions.record('organizations', orgId, 'update_delta', callerId, { settings: { ...patch, ...Object.fromEntries(remove.map((k) => [k, null])) } }).catch(() => {});
    return { ok: true, settings: await this.workTime.settings(db, orgId) };
  }

  /** Adds or replaces the organization's entry for a date: an extra day off, or a canton holiday it works on. */
  @Post('organizations/:orgId/holidays')
  async saveHoliday(
    @Param('orgId') orgId: string,
    @Body() body: { date?: string; name?: string | null; fraction?: number; observed?: boolean; locationId?: string | null },
    @Req() req: AuthenticatedRequest,
  ) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId || !(await can(tx, orgId, callerId, 'nav.orgSettings', 'edit'))) return { ok: false as const, error: 'forbidden' };
      if (!isIsoDate(body.date)) return { ok: false as const, error: 'invalid-date' };
      const observed = body.observed !== false;
      const fraction = body.fraction ?? 1;
      if (fraction !== 1 && fraction !== 0.5) return { ok: false as const, error: 'invalid-fraction' };
      const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 100) : null;
      // For one location only (e.g. a municipality's own day), or (null) for everyone.
      const locationId = body.locationId || null;
      if (locationId) {
        const [loc] = await tx.select({ id: locations.id }).from(locations).where(and(eq(locations.id, locationId), eq(locations.organization_id, orgId)));
        if (!loc) return { ok: false as const, error: 'unknown-location' };
      }

      const values = { organization_id: orgId, date: body.date, name, fraction: String(fraction), observed, location_id: locationId };
      // One row per date and location (uq_org_holidays): replace the existing one.
      const [existing] = await tx
        .select({ id: org_holidays.id })
        .from(org_holidays)
        .where(and(eq(org_holidays.organization_id, orgId), eq(org_holidays.date, body.date), locationId ? eq(org_holidays.location_id, locationId) : isNull(org_holidays.location_id)));
      let id: string;
      if (existing) {
        await tx.update(org_holidays).set({ name, fraction: values.fraction, observed }).where(eq(org_holidays.id, existing.id));
        id = existing.id;
      } else {
        [{ id }] = await tx.insert(org_holidays).values(values).returning({ id: org_holidays.id });
      }
      return { ok: true as const, id, callerId, values };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('org_holidays', result.id, 'update', result.callerId, { id: result.id, ...result.values }).catch(() => {});
    return { ok: true, id: result.id };
  }

  @Delete('organizations/:orgId/holidays/:id')
  async deleteHoliday(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId || !(await can(tx, orgId, callerId, 'nav.orgSettings', 'edit'))) return { ok: false as const, error: 'forbidden' };
      const deleted = await tx
        .delete(org_holidays)
        .where(and(eq(org_holidays.id, id), eq(org_holidays.organization_id, orgId)))
        .returning({ id: org_holidays.id, date: org_holidays.date });
      if (deleted.length === 0) return { ok: false as const, error: 'not-found' };
      return { ok: true as const, callerId, deleted: deleted[0] };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('org_holidays', id, 'delete', result.callerId, result.deleted).catch(() => {});
    return { ok: true };
  }
}
