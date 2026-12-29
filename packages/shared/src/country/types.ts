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
  /**
   * The share of the year's days (0 to 1) someone has in the calendar year they join in and stay to the end of, by their
   * first day; absent = by the days employed, as in the year they leave.
   */
  entryYearShare?(start: string): number;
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
  /**
   * Where the law counts the days per case, not per service year (Germany; `entitledDays`, `remainingDays` and
   * `exhaustedOn` are then the case's): the case the day belongs to (`from` null: none, a new illness would get all the
   * days) and its days, and those if the earlier cases had been the same illness (null: that changes nothing).
   */
  perCase?: { from: string | null; usedDays: number; sameIllness: { from: string; usedDays: number; remainingDays: number; exhaustedOn: string | null } | null };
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

/** The ages (completed years) something is for: from `from`, below `under`; absent = no limit. */
export interface RulebookAges { from?: number; under?: number }

/**
 * When a day goes against a rule by its numbers: every condition given holds. Durations in minutes, times of day in
 * minutes since the day's midnight (1500 = 01:00 on the next day).
 */
export interface RulebookTest {
  workedOver?: number;
  /** From the first start to the last end, breaks included. */
  spanOver?: number;
  /** The longest break is shorter. */
  breakUnder?: number;
  /** Rest since the last working day, where one is known. */
  restUnder?: number;
  startBefore?: number;
  endAfter?: number;
  /** Work in the rulebook's night. */
  night?: true;
  /** Work on a Sunday or a holiday equal to one, or running into it. */
  sunday?: true;
  /** The day's week. */
  weekWorkedOver?: number;
  /** The day's week has statutory extra time. */
  weekOvertime?: true;
  /** Longer than the working day agreed (the schedule's; on a day off its week's longest) by more than this. */
  agreedOver?: number;
  /** At most this; to leave the days beyond to another rule. */
  workedUpTo?: number;
  /** The other conditions hold on more than so many days one after the other, the day the last of them. */
  inRowOver?: number;
  /** The first break of so many minutes at least comes only after more than `after` minutes of work. */
  breakLate?: { minutes: number; after: number };
  /** The day is one of these weekdays (0 = Monday). */
  weekdays?: readonly number[];
  /** There was work on each of these weekdays of the week before, on each past `endAfter` where that is given. */
  weekBefore?: { days: readonly number[]; endAfter?: number };
  /** The day's week has no rest at a stretch as long as this (`longestWeeklyRest`). */
  weekRestUnder?: number;
  /** The day's week has fewer calendar days without work one after the other; a run into the next week counts in full. */
  weekFreeDaysUnder?: number;
  /** Not in this part of the year, both days ('MM-DD') included. */
  outside?: { from: string; until: string };
  /** The breaks of at least `part` minutes together are shorter than `minutes`. */
  breaksUnder?: { minutes: number; part: number };
  /** More than `minutes` of work one after the other without a break of at least `part` minutes. */
  stretchOver?: { minutes: number; part: number };
  /** Work begins on more days of the week than this. */
  weekDaysOver?: number;
  /** The day's week and the one before it together. */
  twoWeeksWorkedOver?: number;
  /** The day is one of these dates of the year ('MM-DD', or `easter` for Easter Sunday). */
  dates?: readonly string[];
}

/**
 * Something the rules depend on that recorded times do not show: the training, school days, a permit. The AI reads it
 * out of what the person asking writes (`../rulebook.ts`); nothing else is left to it.
 */
export interface RulebookCircumstance {
  key: string;
  label: Texts;
  /** `choice`: one of `options`; `days`: all days, weekdays or dates, or none; `date`: one day. */
  kind: 'choice' | 'days' | 'date';
  /** For the AI: what to look for (the rulebook's own language). */
  ask: string;
  /** A choice's values: `ask` for the AI, `label` for people. */
  options?: readonly { key: string; ask: string; label: Texts }[];
  /** Where nothing is said it counts as none (a permit, an event); absent = it stays unknown and what depends on it unclear. */
  otherwiseNone?: true;
  /** Means something only once this other one is told: without it, it is not taken from a text. */
  after?: string;
}

/** What has to be the case, every one: a choice's value among these (or none of `not`); a day among the days, or the day after it. */
export type RulebookCondition = Readonly<Record<string, readonly string[] | { not: readonly string[] } | 'day' | 'nextDay'>>;

/** A day counted from one a person told (a circumstance of kind `date`). */
export interface RulebookBound {
  date: string;
  days: number;
  /** Where `date` is not told: this one stands in for it. */
  orDate?: string;
  /** Where `date` is not told: it has not come yet, unless this one has; then it is unclear. Without `expected` it is always unclear. */
  expected?: string;
}

/** A stretch of days: from `from`, before `until` (a date not told has not come yet), while `only` holds. */
export interface RulebookSpan {
  from: RulebookBound;
  /** Several: the first reached ends it. One that needs a date nobody told (no `expected`) leaves the days unclear. */
  until?: RulebookBound | readonly RulebookBound[];
  only?: RulebookCondition;
}

/** How far an exception goes; every limit given has to be kept. Times as in `RulebookTest`; counts include the day itself. */
export interface RulebookLimits {
  ages?: RulebookAges;
  earliestStart?: number;
  /** On the day before a Sunday or a holiday equal to one, and on it, in place of `earliestStart`. */
  earliestStartAtSunday?: number;
  latestEnd?: number;
  /** Beyond `latestEnd` up to `until`, on so many days a year. */
  later?: { until: number; perYear: number };
  /** From the day's first start to its last end, breaks included. */
  daySpan?: number;
  /** Breaks of a quarter of an hour or more together, at least. */
  dayBreaks?: number;
  /** Work on the day, and in its week. */
  dayWorked?: number;
  weekWorked?: number;
  /** Rest after the day, at least; counted only where the next working day is known. */
  restAfter?: number;
  nightsPerWeek?: number;
  nightsPerMonth?: number;
  /** No night right after another. */
  noNightsInRow?: true;
  /** In the 61 days up to the day. */
  nightsPerTwoMonths?: number;
  nightsPerYear?: number;
  /** Sundays and holidays equal to them. */
  sundaysPerMonth?: number;
  sundaysPerYear?: number;
  /** Sundays alone, holidays not counted. */
  sundaysOnlyPerYear?: number;
  /** Sundays alone, in the month. */
  sundaysOnlyPerMonth?: number;
  /** So many of the month's Sundays stay without work, at least. */
  freeSundaysPerMonth?: number;
  /** Not the Sunday after a Sunday with work. */
  everySecondSunday?: true;
  /** Holidays not falling on a Sunday. */
  holidaysPerYear?: number;
}

/** What a rule and an exception have in common: how people find and read it. */
export interface RulebookText {
  /** Short and stable. */
  id: string;
  /** The article as people cite it. */
  article: string;
  /** The official text or the authority's commentary on it. */
  url: string;
  /** The law's own words (its official language), shortened to what recorded times can show. */
  text: string;
}

export interface RulebookRule extends RulebookText {
  ages?: RulebookAges;
  /** The days whose numbers speak against it: those any of these hold for. */
  when: readonly RulebookTest[];
  /** The rule is only for people and days this is the case for. */
  only?: RulebookCondition;
  /** Only on the days of any of these. */
  during?: readonly RulebookSpan[];
}

export interface RulebookException extends RulebookText {
  if: RulebookCondition;
  /** The rules it lifts, by id, with its limits: those of the first entry for the person's age; no entry = not for them. */
  lifts: Readonly<Record<string, readonly RulebookLimits[]>>;
  /** It has conditions beyond these limits (its text): a person checks them. */
  more?: true;
}

/**
 * Rare rules of the law kept as data (`../rulebook.ts`), checked against a person's recorded times as hints a person
 * decides on. For rules that nothing is computed from: extra time, pay, balances and vacation stay code.
 */
export interface Rulebook {
  key: string;
  title: Texts;
  /** The law in a few words. */
  source: Texts;
  /** The day the texts were last compared with the law. */
  asOf: string;
  /** What to write about the person, as examples. */
  contextHint: Texts;
  /** Said beside the field, where something about writing it down matters. */
  note?: Texts;
  /** More for the AI on how to read a text, where the circumstances need it (the rulebook's own language). */
  reading?: string;
  /**
   * Whom it is for: people below this age (completed years), or, where nothing recorded shows it (a pregnancy), those
   * somebody saved one of these dates of, until so many days after the first one told.
   */
  underAge?: number;
  told?: { dates: readonly string[]; days: number };
  /** The hours that count as night in its rules. */
  night: { fromHour: number; toHour: number };
  /** The public holidays its rules treat like Sundays, where the law does so only here; absent = those the pack marks (`sundayFromHour`). */
  isHoliday?: (day: string) => boolean;
  circumstances: readonly RulebookCircumstance[];
  rules: readonly RulebookRule[];
  exceptions: readonly RulebookException[];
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
  /** Rare rules kept as data, checked against recorded times as hints (docs/dev/AI.md "Rulebooks"). */
  rulebooks?: readonly Rulebook[];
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
