// A country pack: what is particular to one country, behind one interface, so the core stays the same for every
// country (docs/dev/COUNTRIES.md). An organization's country (`organizations.country`) picks its pack; a country
// without a pack gets none of it (no built-in holidays: the organization adds its own days).
// Erasable TypeScript; relative imports name the `.ts` file.

/** The app's languages. */
export type Lang = 'en' | 'de' | 'fr' | 'it';

/** A text in each of the app's languages. */
export type Texts = Record<Lang, string>;

/** A built-in public holiday of a region (full days only; an organization's own rows change or add to them). */
export interface BuiltInHoliday {
  date: string;
  /** The holiday's key within its pack (`christmas`, `genevaFast`, …): its name comes from `holidayNames`. */
  key: string;
  /** Share of the day off: 1 = full day, 0.5 = half day. */
  fraction: number;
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

/** A country's working-time law, as far as the core applies it. */
export interface LaborLaw {
  recordKeeping?: RecordKeeping;
  extraTime?: ExtraTimeRules;
  /**
   * The country's checks of recorded attendance against its working-time law (rest, breaks, day span, night and
   * Sunday work), offered as the report `workingTimeAct` (Switzerland's: apps/api/src/working-time-act.ts).
   */
  workingTimeChecks?: boolean;
}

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
  /** What a new organization in the country starts with. */
  defaults: { currency: string; timeZone: string };
}
