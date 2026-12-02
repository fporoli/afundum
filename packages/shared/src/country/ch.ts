// Switzerland's country pack: the public holidays of the 26 cantons. Erasable TypeScript; relative imports
// name the `.ts` file.

import { addDays } from '../dates.ts';
import { easterSunday, fixedDate, nthWeekday } from './calendar.ts';
import type { BuiltInHoliday, CountryPack, LaborLaw, Texts } from './types.ts';

export const CANTONS = [
  'AG', 'AI', 'AR', 'BE', 'BL', 'BS', 'FR', 'GE', 'GL', 'GR', 'JU', 'LU', 'NE',
  'NW', 'OW', 'SG', 'SH', 'SO', 'SZ', 'TG', 'TI', 'UR', 'VD', 'VS', 'ZG', 'ZH',
] as const;
export type Canton = (typeof CANTONS)[number];

export function isCanton(value: unknown): value is Canton {
  return typeof value === 'string' && (CANTONS as readonly string[]).includes(value);
}

type HolidayRule = { key: string; date: (year: number) => string; cantons: readonly Canton[] | 'all'; except?: readonly Canton[] };

const ALL: 'all' = 'all';

/**
 * Cantonal public holidays (full days). Compiled from the cantons' published lists; where a
 * holiday applies only in some municipalities of a canton it is left out. Organizations correct
 * or extend it with their own holiday rows, so this is a starting point, not legal advice.
 */
const RULES: readonly HolidayRule[] = [
  { key: 'newYear', date: (y) => fixedDate(y, 1, 1), cantons: ALL },
  { key: 'berchtold', date: (y) => fixedDate(y, 1, 2), cantons: ['AG', 'BE', 'FR', 'GL', 'JU', 'LU', 'NE', 'OW', 'SH', 'SO', 'TG', 'VD', 'ZG', 'ZH'] },
  { key: 'epiphany', date: (y) => fixedDate(y, 1, 6), cantons: ['SZ', 'TI', 'UR'] },
  { key: 'neRepublic', date: (y) => fixedDate(y, 3, 1), cantons: ['NE'] },
  { key: 'stJoseph', date: (y) => fixedDate(y, 3, 19), cantons: ['NW', 'SZ', 'TI', 'UR', 'VS'] },
  { key: 'goodFriday', date: (y) => addDays(easterSunday(y), -2), cantons: ALL, except: ['TI', 'VS'] },
  { key: 'easterMonday', date: (y) => addDays(easterSunday(y), 1), cantons: ALL, except: ['VS'] },
  {
    key: 'naefelserFahrt',
    // First Thursday of April, a week later when that is Maundy Thursday.
    date: (y) => {
      const d = nthWeekday(y, 4, 3, 1);
      return d === addDays(easterSunday(y), -3) ? addDays(d, 7) : d;
    },
    cantons: ['GL'],
  },
  { key: 'labourDay', date: (y) => fixedDate(y, 5, 1), cantons: ['BL', 'BS', 'JU', 'NE', 'SH', 'TG', 'TI', 'ZH'] },
  { key: 'ascension', date: (y) => addDays(easterSunday(y), 39), cantons: ALL },
  { key: 'whitMonday', date: (y) => addDays(easterSunday(y), 50), cantons: ALL, except: ['VS'] },
  { key: 'corpusChristi', date: (y) => addDays(easterSunday(y), 60), cantons: ['AG', 'AI', 'FR', 'JU', 'LU', 'NW', 'OW', 'SO', 'SZ', 'TI', 'UR', 'VS', 'ZG'] },
  { key: 'juIndependence', date: (y) => fixedDate(y, 6, 23), cantons: ['JU'] },
  { key: 'peterPaul', date: (y) => fixedDate(y, 6, 29), cantons: ['TI'] },
  { key: 'nationalDay', date: (y) => fixedDate(y, 8, 1), cantons: ALL },
  { key: 'assumption', date: (y) => fixedDate(y, 8, 15), cantons: ['AG', 'AI', 'FR', 'JU', 'LU', 'NW', 'OW', 'SO', 'SZ', 'TI', 'UR', 'VS', 'ZG'] },
  // Thursday after the first Sunday of September.
  { key: 'genevaFast', date: (y) => addDays(nthWeekday(y, 9, 6, 1), 4), cantons: ['GE'] },
  // Monday after the third Sunday of September.
  { key: 'federalFastMonday', date: (y) => addDays(nthWeekday(y, 9, 6, 3), 1), cantons: ['VD'] },
  { key: 'bruderKlaus', date: (y) => fixedDate(y, 9, 25), cantons: ['OW'] },
  { key: 'allSaints', date: (y) => fixedDate(y, 11, 1), cantons: ['AG', 'AI', 'FR', 'GL', 'JU', 'LU', 'NW', 'OW', 'SG', 'SO', 'SZ', 'TI', 'UR', 'VS', 'ZG'] },
  { key: 'immaculateConception', date: (y) => fixedDate(y, 12, 8), cantons: ['AI', 'FR', 'LU', 'NW', 'OW', 'SZ', 'TI', 'UR', 'VS', 'ZG'] },
  { key: 'christmas', date: (y) => fixedDate(y, 12, 25), cantons: ALL },
  { key: 'stStephen', date: (y) => fixedDate(y, 12, 26), cantons: ALL, except: ['GE', 'JU', 'NE', 'VD', 'VS'] },
  { key: 'genevaRestoration', date: (y) => fixedDate(y, 12, 31), cantons: ['GE'] },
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
    if (applies) out.push({ date: rule.date(year), key: rule.key, fraction: 1 });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * The Working Hours Act (ArG): Überzeit beyond 45 h a week (office, technical and large-retail staff) or 50 h
 * (everyone else), art. 9; at most 170 h a year at 45 h, 140 h at 50 h, art. 12. The checks of rest, breaks, day
 * span, night and Sunday work are apps/api/src/working-time-act.ts.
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
  workingTimeChecks: true,
};

export const CH: CountryPack = {
  code: 'CH',
  name: { en: 'Switzerland', de: 'Schweiz', fr: 'Suisse', it: 'Svizzera' },
  regionLabel: { en: 'Canton', de: 'Kanton', fr: 'Canton', it: 'Cantone' },
  regions: CANTONS,
  holidays: (year, region) => (isCanton(region) ? cantonHolidays(year, region) : []),
  holidayNames: HOLIDAY_NAMES,
  laborLaw: CH_LABOR_LAW,
  defaults: { currency: 'CHF', timeZone: 'Europe/Zurich' },
};
