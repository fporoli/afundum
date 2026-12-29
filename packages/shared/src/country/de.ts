// Germany's country pack: the public holidays of the 16 Länder (their Feiertagsgesetze) and how working time is
// recorded. No statutory extra time in the Swiss sense: the Arbeitszeitgesetz limits the day (8 h, up to 10 h when it
// averages out, checked in de-working-time.ts). Erasable TypeScript; relative imports name the `.ts` file.

import { addDays, weekdayIndex } from '../dates.ts';
import { easterSunday, fixedDate } from './calendar.ts';
import { DE_INCAPACITY } from './de-incapacity.ts';
import { DE_RULEBOOKS } from './de-rulebooks.ts';
import { DE_WORKING_TIME_CHECKS } from './de-working-time.ts';
import type { BuiltInHoliday, CountryPack, LaborLaw, Texts } from './types.ts';

/** The Länder by their ISO 3166-2 code after DE. */
export const LAENDER = ['BW', 'BY', 'BE', 'BB', 'HB', 'HH', 'HE', 'MV', 'NI', 'NW', 'RP', 'SL', 'SN', 'ST', 'SH', 'TH'] as const;
export type Land = (typeof LAENDER)[number];

export function isLand(value: unknown): value is Land {
  return typeof value === 'string' && (LAENDER as readonly string[]).includes(value);
}

const LAND_NAMES: Record<Land, Texts> = {
  BW: { en: 'Baden-Württemberg', de: 'Baden-Württemberg', fr: 'Bade-Wurtemberg', it: 'Baden-Württemberg' },
  BY: { en: 'Bavaria', de: 'Bayern', fr: 'Bavière', it: 'Baviera' },
  BE: { en: 'Berlin', de: 'Berlin', fr: 'Berlin', it: 'Berlino' },
  BB: { en: 'Brandenburg', de: 'Brandenburg', fr: 'Brandebourg', it: 'Brandeburgo' },
  HB: { en: 'Bremen', de: 'Bremen', fr: 'Brême', it: 'Brema' },
  HH: { en: 'Hamburg', de: 'Hamburg', fr: 'Hambourg', it: 'Amburgo' },
  HE: { en: 'Hesse', de: 'Hessen', fr: 'Hesse', it: 'Assia' },
  MV: { en: 'Mecklenburg-Western Pomerania', de: 'Mecklenburg-Vorpommern', fr: 'Mecklembourg-Poméranie-Occidentale', it: 'Meclemburgo-Pomerania Anteriore' },
  NI: { en: 'Lower Saxony', de: 'Niedersachsen', fr: 'Basse-Saxe', it: 'Bassa Sassonia' },
  NW: { en: 'North Rhine-Westphalia', de: 'Nordrhein-Westfalen', fr: 'Rhénanie-du-Nord-Westphalie', it: 'Renania Settentrionale-Vestfalia' },
  RP: { en: 'Rhineland-Palatinate', de: 'Rheinland-Pfalz', fr: 'Rhénanie-Palatinat', it: 'Renania-Palatinato' },
  SL: { en: 'Saarland', de: 'Saarland', fr: 'Sarre', it: 'Saarland' },
  SN: { en: 'Saxony', de: 'Sachsen', fr: 'Saxe', it: 'Sassonia' },
  ST: { en: 'Saxony-Anhalt', de: 'Sachsen-Anhalt', fr: 'Saxe-Anhalt', it: 'Sassonia-Anhalt' },
  SH: { en: 'Schleswig-Holstein', de: 'Schleswig-Holstein', fr: 'Schleswig-Holstein', it: 'Schleswig-Holstein' },
  TH: { en: 'Thuringia', de: 'Thüringen', fr: 'Thuringe', it: 'Turingia' },
};

type HolidayRule = { key: string; date: (year: number) => string; laender: readonly Land[] | 'all'; from?: number };

const ALL: 'all' = 'all';

/**
 * The Länder's public holidays (full days), as their Feiertagsgesetze set them for the whole Land. Where a holiday
 * applies only in some municipalities it is left out (Fronleichnam in parts of Saxony and Thuringia, Mariä
 * Himmelfahrt in Bavaria's Catholic municipalities, the Augsburger Friedensfest): organizations there add it as
 * their own day. A starting point, not legal advice.
 */
const RULES: readonly HolidayRule[] = [
  { key: 'newYear', date: (y) => fixedDate(y, 1, 1), laender: ALL },
  { key: 'epiphany', date: (y) => fixedDate(y, 1, 6), laender: ['BW', 'BY', 'ST'] },
  // Berlin since 2019, Mecklenburg-Vorpommern since 2023.
  { key: 'womensDay', date: (y) => fixedDate(y, 3, 8), laender: ['BE'], from: 2019 },
  { key: 'womensDay', date: (y) => fixedDate(y, 3, 8), laender: ['MV'], from: 2023 },
  { key: 'goodFriday', date: (y) => addDays(easterSunday(y), -2), laender: ALL },
  // Easter and Whit Sunday are statutory only in Brandenburg (Sundays: they change no target).
  { key: 'easterSunday', date: (y) => easterSunday(y), laender: ['BB'] },
  { key: 'easterMonday', date: (y) => addDays(easterSunday(y), 1), laender: ALL },
  { key: 'labourDay', date: (y) => fixedDate(y, 5, 1), laender: ALL },
  { key: 'ascension', date: (y) => addDays(easterSunday(y), 39), laender: ALL },
  { key: 'whitSunday', date: (y) => addDays(easterSunday(y), 49), laender: ['BB'] },
  { key: 'whitMonday', date: (y) => addDays(easterSunday(y), 50), laender: ALL },
  { key: 'corpusChristi', date: (y) => addDays(easterSunday(y), 60), laender: ['BW', 'BY', 'HE', 'NW', 'RP', 'SL'] },
  { key: 'assumption', date: (y) => fixedDate(y, 8, 15), laender: ['SL'] },
  // Thuringia since 2019.
  { key: 'childrensDay', date: (y) => fixedDate(y, 9, 20), laender: ['TH'], from: 2019 },
  { key: 'germanUnity', date: (y) => fixedDate(y, 10, 3), laender: ALL },
  // Bremen, Hamburg, Lower Saxony and Schleswig-Holstein since 2018.
  { key: 'reformationDay', date: (y) => fixedDate(y, 10, 31), laender: ['BB', 'MV', 'SN', 'ST', 'TH'] },
  { key: 'reformationDay', date: (y) => fixedDate(y, 10, 31), laender: ['HB', 'HH', 'NI', 'SH'], from: 2018 },
  { key: 'allSaints', date: (y) => fixedDate(y, 11, 1), laender: ['BW', 'BY', 'NW', 'RP', 'SL'] },
  // The Wednesday before 23 November.
  { key: 'repentanceDay', date: (y) => { const d = fixedDate(y, 11, 22); return addDays(d, -((weekdayIndex(d) - 2 + 7) % 7)); }, laender: ['SN'] },
  { key: 'christmas', date: (y) => fixedDate(y, 12, 25), laender: ALL },
  { key: 'stStephen', date: (y) => fixedDate(y, 12, 26), laender: ALL },
];

/** Holiday names in the app's languages. */
export const DE_HOLIDAY_NAMES: Record<string, Texts> = {
  newYear: { en: "New Year's Day", de: 'Neujahr', fr: 'Nouvel An', it: 'Capodanno' },
  epiphany: { en: 'Epiphany', de: 'Heilige Drei Könige', fr: 'Épiphanie', it: 'Epifania' },
  womensDay: { en: "International Women's Day", de: 'Internationaler Frauentag', fr: 'Journée internationale des femmes', it: 'Giornata internazionale della donna' },
  goodFriday: { en: 'Good Friday', de: 'Karfreitag', fr: 'Vendredi saint', it: 'Venerdì santo' },
  easterSunday: { en: 'Easter Sunday', de: 'Ostersonntag', fr: 'Dimanche de Pâques', it: 'Domenica di Pasqua' },
  easterMonday: { en: 'Easter Monday', de: 'Ostermontag', fr: 'Lundi de Pâques', it: 'Lunedì di Pasqua' },
  labourDay: { en: 'Labour Day', de: 'Tag der Arbeit', fr: 'Fête du travail', it: 'Festa del lavoro' },
  ascension: { en: 'Ascension Day', de: 'Christi Himmelfahrt', fr: 'Ascension', it: 'Ascensione' },
  whitSunday: { en: 'Whit Sunday', de: 'Pfingstsonntag', fr: 'Dimanche de Pentecôte', it: 'Domenica di Pentecoste' },
  whitMonday: { en: 'Whit Monday', de: 'Pfingstmontag', fr: 'Lundi de Pentecôte', it: 'Lunedì di Pentecoste' },
  corpusChristi: { en: 'Corpus Christi', de: 'Fronleichnam', fr: 'Fête-Dieu', it: 'Corpus Domini' },
  assumption: { en: 'Assumption Day', de: 'Mariä Himmelfahrt', fr: 'Assomption', it: 'Assunzione' },
  childrensDay: { en: "World Children's Day", de: 'Weltkindertag', fr: "Journée mondiale de l'enfance", it: "Giornata mondiale dell'infanzia" },
  germanUnity: { en: 'Day of German Unity', de: 'Tag der Deutschen Einheit', fr: "Jour de l'unité allemande", it: "Giorno dell'unità tedesca" },
  reformationDay: { en: 'Reformation Day', de: 'Reformationstag', fr: 'Jour de la Réforme', it: 'Festa della Riforma' },
  allSaints: { en: "All Saints' Day", de: 'Allerheiligen', fr: 'Toussaint', it: 'Ognissanti' },
  repentanceDay: { en: 'Day of Repentance and Prayer', de: 'Buss- und Bettag', fr: 'Jour de pénitence et de prière', it: 'Giorno di penitenza e preghiera' },
  christmas: { en: 'Christmas Day', de: '1. Weihnachtstag', fr: 'Noël', it: 'Natale' },
  stStephen: { en: "St Stephen's Day", de: '2. Weihnachtstag', fr: 'Saint-Étienne', it: 'Santo Stefano' },
};

/** The Land's built-in public holidays in a year, by date; the law bars work on them as on a Sunday (§ 9 Abs. 1 ArbZG). */
export function landHolidays(year: number, land: Land): BuiltInHoliday[] {
  const out: BuiltInHoliday[] = [];
  for (const rule of RULES) {
    if (rule.from !== undefined && year < rule.from) continue;
    if (rule.laender === 'all' || rule.laender.includes(land)) out.push({ date: rule.date(year), key: rule.key, fraction: 1, sundayFromHour: 0 });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Recording working time: required for everyone since BAG 1 ABR 22/21 (2022; EuGH C-55/18); only senior executives are
 * outside the Arbeitszeitgesetz (§18 Abs. 1 Nr. 1 ArbZG). Entries within seven days and kept two years (§17 MiLoG, §16
 * Abs. 2 ArbZG). No statutory extra time in the Swiss sense. The checks of working and rest
 * time: de-working-time.ts; the rules for the young, pregnant women and nursing mothers: de-rulebooks.ts; pay in
 * sickness: de-incapacity.ts. Vacation: below.
 */
export const DE_LABOR_LAW: LaborLaw = {
  workingTimeChecks: DE_WORKING_TIME_CHECKS,
  rulebooks: DE_RULEBOOKS,
  incapacity: DE_INCAPACITY,
  recordKeeping: {
    retentionYears: 2,
    lateAfterDays: 7,
    exemptions: [
      {
        key: 'senior_executive',
        label: { en: 'No recording: senior executive', de: 'Keine Erfassung: leitende Angestellte', fr: 'Sans saisie : cadre dirigeant', it: 'Senza registrazione: dirigente' },
        help: {
          en: 'Only for senior executives in the sense of §5 (3) BetrVG, outside the Working Hours Act (§18 (1) no. 1 ArbZG). A management title is not enough.',
          de: 'Nur für leitende Angestellte im Sinne von §5 Abs. 3 BetrVG, für die das Arbeitszeitgesetz nicht gilt (§18 Abs. 1 Nr. 1 ArbZG). Eine Führungsfunktion allein genügt nicht.',
          fr: 'Uniquement pour les cadres dirigeants au sens du §5 al. 3 BetrVG, hors de la loi sur le temps de travail (§18 al. 1 ch. 1 ArbZG). Un titre de cadre ne suffit pas.',
          it: 'Solo per i dirigenti ai sensi del §5 cpv. 3 BetrVG, esclusi dalla legge sull’orario di lavoro (§18 cpv. 1 n. 1 ArbZG). Un ruolo di quadro non basta.',
        },
      },
    ],
    source: { en: 'BAG 1 ABR 22/21, §16 ArbZG, §17 MiLoG', de: 'BAG 1 ABR 22/21, §16 ArbZG, §17 MiLoG', fr: 'BAG 1 ABR 22/21, §16 ArbZG, §17 MiLoG', it: 'BAG 1 ABR 22/21, §16 ArbZG, §17 MiLoG' },
  },
  // §3 BUrlG: 24 working days on a six-day week, 20 on five. §19 JArbSchG: 30 / 27 / 25 working days (six-day week)
  // for who is not yet 16 / 17 / 18 at the start of the calendar year: 25 / 22.5 / 20.83 on five. §622 (3) BGB:
  // probation at most six months. Unpaid leave: no statutory cut.
  vacation: {
    minimumDays: (_age, ageAtYearStart) => {
      const a = ageAtYearStart;
      const sixDayWeek = a === null || a >= 18 ? 24 : a < 16 ? 30 : a < 17 ? 27 : 25;
      return Math.round(((sixDayWeek * 5) / 6) * 100) / 100;
    },
    adultFrom: 18,
    probation: { defaultMonths: 6, maxMonths: 6 },
    summary: {
      en: '20 days on a five-day week (§3 BUrlG), up to 25 for young people under 18 (§19 JArbSchG)',
      de: '20 Tage bei einer Fünftagewoche (§3 BUrlG), bis 25 für Jugendliche unter 18 (§19 JArbSchG)',
      fr: '20 jours sur une semaine de cinq jours (§3 BUrlG), jusqu’à 25 pour les jeunes de moins de 18 ans (§19 JArbSchG)',
      it: '20 giorni su una settimana di cinque giorni (§3 BUrlG), fino a 25 per i giovani sotto i 18 anni (§19 JArbSchG)',
    },
  },
};

/**
 * Rentenversicherungsnummer: area (2 digits), birth date DDMMYY, the birth name's initial, serial (2 digits) and a
 * check digit: the letter as its place in the alphabet (two digits), the first twelve digits weighted 2 1 2 5 7 1 2 1
 * 2 1 2 1, the products' digit sums added up, modulo 10. Written 15 070649 C 103.
 */
export function normalizeRentenversicherungsnummer(value: string): string | null {
  const v = value.replace(/\s/g, '').toUpperCase();
  const m = /^(\d{2})(\d{6})([A-Z])(\d{2})(\d)$/.exec(v);
  if (!m) return null;
  const [, area, birth, letter, serial, check] = m;
  const day = Number(birth.slice(0, 2));
  const month = Number(birth.slice(2, 4));
  // Day + 50 marks a second number for the same date; months 1-12.
  if (month < 1 || month > 12 || day < 1 || day > 81 || (day > 31 && day < 51)) return null;
  const digits = `${area}${birth}${String(letter.charCodeAt(0) - 64).padStart(2, '0')}${serial}`;
  const weights = [2, 1, 2, 5, 7, 1, 2, 1, 2, 1, 2, 1];
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const p = Number(digits[i]) * weights[i];
    sum += Math.floor(p / 10) + (p % 10);
  }
  if (sum % 10 !== Number(check)) return null;
  return `${area} ${birth} ${letter} ${serial}${check}`;
}

export const DE: CountryPack = {
  code: 'DE',
  name: { en: 'Germany', de: 'Deutschland', fr: 'Allemagne', it: 'Germania' },
  regionLabel: { en: 'Federal state', de: 'Bundesland', fr: 'Land', it: 'Land' },
  regions: LAENDER,
  regionNames: LAND_NAMES,
  holidays: (year, region) => (isLand(region) ? landHolidays(year, region) : []),
  holidayNames: DE_HOLIDAY_NAMES,
  laborLaw: DE_LABOR_LAW,
  personalData: {
    postcode: {
      label: { en: 'German postcode', de: 'Deutsche Postleitzahl', fr: 'Code postal allemand', it: 'CAP tedesco' },
      error: { en: 'German postcodes have five digits', de: 'Deutsche Postleitzahlen haben fünf Ziffern', fr: 'Les codes postaux allemands ont cinq chiffres', it: 'I CAP tedeschi hanno cinque cifre' },
      normalize: (value) => (/^\d{5}$/.test(value.trim()) && value.trim() !== '00000' ? value.trim() : null),
    },
    socialSecurityNumber: {
      label: { en: 'German pension insurance number', de: 'Rentenversicherungsnummer', fr: 'Numéro d’assurance pension allemand', it: 'Numero di assicurazione pensionistica tedesco' },
      error: {
        en: 'Not a valid pension insurance number (12 characters: 15 070649 C 103)',
        de: 'Keine gültige Rentenversicherungsnummer (12 Zeichen: 15 070649 C 103)',
        fr: 'Numéro d’assurance pension non valide (12 caractères : 15 070649 C 103)',
        it: 'Numero di assicurazione pensionistica non valido (12 caratteri: 15 070649 C 103)',
      },
      normalize: normalizeRentenversicherungsnummer,
    },
  },
  // Umsatzsteuer (§12 UStG): 19 % and 7 %, short-term accommodation at 7 % since 2010, 16 % and 5 % from July to
  // December 2020. Food in restaurants (reduced since 2026, and from July 2020 to 2023) is the reduced kind.
  vatRates: [
    { from: '2021-01-01', standard: 19, reduced: 7, accommodation: 7 },
    { from: '2020-07-01', standard: 16, reduced: 5, accommodation: 5 },
    { from: '2010-01-01', standard: 19, reduced: 7, accommodation: 7 },
    { from: '2007-01-01', standard: 19, reduced: 7, accommodation: 19 },
  ],
  defaults: { currency: 'EUR', timeZone: 'Europe/Berlin' },
};
