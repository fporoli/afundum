// A country pack: what is particular to one country, behind one interface, so the core stays the same for every
// country (docs/dev/COUNTRIES.md). An organization's country (`organizations.country`) picks its pack; a country
// without a pack gets none of it (no built-in holidays: the organization adds its own days).
// Erasable TypeScript; relative imports name the `.ts` file.

import type { WeekPlan } from '../extraTime.ts';

/** The app's languages. */
export type Lang = 'en' | 'de' | 'fr' | 'it';

/** A text in each of the app's languages. */
export type Texts = Record<Lang, string>;

/** A built-in public holiday of a region (an organization's own rows change or add to them). */
export interface BuiltInHoliday {
  date: string;
  /** The holiday's key within its pack (`christmas`, `genevaFast`, …): its name comes from `holidayNames`. */
  key: string;
  /** Share of the day off: 1 = full day, 0.5 = half day. */
  fraction: number;
  /**
   * The working-time law sets the day equal to a Sunday (Switzerland: ArG art. 20a) from this hour on, 0 = all of it;
   * absent = it does not. Read by the country's own checks and by the extra time (extraTime.ts, `weekMaximum`).
   */
  sundayFromHour?: number;
}

/**
 * Statutory extra time (Switzerland: Überzeit): attendance beyond a weekly maximum the law sets, counted per
 * calendar week, kept as its own share of the overtime balance, with a yearly limit. Where a pack has none, the
 * core counts none and shows none (balances, year-end closing, exports, alerts).
 */
export interface ExtraTimeRules {
  /** The weekly maximums the law knows, in minutes, each with its label; the first is the default. */
  weeklyMaximums: readonly { minutes: number; label: Texts }[];
  /** The yearly limit the law sets for a weekly maximum, in minutes (an organization may set its own). */
  yearlyLimit(weeklyMaximumMinutes: number): number;
  /** The settings' labels and help, naming the law. */
  texts: { maximum: Texts; maximumHelp: Texts; yearlyLimit: Texts; yearlyLimitHelp: Texts };
}

/** A reason a person need not record their working time, as the country's law allows it. */
export interface TimeRecordingExemption {
  /** Stored in the person's schedule (`exemptionReason`): `senior_executive`, `waiver`, … */
  key: string;
  label: Texts;
  /** When it applies, naming the law. */
  help: Texts;
}

/**
 * How working time must be recorded and kept. Where a country has no pack, nobody is exempt, entries are never late
 * and no retention is stated.
 */
export interface RecordKeeping {
  /** Time records are kept at least this many years (shown with the settings; the core deletes none). */
  retentionYears: number;
  /**
   * A session added, changed or deleted more than this many days after its day is late: it needs a reason, kept with
   * it and in its history, and it is marked; never refused. Absent = never late.
   */
  lateAfterDays?: number;
  /** The reasons that free a person from recording (none = everyone records). */
  exemptions: readonly TimeRecordingExemption[];
  /** Where the rules come from, for the settings' note. */
  source: Texts;
}

/**
 * Statutory vacation and what goes with it. Where a country has no pack (or the pack no `vacation`), there is no
 * minimum, no probation unless the organization sets one, and unpaid leave cuts nothing.
 */
export interface VacationLaw {
  /**
   * The minimum days of a full-time year (five working days a week) for a person of `age` on the day, `ageAtYearStart`
   * on 1 January of its year (some laws count that one); null = the birth date is unknown: the adults' minimum.
   */
  minimumDays(age: number | null, ageAtYearStart: number | null): number;
  /** From this age the adults' minimum applies: an organization's age steps start there. */
  adultFrom: number;
  /** Probation in months: what a new organization starts with and the most the law allows. */
  probation: { defaultMonths: number; maxMonths: number };
  /**
   * Unpaid leave cuts the year's entitlement by a twelfth per full month of this many working days, Monday to Friday
   * (Switzerland: 21.75, CO art. 329b); absent = no cut.
   */
  unpaidLeaveMonthWorkdays?: number;
  /** The minimum in a few words with its law, for the settings' note ("20 days, 25 until the 20th birthday (…)"). */
  summary: Texts;
}

/** A check of recorded attendance against the country's working-time law, on a local day. */
export interface WorkingTimeFinding {
  /** Which rule (`dailyRest`, `breaks`, …): the web names it by `reports.check.<check>` and `workTime.act.<check>`. */
  check: string;
  /** The local day concerned ('YYYY-MM-DD'): the working day, the week's Monday, the day a limit was passed. */
  date: string;
  /** The minutes concerned: short by (rest, breaks), beyond the limit (span, week, year), worked (night, Sunday). */
  minutes: number;
}

export interface WorkingTimeCheckOptions {
  timeZone: string;
  /** Days reported: [from, toExclusive). Sessions from before `from` are used as context. */
  from: string;
  toExclusive: string;
  /** The organization's statutory weekly maximum and yearly limit for extra time (`extraTime`); null, and the limit then not read, where the country has none. */
  maxWeeklyMinutes: number | null;
  yearLimitMinutes: number;
  /**
   * The person's holidays and planned minutes per day, over the whole weeks of the sessions: where the law sets holidays
   * equal to Sundays (`sundayFromHour`), work on them is told and they lower their week's maximum. Absent = none known.
   */
  week?: WeekPlan;
}

/** The country's checks: closed sessions (`start`/`end` instants) in, findings out, sorted by date. */
export interface WorkingTimeChecks {
  /** The law they follow, as the day editor's hints name it. */
  law: Texts;
  /** Every check it can find, in the order findings of one day are listed. */
  checks: readonly string[];
  /** Checks the day editor leaves to the whole day's sessions (night and Sunday work: a shift brings its hours along). */
  perShift: readonly string[];
  check(sessions: readonly { start: Date | string; end: Date | string }[], options: WorkingTimeCheckOptions): WorkingTimeFinding[];
}

/** An approved sickness or accident absence, as the incapacity rules count it. */
export interface IncapacityRow {
  kind: 'sickness' | 'accident';
  from: string;
  to: string;
  halfDay: boolean;
}

/** A daily sickness allowance insurance that replaces the statutory scale (Switzerland: KTG, CO art. 324a para. 4). */
export interface SicknessInsurance {
  /** Days of each sickness case the employer pays before the insurer (waiting period). */
  waitingDays: number;
  /** Share of the salary the insurer pays, in percent. */
  percent: number;
  /** Days the insurer pays at most within `IncapacityLaw.insurance.windowDays`. */
  maxDays: number;
}

/** An organization's choice among the country's rules (`organizations.settings.incapacity`). */
export interface IncapacitySettings {
  /** One of `IncapacityLaw.scales`. */
  scale: string;
  /** null = no insurance: the scale applies. */
  insurance: SicknessInsurance | null;
}

/** One case of incapacity: rows that follow each other closely, with the protection against dismissal it opens. */
export interface IncapacityCase {
  kind: 'sickness' | 'accident' | 'mixed';
  from: string;
  to: string;
  /** Protection period, null when the case started during probation. */
  protection: { from: string; until: string; days: number } | null;
}

export interface InsuranceStatus {
  /** The latest sickness case up to the day, with the day the insurer takes over (null: still waiting or ended within the waiting period). */
  latestCase: { from: string; to: string; insurerFrom: string | null } | null;
  /** Days the insurer paid within the window up to the day. */
  insuredDays: number;
  remainingDays: number;
  /** The day the insurer's days ran out, if they did. */
  exhaustedOn: string | null;
}

/** A person's salary continuation and protection against dismissal on a day. */
export interface IncapacityStatus {
  serviceYear: number;
  serviceYearFrom: string;
  serviceYearTo: string;
  /** The last day of probation (none: the start's eve). */
  probationUntil: string;
  /** With an insurance: its days instead of the scale (entitledDays is then 0). */
  insurance: InsuranceStatus | null;
  /** Salary continuation applies from this day. */
  continuationFrom: string;
  entitledDays: number;
  /** Sickness days in the current service year up to the day. */
  sicknessDays: number;
  remainingDays: number;
  /** The day the entitlement ran out, if it did. */
  exhaustedOn: string | null;
  /** Accident days in the service year. */
  accidentDays: number;
  /** Where the law pays accidents (at work) from days of their own: those of the service year; absent = none. */
  accidentEntitledDays?: number;
  /** Where the law adds days at half pay after the full ones (`entitledDays`): how many, how many are left, and the day they ran out. */
  halfPay?: { entitledDays: number; remainingDays: number; exhaustedOn: string | null };
  /** Cases of the last 12 months, newest first. */
  cases: IncapacityCase[];
  /** The protection period in force on the day. */
  protectedUntil: string | null;
}

/**
 * Salary continuation in sickness and protection against dismissal during incapacity (Switzerland: CO art. 324a and
 * 336c, `country/ch-incapacity.ts`; `at-incapacity.ts`, `li-incapacity.ts`). Worked out from the start date, the last day of probation and the approved
 * sickness and accident absences; nothing is stored.
 */
export interface IncapacityLaw {
  /** The scales an organization chooses from, the first the default (Switzerland: the Bern, Zurich and Basel scales). */
  scales: readonly { key: string; label: Texts }[];
  /** An insurance that replaces the scale: its defaults, its limits and the window its days are counted in; `compulsory`: the law asks for it, so there is no going without. */
  insurance: { defaults: SicknessInsurance; minPercent: number; maxWaitingDays: number; windowDays: number; compulsory?: true; label: Texts; hint: Texts } | null;
  /** false: the country knows no protection against dismissal in sickness (its status then never has one). */
  protection?: false;
  status(start: string, rows: readonly IncapacityRow[], settings: IncapacitySettings, date: string, probationUntil: string | null): IncapacityStatus;
  /** The rules in a few words with their law, for the settings' note. */
  summary: Texts;
}

/** A country's working-time law, as far as the core applies it. */
export interface LaborLaw {
  recordKeeping?: RecordKeeping;
  extraTime?: ExtraTimeRules;
  vacation?: VacationLaw;
  /**
   * The country's checks of recorded attendance against its working-time law (rest, breaks, day span, night and
   * Sunday work), offered as the report `workingTimeAct` and as the day editor's hints (`country/ch-working-time-act.ts`,
   * `at-working-time.ts`, `li-working-time.ts`).
   */
  workingTimeChecks?: WorkingTimeChecks;
  /** Salary continuation in sickness and protection against dismissal during incapacity. */
  incapacity?: IncapacityLaw;
}

/** A personal-data value the country defines: checked and written as the country writes it. */
export interface PersonalNumber {
  /** The validator's caption in the field designer (AHV number, Sozialversicherungsnummer, …). */
  label: Texts;
  /** What a person reads when a value is not one ("Not a valid AHV number (756.xxxx.xxxx.xx)"). */
  error: Texts;
  /** The value written the country's way, or null when it is not one. */
  normalize(value: string): string | null;
}

/** What the country's personal data looks like. */
export interface PersonalData {
  /** Its postcodes: the validator `postcode:<code>`. */
  postcode?: PersonalNumber;
  /** Its social security number: the validator `ssn:<code>`. */
  socialSecurityNumber?: PersonalNumber;
  /**
   * Its residence permits for foreign employees, by key (Switzerland's B, C, G, L, …): the options of the field
   * `residencePermitCode` where the organization keeps no list of its own (static data `users`/`residence_permits`).
   */
  residencePermits?: Readonly<Record<string, Texts>>;
}

/**
 * A rate of value added tax by its kind: the normal rate, the reduced one (food, books, …), the one for accommodation;
 * where a country has them, a second reduced rate (Austria's 13 %) and one below 5 % (`superReduced`, Austria's 4.9 %).
 */
export type VatKind = 'standard' | 'reduced' | 'accommodation' | 'reduced2' | 'superReduced';

/** The VAT rates in percent from a day (YYYY-MM-DD) on; a kind left out = the country has no such rate then. */
export interface VatRates { from: string; standard: number; reduced: number; accommodation: number; reduced2?: number; superReduced?: number }

export interface CountryPack {
  /** ISO 3166-1 alpha-2, upper case (`CH`). */
  code: string;
  /** The country's name. */
  name: Texts;
  /** What the country calls its regions for holidays (Canton, Bundesland, …). */
  regionLabel: Texts;
  /**
   * The regions whose public holidays differ, by code: the part after the country in ISO 3166-2 (`ZH` for CH-ZH).
   * Stored as a location's `canton` and the organization's `settings.holidayRegion`.
   */
  regions: readonly string[];
  /** A region's own name where its code is not enough; absent = the code is shown. */
  regionNames?: Readonly<Record<string, Texts>>;
  /** The region's built-in public holidays in a year, by date. */
  holidays(year: number, region: string): BuiltInHoliday[];
  /** Every key `holidays` can return, each with its name in every language. */
  holidayNames: Readonly<Record<string, Texts>>;
  /** The country's working-time law; absent = none of it applies. */
  laborLaw?: LaborLaw;
  /** Its personal data's formats and lists; absent = none (the generic validators still apply). */
  personalData?: PersonalData;
  /**
   * The payroll formats of the country's payroll software, beside the generic CSV and Excel files (Switzerland:
   * `abacus`, `bexio`): the API's formatters by key (`apps/api/src/import-export.service.ts`).
   */
  payrollExports?: readonly string[];
  /** Its VAT rates, newest first (`@apensum/shared/vat`); absent = the core knows none, a line keeps its rate without a kind. */
  vatRates?: readonly VatRates[];
  /**
   * What an organization in the country starts with: its currency (also where none is set) and its time zone, the one
   * its business date follows (`organizations.time_zone`).
   */
  defaults: { currency: string; timeZone: string };
}
