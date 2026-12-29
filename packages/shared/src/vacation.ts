// Vacation rules of an organization (`organizations.settings.vacation`, edited by HR) and the probation
// period. A person's days depend on the date: the rule in force, whether they are management then
// (their employment assignment) and their age then. Used by the API, the web app and plugins.
//
// What the law sets (the minimum days, probation, unpaid leave) comes from the organization's country pack
// (`laborLaw.vacation`, docs/dev/COUNTRIES.md); a country without one has no minimum and no cut. `country` is the
// organization's (`organizations.country`), the default country where it is not given.
//
// Dates are 'YYYY-MM-DD'. Keep this file erasable TypeScript (no enums); relative imports name the `.ts` file.

import { vacationLaw } from './country/index.ts';
import { weekdayIndex } from './dates.ts';

export const MAX_VACATION_DAYS = 100;
export const MAX_VACATION_RULES = 20;
export const MAX_AGE_STEPS = 5;
/** Where the country sets no probation: none unless the organization sets one, at most a year. */
const NO_PROBATION_LAW = { defaultMonths: 0, maxMonths: 12 };
/** The youngest age an age step may start at where the country sets no adults' minimum. */
const MIN_STEP_AGE = 16;

/** The probation the country's law sets: what an organization starts with and the most it may set. */
export function probationLimits(country?: unknown): { defaultMonths: number; maxMonths: number } {
  return vacationLaw(country)?.probation ?? NO_PROBATION_LAW;
}

/** The least base days an organization's rule may give: the adults' minimum, 0 where the country sets none. */
export function minimumBaseDays(country?: unknown): number {
  return vacationLaw(country)?.minimumDays(null, null) ?? 0;
}

/** The youngest age an age step may start at: where the country's adults' minimum applies. */
export function minimumStepAge(country?: unknown): number {
  return vacationLaw(country)?.adultFrom ?? MIN_STEP_AGE;
}

/** From this age on (the birthday), this many days more. */
export interface AgeStep {
  age: number;
  days: number;
}

export interface VacationRule {
  /** The first day it applies; the earliest rule also applies to every day before. */
  validFrom: string;
  baseDays: number;
  /** A manager's days in place of the base; null = like everyone. */
  managementDays: number | null;
  /** The highest step reached counts (they don't add up among themselves); it adds to the base or management days. */
  ageSteps: AgeStep[];
}

export interface VacationSettings {
  rules: VacationRule[];
  probationMonths: number;
}

/** What a person's days depend on. */
export interface VacationPerson {
  /** The organization's country: its minimum applies. */
  country?: string | null;
  birthDate: string | null;
  /** From which days on they are management or not (their assignments), in any order. */
  management: readonly { validFrom: string; management: boolean }[];
}

export interface VacationDays {
  days: number;
  baseDays: number;
  /** The management days that replace the base, when they do. */
  managementDays: number | null;
  ageStep: AgeStep | null;
  /** The legal minimum is above what the rule gives. */
  legalMinimum: boolean;
}

export const FIRST_RULE_DATE = '2000-01-01';

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function isDays(value: unknown, min: number, max = MAX_VACATION_DAYS): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max && Number.isInteger(value * 2);
}

export type VacationSettingsError = 'invalid-rules' | 'invalid-date' | 'invalid-days' | 'invalid-age-step' | 'invalid-probation';

export function validateVacationSettings(input: unknown, country?: unknown): { ok: true; value: VacationSettings } | { ok: false; error: VacationSettingsError } {
  if (!isObject(input) || !Array.isArray(input.rules) || input.rules.length === 0 || input.rules.length > MAX_VACATION_RULES) {
    return { ok: false, error: 'invalid-rules' };
  }
  const rules: VacationRule[] = [];
  for (const r of input.rules) {
    if (!isObject(r)) return { ok: false, error: 'invalid-rules' };
    const { validFrom, baseDays } = r;
    const managementDays = r.managementDays ?? null;
    if (!isDate(validFrom) || rules.some((x) => x.validFrom === validFrom)) return { ok: false, error: 'invalid-date' };
    if (!isDays(baseDays, minimumBaseDays(country)) || (managementDays !== null && !isDays(managementDays, baseDays))) return { ok: false, error: 'invalid-days' };
    const steps = r.ageSteps ?? [];
    if (!Array.isArray(steps) || steps.length > MAX_AGE_STEPS) return { ok: false, error: 'invalid-age-step' };
    const ageSteps: AgeStep[] = [];
    for (const s of steps) {
      if (!isObject(s)) return { ok: false, error: 'invalid-age-step' };
      const { age, days } = s;
      if (typeof age !== 'number' || !Number.isInteger(age) || age < minimumStepAge(country) || age > 80 || !isDays(days, 0.5) || ageSteps.some((x) => x.age === age)) {
        return { ok: false, error: 'invalid-age-step' };
      }
      ageSteps.push({ age, days });
    }
    rules.push({ validFrom, baseDays, managementDays: managementDays as number | null, ageSteps: ageSteps.sort((a, b) => a.age - b.age) });
  }
  const months = input.probationMonths;
  if (typeof months !== 'number' || !Number.isInteger(months) || months < 0 || months > probationLimits(country).maxMonths) return { ok: false, error: 'invalid-probation' };
  return { ok: true, value: { rules: rules.sort((a, b) => a.validFrom.localeCompare(b.validFrom)), probationMonths: months } };
}

/** An organization's rules from its settings; without any, the one number it had (`vacationDaysPerYear`). */
export function parseVacationSettings(orgSettings: unknown, country?: unknown): VacationSettings {
  const s = isObject(orgSettings) ? orgSettings : {};
  const stored = isObject(s.vacation) ? s.vacation : {};
  const months = stored.probationMonths;
  const limits = probationLimits(country);
  const probationMonths =
    typeof months === 'number' && Number.isInteger(months) && months >= 0 && months <= limits.maxMonths ? months : limits.defaultMonths;
  const checked = validateVacationSettings({ rules: stored.rules, probationMonths }, country);
  if (checked.ok) return checked.value;
  const days = s.vacationDaysPerYear;
  const baseDays = typeof days === 'number' && Number.isFinite(days) && days >= 0 ? days : 25;
  return { rules: [{ validFrom: FIRST_RULE_DATE, baseDays, managementDays: null, ageSteps: [] }], probationMonths };
}

/** Full years lived on `date`; someone born on 29 February has their birthday on 1 March in other years. */
export function ageOn(birthDate: string | null, date: string): number | null {
  if (!birthDate || !isDate(birthDate) || birthDate > date) return null;
  const years = Number(date.slice(0, 4)) - Number(birthDate.slice(0, 4));
  return date.slice(5) < birthDate.slice(5) ? years - 1 : years;
}

function inForce<T extends { validFrom: string }>(items: readonly T[], date: string): T | undefined {
  let best: T | undefined;
  for (const item of items) if (item.validFrom <= date && (!best || item.validFrom > best.validFrom)) best = item;
  return best;
}

/** A full-time year's days as they apply on `date`. */
export function vacationDaysOn(date: string, rules: readonly VacationRule[], person: VacationPerson): VacationDays {
  const rule = inForce(rules, date) ?? rules.reduce((a, b) => (b.validFrom < a.validFrom ? b : a));
  const manages = inForce(person.management, date)?.management === true;
  const managementDays = manages && rule.managementDays !== null ? rule.managementDays : null;
  const age = ageOn(person.birthDate, date);
  let ageStep: AgeStep | null = null;
  if (age !== null) for (const s of rule.ageSteps) if (s.age <= age && (!ageStep || s.age > ageStep.age)) ageStep = s;
  const agreed = (managementDays ?? rule.baseDays) + (ageStep?.days ?? 0);
  const minimum = vacationLaw(person.country)?.minimumDays(age, ageOn(person.birthDate, `${date.slice(0, 4)}-01-01`)) ?? 0;
  return { days: Math.max(agreed, minimum), baseDays: rule.baseDays, managementDays, ageStep, legalMinimum: minimum > agreed };
}

/**
 * Working days (Monday to Friday, whatever the person's own days are) of `year` covered by unpaid leave
 * (`[dateStart, dateEnd]` inclusive; a half day counts half), each day once.
 */
export function unpaidLeaveDays(year: number, spans: readonly { dateStart: string; dateEnd: string; halfDay: boolean }[]): number {
  const first = `${year}-01-01`;
  const last = `${year}-12-31`;
  const covered = new Map<string, number>();
  for (const s of spans) {
    const from = s.dateStart > first ? s.dateStart : first;
    const to = s.dateEnd < last ? s.dateEnd : last;
    for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
      const d = new Date(t).toISOString().slice(0, 10);
      if (weekdayIndex(d) > 4) continue;
      covered.set(d, Math.max(covered.get(d) ?? 0, s.halfDay ? 0.5 : 1));
    }
  }
  let days = 0;
  for (const v of covered.values()) days += v;
  return days;
}

/**
 * Days the year's entitlement is cut for unpaid leave: one twelfth per full month, `days` being working days
 * (`unpaidLeaveDays`) and the month as the country's law counts it (Switzerland: 21.75 of them, CO art. 329b para. 1,
 * which never cuts before a full month); at most the whole entitlement. Nothing where the country's law cuts nothing.
 */
export function unpaidLeaveCut(entitlement: number, days: number, country?: unknown): number {
  const monthDays = vacationLaw(country)?.unpaidLeaveMonthWorkdays;
  if (!monthDays) return 0;
  const months = Math.min(12, Math.floor(days / monthDays));
  return Math.round(((entitlement * months) / 12) * 100) / 100;
}

/**
 * What the days of the year someone joins in are multiplied by where the country's law does not go by the days employed
 * (`entryYearShare`): 1 without such a law, in any other year, and for who leaves before the next one (`until`: the first
 * day after the employment).
 */
export function entryYearFactor(year: number, entry: string | null | undefined, until: string | null | undefined, country?: unknown): number {
  const share = vacationLaw(country)?.entryYearShare;
  if (!share || !entry || Number(entry.slice(0, 4)) !== year || (until && until <= `${year}-12-31`)) return 1;
  const day = 86_400_000;
  const end = Date.UTC(year + 1, 0, 1);
  return (share(entry) * (end - Date.UTC(year, 0, 1))) / day / ((end - Date.parse(`${entry}T00:00:00Z`)) / day);
}

/** The last day of probation: the date HR set, else `months` from the start; null without probation. */
export function probationEnd(start: string | null, months: number, until?: string | null): string | null {
  if (!start) return null;
  if (until) return until < start ? null : until;
  if (months <= 0) return null;
  const m = Number(start.slice(5, 7)) - 1 + months;
  const year = Number(start.slice(0, 4)) + Math.floor(m / 12);
  const lastOfMonth = new Date(Date.UTC(year, (m % 12) + 1, 0)).getUTCDate();
  const end = new Date(Date.UTC(year, m % 12, Math.min(Number(start.slice(8, 10)), lastOfMonth)) - 86_400_000);
  return end.toISOString().slice(0, 10);
}
