// The country packs and how an organization's country picks one (docs/dev/COUNTRIES.md). A new country is a file
// next to ch.ts and one entry in COUNTRY_PACKS. Erasable TypeScript; relative imports name the `.ts` file.

import { CH } from './ch.ts';
import { DE } from './de.ts';
import { COUNTRY_CODES } from './codes.ts';
import type { CountryPack, ExtraTimeRules, Lang, Texts } from './types.ts';

export type { BuiltInHoliday, CountryPack, ExtraTimeRules, LaborLaw, Lang, Texts } from './types.ts';
export { easterSunday, fixedDate, nthWeekday } from './calendar.ts';
export { COUNTRY_CODES } from './codes.ts';

/** Every country with a pack, by code. */
export const COUNTRY_PACKS: Readonly<Record<string, CountryPack>> = { CH, DE };

/** The country of an organization that has none set (the ones from before countries). */
export const DEFAULT_COUNTRY = 'CH';

/** An assigned ISO 3166-1 alpha-2 code, upper case, as stored (`organizations.country`). */
export function isCountryCode(value: unknown): value is string {
  return typeof value === 'string' && COUNTRY_CODES.includes(value);
}

/** An organization's country: its own, else the default. */
export function countryOf(country: unknown): string {
  return isCountryCode(country) ? country : DEFAULT_COUNTRY;
}

/** The pack of an organization's country, or null when that country has none. */
export function countryPack(country: unknown): CountryPack | null {
  return COUNTRY_PACKS[countryOf(country)] ?? null;
}

/** Whether `region` is one of the country's regions (never, for a country without a pack). */
export function isRegionOf(country: unknown, region: unknown): region is string {
  const pack = countryPack(country);
  return !!pack && typeof region === 'string' && pack.regions.includes(region);
}

/** A region's name in a language: its own where the pack has one, else its code. */
export function regionName(pack: CountryPack, region: string, lang: string): string {
  const names = pack.regionNames?.[region];
  return names ? (names[lang as Lang] ?? names.en) : region;
}

/** A pack's text in a language, English when the language has none. */
export function packText(texts: Texts, lang: string): string {
  return texts[lang as Lang] ?? texts.en;
}

/** The country's statutory extra time (Überzeit), or null when it has none. */
export function extraTimeRules(country: unknown): ExtraTimeRules | null {
  return countryPack(country)?.laborLaw?.extraTime ?? null;
}

/** Whether the country's pack checks attendance against its working-time law (the report `workingTimeAct`). */
export function hasWorkingTimeChecks(country: unknown): boolean {
  return countryPack(country)?.laborLaw?.workingTimeChecks === true;
}
