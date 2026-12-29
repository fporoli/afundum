// The country packs and how an organization's country picks one (docs/dev/COUNTRIES.md). A new country is a file
// next to ch.ts and one entry in COUNTRY_PACKS. Erasable TypeScript; relative imports name the `.ts` file.

import { AT } from './at.ts';
import { CH } from './ch.ts';
import { DE } from './de.ts';
import { LI } from './li.ts';
import { COUNTRY_CODES } from './codes.ts';
import type { CountryPack, ExtraTimeRules, IncapacityLaw, Lang, PersonalNumber, RecordKeeping, Rulebook, Texts, VacationLaw, WorkingTimeChecks } from './types.ts';
import { addDays } from '../dates.ts';

export type {
  BuiltInHoliday, CountryPack, ExtraTimeRules, IncapacityCase, IncapacityLaw, IncapacityRow, IncapacitySettings, IncapacityStatus, InsuranceStatus,
  LaborLaw, Lang, PersonalData, PersonalNumber, RecordKeeping, Rulebook, RulebookAges, RulebookBound, RulebookCircumstance, RulebookCondition, RulebookException, RulebookLimits, RulebookRule, RulebookSpan, RulebookTest, SicknessInsurance, Texts, TimeRecordingExemption,
  VacationLaw, VatKind, VatRates, WorkingTimeCheckOptions, WorkingTimeChecks, WorkingTimeFinding,
} from './types.ts';
export { easterSunday, fixedDate, nthWeekday } from './calendar.ts';
export { COUNTRY_CODES, countryCodeOf } from './codes.ts';
export { LONGEST_AVERAGE_WEEKS } from './working-time.ts';

/** Every country with a pack, by code. */
export const COUNTRY_PACKS: Readonly<Record<string, CountryPack>> = { CH, DE, AT, LI };

/** The country of an organization that has none set (the ones from before countries). */
export const DEFAULT_COUNTRY = 'CH';

/** The currency of an organization in a country without a pack that has set none. */
export const FALLBACK_CURRENCY = 'EUR';

/** The time zone of an organization in a country without a pack that has set none. */
export const FALLBACK_TIME_ZONE = 'UTC';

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

/**
 * The locale numbers and dates are written with: the language as the organization's country writes it (`de` in CH ->
 * `de-CH`: 2'848.77, 17.11.2026; in DE -> `de-DE`: 2.848,77). A full tag (`de-AT`) stays as it is; no country = the
 * default country's.
 */
export function regionalLocale(lang: string, country?: unknown): string {
  return /^[a-z]{2}$/.test(lang) ? `${lang}-${countryOf(country)}` : lang;
}

/** The currency an organization in the country starts with, and has where it set none: its pack's, else EUR. */
export function countryCurrency(country: unknown): string {
  return countryPack(country)?.defaults.currency ?? FALLBACK_CURRENCY;
}

/** The time zone an organization in the country starts with: its pack's, else UTC. */
export function countryTimeZone(country: unknown): string {
  return countryPack(country)?.defaults.timeZone ?? FALLBACK_TIME_ZONE;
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

/**
 * The validators the packs define, by name: `postcode:<country>` and `ssn:<country>` (social security number), each
 * with its caption, error text and check. `ahv`, the name stored before, stands for `ssn:CH`.
 */
export function countryValidators(): Readonly<Record<string, PersonalNumber>> {
  const out: Record<string, PersonalNumber> = {};
  for (const pack of Object.values(COUNTRY_PACKS)) {
    const data = pack.personalData;
    if (data?.postcode) out[`postcode:${pack.code}`] = data.postcode;
    if (data?.socialSecurityNumber) out[`ssn:${pack.code}`] = data.socialSecurityNumber;
  }
  return out;
}

/** Validator names stored before the packs had them, and what they are now. */
export const LEGACY_VALIDATORS: Readonly<Record<string, string>> = { ahv: 'ssn:CH' };

/** A pack's validator by name (an old name too), or null. */
export function countryValidator(name: string): PersonalNumber | null {
  return countryValidators()[LEGACY_VALIDATORS[name] ?? name] ?? null;
}

/** The country's residence permits by key with their names, or null where its pack lists none. */
export function residencePermits(country: unknown): Readonly<Record<string, Texts>> | null {
  return countryPack(country)?.personalData?.residencePermits ?? null;
}

/** The payroll formats of the country's payroll software (Switzerland: `abacus`, `bexio`), none without a pack. */
export function payrollExports(country: unknown): readonly string[] {
  return countryPack(country)?.payrollExports ?? [];
}

/** The country's statutory vacation (minimum, probation, unpaid leave), or null when it sets none. */
export function vacationLaw(country: unknown): VacationLaw | null {
  return countryPack(country)?.laborLaw?.vacation ?? null;
}

/** The country's checks of attendance against its working-time law, or null when it has none. */
/** The country's salary continuation in sickness and protection against dismissal, or null without (docs/dev/COUNTRIES.md "Incapacity"). */
export function incapacityLaw(country: unknown): IncapacityLaw | null {
  return countryPack(country)?.laborLaw?.incapacity ?? null;
}

export function workingTimeChecks(country: unknown): WorkingTimeChecks | null {
  return countryPack(country)?.laborLaw?.workingTimeChecks ?? null;
}

/** The country's rulebooks (rare rules as data, `../rulebook.ts`), none without a pack. */
export function rulebooks(country: unknown): readonly Rulebook[] {
  return countryPack(country)?.laborLaw?.rulebooks ?? [];
}

/** Whether the country's pack checks attendance against its working-time law (the report `workingTimeAct`). */
export function hasWorkingTimeChecks(country: unknown): boolean {
  return workingTimeChecks(country) !== null;
}

/** How the country wants working time recorded and kept, or null when it has no pack (or no rules for it). */
export function recordKeeping(country: unknown): RecordKeeping | null {
  return countryPack(country)?.laborLaw?.recordKeeping ?? null;
}

/**
 * Whether changing a session of `day` on `today` is late in the country (more than `lateAfterDays` after the day):
 * it then needs a reason. Never late where the country sets no deadline.
 */
export function isLateEntry(country: unknown, day: string, today: string): boolean {
  const after = recordKeeping(country)?.lateAfterDays;
  return after !== undefined && addDays(day, after) < today;
}

/** The reasons the country allows for not recording time (none without a pack). */
export function exemptionReasons(country: unknown): readonly string[] {
  return recordKeeping(country)?.exemptions.map((e) => e.key) ?? [];
}
