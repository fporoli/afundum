import { Injectable } from '@nestjs/common';
import { and, eq, gte, lte, sql } from 'drizzle-orm';
import type { Db } from './db.service';
import { zonedDate, zonedTime } from './report-schedule';
import { zoneFormatter } from './zone-format';
import { isTimeNotRecorded } from './time-recording';
import { modulesOf } from './modules-of';
import { absences, employee_assignments, locations, org_holidays, organizations, users, work_schedules } from './db/schema';
import {
  DEFAULT_FULL_TIME_WEEKLY_MINUTES,
  DEFAULT_PROJECT_TIME_TOLERANCE_MINUTES,
  DEFAULT_VACATION_DAYS_PER_YEAR,
  isIsoDate,
  addDays,
  dayTargets,
  defaultSchedule,
  holidaysBetween,
  projectTimeWithinAttendance,
  type AbsenceSpan,
  type DayTarget,
  type Holiday,
  type OrgHolidayRow,
  type ExemptionReason,
  type WorkSchedule,
  type WorkTimeModel,
} from '@worktime3/shared/worktime';
import { countryOf, extraTimeRules, isRegionOf } from '@worktime3/shared/country';
import { sqlNow } from './clock';
import { noOvertimeAbsenceTypes, overtimeAbsenceTypes, resolveAbsenceTypes } from './absence-types';

export interface WorkTimeSettings {
  /** Minutes of a 100% week, the base for workload percentages and the default schedule. */
  fullTimeWeeklyMinutes: number;
  /** The organization's country (`organizations.country`): its pack gives the built-in holidays (docs/dev/COUNTRIES.md). */
  country: string;
  /** The organization's region of its country for public holidays (a canton); null = only its own holiday rows. */
  holidayRegion: string | null;
  /** How far project time on a day may exceed that day's attendance. */
  projectTimeToleranceMinutes: number;
  /** The one number from before the vacation rules, still the base until HR saves rules (vacation.ts). */
  vacationDaysPerYear: number;
  /** The balance report flags overtime above this many minutes. */
  overtimeAlertMinutes: number;
  /** The balance report flags a deficit beyond this many minutes. */
  undertimeAlertMinutes: number;
  /** Balances count from this date; null = from each person's first recorded activity. */
  balancesStartDate: string | null;
  /**
   * The weekly maximum of the country's statutory extra time (its pack's `laborLaw.extraTime`; Switzerland: ArG
   * art. 9, Überzeit beyond 45 h or 50 h); null = the country has none, so none is counted or shown.
   */
  legalMaxWeeklyMinutes: number | null;
  /** Statutory extra time allowed per year, by the country's rule unless set (CH: 170 h at 45 h, 140 h at 50 h); 0 without. */
  legalOvertimeYearLimitMinutes: number;
  /** Sessions can be marked as home office (check-in and entry form); off by default. */
  homeOffice: boolean;
  /**
   * Reserved for recording only the hours per day (ArGV 1 art. 73b; schedules' `daily`): read, but nothing
   * offers or accepts it until that is built.
   */
  simplifiedRecording: boolean;
  /** Minutes given on the last working day before each holiday, by workload (0 = none; HolidayEves). */
  holidayEveMinutes: number;
  /** Holidays without that gift: a built-in one's key, an own day's date (`holidayEveId`). */
  holidayEveExcluded: string[];
}

/** The most an organization can give before a holiday (half a day). */
export const MAX_HOLIDAY_EVE_MINUTES = 240;

/** A holiday as `holidayEveExcluded` names it: a built-in key or an own day's date. */
export function isHolidayEveId(v: unknown): v is string {
  return typeof v === 'string' && (/^[a-zA-Z]{2,40}$/.test(v) || isIsoDate(v));
}

export const DEFAULT_OVERTIME_ALERT_MINUTES = 50 * 60;
export const DEFAULT_UNDERTIME_ALERT_MINUTES = 20 * 60;

/** Reads `organizations.settings` (and its country) into work-time settings, with defaults. */
export function parseWorkTimeSettings(settings: unknown, orgCountry?: unknown): WorkTimeSettings {
  const country = countryOf(orgCountry);
  const s = (settings && typeof settings === 'object' ? settings : {}) as Record<string, unknown>;
  const weekly = s.fullTimeWeeklyMinutes;
  const tolerance = s.projectTimeToleranceMinutes;
  const nonNegative = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback);
  const extraTime = extraTimeRules(country);
  const legalMax = !extraTime ? null : typeof s.legalMaxWeeklyMinutes === 'number' && s.legalMaxWeeklyMinutes > 0 ? s.legalMaxWeeklyMinutes : extraTime.weeklyMaximums[0].minutes;
  return {
    fullTimeWeeklyMinutes: typeof weekly === 'number' && weekly > 0 ? weekly : DEFAULT_FULL_TIME_WEEKLY_MINUTES,
    country,
    holidayRegion: isRegionOf(country, s.holidayRegion) ? s.holidayRegion : null,
    projectTimeToleranceMinutes: typeof tolerance === 'number' && tolerance >= 0 ? tolerance : DEFAULT_PROJECT_TIME_TOLERANCE_MINUTES,
    vacationDaysPerYear: nonNegative(s.vacationDaysPerYear, DEFAULT_VACATION_DAYS_PER_YEAR),
    overtimeAlertMinutes: nonNegative(s.overtimeAlertMinutes, DEFAULT_OVERTIME_ALERT_MINUTES),
    undertimeAlertMinutes: nonNegative(s.undertimeAlertMinutes, DEFAULT_UNDERTIME_ALERT_MINUTES),
    balancesStartDate: isIsoDate(s.balancesStartDate) ? s.balancesStartDate : null,
    legalMaxWeeklyMinutes: legalMax,
    legalOvertimeYearLimitMinutes: extraTime && legalMax !== null ? nonNegative(s.legalOvertimeYearLimitMinutes, extraTime.yearlyLimit(legalMax)) : 0,
    homeOffice: s.homeOffice === true,
    simplifiedRecording: s.simplifiedRecording === true,
    holidayEveMinutes: typeof s.holidayEveMinutes === 'number' && Number.isInteger(s.holidayEveMinutes) && s.holidayEveMinutes > 0 && s.holidayEveMinutes <= MAX_HOLIDAY_EVE_MINUTES ? s.holidayEveMinutes : 0,
    holidayEveExcluded: Array.isArray(s.holidayEveExcluded) ? s.holidayEveExcluded.filter(isHolidayEveId) : [],
  };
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

/** The zone itself when Intl knows it, else UTC (as `localDate` falls back). */
function validZone(timeZone: string): string {
  try {
    zoneFormatter('date', timeZone);
    return timeZone;
  } catch {
    return 'UTC';
  }
}

/** A stretch of time: a check-in/check-out session or a project-time entry. */
export interface TimeSpan {
  start: Date | string;
  end: Date | string;
}

/**
 * Minutes per local day ('YYYY-MM-DD' in `timeZone`) of `spans`, each split at local midnight, so
 * a night shift from 22:00 to 06:00 counts 2 hours on its first day and 6 on the next. Only days
 * from `from` to `toExclusive` are kept; days with no time are left out. Midnight is taken from the
 * zone, so the split stays right across a daylight saving switch.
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

/** The local days ('YYYY-MM-DD') a span touches; a span ending at 00:00 does not touch that day. */
export function localDaysOf(span: TimeSpan, zone: string): string[] {
  const timeZone = validZone(zone);
  const start = new Date(span.start);
  const end = new Date(span.end);
  const first = zonedDate(start, timeZone);
  const last = end.getTime() > start.getTime() ? zonedDate(new Date(end.getTime() - 1), timeZone) : first;
  const days = [first];
  while (days[days.length - 1] < last) days.push(addDays(days[days.length - 1], 1));
  return days;
}

export type ProjectTimeCheck =
  | { ok: true }
  | { ok: false; error: 'project-exceeds-attendance'; date: string; projectMinutes: number; attendanceMinutes: number; toleranceMinutes: number };

/**
 * Database side of the work-time model (packages/shared/src/worktime.ts): loads a person's
 * schedules, holidays and approved absences, their attendance per local day, and derives
 * targets, the running overtime balance and the project-time check from them. Callers
 * authorize first; nothing here checks permissions.
 */
/**
 * Shift plans (a plugin's `plannedMinutes`, e.g. the roster's published months): the minutes a plan sets per day for a
 * person, which replace the schedule's as that day's target (WorkTimeModel.planned, dayTargets). A plugin that fails
 * is left out (logged), so the targets fall back to the schedule rather than failing.
 */
export type PlannedMinutesSource = (db: Db, query: { orgId: string; userId: string; from: string; toExclusive: string }) => Promise<ReadonlyMap<string, number>>;
const PLANNED_MINUTES: PlannedMinutesSource[] = [];

export function registerPlannedMinutes(source: PlannedMinutesSource): void {
  PLANNED_MINUTES.push(source);
}

async function plannedMinutesOf(db: Db, query: { orgId: string; userId: string; from: string; toExclusive: string }): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const source of PLANNED_MINUTES) {
    try {
      for (const [date, minutes] of await source(db, query)) out.set(date, minutes);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`plannedMinutes failed: ${err instanceof Error ? err.message : err}`);
    }
  }
  return out;
}

@Injectable()
export class WorkTimeModelService {
  async settings(db: Db, orgId: string): Promise<WorkTimeSettings> {
    const [row] = await db.select({ settings: organizations.settings, country: organizations.country }).from(organizations).where(eq(organizations.id, orgId));
    return parseWorkTimeSettings(row?.settings, row?.country);
  }

  async timeZone(db: Db, userId: string): Promise<string> {
    const [row] = await db.select({ timezone: users.timezone }).from(users).where(eq(users.id, userId));
    return row?.timezone || 'UTC';
  }

  async schedules(db: Db, orgId: string, userId: string): Promise<(WorkSchedule & { id: string })[]> {
    const rows = await db
      .select({ id: work_schedules.id, valid_from: work_schedules.valid_from, workload_percent: work_schedules.workload_percent, day_minutes: work_schedules.day_minutes, time_recording: work_schedules.time_recording, exemption_reason: work_schedules.exemption_reason })
      .from(work_schedules)
      .where(and(eq(work_schedules.organization_id, orgId), eq(work_schedules.user_id, userId)))
      .orderBy(work_schedules.valid_from);
    return rows.map((r) => ({ id: r.id, validFrom: r.valid_from, workloadPercent: Number(r.workload_percent), dayMinutes: r.day_minutes,
      ...(r.time_recording === 'none' ? { timeRecording: 'none' as const, exemptionReason: r.exemption_reason as ExemptionReason } : {}),
    }));
  }

  /** The organization's own holiday rows (every location's too; `location_id` null = for everyone). */
  async orgHolidayRows(db: Db, orgId: string, from?: string, toExclusive?: string): Promise<OrgHolidayRowWithLocation[]> {
    return orgHolidayRows(db, orgId, from, toExclusive);
  }

  /** The organization's locations (work places), by name. */
  async locations(db: Db, orgId: string): Promise<LocationRow[]> {
    return orgLocations(db, orgId);
  }

  /**
   * Holidays in [from, toExclusive): a person's (`userId`: their location's canton and rows on each day,
   * by their assignments), one location's (`locationId`), or the organization's (neither, or a null
   * location): its canton, with the rows for everyone applied.
   */
  async holidays(db: Db, orgId: string, from: string, toExclusive: string, who: { userId?: string; locationId?: string | null } = {}): Promise<Map<string, Holiday>> {
    return holidaysFor(db, orgId, from, toExclusive, who, await this.settings(db, orgId));
  }

  /**
   * Approved absences of any type overlapping the range: they all count against the target, except the types taken
   * from the overtime balance (`fromOvertime`, the organization's absence types), which leave it as it is; the types
   * that earn no overtime (`noOvertime`, sickness) cap the day's attendance at its target.
   */
  async approvedAbsences(db: Db, orgId: string, userId: string, from: string, toExclusive: string): Promise<AbsenceSpan[]> {
    const types = await resolveAbsenceTypes(db, orgId);
    const fromOvertime = overtimeAbsenceTypes(types);
    const noOvertime = noOvertimeAbsenceTypes(types);
    const rows = await db
      .select({ date_start: absences.date_start, date_end: absences.date_end, half_day: absences.half_day, absence_type: absences.absence_type })
      .from(absences)
      .where(
        and(
          eq(absences.organization_id, orgId),
          eq(absences.user_id, userId),
          eq(absences.status, 'approved'),
          lte(absences.date_start, addDays(toExclusive, -1)),
          gte(absences.date_end, from),
        ),
      );
    return rows.map((r) => ({
      dateStart: r.date_start, dateEnd: r.date_end, halfDay: r.half_day, type: r.absence_type,
      ...(fromOvertime.has(r.absence_type) ? { fromOvertime: true } : {}),
      ...(noOvertime.has(r.absence_type) ? { noOvertime: true } : {}),
    }));
  }

  async model(db: Db, orgId: string, userId: string, from: string, toExclusive: string, knownSettings?: WorkTimeSettings): Promise<WorkTimeModel> {
    const settings = knownSettings ?? await this.settings(db, orgId);
    // With minutes given before holidays, the holidays a little past the range too: an eve at its end needs its holiday.
    const eveReach = settings.holidayEveMinutes > 0 ? addDays(toExclusive, 16) : toExclusive;
    const [schedules, reachedHolidays, spans, planned] = await Promise.all([
      this.schedules(db, orgId, userId),
      holidaysFor(db, orgId, from, eveReach, { userId }, settings),
      this.approvedAbsences(db, orgId, userId, from, toExclusive),
      plannedMinutesOf(db, { orgId, userId, from, toExclusive }),
    ]);
    const holidays = eveReach === toExclusive ? reachedHolidays : new Map([...reachedHolidays].filter(([date]) => date < toExclusive));
    const model: WorkTimeModel = { schedules, fallback: defaultSchedule(settings.fullTimeWeeklyMinutes), holidays, absences: spans };
    if (settings.holidayEveMinutes > 0) model.holidayEves = { minutes: settings.holidayEveMinutes, excluded: settings.holidayEveExcluded, holidays: reachedHolidays };
    if (planned.size > 0) model.planned = planned;
    return model;
  }

  async targets(db: Db, orgId: string, userId: string, from: string, toExclusive: string): Promise<DayTarget[]> {
    return dayTargets(from, toExclusive, await this.model(db, orgId, userId, from, toExclusive));
  }

  /**
   * Attended minutes per local day ('YYYY-MM-DD' in `timeZone`) from check-in/check-out sessions,
   * each split at local midnight (`minutesByLocalDay`): a night shift counts on both days, in both
   * weeks and months it touches. `includeOpen` counts a session still open up to now.
   */
  async attendanceByDay(db: Db, orgId: string, userId: string, from: string, toExclusive: string, timeZone: string, includeOpen: boolean): Promise<Map<string, number>> {
    const result = await db.execute(sql`
      SELECT check_in AS start, COALESCE(check_out, ${sqlNow()}) AS end
      FROM work_times
      WHERE organization_id = ${orgId} AND user_id = ${userId}
        AND check_in < (${toExclusive}::date::timestamp AT TIME ZONE ${timeZone})
        AND ${includeOpen ? sql`COALESCE(check_out, ${sqlNow()})` : sql`check_out`} > (${from}::date::timestamp AT TIME ZONE ${timeZone})`);
    return minutesByLocalDay(result.rows as unknown as TimeSpan[], from, toExclusive, timeZone);
  }

  /** Project minutes per local day, each entry split at local midnight, optionally leaving one entry out. */
  async projectMinutesByDay(db: Db, orgId: string, userId: string, from: string, toExclusive: string, timeZone: string, excludeId?: string): Promise<Map<string, number>> {
    const result = await db.execute(sql`
      SELECT start_time AS start, end_time AS end
      FROM project_times
      WHERE organization_id = ${orgId} AND user_id = ${userId}
        AND start_time < (${toExclusive}::date::timestamp AT TIME ZONE ${timeZone})
        AND end_time > (${from}::date::timestamp AT TIME ZONE ${timeZone})
        ${excludeId ? sql`AND id <> ${excludeId}` : sql``}`);
    return minutesByLocalDay(result.rows as unknown as TimeSpan[], from, toExclusive, timeZone);
  }

  /**
   * Whether an entry from `startTime` to `endTime` keeps project time within attendance (an open
   * session counts up to now) plus the organization's tolerance, on every local day it touches:
   * an entry past midnight is checked against both days. The first day over the limit is reported.
   */
  async checkProjectTime(db: Db, orgId: string, userId: string, startTime: string, endTime: string, excludeId?: string): Promise<ProjectTimeCheck> {
    const start = new Date(startTime);
    const end = new Date(endTime);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return { ok: true };
    // An organization that records no working time (module off, e.g. a club) has no attendance to keep within.
    if ((await modulesOf(db, orgId)).workTime === false) return { ok: true };
    const timeZone = await this.timeZone(db, userId);
    const days = localDaysOf({ start, end }, timeZone);
    const from = days[0];
    const toExclusive = addDays(days[days.length - 1], 1);
    const { projectTimeToleranceMinutes } = await this.settings(db, orgId);
    const [booked, attendance] = await Promise.all([
      this.projectMinutesByDay(db, orgId, userId, from, toExclusive, timeZone, excludeId),
      this.attendanceByDay(db, orgId, userId, from, toExclusive, timeZone, true),
    ]);
    const entry = minutesByLocalDay([{ start, end }], from, toExclusive, timeZone);
    for (const date of days) {
      const projectMinutes = (booked.get(date) ?? 0) + (entry.get(date) ?? 0);
      const attendanceMinutes = attendance.get(date) ?? 0;
      if (!projectTimeWithinAttendance(projectMinutes, attendanceMinutes, projectTimeToleranceMinutes)) {
        // Who records no working time has no attendance to keep within (noon: the zone's day is the same).
        if (await isTimeNotRecorded(db, orgId, userId, zonedTime(date, 12, timeZone))) continue;
        return { ok: false, error: 'project-exceeds-attendance', date, projectMinutes, attendanceMinutes, toleranceMinutes: projectTimeToleranceMinutes };
      }
    }
    return { ok: true };
  }
}

/** A location (work place): its holidays follow its region (087, 151; the column is `canton`), none = the organization's. */
export interface LocationRow {
  id: string;
  name: string;
  canton: string | null;
  municipality: string | null;
}

export type OrgHolidayRowWithLocation = OrgHolidayRow & { id: string; locationId: string | null };

export async function orgLocations(db: Db, orgId: string): Promise<LocationRow[]> {
  const rows = await db
    .select({ id: locations.id, name: locations.name, canton: locations.canton, municipality: locations.municipality })
    .from(locations)
    .where(eq(locations.organization_id, orgId))
    .orderBy(locations.name);
  return rows;
}

export async function orgHolidayRows(db: Db, orgId: string, from?: string, toExclusive?: string): Promise<OrgHolidayRowWithLocation[]> {
  const conditions = [eq(org_holidays.organization_id, orgId)];
  if (from) conditions.push(gte(org_holidays.date, from));
  if (toExclusive) conditions.push(lte(org_holidays.date, addDays(toExclusive, -1)));
  const rows = await db
    .select({ id: org_holidays.id, date: org_holidays.date, name: org_holidays.name, fraction: org_holidays.fraction, observed: org_holidays.observed, location_id: org_holidays.location_id })
    .from(org_holidays)
    .where(and(...conditions))
    .orderBy(org_holidays.date);
  return rows.map((r) => ({ id: r.id, date: r.date, name: r.name, fraction: Number(r.fraction), observed: r.observed, locationId: r.location_id }));
}

/**
 * Which location a person works at over [from, toExclusive): spans from their dated assignments
 * (employee_assignments.location_id; null = none, the organization's canton). Pure.
 */
export function locationSpans(
  assignments: readonly { validFrom: string; locationId: string | null }[],
  from: string,
  toExclusive: string,
): Array<{ from: string; toExclusive: string; locationId: string | null }> {
  const sorted = [...assignments].sort((a, b) => (a.validFrom < b.validFrom ? -1 : 1));
  const spans: Array<{ from: string; toExclusive: string; locationId: string | null }> = [];
  let current: string | null = null;
  let start = from;
  for (const a of sorted) {
    if (a.validFrom <= from) {
      current = a.locationId;
      continue;
    }
    if (a.validFrom >= toExclusive) break;
    if (a.locationId !== current) {
      spans.push({ from: start, toExclusive: a.validFrom, locationId: current });
      start = a.validFrom;
      current = a.locationId;
    }
  }
  spans.push({ from: start, toExclusive, locationId: current });
  return spans.filter((x) => x.from < x.toExclusive);
}

/**
 * Holidays of one location, or the organization's (null): the region's from the country's pack (the location's,
 * else the organization's), the rows for everyone, then the location's own rows, which win on the same date. Pure.
 */
export function locationHolidays(
  from: string,
  toExclusive: string,
  locationId: string | null,
  locationsById: ReadonlyMap<string, LocationRow>,
  orgRegion: string | null,
  rows: readonly OrgHolidayRowWithLocation[],
  country?: string,
): Map<string, Holiday> {
  const location = locationId ? locationsById.get(locationId) : undefined;
  const region = location?.canton ?? orgRegion;
  const own = location ? rows.filter((r) => r.locationId === location.id) : [];
  return holidaysBetween(from, toExclusive, region, [...rows.filter((r) => r.locationId === null), ...own], countryOf(country));
}

/** Holidays for a person, a location or the organization (see WorkTimeModelService.holidays). */
export async function holidaysFor(
  db: Db,
  orgId: string,
  from: string,
  toExclusive: string,
  who: { userId?: string; locationId?: string | null },
  settings: Pick<WorkTimeSettings, 'holidayRegion'> & { country?: string },
): Promise<Map<string, Holiday>> {
  const [locs, rows] = await Promise.all([orgLocations(db, orgId), orgHolidayRows(db, orgId, from, toExclusive)]);
  const byId = new Map(locs.map((l) => [l.id, l]));
  if (!who.userId) return locationHolidays(from, toExclusive, who.locationId ?? null, byId, settings.holidayRegion, rows, settings.country);
  // No locations: everyone has the organization's holidays, no need to read the assignments.
  if (locs.length === 0) return locationHolidays(from, toExclusive, null, byId, settings.holidayRegion, rows, settings.country);
  const assignments = await db
    .select({ validFrom: employee_assignments.valid_from, locationId: employee_assignments.location_id })
    .from(employee_assignments)
    .where(and(eq(employee_assignments.organization_id, orgId), eq(employee_assignments.user_id, who.userId)));
  const out = new Map<string, Holiday>();
  for (const span of locationSpans(assignments, from, toExclusive)) {
    for (const [date, h] of locationHolidays(span.from, span.toExclusive, span.locationId, byId, settings.holidayRegion, rows, settings.country)) out.set(date, h);
  }
  return out;
}
