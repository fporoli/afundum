// Switzerland's country pack: the public holidays of the 26 cantons. Erasable TypeScript; relative imports
// name the `.ts` file.

import { addDays, weekdayIndex } from '../dates.ts';
import { easterSunday, fixedDate, nthWeekday } from './calendar.ts';
import { CH_WORKING_TIME_CHECKS } from './ch-working-time-act.ts';
import { CH_INCAPACITY } from './ch-incapacity.ts';
import { CH_MATERNITY, CH_YOUNG_WORKERS } from './ch-rulebooks.ts';
import type { BuiltInHoliday, CountryPack, LaborLaw, Texts } from './types.ts';

export const CANTONS = [
  'AG', 'AI', 'AR', 'BE', 'BL', 'BS', 'FR', 'GE', 'GL', 'GR', 'JU', 'LU', 'NE',
  'NW', 'OW', 'SG', 'SH', 'SO', 'SZ', 'TG', 'TI', 'UR', 'VD', 'VS', 'ZG', 'ZH',
] as const;
export type Canton = (typeof CANTONS)[number];

export function isCanton(value: unknown): value is Canton {
  return typeof value === 'string' && (CANTONS as readonly string[]).includes(value);
}

type HolidayRule = {
  key: string;
  date: (year: number) => string;
  cantons: readonly Canton[] | 'all';
  except?: readonly Canton[];
  /** Where it is a day set equal to Sundays (ArG art. 20a para. 1), by SECO's list. */
  equal?: readonly Canton[] | 'all';
  /** Cantons where the day is a holiday in some years only. */
  onlyIf?: Partial<Record<Canton, (date: string) => boolean>>;
  /** Cantons where the holiday begins at this hour: half a day. */
  fromHour?: Partial<Record<Canton, number>>;
};

const ALL: 'all' = 'all';
const isMonday = (date: string) => weekdayIndex(date) === 0;
/** 26 December, unless Christmas on a Monday or Friday would make three days of rest in a row. */
const noThirdDay = (date: string) => ![0, 4].includes(weekdayIndex(addDays(date, -1)));

/**
 * Cantonal public holidays, from the cantons' laws and published lists; where a holiday applies only in some
 * municipalities of a canton it is left out (Aargau and Fribourg set theirs by district: the days of a larger part of
 * the canton are in). `equal`: SECO, "Feiertage Schweiz", as of 12 December 2024, a day in any part of the canton.
 * Organizations correct or extend it with their own holiday rows, so this is a starting point, not legal advice.
 */
const RULES: readonly HolidayRule[] = [
  { key: 'newYear', date: (y) => fixedDate(y, 1, 1), cantons: ALL, equal: ALL },
  { key: 'berchtold', date: (y) => fixedDate(y, 1, 2), cantons: ['AG', 'BE', 'FR', 'GL', 'JU', 'LU', 'NE', 'OW', 'SH', 'SO', 'TG', 'VD', 'ZG', 'ZH'], equal: ['AG', 'BE', 'FR', 'NE', 'TG', 'VD'], onlyIf: { NE: isMonday } },
  { key: 'epiphany', date: (y) => fixedDate(y, 1, 6), cantons: ['SZ', 'TI', 'UR'], equal: ['TI'] },
  { key: 'neRepublic', date: (y) => fixedDate(y, 3, 1), cantons: ['NE'], equal: ['NE'] },
  { key: 'stJoseph', date: (y) => fixedDate(y, 3, 19), cantons: ['NW', 'SZ', 'TI', 'UR', 'VS'], equal: ['SZ', 'VS'] },
  { key: 'goodFriday', date: (y) => addDays(easterSunday(y), -2), cantons: ALL, except: ['TI', 'VS'], equal: ALL },
  { key: 'easterMonday', date: (y) => addDays(easterSunday(y), 1), cantons: ALL, except: ['NE', 'VS'], equal: ['AG', 'AI', 'AR', 'BE', 'BL', 'BS', 'FR', 'GE', 'GL', 'GR', 'JU', 'SG', 'SH', 'TG', 'TI', 'VD', 'ZH'] },
  {
    key: 'naefelserFahrt',
    // First Thursday of April, a week later when that is Maundy Thursday.
    date: (y) => {
      const d = nthWeekday(y, 4, 3, 1);
      return d === addDays(easterSunday(y), -3) ? addDays(d, 7) : d;
    },
    cantons: ['GL'],
    equal: ['GL'],
  },
  { key: 'labourDay', date: (y) => fixedDate(y, 5, 1), cantons: ['BL', 'BS', 'JU', 'NE', 'SH', 'SO', 'TG', 'TI', 'ZH'], equal: ['BL', 'BS', 'JU', 'NE', 'SH', 'SO', 'ZH'], fromHour: { SO: 12 } },
  { key: 'ascension', date: (y) => addDays(easterSunday(y), 39), cantons: ALL, equal: ALL },
  { key: 'whitMonday', date: (y) => addDays(easterSunday(y), 50), cantons: ALL, except: ['NE', 'VS'], equal: ['AG', 'AI', 'AR', 'BE', 'BL', 'BS', 'FR', 'GE', 'GR', 'JU', 'SG', 'SH', 'TG', 'VD', 'ZH'] },
  { key: 'corpusChristi', date: (y) => addDays(easterSunday(y), 60), cantons: ['AG', 'AI', 'FR', 'JU', 'LU', 'NW', 'OW', 'SO', 'SZ', 'TI', 'UR', 'VS', 'ZG'], equal: ['AG', 'AI', 'FR', 'JU', 'LU', 'NW', 'OW', 'SO', 'SZ', 'UR', 'VS', 'ZG'] },
  { key: 'juIndependence', date: (y) => fixedDate(y, 6, 23), cantons: ['JU'] },
  { key: 'peterPaul', date: (y) => fixedDate(y, 6, 29), cantons: ['TI'] },
  { key: 'nationalDay', date: (y) => fixedDate(y, 8, 1), cantons: ALL, equal: ALL },
  { key: 'assumption', date: (y) => fixedDate(y, 8, 15), cantons: ['AG', 'AI', 'FR', 'JU', 'LU', 'NW', 'OW', 'SO', 'SZ', 'TI', 'UR', 'VS', 'ZG'], equal: ['AG', 'FR', 'LU', 'NW', 'OW', 'SO', 'SZ', 'TI', 'UR', 'VS', 'ZG'] },
  // Thursday after the first Sunday of September.
  { key: 'genevaFast', date: (y) => addDays(nthWeekday(y, 9, 6, 1), 4), cantons: ['GE'], equal: ['GE'] },
  // Monday after the third Sunday of September.
  { key: 'federalFastMonday', date: (y) => addDays(nthWeekday(y, 9, 6, 3), 1), cantons: ['VD'], equal: ['VD'] },
  { key: 'bruderKlaus', date: (y) => fixedDate(y, 9, 25), cantons: ['OW'] },
  { key: 'allSaints', date: (y) => fixedDate(y, 11, 1), cantons: ['AG', 'AI', 'FR', 'GL', 'JU', 'LU', 'NW', 'OW', 'SG', 'SO', 'SZ', 'TI', 'UR', 'VS', 'ZG'], equal: ['AG', 'FR', 'GL', 'LU', 'NW', 'OW', 'SG', 'SO', 'SZ', 'TI', 'UR', 'VS', 'ZG'] },
  { key: 'immaculateConception', date: (y) => fixedDate(y, 12, 8), cantons: ['AI', 'FR', 'LU', 'NW', 'OW', 'SZ', 'TI', 'UR', 'VS', 'ZG'], equal: ['FR', 'NW', 'OW', 'UR', 'VS', 'ZG'] },
  { key: 'christmas', date: (y) => fixedDate(y, 12, 25), cantons: ALL, equal: ALL },
  { key: 'stStephen', date: (y) => fixedDate(y, 12, 26), cantons: ALL, except: ['GE', 'JU', 'VD', 'VS'], onlyIf: { AI: noThirdDay, AR: noThirdDay, NE: isMonday }, equal: ['AG', 'AI', 'AR', 'BE', 'BL', 'BS', 'FR', 'GL', 'GR', 'LU', 'NE', 'SG', 'SH', 'TG', 'TI', 'ZH'] },
  { key: 'genevaRestoration', date: (y) => fixedDate(y, 12, 31), cantons: ['GE'], equal: ['GE'] },
];

/** Holiday names in the app's languages. */
export const HOLIDAY_NAMES: Record<string, Texts> = {
  newYear: { en: "New Year's Day", de: 'Neujahr', fr: 'Nouvel An', it: 'Capodanno' },
  berchtold: { en: "St Berchtold's Day", de: 'Berchtoldstag', fr: 'Saint-Berchtold', it: 'San Bertoldo' },
  epiphany: { en: 'Epiphany', de: 'Heilige Drei Könige', fr: 'Épiphanie', it: 'Epifania' },
  neRepublic: { en: 'Republic Day (Neuchâtel)', de: 'Jahrestag der Republik Neuenburg', fr: 'Instauration de la République', it: 'Anniversario della Repubblica (Neuchâtel)' },
  stJoseph: { en: "St Joseph's Day", de: 'Josefstag', fr: 'Saint-Joseph', it: 'San Giuseppe' },
  goodFriday: { en: 'Good Friday', de: 'Karfreitag', fr: 'Vendredi saint', it: 'Venerdì santo' },
  easterMonday: { en: 'Easter Monday', de: 'Ostermontag', fr: 'Lundi de Pâques', it: 'Lunedì di Pasqua' },
  naefelserFahrt: { en: 'Näfels Pilgrimage', de: 'Näfelser Fahrt', fr: 'Fahrt de Näfels', it: 'Pellegrinaggio di Näfels' },
  labourDay: { en: 'Labour Day', de: 'Tag der Arbeit', fr: 'Fête du travail', it: 'Festa del lavoro' },
  ascension: { en: 'Ascension Day', de: 'Auffahrt', fr: 'Ascension', it: 'Ascensione' },
  whitMonday: { en: 'Whit Monday', de: 'Pfingstmontag', fr: 'Lundi de Pentecôte', it: 'Lunedì di Pentecoste' },
  corpusChristi: { en: 'Corpus Christi', de: 'Fronleichnam', fr: 'Fête-Dieu', it: 'Corpus Domini' },
  juIndependence: { en: 'Jura Independence Day', de: 'Jurassischer Unabhängigkeitstag', fr: "Commémoration du plébiscite jurassien", it: "Indipendenza del Giura" },
  peterPaul: { en: 'Saints Peter and Paul', de: 'Peter und Paul', fr: 'Saints Pierre et Paul', it: 'Santi Pietro e Paolo' },
  nationalDay: { en: 'Swiss National Day', de: 'Bundesfeier', fr: 'Fête nationale', it: 'Festa nazionale' },
  assumption: { en: 'Assumption Day', de: 'Mariä Himmelfahrt', fr: 'Assomption', it: 'Assunzione' },
  genevaFast: { en: 'Geneva Fast', de: 'Genfer Bettag', fr: 'Jeûne genevois', it: 'Digiuno ginevrino' },
  federalFastMonday: { en: 'Federal Fast Monday', de: 'Bettagsmontag', fr: 'Lundi du Jeûne fédéral', it: 'Lunedì del Digiuno federale' },
  bruderKlaus: { en: 'St Nicholas of Flüe', de: 'Bruder-Klausen-Fest', fr: 'Saint Nicolas de Flüe', it: 'San Nicolao della Flüe' },
  allSaints: { en: "All Saints' Day", de: 'Allerheiligen', fr: 'Toussaint', it: 'Ognissanti' },
  immaculateConception: { en: 'Immaculate Conception', de: 'Mariä Empfängnis', fr: 'Immaculée Conception', it: 'Immacolata Concezione' },
  christmas: { en: 'Christmas Day', de: 'Weihnachten', fr: 'Noël', it: 'Natale' },
  stStephen: { en: "St Stephen's Day", de: 'Stephanstag', fr: 'Saint-Étienne', it: 'Santo Stefano' },
  genevaRestoration: { en: 'Restoration of the Republic (Geneva)', de: 'Restauration der Republik Genf', fr: 'Restauration de la République', it: 'Restaurazione della Repubblica (Ginevra)' },
};

export const HOLIDAY_KEYS: readonly string[] = RULES.map((r) => r.key);

/** The canton's built-in public holidays in a year, by date. */
export function cantonHolidays(year: number, canton: Canton): BuiltInHoliday[] {
  const out: BuiltInHoliday[] = [];
  for (const rule of RULES) {
    const applies = rule.cantons === 'all' ? !(rule.except ?? []).includes(canton) : rule.cantons.includes(canton);
    const date = rule.date(year);
    if (!applies || rule.onlyIf?.[canton]?.(date) === false) continue;
    const fromHour = rule.fromHour?.[canton] ?? 0;
    const equal = rule.equal === 'all' || rule.equal?.includes(canton);
    out.push({ date, key: rule.key, fraction: fromHour ? 0.5 : 1, ...(equal ? { sundayFromHour: fromHour } : {}) });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * The Working Hours Act (ArG): Überzeit beyond 45 h a week (office, technical and large-retail staff) or 50 h
 * (everyone else), art. 9; at most 170 h a year at 45 h, 140 h at 50 h, art. 12. The checks of rest, breaks, day
 * span, night and Sunday work are ch-working-time-act.ts.
 */
export const CH_LABOR_LAW: LaborLaw = {
  // ArGV 1 art. 73: records kept at least five years; no deadline for entering them. Exemptions: art. 73a (waiver),
  // ArG art. 3 d with ArGV 1 art. 9 (senior executives).
  recordKeeping: {
    retentionYears: 5,
    exemptions: [
      {
        key: 'senior_executive',
        label: { en: 'No recording: senior executive', de: 'Keine Erfassung: höhere leitende Tätigkeit', fr: 'Sans saisie : fonction dirigeante élevée', it: 'Senza registrazione: ufficio direttivo elevato' },
        help: {
          en: 'Only for people with far-reaching decision-making power (ArG art. 3 d, ArGV 1 art. 9). Being management is not enough.',
          de: 'Nur für Personen mit weitreichender Entscheidungsbefugnis (ArG Art. 3 lit. d, ArGV 1 Art. 9). Kader allein genügt nicht.',
          fr: 'Uniquement pour les personnes au large pouvoir de décision (LTr art. 3 let. d, OLT 1 art. 9). Être cadre ne suffit pas.',
          it: 'Solo per persone con ampi poteri decisionali (LL art. 3 lett. d, OLL 1 art. 9). Essere quadro non basta.',
        },
      },
      {
        key: 'waiver',
        label: { en: 'No recording: written waiver', de: 'Keine Erfassung: schriftlicher Verzicht', fr: 'Sans saisie : renonciation écrite', it: 'Senza registrazione: rinuncia scritta' },
        help: {
          en: 'Needs a collective agreement, over CHF 120,000 gross a year, autonomy and the person’s written consent (ArGV 1 art. 73a). Keep the agreement in the personnel file.',
          de: "Braucht einen GAV, über CHF 120'000 Bruttojahreslohn, Autonomie und die schriftliche Zustimmung (ArGV 1 Art. 73a). Legen Sie die Vereinbarung im Personaldossier ab.",
          fr: "Exige une CCT, plus de CHF 120'000 bruts par an, de l’autonomie et l’accord écrit (OLT 1 art. 73a). Classez l’accord dans le dossier du personnel.",
          it: "Richiede un CCL, oltre CHF 120'000 lordi annui, autonomia e il consenso scritto (OLL 1 art. 73a). Conservi l’accordo nel dossier personale.",
        },
      },
    ],
    source: { en: 'Labour Act ordinance (ArGV 1) art. 73', de: 'ArGV 1 Art. 73', fr: 'OLT 1 art. 73', it: 'OLL 1 art. 73' },
  },
  extraTime: {
    weeklyMaximums: [
      { minutes: 45 * 60, label: { en: '45 h (office, technical, large retail)', de: '45 Std (Büro, technische Angestellte, Grossbetriebe des Detailhandels)', fr: '45 h (bureau, personnel technique, grandes entreprises du commerce de détail)', it: '45 h (ufficio, personale tecnico, grandi imprese del commercio al dettaglio)' } },
      { minutes: 50 * 60, label: { en: '50 h (all other workers)', de: '50 Std (übrige Arbeitnehmende)', fr: '50 h (autres travailleurs)', it: '50 h (altri lavoratori)' } },
    ],
    yearlyLimit: (max) => (max <= 45 * 60 ? 170 : 140) * 60,
    texts: {
      maximum: { en: 'Legal weekly maximum', de: 'Wöchentliche Höchstarbeitszeit', fr: 'Durée maximale hebdomadaire', it: 'Durata massima settimanale' },
      maximumHelp: { en: 'Attendance beyond it is legal overtime (Labour Act art. 9)', de: 'Präsenzzeit darüber ist Überzeit (ArG Art. 9)', fr: 'Le temps de présence au-delà est du travail supplémentaire (LTr art. 9)', it: 'La presenza oltre questo limite è lavoro straordinario (LL art. 9)' },
      yearlyLimit: { en: 'Legal overtime per year (hours)', de: 'Überzeit pro Jahr (Stunden)', fr: 'Travail supplémentaire par année (heures)', it: "Lavoro straordinario all'anno (ore)" },
      yearlyLimitHelp: { en: 'By law 170 h at 45 h, 140 h at 50 h a week', de: 'Gesetzlich 170 Std bei 45 Std, 140 Std bei 50 Std pro Woche', fr: 'Selon la loi 170 h à 45 h, 140 h à 50 h par semaine', it: 'Per legge 170 h a 45 h, 140 h a 50 h settimanali' },
    },
  },
  // CO art. 329a: four weeks a year, five until the 20th birthday; art. 329b para. 1: a full month of unpaid absence cuts
  // a twelfth, a month being 21.75 working days (365 ÷ 12 × 5 ÷ 7; Basel-Stadt's leaflet "Ferien", no. 7), so a shorter
  // absence never cuts; art. 335b: probation one month unless agreed otherwise, at most three.
  vacation: {
    minimumDays: (age) => (age !== null && age < 20 ? 25 : 20),
    adultFrom: 20,
    probation: { defaultMonths: 1, maxMonths: 3 },
    unpaidLeaveMonthWorkdays: 21.75,
    summary: {
      en: '20 days, 25 until the 20th birthday (Code of Obligations art. 329a)',
      de: '20 Tage, 25 bis zum 20. Geburtstag (OR Art. 329a)',
      fr: '20 jours, 25 jusqu’au 20e anniversaire (CO art. 329a)',
      it: '20 giorni, 25 fino al 20° compleanno (CO art. 329a)',
    },
  },
  workingTimeChecks: CH_WORKING_TIME_CHECKS,
  rulebooks: [CH_YOUNG_WORKERS, CH_MATERNITY],
  // CO art. 324a (salary continuation in sickness) and art. 336c (protection against dismissal during incapacity).
  incapacity: CH_INCAPACITY,
};

/** AHV number: 756 and ten digits, the last an EAN-13 check digit; written 756.xxxx.xxxx.xx. */
export function normalizeAhv(value: string): string | null {
  const v = value.replace(/[\s.]/g, '');
  if (!/^756\d{10}$/.test(v)) return null;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(v[i]) * (i % 2 === 0 ? 1 : 3);
  if ((10 - (sum % 10)) % 10 !== Number(v[12])) return null;
  return `${v.slice(0, 3)}.${v.slice(3, 7)}.${v.slice(7, 11)}.${v.slice(11)}`;
}

/** The residence permits of foreign nationals (SEM), by letter. */
const RESIDENCE_PERMITS: Record<string, Texts> = {
  B: { en: 'B – residence permit', de: 'B – Aufenthaltsbewilligung', fr: 'B – autorisation de séjour', it: 'B – permesso di dimora' },
  C: { en: 'C – settlement permit', de: 'C – Niederlassungsbewilligung', fr: 'C – autorisation d’établissement', it: 'C – permesso di domicilio' },
  Ci: { en: 'Ci – residence permit with gainful employment', de: 'Ci – Aufenthaltsbewilligung mit Erwerbstätigkeit', fr: 'Ci – autorisation de séjour avec activité lucrative', it: 'Ci – permesso di dimora con attività lucrativa' },
  G: { en: 'G – cross-border commuter permit', de: 'G – Grenzgängerbewilligung', fr: 'G – autorisation frontalière', it: 'G – permesso per frontalieri' },
  L: { en: 'L – short-term residence permit', de: 'L – Kurzaufenthaltsbewilligung', fr: 'L – autorisation de courte durée', it: 'L – permesso di soggiorno di breve durata' },
  F: { en: 'F – provisionally admitted foreigners', de: 'F – Vorläufig aufgenommene Ausländer', fr: 'F – étrangers admis à titre provisoire', it: 'F – stranieri ammessi provvisoriamente' },
  N: { en: 'N – asylum seekers', de: 'N – Asylsuchende', fr: 'N – requérants d’asile', it: 'N – richiedenti l’asilo' },
  S: { en: 'S – people in need of protection', de: 'S – Schutzbedürftige', fr: 'S – personnes à protéger', it: 'S – persone bisognose di protezione' },
};

export const CH: CountryPack = {
  code: 'CH',
  name: { en: 'Switzerland', de: 'Schweiz', fr: 'Suisse', it: 'Svizzera' },
  regionLabel: { en: 'Canton', de: 'Kanton', fr: 'Canton', it: 'Cantone' },
  regions: CANTONS,
  holidays: (year, region) => (isCanton(region) ? cantonHolidays(year, region) : []),
  holidayNames: HOLIDAY_NAMES,
  laborLaw: CH_LABOR_LAW,
  personalData: {
    postcode: {
      label: { en: 'Swiss postcode', de: 'Schweizer Postleitzahl', fr: 'NPA suisse', it: 'NPA svizzero' },
      error: { en: 'Swiss postcodes have four digits', de: 'Schweizer Postleitzahlen haben vier Ziffern', fr: 'Les NPA suisses ont quatre chiffres', it: 'I NPA svizzeri hanno quattro cifre' },
      normalize: (value) => (/^[1-9]\d{3}$/.test(value.trim()) ? value.trim() : null),
    },
    socialSecurityNumber: {
      label: { en: 'AHV number', de: 'AHV-Nummer', fr: 'Numéro AVS', it: 'Numero AVS' },
      error: { en: 'Not a valid AHV number (756.xxxx.xxxx.xx)', de: 'Keine gültige AHV-Nummer (756.xxxx.xxxx.xx)', fr: 'Numéro AVS non valide (756.xxxx.xxxx.xx)', it: 'Numero AVS non valido (756.xxxx.xxxx.xx)' },
      normalize: normalizeAhv,
    },
    residencePermits: RESIDENCE_PERMITS,
  },
  // Abacus and Bexio, Swiss payroll software: their CSV files (apps/api/src/import-export.service.ts).
  payrollExports: ['abacus', 'bexio'],
  // MWST (ESTV): the rates since 2024, 2018 and 2011.
  vatRates: [
    { from: '2024-01-01', standard: 8.1, reduced: 2.6, accommodation: 3.8 },
    { from: '2018-01-01', standard: 7.7, reduced: 2.5, accommodation: 3.7 },
    { from: '2011-01-01', standard: 8.0, reduced: 2.5, accommodation: 3.8 },
  ],
  defaults: { currency: 'CHF', timeZone: 'Europe/Zurich' },
};
