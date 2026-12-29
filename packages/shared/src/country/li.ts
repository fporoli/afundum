// Liechtenstein's country pack: close to Switzerland's (the franc, the same VAT rates, the same payroll software), but
// its own law: the holidays of its Arbeitsgesetz (no Good Friday), its own AHV number. What is the same is taken from
// ch.ts; what is not known to be the same is left out. Erasable TypeScript; relative imports name the `.ts` file.

import { addDays } from '../dates.ts';
import { easterSunday, fixedDate } from './calendar.ts';
import { CH, HOLIDAY_NAMES } from './ch.ts';
import { LI_INCAPACITY } from './li-incapacity.ts';
import { liWorkingTimeChecks } from './li-working-time.ts';
import type { BuiltInHoliday, CountryPack, LaborLaw, Texts } from './types.ts';

/** The holidays are the same everywhere, so the country is its only region. */
export const LI_REGIONS = ['LI'] as const;

/**
 * The thirteen holidays Art. 18 Abs. 2 ArG (LR 822.10) sets equal to Sundays. Days usual but not among them
 * (Berchtoldstag, Mariä Lichtmess, Josefstag, Good Friday) follow from a collective agreement or the employer: the
 * organizations that give them add them as their own days. A starting point, not legal advice.
 */
const RULES: readonly { key: string; date: (year: number) => string }[] = [
  { key: 'newYear', date: (y) => fixedDate(y, 1, 1) },
  { key: 'epiphany', date: (y) => fixedDate(y, 1, 6) },
  { key: 'easterMonday', date: (y) => addDays(easterSunday(y), 1) },
  { key: 'labourDay', date: (y) => fixedDate(y, 5, 1) },
  { key: 'ascension', date: (y) => addDays(easterSunday(y), 39) },
  { key: 'whitMonday', date: (y) => addDays(easterSunday(y), 50) },
  { key: 'corpusChristi', date: (y) => addDays(easterSunday(y), 60) },
  { key: 'nationalDay', date: (y) => fixedDate(y, 8, 15) },
  { key: 'nativityOfMary', date: (y) => fixedDate(y, 9, 8) },
  { key: 'allSaints', date: (y) => fixedDate(y, 11, 1) },
  { key: 'immaculateConception', date: (y) => fixedDate(y, 12, 8) },
  { key: 'christmas', date: (y) => fixedDate(y, 12, 25) },
  { key: 'stStephen', date: (y) => fixedDate(y, 12, 26) },
];

const OWN_NAMES: Record<string, Texts> = {
  nationalDay: { en: 'National Day (Assumption Day)', de: 'Staatsfeiertag (Mariä Himmelfahrt)', fr: 'Fête nationale (Assomption)', it: 'Festa nazionale (Assunzione)' },
  nativityOfMary: { en: 'Nativity of Mary', de: 'Mariä Geburt', fr: 'Nativité de Marie', it: 'Natività di Maria' },
};
/** Holiday names in the app's languages: Switzerland's where the day is the same. */
export const LI_HOLIDAY_NAMES: Record<string, Texts> = Object.fromEntries(RULES.map((r) => [r.key, OWN_NAMES[r.key] ?? HOLIDAY_NAMES[r.key]]));

/** The holidays in a year, by date. */
export function liechtensteinHolidays(year: number): BuiltInHoliday[] {
  return RULES.map((r) => ({ date: r.date(year), key: r.key, fraction: 1, sundayFromHour: 0 })).sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Records kept five years (ArGV I Art. 59 Abs. 3), no deadline for an entry, no exemption offered. The checks of working
 * and rest time: li-working-time.ts; sick pay and protection against dismissal: li-incapacity.ts. Left out because the
 * law differs from Switzerland's: the extra time as a share of the balances (45 or 48 hours a week, not 50, and at most 48
 * on average over four months instead of a yearly limit, ArG Art. 9 and 12, which `ExtraTimeRules` cannot say).
 */
export const LI_LABOR_LAW: LaborLaw = {
  workingTimeChecks: liWorkingTimeChecks((day) => liechtensteinHolidays(Number(day.slice(0, 4))).some((h) => h.date === day)),
  incapacity: LI_INCAPACITY,
  recordKeeping: {
    retentionYears: 5,
    exemptions: [],
    source: { en: 'ArGV I art. 59 (Liechtenstein)', de: 'ArGV I Art. 59 (Liechtenstein)', fr: 'ArGV I art. 59 (Liechtenstein)', it: 'ArGV I art. 59 (Liechtenstein)' },
  },
  // § 1173a Art. 30 ABGB: four weeks a year, five until the 20th birthday. Probation one month, up to three in writing. What
  // unpaid leave cuts is left to HR.
  vacation: {
    minimumDays: (age) => (age !== null && age < 20 ? 25 : 20),
    adultFrom: 20,
    probation: { defaultMonths: 1, maxMonths: 3 },
    summary: {
      en: '20 days, 25 until the 20th birthday (§ 1173a art. 30 ABGB)',
      de: '20 Tage, 25 bis zum 20. Geburtstag (§ 1173a Art. 30 ABGB)',
      fr: '20 jours, 25 jusqu’au 20e anniversaire (§ 1173a art. 30 ABGB)',
      it: '20 giorni, 25 fino al 20° compleanno (§ 1173a art. 30 ABGB)',
    },
  },
};

const PERMITS = CH.personalData!.residencePermits!;

export const LI: CountryPack = {
  code: 'LI',
  name: { en: 'Liechtenstein', de: 'Liechtenstein', fr: 'Liechtenstein', it: 'Liechtenstein' },
  regionLabel: { en: 'Country', de: 'Land', fr: 'Pays', it: 'Paese' },
  regions: LI_REGIONS,
  regionNames: { LI: { en: 'Liechtenstein', de: 'Liechtenstein', fr: 'Liechtenstein', it: 'Liechtenstein' } },
  holidays: (year, region) => (region === 'LI' ? liechtensteinHolidays(year) : []),
  holidayNames: LI_HOLIDAY_NAMES,
  laborLaw: LI_LABOR_LAW,
  personalData: {
    postcode: {
      label: { en: 'Liechtenstein postcode', de: 'Liechtensteiner Postleitzahl', fr: 'NPA du Liechtenstein', it: 'NPA del Liechtenstein' },
      error: { en: 'Liechtenstein postcodes run from 9485 to 9498', de: 'Liechtensteiner Postleitzahlen liegen zwischen 9485 und 9498', fr: 'Les NPA du Liechtenstein vont de 9485 à 9498', it: 'I NPA del Liechtenstein vanno da 9485 a 9498' },
      normalize: (value) => (/^94(8[5-9]|9[0-8])$/.test(value.trim()) ? value.trim() : null),
    },
    // Its own number (AHV-IV-FAK-Anstalten): 4 to 12 digits without a check digit. A Swiss 756 number is `ssn:CH`.
    socialSecurityNumber: {
      label: { en: 'Liechtenstein AHV number', de: 'Liechtensteiner AHV-Nummer', fr: 'Numéro AVS du Liechtenstein', it: 'Numero AVS del Liechtenstein' },
      error: { en: 'Liechtenstein AHV numbers have 4 to 12 digits', de: 'Liechtensteiner AHV-Nummern haben 4 bis 12 Ziffern', fr: 'Les numéros AVS du Liechtenstein ont de 4 à 12 chiffres', it: 'I numeri AVS del Liechtenstein hanno da 4 a 12 cifre' },
      normalize: (value) => { const v = value.replace(/[\s.]/g, ''); return /^\d{4,12}$/.test(v) ? v : null; },
    },
    residencePermits: { L: PERMITS.L, B: PERMITS.B, C: PERMITS.C },
  },
  payrollExports: CH.payrollExports,
  // One VAT area with Switzerland since 1995: the same rates from the same days.
  vatRates: CH.vatRates,
  defaults: { currency: 'CHF', timeZone: 'Europe/Vaduz' },
};
