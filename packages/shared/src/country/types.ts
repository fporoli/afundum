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
  /** What a new organization in the country starts with. */
  defaults: { currency: string; timeZone: string };
}
