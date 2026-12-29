// Austria's country pack: the public holidays (the same in all nine Bundesländer, § 7 ARG), how working time is
// recorded, the vacation minimum, the social security number and the VAT rates. No statutory extra time in the Swiss
// sense: the Arbeitszeitgesetz limits the day and the week. Erasable TypeScript; relative imports name the `.ts` file.

import { addDays } from '../dates.ts';
import { AT_INCAPACITY } from './at-incapacity.ts';
import { atRulebooks } from './at-rulebooks.ts';
import { atWorkingTimeChecks } from './at-working-time.ts';
import { easterSunday, fixedDate } from './calendar.ts';
import type { BuiltInHoliday, CountryPack, LaborLaw, Texts } from './types.ts';

/** The Bundesländer by their ISO 3166-2 code after AT. */
export const BUNDESLAENDER = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;
export type Bundesland = (typeof BUNDESLAENDER)[number];

export function isBundesland(value: unknown): value is Bundesland {
  return typeof value === 'string' && (BUNDESLAENDER as readonly string[]).includes(value);
}

const BUNDESLAND_NAMES: Record<Bundesland, Texts> = {
  1: { en: 'Burgenland', de: 'Burgenland', fr: 'Burgenland', it: 'Burgenland' },
  2: { en: 'Carinthia', de: 'Kärnten', fr: 'Carinthie', it: 'Carinzia' },
  3: { en: 'Lower Austria', de: 'Niederösterreich', fr: 'Basse-Autriche', it: 'Bassa Austria' },
  4: { en: 'Upper Austria', de: 'Oberösterreich', fr: 'Haute-Autriche', it: 'Alta Austria' },
  5: { en: 'Salzburg', de: 'Salzburg', fr: 'Salzbourg', it: 'Salisburgo' },
  6: { en: 'Styria', de: 'Steiermark', fr: 'Styrie', it: 'Stiria' },
  7: { en: 'Tyrol', de: 'Tirol', fr: 'Tyrol', it: 'Tirolo' },
  8: { en: 'Vorarlberg', de: 'Vorarlberg', fr: 'Vorarlberg', it: 'Vorarlberg' },
  9: { en: 'Vienna', de: 'Wien', fr: 'Vienne', it: 'Vienna' },
};

/**
 * The thirteen public holidays of § 7 Abs. 2 ARG. The Länder's patron saints' days are no public holidays (schools and
 * offices only), nor is Good Friday since 2019 (a day of one's vacation chosen as the "persönlicher Feiertag"):
 * organizations that give them add them as their own day. A starting point, not legal advice.
 */
const RULES: readonly { key: string; date: (year: number) => string }[] = [
  { key: 'newYear', date: (y) => fixedDate(y, 1, 1) },
  { key: 'epiphany', date: (y) => fixedDate(y, 1, 6) },
  { key: 'easterMonday', date: (y) => addDays(easterSunday(y), 1) },
  { key: 'labourDay', date: (y) => fixedDate(y, 5, 1) },
  { key: 'ascension', date: (y) => addDays(easterSunday(y), 39) },
  { key: 'whitMonday', date: (y) => addDays(easterSunday(y), 50) },
  { key: 'corpusChristi', date: (y) => addDays(easterSunday(y), 60) },
  { key: 'assumption', date: (y) => fixedDate(y, 8, 15) },
  { key: 'nationalDay', date: (y) => fixedDate(y, 10, 26) },
  { key: 'allSaints', date: (y) => fixedDate(y, 11, 1) },
  { key: 'immaculateConception', date: (y) => fixedDate(y, 12, 8) },
  { key: 'christmas', date: (y) => fixedDate(y, 12, 25) },
  { key: 'stStephen', date: (y) => fixedDate(y, 12, 26) },
];

/** Holiday names in the app's languages, the German ones as Austria says them. */
export const AT_HOLIDAY_NAMES: Record<string, Texts> = {
  newYear: { en: "New Year's Day", de: 'Neujahr', fr: 'Nouvel An', it: 'Capodanno' },
  epiphany: { en: 'Epiphany', de: 'Heilige Drei Könige', fr: 'Épiphanie', it: 'Epifania' },
  easterMonday: { en: 'Easter Monday', de: 'Ostermontag', fr: 'Lundi de Pâques', it: 'Lunedì di Pasqua' },
  labourDay: { en: 'Labour Day', de: 'Staatsfeiertag (1. Mai)', fr: 'Fête du travail', it: 'Festa del lavoro' },
  ascension: { en: 'Ascension Day', de: 'Christi Himmelfahrt', fr: 'Ascension', it: 'Ascensione' },
  whitMonday: { en: 'Whit Monday', de: 'Pfingstmontag', fr: 'Lundi de Pentecôte', it: 'Lunedì di Pentecoste' },
  corpusChristi: { en: 'Corpus Christi', de: 'Fronleichnam', fr: 'Fête-Dieu', it: 'Corpus Domini' },
  assumption: { en: 'Assumption Day', de: 'Mariä Himmelfahrt', fr: 'Assomption', it: 'Assunzione' },
  nationalDay: { en: 'National Day', de: 'Nationalfeiertag', fr: 'Fête nationale', it: 'Festa nazionale' },
  allSaints: { en: "All Saints' Day", de: 'Allerheiligen', fr: 'Toussaint', it: 'Ognissanti' },
  immaculateConception: { en: 'Immaculate Conception', de: 'Mariä Empfängnis', fr: 'Immaculée Conception', it: 'Immacolata Concezione' },
  christmas: { en: 'Christmas Day', de: 'Christtag', fr: 'Noël', it: 'Natale' },
  stStephen: { en: "St Stephen's Day", de: 'Stefanitag', fr: 'Saint-Étienne', it: 'Santo Stefano' },
};

/** The public holidays in a year, by date: the same in every Bundesland. */
export function austrianHolidays(year: number): BuiltInHoliday[] {
  return RULES.map((r) => ({ date: r.date(year), key: r.key, fraction: 1 })).sort((a, b) => a.date.localeCompare(b.date));
}

const isAustrianHoliday = (day: string) => austrianHolidays(Number(day.slice(0, 4))).some((h) => h.date === day);

const RECORD_SOURCE = '§ 26 AZG, OGH 9 ObA 103/18i';

/**
 * Recording working time: § 26 AZG; the records are kept at least a year (OGH 9 ObA 103/18i), no deadline for an entry.
 * Outside the Act: senior executives and others with autonomous decisions whose working time is not measured (§ 1
 * Abs. 2 Z 8 AZG). The checks of working and rest time: at-working-time.ts; sick pay (EFZG, AngG): at-incapacity.ts;
 * the young, pregnant women and nursing mothers: at-rulebooks.ts.
 */
export const AT_LABOR_LAW: LaborLaw = {
  workingTimeChecks: atWorkingTimeChecks(isAustrianHoliday),
  rulebooks: atRulebooks(isAustrianHoliday),
  incapacity: AT_INCAPACITY,
  recordKeeping: {
    retentionYears: 1,
    exemptions: [
      {
        key: 'senior_executive',
        label: { en: 'No recording: senior executive', de: 'Keine Erfassung: leitende Angestellte', fr: 'Sans saisie : cadre dirigeant', it: 'Senza registrazione: dirigente' },
        help: {
          en: 'Only for senior executives and others with significant autonomous decision-making powers whose working time is not measured or who set it themselves (§ 1 (2) no. 8 AZG). A management title is not enough.',
          de: 'Nur für leitende Angestellte und andere mit massgeblicher selbständiger Entscheidungsbefugnis, deren Arbeitszeit nicht gemessen wird oder die sie selbst festlegen (§ 1 Abs. 2 Z 8 AZG). Eine Führungsfunktion allein genügt nicht.',
          fr: 'Uniquement pour les cadres dirigeants et les personnes disposant d’un pouvoir de décision autonome important, dont le temps de travail n’est pas mesuré ou qui le fixent elles-mêmes (§ 1 al. 2 ch. 8 AZG). Un titre de cadre ne suffit pas.',
          it: 'Solo per i dirigenti e per chi ha un ampio potere decisionale autonomo, il cui orario non è misurato o che lo stabilisce da sé (§ 1 cpv. 2 n. 8 AZG). Un ruolo di quadro non basta.',
        },
      },
    ],
    source: { en: RECORD_SOURCE, de: RECORD_SOURCE, fr: RECORD_SOURCE, it: RECORD_SOURCE },
  },
  // § 2 UrlG: 30 working days on a six-day week, 25 on five; 36 (30 on five) after 25 years of service, which count
  // earlier employers and schooling in part (§ 3 UrlG): not known here, so HR gives those days. The young have the same.
  // Probation at most a month (§ 19 Abs. 2 AngG, § 1158 Abs. 2 ABGB); an apprentice's three months are the person's own
  // date. Times without pay cut nothing unless a law says so (§ 2 Abs. 2 UrlG).
  vacation: {
    minimumDays: () => 25,
    adultFrom: 18,
    probation: { defaultMonths: 1, maxMonths: 1 },
    // § 2 Abs. 4 Z 1 UrlG, for a vacation year that is the calendar year: all of it once six months are reached by the
    // new year, else a twelfth per month begun. Who leaves in the year has the days employed (§ 10 Abs. 1).
    entryYearShare: (start) => { const month = Number(start.slice(5, 7)); return month < 7 || start.slice(5) === '07-01' ? 1 : (13 - month) / 12; },
    summary: {
      en: '25 days on a five-day week, in the year of joining all of them after six months, else a twelfth per month begun (§ 2 UrlG). After 25 years of service it is 30: add those days to the person’s balance as an adjustment',
      de: '25 Tage bei einer Fünftagewoche, im Eintrittsjahr nach sechs Monaten alle, sonst ein Zwölftel pro begonnenen Monat (§ 2 UrlG). Nach 25 Dienstjahren sind es 30: diese Tage bei der Person als Buchung in den Zeitsalden erfassen',
      fr: '25 jours sur une semaine de cinq jours, l’année de l’entrée en totalité après six mois, sinon un douzième par mois commencé (§ 2 UrlG). Après 25 ans de service, 30 : ajoutez ces jours au solde de la personne par une écriture',
      it: '25 giorni su una settimana di cinque giorni, nell’anno di entrata tutti dopo sei mesi, altrimenti un dodicesimo per mese iniziato (§ 2 UrlG). Dopo 25 anni di servizio sono 30: aggiungete questi giorni al saldo della persona con una registrazione',
    },
  },
};

/**
 * Sozialversicherungsnummer: serial (3 digits, from 100), a check digit, the birth date DDMMYY. The check digit is the
 * other nine digits weighted 3 7 9 5 8 4 2 1 6, modulo 11 (a serial that gives 10 is not used). Months 13 to 15 stand
 * for a date whose serials are used up or that is not known. Written 1237 010180.
 */
export function normalizeSozialversicherungsnummer(value: string): string | null {
  const v = value.replace(/[\s/.-]/g, '');
  if (!/^[1-9]\d{9}$/.test(v)) return null;
  const day = Number(v.slice(4, 6));
  const month = Number(v.slice(6, 8));
  if (day < 1 || day > 31 || month < 1 || month > 15) return null;
  const weights = [3, 7, 9, 0, 5, 8, 4, 2, 1, 6];
  const sum = weights.reduce((s, w, i) => s + w * Number(v[i]), 0);
  if (sum % 11 !== Number(v[3])) return null;
  return `${v.slice(0, 4)} ${v.slice(4)}`;
}

export const AT: CountryPack = {
  code: 'AT',
  name: { en: 'Austria', de: 'Österreich', fr: 'Autriche', it: 'Austria' },
  regionLabel: { en: 'Federal state', de: 'Bundesland', fr: 'Land', it: 'Land' },
  regions: BUNDESLAENDER,
  regionNames: BUNDESLAND_NAMES,
  holidays: (year, region) => (isBundesland(region) ? austrianHolidays(year) : []),
  holidayNames: AT_HOLIDAY_NAMES,
  laborLaw: AT_LABOR_LAW,
  personalData: {
    postcode: {
      label: { en: 'Austrian postcode', de: 'Österreichische Postleitzahl', fr: 'Code postal autrichien', it: 'CAP austriaco' },
      error: { en: 'Austrian postcodes have four digits', de: 'Österreichische Postleitzahlen haben vier Ziffern', fr: 'Les codes postaux autrichiens ont quatre chiffres', it: 'I CAP austriaci hanno quattro cifre' },
      normalize: (value) => (/^[1-9]\d{3}$/.test(value.trim()) ? value.trim() : null),
    },
    socialSecurityNumber: {
      label: { en: 'Austrian social security number', de: 'Österreichische Sozialversicherungsnummer', fr: 'Numéro de sécurité sociale autrichien', it: 'Numero di previdenza sociale austriaco' },
      error: {
        en: 'Not a valid Austrian social security number (10 digits: 1237 010180)',
        de: 'Keine gültige österreichische Sozialversicherungsnummer (10 Ziffern: 1237 010180)',
        fr: 'Numéro de sécurité sociale autrichien non valide (10 chiffres : 1237 010180)',
        it: 'Numero di previdenza sociale austriaco non valido (10 cifre: 1237 010180)',
      },
      normalize: normalizeSozialversicherungsnummer,
    },
  },
  // Umsatzsteuer (§ 10 UStG 1994): 20 %, 10 % (food, books, rent, restaurants' food), 13 % since 2016 (culture, plants,
  // animals, …), 4.9 % on some staple foods since July 2026. Accommodation: 13 % from May 2016 to October 2018, 5 %
  // from July 2020 to December 2021 (so were restaurants and culture then), else 10 %.
  vatRates: [
    { from: '2026-07-01', standard: 20, reduced: 10, accommodation: 10, reduced2: 13, superReduced: 4.9 },
    { from: '2022-01-01', standard: 20, reduced: 10, accommodation: 10, reduced2: 13 },
    { from: '2020-07-01', standard: 20, reduced: 10, accommodation: 5, reduced2: 13 },
    { from: '2018-11-01', standard: 20, reduced: 10, accommodation: 10, reduced2: 13 },
    { from: '2016-05-01', standard: 20, reduced: 10, accommodation: 13, reduced2: 13 },
    { from: '2016-01-01', standard: 20, reduced: 10, accommodation: 10, reduced2: 13 },
    { from: '2011-01-01', standard: 20, reduced: 10, accommodation: 10 },
  ],
  defaults: { currency: 'EUR', timeZone: 'Europe/Vienna' },
};
