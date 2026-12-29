/**
 * Germany's rulebooks (`laborLaw.rulebooks`, `../rulebook.ts`; the pattern is ch-rulebooks.ts), compared with the texts
 * on gesetze-im-internet.de on 29 December 2026. The texts follow the law's wording, shortened to what recorded times
 * can show, in the app's spelling (ss). Public holidays are those of the person's Land (`sundayFromHour` of the pack).
 *
 * Young workers: JArbSchG §§ 2, 5, 7 to 9, 11 to 18, 21, 21a. Not looked at: weeks of block school (§ 9 Abs. 1 Nr. 3),
 * lessons in the week's hours (§ 9 Abs. 2), how far from the day's start and end a break lies (§ 11 Abs. 2), the two
 * Saturdays a month that should be free (§ 16 Abs. 2), the day off for work on a holiday (§ 18 Abs. 3), mining,
 * inland shipping (§ 20), dangerous work and piecework, vacation (the pack's `vacation`).
 *
 * Pregnant women and nursing mothers: MuSchG §§ 3 to 6 and 28. Not looked at: the hours agreed as the month's average
 * (§ 4 Abs. 1 Satz 4), miscarriage and the death of the child (§ 3 Abs. 4 and 5: whoever is concerned decides alone, and
 * nobody should have to write it down), a ban by a doctor (§ 16), dangerous work and work alone, women under 18 (their
 * shorter hours are the young workers' rulebook's), school and university.
 */

import type { Rulebook, RulebookBound, RulebookException, RulebookRule, RulebookSpan } from './types.ts';

const gii = (law: string) => (paragraph: string) => `https://www.gesetze-im-internet.de/${law}/__${paragraph}.html`;
const jarbschg = gii('jarbschg');
const muschg = gii('muschg_2018');

const H = 60;
const WEEK = 7;
const SATURDAY = 5;
const YES_NO = [
  { key: 'yes', ask: 'ja', label: { en: 'Yes', de: 'Ja', fr: 'Oui', it: 'Sì' } },
  { key: 'no', ask: 'nein', label: { en: 'No', de: 'Nein', fr: 'Non', it: 'No' } },
] as const;

/** Where a shift may last eleven hours (§ 12), and what § 16 Abs. 2 and § 17 Abs. 2 let work on. */
const LONG_SHIFTS = ['hospitality', 'farm', 'construction'];
const SATURDAYS = ['care', 'retail', 'bakery', 'hairdresser', 'transport', 'farm', 'household', 'hospitality', 'fairground', 'performance', 'sport', 'doctor', 'garage'];
const SUNDAYS = ['care', 'farm', 'household', 'fairground', 'performance', 'sport', 'doctor', 'hospitality'];

/** What holds for children (§ 5), and for the young who still have to go to school full time (§ 2 Abs. 3). */
const lightWork = (suffix: string, who: Pick<RulebookRule, 'ages'>, only: RulebookRule['only']): RulebookRule[] => [
  {
    id: `jarbschg5-3-time${suffix}`, article: '§ 5 Abs. 3 JArbSchG', url: jarbschg('5'), ...who,
    text: 'Kinder dürfen mit leichter und für sie geeigneter Arbeit nicht zwischen 18 und 8 Uhr, nicht vor dem Schulunterricht und nicht während des Schulunterrichts beschäftigt werden.',
    when: [{ startBefore: 8 * H }, { endAfter: 18 * H }],
    only: { ...only, lightWork: ['yes', 'familyFarm'] },
  },
  {
    id: `jarbschg5-3-hours${suffix}`, article: '§ 5 Abs. 3 JArbSchG', url: jarbschg('5'), ...who,
    text: 'Kinder dürfen mit leichter und für sie geeigneter Arbeit nicht mehr als zwei Stunden täglich beschäftigt werden.',
    when: [{ workedOver: 2 * H }],
    only: { ...only, lightWork: ['yes'] },
  },
  {
    id: `jarbschg5-3-farm${suffix}`, article: '§ 5 Abs. 3 JArbSchG', url: jarbschg('5'), ...who,
    text: 'In landwirtschaftlichen Familienbetrieben dürfen Kinder nicht mehr als drei Stunden täglich beschäftigt werden.',
    when: [{ workedOver: 3 * H }],
    only: { ...only, lightWork: ['familyFarm'] },
  },
];

/** What § 21 lifts in an emergency: §§ 8 and 11 to 18. */
const IN_EMERGENCY = [
  'jarbschg8-1-day', 'jarbschg8-1-week', 'jarbschg11-1-30', 'jarbschg11-1-60', 'jarbschg11-2', 'jarbschg12', 'jarbschg12-11', 'jarbschg13', 'jarbschg14-1', 'jarbschg14-4', 'jarbschg14-4-shifts',
  'jarbschg15', 'jarbschg16-1', 'jarbschg17-1', 'jarbschg18-1', 'jarbschg18-2',
];

const YOUNG_WORKERS: Rulebook = {
  key: 'youngWorkers',
  title: { en: 'Young workers', de: 'Jugendliche', fr: 'Jeunes travailleurs', it: 'Giovani lavoratori' },
  source: {
    en: 'Young Workers Protection Act (JArbSchG) §§ 5–21a',
    de: 'Jugendarbeitsschutzgesetz (JArbSchG) §§ 5–21a',
    fr: 'Loi sur la protection des jeunes au travail (JArbSchG) §§ 5–21a',
    it: 'Legge sulla protezione dei giovani lavoratori (JArbSchG) §§ 5–21a',
  },
  asOf: '2026-12-29',
  contextHint: {
    en: 'For example: training as a cook in a restaurant, vocational school on Tuesdays from 8 a.m. (six lessons). Or: training in an office, Fridays end at noon, the other days are half an hour longer.',
    de: 'Zum Beispiel: Ausbildung als Koch im Restaurant, Berufsschule am Dienstag ab 8 Uhr (sechs Unterrichtsstunden). Oder: Ausbildung im Büro, freitags nur bis Mittag, dafür an den anderen Tagen eine halbe Stunde länger.',
    fr: 'Par exemple : formation de cuisinier dans un restaurant, école professionnelle le mardi dès 8 h (six leçons). Ou : formation dans un bureau, le vendredi jusqu’à midi, les autres jours une demi-heure de plus.',
    it: 'Per esempio: formazione di cuoco in un ristorante, scuola professionale il martedì dalle 8 (sei lezioni). Oppure: formazione in ufficio, il venerdì solo fino a mezzogiorno, gli altri giorni mezz’ora in più.',
  },
  underAge: 18,
  reading: 'Der Betrieb ist in Deutschland. "schoolDays" sind nur Tage der Berufsschule, nicht der allgemeinbildenden Schule.',
  night: { fromHour: 20, toHour: 6 },
  circumstances: [
    {
      key: 'sector', kind: 'choice', label: { en: 'Kind of business', de: 'Art des Betriebs', fr: 'Type d’entreprise', it: 'Tipo di azienda' },
      ask: 'In welcher Art Betrieb arbeitet die Person? Auch aus dem Beruf, der Ausbildung oder dem Arbeitsort (Koch: hospitality, Verkauf im Supermarkt: retail, Büro oder Tischlerei: other).',
      options: [
        { key: 'hospitality', ask: 'Gaststättengewerbe: Restaurant, Café, Hotel, Koch, Hotelfach', label: { en: 'Hospitality', de: 'Gaststättengewerbe', fr: 'Hôtellerie-restauration', it: 'Settore alberghiero e della ristorazione' } },
        { key: 'fairground', ask: 'Schaustellergewerbe: Jahrmarkt, Kirmes', label: { en: 'Fairground', de: 'Schaustellergewerbe', fr: 'Forains', it: 'Luna park e fiere' } },
        { key: 'care', ask: 'Krankenhaus, Altenheim, Pflegeheim, Kinderheim', label: { en: 'Hospital, nursing or children’s home', de: 'Krankenhaus, Alten-, Pflege- oder Kinderheim', fr: 'Hôpital, maison de retraite ou foyer pour enfants', it: 'Ospedale, casa di riposo o istituto per bambini' } },
        { key: 'retail', ask: 'Geschäft mit offener Verkaufsstelle, Einzelhandel, Supermarkt, Markt', label: { en: 'Shop or market', de: 'Verkaufsstelle oder Markt', fr: 'Magasin ou marché', it: 'Negozio o mercato' } },
        { key: 'bakery', ask: 'Bäckerei oder Konditorei, auch die Backstube', label: { en: 'Bakery or confectioner’s', de: 'Bäckerei oder Konditorei', fr: 'Boulangerie ou pâtisserie', it: 'Panetteria o pasticceria' } },
        { key: 'hairdresser', ask: 'Friseur', label: { en: 'Hairdresser’s', de: 'Friseurhandwerk', fr: 'Coiffure', it: 'Parrucchiere' } },
        { key: 'farm', ask: 'Landwirtschaft, Tierhaltung', label: { en: 'Farming, keeping animals', de: 'Landwirtschaft, Tierhaltung', fr: 'Agriculture, élevage', it: 'Agricoltura, allevamento' } },
        { key: 'transport', ask: 'Verkehrswesen: Bahn, Bus, Spedition', label: { en: 'Transport', de: 'Verkehrswesen', fr: 'Transports', it: 'Trasporti' } },
        { key: 'household', ask: 'privater Familienhaushalt', label: { en: 'Private household', de: 'Familienhaushalt', fr: 'Ménage privé', it: 'Economia domestica' } },
        { key: 'performance', ask: 'gestaltende Mitwirkung bei Konzert, Theater, Rundfunk, Film- oder Fotoaufnahmen', label: { en: 'Performances, broadcasting, film', de: 'Aufführungen, Rundfunk, Film', fr: 'Spectacles, radio-télévision, film', it: 'Spettacoli, radiotelevisione, film' } },
        { key: 'sport', ask: 'Sport: Sportler bei Sportveranstaltungen, Sportverein', label: { en: 'Sport', de: 'Sport', fr: 'Sport', it: 'Sport' } },
        { key: 'doctor', ask: 'ärztlicher Notdienst', label: { en: 'Emergency medical service', de: 'Ärztlicher Notdienst', fr: 'Service médical d’urgence', it: 'Servizio medico d’urgenza' } },
        { key: 'garage', ask: 'Reparaturwerkstatt für Kraftfahrzeuge', label: { en: 'Car repair shop', de: 'Kfz-Werkstatt', fr: 'Garage automobile', it: 'Officina per autoveicoli' } },
        { key: 'construction', ask: 'Baustelle oder Montagestelle', label: { en: 'Building or assembly site', de: 'Bau- oder Montagestelle', fr: 'Chantier de construction ou de montage', it: 'Cantiere o montaggio' } },
        { key: 'other', ask: 'jeder andere Betrieb: Büro, Industrie, Lager, Verlag (auch Zeitungen austragen), anderes Handwerk', label: { en: 'Other', de: 'Anderer Betrieb', fr: 'Autre entreprise', it: 'Altra azienda' } },
      ],
    },
    {
      key: 'training', kind: 'choice', otherwiseNone: true, label: { en: 'Training', de: 'Ausbildung', fr: 'Formation', it: 'Formazione' },
      ask: 'Macht die Person eine Berufsausbildung oder ein Praktikum der Schule?',
      options: [
        { key: 'apprentice', ask: 'Berufsausbildung, Azubi, Lehre', label: { en: 'Vocational training', de: 'Berufsausbildung', fr: 'Formation professionnelle', it: 'Formazione professionale' } },
        { key: 'internship', ask: 'Betriebspraktikum der Schule (Schülerpraktikum)', label: { en: 'School internship', de: 'Betriebspraktikum der Schule', fr: 'Stage scolaire', it: 'Tirocinio scolastico' } },
        { key: 'none', ask: 'keines davon: Aushilfe, Nebenjob, Ferienjob', label: { en: 'None', de: 'Keine', fr: 'Aucune', it: 'Nessuna' } },
      ],
    },
    {
      key: 'schooling', kind: 'choice', otherwiseNone: true, label: { en: 'Full-time compulsory school', de: 'Vollzeitschulpflicht', fr: 'Scolarité obligatoire à plein temps', it: 'Obbligo scolastico a tempo pieno' },
      ask: 'Unterliegt die Person noch der Vollzeitschulpflicht (neun oder zehn Schuljahre)? Nur wenn der Text davon spricht.',
      options: [
        { key: 'compulsory', ask: 'ja: geht noch in die Haupt-, Real-, Gesamtschule oder ins Gymnasium, 9. oder 10. Klasse', label: { en: 'Not finished', de: 'Noch nicht beendet', fr: 'Pas terminée', it: 'Non terminato' } },
        { key: 'finished', ask: 'nein, beendet', label: { en: 'Finished', de: 'Beendet', fr: 'Terminée', it: 'Terminato' } },
      ],
    },
    {
      key: 'lightWork', kind: 'choice', otherwiseNone: true, label: { en: 'Light work of a child', de: 'Leichte Arbeit eines Kindes', fr: 'Travail léger d’un enfant', it: 'Lavoro leggero di un bambino' },
      ask: 'Ist es leichte, für Kinder geeignete Arbeit mit Einwilligung der Eltern (Zeitungen austragen, Botengänge, Nachhilfe, Babysitten)?',
      options: [
        { key: 'yes', ask: 'ja', label: { en: 'Yes', de: 'Ja', fr: 'Oui', it: 'Sì' } },
        { key: 'familyFarm', ask: 'das Kind hilft auf dem Bauernhof oder im landwirtschaftlichen Betrieb der Eltern mit', label: { en: 'Yes, on the family’s farm', de: 'Ja, im landwirtschaftlichen Familienbetrieb', fr: 'Oui, dans l’exploitation agricole familiale', it: 'Sì, nell’azienda agricola di famiglia' } },
        { key: 'no', ask: 'nein', label: { en: 'No', de: 'Nein', fr: 'Non', it: 'No' } },
      ],
    },
    {
      key: 'holidayJob', kind: 'choice', otherwiseNone: true, label: { en: 'Job in the school holidays', de: 'Ferienjob', fr: 'Travail pendant les vacances scolaires', it: 'Lavoro nelle vacanze scolastiche' },
      ask: 'Arbeitet die Person in den Schulferien (Ferienjob)?', options: YES_NO,
    },
    {
      key: 'schoolDays', kind: 'days', otherwiseNone: true, label: { en: 'Vocational school days', de: 'Berufsschultage', fr: 'Jours d’école professionnelle', it: 'Giorni di scuola professionale' },
      ask: 'An welchen Tagen besucht die Person die Berufsschule?',
    },
    {
      key: 'schoolHours', kind: 'choice', after: 'schoolDays', label: { en: 'Lessons on a school day', de: 'Unterricht am Berufsschultag', fr: 'Leçons un jour d’école', it: 'Lezioni in un giorno di scuola' },
      ask: 'Wie viele Unterrichtsstunden hat ein Berufsschultag?',
      options: [
        { key: 'long', ask: 'mehr als fünf Unterrichtsstunden, ein ganzer Tag', label: { en: 'More than five', de: 'Mehr als fünf', fr: 'Plus de cinq', it: 'Più di cinque' } },
        { key: 'short', ask: 'höchstens fünf Unterrichtsstunden, zum Beispiel ein Vormittag', label: { en: 'Five at most', de: 'Höchstens fünf', fr: 'Cinq au plus', it: 'Al massimo cinque' } },
      ],
    },
    {
      key: 'schoolStart', kind: 'choice', after: 'schoolDays', label: { en: 'Start of vocational school', de: 'Beginn der Berufsschule', fr: 'Début de l’école professionnelle', it: 'Inizio della scuola professionale' },
      ask: 'Wann beginnt der Unterricht der Berufsschule?',
      options: [
        { key: 'early', ask: 'vor 9 Uhr', label: { en: 'Before 9 a.m.', de: 'Vor 9 Uhr', fr: 'Avant 9 h', it: 'Prima delle 9' } },
        { key: 'late', ask: 'um 9 Uhr oder später', label: { en: '9 a.m. or later', de: 'Ab 9 Uhr', fr: 'Dès 9 h', it: 'Dalle 9' } },
      ],
    },
    {
      key: 'twoSchoolDays', kind: 'choice', otherwiseNone: true, label: { en: 'Two long school days a week', de: 'Zwei lange Berufsschultage in der Woche', fr: 'Deux longs jours d’école par semaine', it: 'Due lunghi giorni di scuola alla settimana' },
      ask: 'Hat die Person in einer Woche zwei Berufsschultage?', options: YES_NO,
    },
    {
      key: 'distribution', kind: 'choice', label: { en: 'How the 40 hours are spread', de: 'Verteilung der Arbeitszeit', fr: 'Répartition des heures', it: 'Ripartizione dell’orario' },
      ask: 'Ist die Arbeitszeit ungleich auf die Tage verteilt?',
      options: [
        { key: 'shortDays', ask: 'an einzelnen Tagen der Woche wird weniger als acht Stunden gearbeitet, dafür an anderen länger (kurzer Freitag)', label: { en: 'Shorter on some days of the week', de: 'An einzelnen Tagen der Woche kürzer', fr: 'Plus courte certains jours de la semaine', it: 'Più breve in alcuni giorni della settimana' } },
        { key: 'bridge', ask: 'Brückentage um Feiertage werden vor- oder nachgearbeitet', label: { en: 'Making up for days off around holidays', de: 'Brückentage werden eingearbeitet', fr: 'Compensation de ponts', it: 'Recupero di ponti festivi' } },
        { key: 'none', ask: 'nein, gleichmässig: jeden Tag gleich lang', label: { en: 'Not spread', de: 'Keine andere Verteilung', fr: 'Aucune répartition particulière', it: 'Nessuna ripartizione particolare' } },
      ],
    },
    {
      key: 'agreement', kind: 'choice', otherwiseNone: true, label: { en: 'Collective agreement with other hours for the young', de: 'Tarifvertrag mit anderen Regeln für Jugendliche', fr: 'Convention collective avec d’autres règles pour les jeunes', it: 'Contratto collettivo con altre regole per i giovani' },
      ask: 'Sagt der Text, dass ein Tarifvertrag (oder eine Betriebsvereinbarung darauf) für Jugendliche andere Arbeitszeiten, Pausen oder freie Tage zulässt?', options: YES_NO,
    },
    {
      key: 'harvest', kind: 'choice', otherwiseNone: true, label: { en: 'Harvest or season', de: 'Erntezeit oder Saison', fr: 'Récolte ou saison', it: 'Raccolto o stagione' },
      ask: 'Ist es Erntezeit in der Landwirtschaft oder Saison im Gaststätten- oder Schaustellergewerbe?', options: YES_NO,
    },
    {
      key: 'shifts', kind: 'choice', otherwiseNone: true, label: { en: 'Business with several shifts', de: 'Mehrschichtiger Betrieb', fr: 'Entreprise à plusieurs équipes', it: 'Azienda a più turni' },
      ask: 'Arbeitet der Betrieb in mehreren Schichten (Frühschicht, Spätschicht)?', options: YES_NO,
    },
    {
      key: 'waiting', kind: 'choice', otherwiseNone: true, label: { en: 'Notified because of bus and train times', de: 'Wegen der Verkehrsverbindung angezeigt', fr: 'Annoncé en raison des horaires de transport', it: 'Notificato per gli orari dei trasporti' },
      ask: 'Hat der Betrieb der Aufsichtsbehörde angezeigt, dass früher oder später gearbeitet wird, um Wartezeiten auf Bus oder Bahn zu vermeiden?', options: YES_NO,
    },
    {
      key: 'heat', kind: 'choice', otherwiseNone: true, label: { en: 'Exceptional heat at work', de: 'Aussergewöhnliche Hitze bei der Arbeit', fr: 'Chaleur exceptionnelle au travail', it: 'Calore eccezionale sul lavoro' },
      ask: 'Ist die Person bei der Arbeit in aussergewöhnlichem Mass der Hitze ausgesetzt, und ist warme Jahreszeit?', options: YES_NO,
    },
    {
      key: 'course', kind: 'days', otherwiseNone: true, label: { en: 'Training outside the business', de: 'Ausserbetriebliche Ausbildung', fr: 'Formation hors de l’entreprise', it: 'Formazione fuori dall’azienda' },
      ask: 'An welchen Tagen war eine ausserbetriebliche Ausbildungsmassnahme (Lehrgang, überbetriebliche Unterweisung)?',
    },
    {
      key: 'emergency', kind: 'days', otherwiseNone: true, label: { en: 'Emergency', de: 'Notfall', fr: 'Situation d’urgence', it: 'Emergenza' },
      ask: 'An welchen Tagen war die Arbeit wegen eines Notfalls unaufschiebbar (Hochwasser, Brand, Sturm)? Viel Arbeit oder Personalmangel ist kein Notfall. Nennt der Text ein solches Ereignis, aber keine Tage: "all".',
    },
  ],
  rules: [
    {
      id: 'jarbschg5-1', article: '§ 5 Abs. 1 JArbSchG', url: jarbschg('5'), ages: { under: 15 },
      text: 'Die Beschäftigung von Kindern (wer noch nicht 15 Jahre alt ist, § 2 Abs. 1) ist verboten.',
      when: [{}],
    },
    {
      id: 'jarbschg5-1-school', article: '§ 2 Abs. 3 und § 5 Abs. 1 JArbSchG', url: jarbschg('2'), ages: { from: 15 },
      text: 'Auf Jugendliche, die der Vollzeitschulpflicht unterliegen, finden die für Kinder geltenden Vorschriften Anwendung: Ihre Beschäftigung ist verboten.',
      when: [{}],
      only: { schooling: ['compulsory'] },
    },
    ...lightWork('', { ages: { under: 15 } }, {}),
    ...lightWork('-school', { ages: { from: 15 } }, { schooling: ['compulsory'], holidayJob: { not: ['yes'] } }),
    {
      id: 'jarbschg7-2', article: '§ 5 Abs. 2 und § 7 Nr. 2 JArbSchG', url: jarbschg('7'),
      text: 'Im Betriebspraktikum während der Vollzeitschulpflicht dürfen Kinder nur mit leichten und für sie geeigneten Tätigkeiten bis zu sieben Stunden täglich und 35 Stunden wöchentlich beschäftigt werden.',
      when: [{ workedOver: 7 * H }, { weekWorkedOver: 35 * H }],
      only: { training: ['internship'] },
    },
    {
      id: 'jarbschg8-1-day', article: '§ 8 Abs. 1 JArbSchG', url: jarbschg('8'),
      text: 'Jugendliche dürfen nicht mehr als acht Stunden täglich beschäftigt werden.',
      when: [{ workedOver: 8 * H }],
    },
    {
      id: 'jarbschg8-1-week', article: '§ 8 Abs. 1 JArbSchG', url: jarbschg('8'),
      text: 'Jugendliche dürfen nicht mehr als 40 Stunden wöchentlich beschäftigt werden. Die Berufsschule wird angerechnet (§ 9 Abs. 2).',
      when: [{ weekWorkedOver: 40 * H }],
    },
    {
      id: 'jarbschg9-1-1', article: '§ 9 Abs. 1 Nr. 1 JArbSchG', url: jarbschg('9'),
      text: 'Der Arbeitgeber darf den Jugendlichen nicht vor einem vor 9 Uhr beginnenden Berufsschulunterricht beschäftigen.',
      when: [{ startBefore: 9 * H }],
      only: { schoolDays: 'day', schoolStart: ['early'] },
    },
    {
      id: 'jarbschg9-1-2', article: '§ 9 Abs. 1 Nr. 2 JArbSchG', url: jarbschg('9'),
      text: 'Der Arbeitgeber darf den Jugendlichen nicht an einem Berufsschultag mit mehr als fünf Unterrichtsstunden von mindestens je 45 Minuten beschäftigen, einmal in der Woche.',
      when: [{}],
      only: { schoolDays: 'day', schoolHours: ['long'] },
    },
    {
      id: 'jarbschg11-1-30', article: '§ 11 Abs. 1 Nr. 1 JArbSchG', url: jarbschg('11'),
      text: 'Die Ruhepausen müssen mindestens 30 Minuten betragen bei einer Arbeitszeit von mehr als viereinhalb bis zu sechs Stunden. Als Ruhepause gilt nur eine Arbeitsunterbrechung von mindestens 15 Minuten.',
      when: [{ workedOver: 4.5 * H, workedUpTo: 6 * H, breaksUnder: { minutes: 30, part: 15 } }],
    },
    {
      id: 'jarbschg11-1-60', article: '§ 11 Abs. 1 Nr. 2 JArbSchG', url: jarbschg('11'),
      text: 'Die Ruhepausen müssen mindestens 60 Minuten betragen bei einer Arbeitszeit von mehr als sechs Stunden. Als Ruhepause gilt nur eine Arbeitsunterbrechung von mindestens 15 Minuten.',
      when: [{ workedOver: 6 * H, breaksUnder: { minutes: 60, part: 15 } }],
    },
    {
      id: 'jarbschg11-2', article: '§ 11 Abs. 2 JArbSchG', url: jarbschg('11'),
      text: 'Länger als viereinhalb Stunden hintereinander dürfen Jugendliche nicht ohne Ruhepause beschäftigt werden.',
      when: [{ stretchOver: { minutes: 4.5 * H, part: 15 } }],
    },
    {
      id: 'jarbschg12', article: '§ 12 JArbSchG', url: jarbschg('12'),
      text: 'Die Schichtzeit (tägliche Arbeitszeit mit den Ruhepausen, § 4 Abs. 2) darf zehn Stunden nicht überschreiten.',
      when: [{ spanOver: 10 * H }],
      only: { sector: { not: LONG_SHIFTS } },
    },
    {
      id: 'jarbschg12-11', article: '§ 12 JArbSchG', url: jarbschg('12'),
      text: 'Im Gaststättengewerbe, in der Landwirtschaft, in der Tierhaltung und auf Bau- und Montagestellen darf die Schichtzeit elf Stunden nicht überschreiten.',
      when: [{ spanOver: 11 * H }],
      only: { sector: LONG_SHIFTS },
    },
    {
      id: 'jarbschg13', article: '§ 13 JArbSchG', url: jarbschg('13'),
      text: 'Nach Beendigung der täglichen Arbeitszeit dürfen Jugendliche nicht vor Ablauf einer ununterbrochenen Freizeit von mindestens zwölf Stunden beschäftigt werden.',
      when: [{ restUnder: 12 * H }],
    },
    {
      id: 'jarbschg14-1', article: '§ 14 Abs. 1 JArbSchG', url: jarbschg('14'),
      text: 'Jugendliche dürfen nur in der Zeit von 6 bis 20 Uhr beschäftigt werden.',
      when: [{ night: true }],
    },
    {
      id: 'jarbschg14-4', article: '§ 14 Abs. 4 JArbSchG', url: jarbschg('14'),
      text: 'An dem einem Berufsschultag unmittelbar vorangehenden Tag dürfen Jugendliche auch im Gaststätten- und Schaustellergewerbe und in der Landwirtschaft nicht nach 20 Uhr beschäftigt werden, wenn der Unterricht am Berufsschultag vor 9 Uhr beginnt.',
      when: [{ endAfter: 20 * H }],
      only: { sector: ['hospitality', 'fairground', 'farm'], schoolDays: 'nextDay', schoolStart: ['early'] },
    },
    {
      id: 'jarbschg14-4-shifts', article: '§ 14 Abs. 4 JArbSchG', url: jarbschg('14'),
      text: 'An dem einem Berufsschultag unmittelbar vorangehenden Tag dürfen Jugendliche auch in mehrschichtigen Betrieben nicht nach 20 Uhr beschäftigt werden, wenn der Unterricht am Berufsschultag vor 9 Uhr beginnt.',
      when: [{ endAfter: 20 * H }],
      only: { sector: { not: ['hospitality', 'fairground', 'farm'] }, shifts: ['yes'], schoolDays: 'nextDay', schoolStart: ['early'] },
    },
    {
      id: 'jarbschg15', article: '§ 15 JArbSchG', url: jarbschg('15'),
      text: 'Jugendliche dürfen nur an fünf Tagen in der Woche beschäftigt werden. Nach Arbeit am Samstag oder Sonntag ist ein anderer berufsschulfreier Arbeitstag derselben Woche frei (§§ 16 Abs. 3, 17 Abs. 3).',
      when: [{ weekDaysOver: 5 }],
    },
    {
      id: 'jarbschg16-1', article: '§ 16 Abs. 1 JArbSchG', url: jarbschg('16'),
      text: 'An Samstagen dürfen Jugendliche nicht beschäftigt werden.',
      when: [{ weekdays: [SATURDAY] }],
    },
    {
      id: 'jarbschg17-1', article: '§ 17 Abs. 1 und § 18 Abs. 1 JArbSchG', url: jarbschg('17'),
      text: 'An Sonntagen und an gesetzlichen Feiertagen dürfen Jugendliche nicht beschäftigt werden.',
      when: [{ sunday: true }],
    },
    {
      id: 'jarbschg18-1', article: '§ 18 Abs. 1 JArbSchG', url: jarbschg('18'),
      text: 'Am 24. und 31. Dezember nach 14 Uhr dürfen Jugendliche nicht beschäftigt werden.',
      when: [{ dates: ['12-24', '12-31'], endAfter: 14 * H }],
    },
    {
      id: 'jarbschg18-2', article: '§ 18 Abs. 2 JArbSchG', url: jarbschg('18'),
      text: 'Auch wo an Feiertagen gearbeitet werden darf, ist die Beschäftigung Jugendlicher am 25. Dezember, am 1. Januar, am ersten Osterfeiertag und am 1. Mai nicht zulässig.',
      when: [{ dates: ['12-25', '01-01', '05-01', 'easter'] }],
    },
  ],
  exceptions: ([
    {
      id: 'jarbschg5-2', article: '§ 5 Abs. 2 JArbSchG', url: jarbschg('5'),
      text: 'Das Verbot gilt nicht für die Beschäftigung von Kindern im Rahmen des Betriebspraktikums während der Vollzeitschulpflicht.',
      if: { training: ['internship'] },
      lifts: { 'jarbschg5-1': [{}], 'jarbschg5-1-school': [{}] },
    },
    {
      id: 'jarbschg5-3', article: '§ 5 Abs. 3 JArbSchG', url: jarbschg('5'),
      text: 'Das Verbot gilt nicht für die Beschäftigung von Kindern über 13 Jahre mit Einwilligung des Personensorgeberechtigten, soweit sie leicht und für Kinder geeignet ist: höchstens zwei Stunden täglich, in landwirtschaftlichen Familienbetrieben drei, nicht zwischen 18 und 8 Uhr und nicht vor oder während des Schulunterrichts.',
      if: { lightWork: ['yes', 'familyFarm'] },
      lifts: { 'jarbschg5-1': [{ ages: { from: 13 } }], 'jarbschg5-1-school': [{}] },
      more: true,
    },
    {
      id: 'jarbschg5-4', article: '§ 5 Abs. 4 JArbSchG', url: jarbschg('5'),
      text: 'Das Verbot gilt nicht für die Beschäftigung von Jugendlichen, die der Vollzeitschulpflicht unterliegen, während der Schulferien für höchstens vier Wochen im Kalenderjahr.',
      if: { holidayJob: ['yes'] },
      lifts: { 'jarbschg5-1-school': [{}] },
      more: true,
    },
    {
      id: 'jarbschg6', article: '§ 6 JArbSchG', url: jarbschg('6'),
      text: 'Die Aufsichtsbehörde kann auf Antrag bewilligen, dass Kinder bei Theatervorstellungen, Musikaufführungen und anderen Aufführungen, bei Werbeveranstaltungen und bei Aufnahmen gestaltend mitwirken; die Bewilligung nennt die erlaubten Zeiten.',
      if: { sector: ['performance'] },
      lifts: { 'jarbschg5-1': [{}], 'jarbschg5-1-school': [{}] },
      more: true,
    },
    {
      id: 'jarbschg7-1', article: '§ 7 JArbSchG', url: jarbschg('7'),
      text: 'Kinder, die der Vollzeitschulpflicht nicht mehr unterliegen, dürfen im Berufsausbildungsverhältnis beschäftigt werden.',
      if: { training: ['apprentice'], schooling: { not: ['compulsory'] } },
      lifts: { 'jarbschg5-1': [{}] },
    },
    {
      id: 'jarbschg7-light', article: '§ 7 Nr. 2 JArbSchG', url: jarbschg('7'),
      text: 'Kinder, die der Vollzeitschulpflicht nicht mehr unterliegen, dürfen ausserhalb eines Berufsausbildungsverhältnisses nur mit leichten und für sie geeigneten Tätigkeiten bis zu sieben Stunden täglich und 35 Stunden wöchentlich beschäftigt werden.',
      if: { schooling: ['finished'] },
      lifts: { 'jarbschg5-1': [{ dayWorked: 7 * H, weekWorked: 35 * H }] },
      more: true,
    },
    {
      id: 'jarbschg8-2', article: '§ 8 Abs. 2 JArbSchG', url: jarbschg('8'),
      text: 'Wird in Verbindung mit Feiertagen an Werktagen nicht gearbeitet, so darf die ausfallende Arbeitszeit auf fünf zusammenhängende Wochen verteilt werden, wenn die Wochenarbeitszeit in ihrem Durchschnitt 40 Stunden nicht überschreitet. Die tägliche Arbeitszeit darf achteinhalb Stunden nicht überschreiten.',
      if: { distribution: ['bridge'] },
      lifts: { 'jarbschg8-1-day': [{ dayWorked: 8.5 * H }], 'jarbschg8-1-week': [{ dayWorked: 8.5 * H }] },
      more: true,
    },
    {
      id: 'jarbschg8-2a', article: '§ 8 Abs. 2a JArbSchG', url: jarbschg('8'),
      text: 'Wenn an einzelnen Werktagen die Arbeitszeit auf weniger als acht Stunden verkürzt ist, können Jugendliche an den übrigen Werktagen derselben Woche achteinhalb Stunden beschäftigt werden.',
      if: { distribution: ['shortDays'] },
      lifts: { 'jarbschg8-1-day': [{ dayWorked: 8.5 * H }] },
    },
    {
      id: 'jarbschg8-3', article: '§ 8 Abs. 3 JArbSchG', url: jarbschg('8'),
      text: 'In der Landwirtschaft dürfen Jugendliche über 16 Jahre während der Erntezeit nicht mehr als neun Stunden täglich und nicht mehr als 85 Stunden in der Doppelwoche beschäftigt werden.',
      if: { sector: ['farm'], harvest: ['yes'] },
      lifts: { 'jarbschg8-1-day': [{ ages: { from: 16 }, dayWorked: 9 * H }], 'jarbschg8-1-week': [{ ages: { from: 16 }, dayWorked: 9 * H }] },
      more: true,
    },
    {
      id: 'jarbschg21a-1-1', article: '§ 21a Abs. 1 Nr. 1 JArbSchG', url: jarbschg('21a'),
      text: 'Ein Tarifvertrag oder eine Betriebsvereinbarung auf seiner Grundlage kann zulassen, die Arbeitszeit bis zu neun Stunden täglich, 44 Stunden wöchentlich und bis zu fünfeinhalb Tagen in der Woche anders zu verteilen, wenn sie im Durchschnitt von zwei Monaten 40 Stunden wöchentlich beträgt.',
      if: { agreement: ['yes'] },
      lifts: { 'jarbschg8-1-day': [{ dayWorked: 9 * H }], 'jarbschg8-1-week': [{ weekWorked: 44 * H }], jarbschg15: [{ weekWorked: 44 * H }] },
      more: true,
    },
    {
      id: 'jarbschg9-1-2-second', article: '§ 9 Abs. 1 Nr. 2 JArbSchG', url: jarbschg('9'),
      text: 'Das Verbot gilt einmal in der Woche: Am zweiten Berufsschultag derselben Woche darf nach dem Unterricht gearbeitet werden.',
      if: { twoSchoolDays: ['yes'] },
      lifts: { 'jarbschg9-1-2': [{}] },
      more: true,
    },
    {
      id: 'jarbschg21a-1-2', article: '§ 21a Abs. 1 Nr. 2 JArbSchG', url: jarbschg('21a'),
      text: 'Ein Tarifvertrag oder eine Betriebsvereinbarung auf seiner Grundlage kann zulassen, die Ruhepausen bei mehr als sechs Stunden bis zu 15 Minuten zu kürzen und die Lage der Pausen anders zu bestimmen.',
      if: { agreement: ['yes'] },
      lifts: { 'jarbschg11-1-60': [{ dayBreaks: 45 }], 'jarbschg11-2': [{}] },
      more: true,
    },
    {
      id: 'jarbschg21a-1-3', article: '§ 21a Abs. 1 Nr. 3 JArbSchG', url: jarbschg('21a'),
      text: 'Ein Tarifvertrag oder eine Betriebsvereinbarung auf seiner Grundlage kann zulassen, die Schichtzeit bis zu einer Stunde täglich zu verlängern.',
      if: { agreement: ['yes'] },
      lifts: { jarbschg12: [{ daySpan: 11 * H }], 'jarbschg12-11': [{ daySpan: 12 * H }] },
      more: true,
    },
    {
      id: 'jarbschg14-2-1', article: '§ 14 Abs. 2 Nr. 1 JArbSchG', url: jarbschg('14'),
      text: 'Jugendliche über 16 Jahre dürfen im Gaststätten- und Schaustellergewerbe bis 22 Uhr beschäftigt werden.',
      if: { sector: ['hospitality', 'fairground'] },
      lifts: { 'jarbschg14-1': [{ ages: { from: 16 }, earliestStart: 6 * H, latestEnd: 22 * H }] },
    },
    {
      id: 'jarbschg14-2-2', article: '§ 14 Abs. 2 Nr. 2 JArbSchG', url: jarbschg('14'),
      text: 'Jugendliche über 16 Jahre dürfen in mehrschichtigen Betrieben bis 23 Uhr beschäftigt werden.',
      if: { shifts: ['yes'] },
      lifts: { 'jarbschg14-1': [{ ages: { from: 16 }, earliestStart: 6 * H, latestEnd: 23 * H }] },
    },
    {
      id: 'jarbschg14-2-3', article: '§ 14 Abs. 2 Nr. 3 JArbSchG', url: jarbschg('14'),
      text: 'Jugendliche über 16 Jahre dürfen in der Landwirtschaft ab 5 Uhr oder bis 21 Uhr beschäftigt werden.',
      if: { sector: ['farm'] },
      lifts: { 'jarbschg14-1': [{ ages: { from: 16 }, earliestStart: 5 * H, latestEnd: 21 * H }] },
    },
    {
      id: 'jarbschg14-2-4', article: '§ 14 Abs. 2 Nr. 4 und Abs. 3 JArbSchG', url: jarbschg('14'),
      text: 'Jugendliche über 16 Jahre dürfen in Bäckereien und Konditoreien ab 5 Uhr, über 17 Jahre in Bäckereien ab 4 Uhr beschäftigt werden.',
      if: { sector: ['bakery'] },
      lifts: { 'jarbschg14-1': [{ ages: { from: 17 }, earliestStart: 4 * H, latestEnd: 20 * H }, { ages: { from: 16 }, earliestStart: 5 * H, latestEnd: 20 * H }] },
    },
    {
      id: 'jarbschg14-5', article: '§ 14 Abs. 5 JArbSchG', url: jarbschg('14'),
      text: 'Nach vorheriger Anzeige an die Aufsichtsbehörde dürfen Jugendliche bis 21 Uhr beschäftigt werden, wo die übliche Arbeitszeit aus verkehrstechnischen Gründen nach 20 Uhr endet, soweit sie hierdurch unnötige Wartezeiten vermeiden können.',
      if: { waiting: ['yes'] },
      lifts: { 'jarbschg14-1': [{ earliestStart: 6 * H, latestEnd: 21 * H }] },
      more: true,
    },
    {
      id: 'jarbschg14-5-shifts', article: '§ 14 Abs. 5 JArbSchG', url: jarbschg('14'),
      text: 'Nach vorheriger Anzeige an die Aufsichtsbehörde dürfen in mehrschichtigen Betrieben Jugendliche über 16 Jahre ab 5.30 Uhr oder bis 23.30 Uhr beschäftigt werden, soweit sie hierdurch unnötige Wartezeiten vermeiden können.',
      if: { waiting: ['yes'], shifts: ['yes'] },
      lifts: { 'jarbschg14-1': [{ ages: { from: 16 }, earliestStart: 5.5 * H, latestEnd: 23.5 * H }] },
      more: true,
    },
    {
      id: 'jarbschg14-6', article: '§ 14 Abs. 6 JArbSchG', url: jarbschg('14'),
      text: 'Jugendliche dürfen in Betrieben, in denen die Beschäftigten in aussergewöhnlichem Grade der Einwirkung von Hitze ausgesetzt sind, in der warmen Jahreszeit ab 5 Uhr beschäftigt werden.',
      if: { heat: ['yes'] },
      lifts: { 'jarbschg14-1': [{ earliestStart: 5 * H, latestEnd: 20 * H }] },
    },
    {
      id: 'jarbschg14-7', article: '§ 14 Abs. 7 JArbSchG', url: jarbschg('14'),
      text: 'Jugendliche dürfen bei Musikaufführungen, Theatervorstellungen und anderen Aufführungen, bei Aufnahmen im Rundfunk, auf Ton- und Bildträger sowie bei Film- und Fotoaufnahmen bis 23 Uhr gestaltend mitwirken, ebenso als Sportler bei Sportveranstaltungen. Danach dürfen sie nicht vor Ablauf einer ununterbrochenen Freizeit von mindestens 14 Stunden beschäftigt werden.',
      if: { sector: ['performance', 'sport'] },
      lifts: { 'jarbschg14-1': [{ earliestStart: 6 * H, latestEnd: 23 * H, restAfter: 14 * H }] },
      more: true,
    },
    {
      id: 'jarbschg16-2', article: '§ 16 Abs. 2 JArbSchG', url: jarbschg('16'),
      text: 'Zulässig ist die Beschäftigung an Samstagen in Krankenanstalten und Heimen, in offenen Verkaufsstellen, Bäckereien und Konditoreien, im Friseurhandwerk und im Marktverkehr, im Verkehrswesen, in Landwirtschaft und Tierhaltung, im Familienhaushalt, im Gaststätten- und Schaustellergewerbe, bei Aufführungen und Aufnahmen, beim Sport, im ärztlichen Notdienst und in Reparaturwerkstätten für Kraftfahrzeuge. Mindestens zwei Samstage im Monat sollen beschäftigungsfrei bleiben.',
      if: { sector: SATURDAYS },
      lifts: { 'jarbschg16-1': [{}] },
    },
    {
      id: 'jarbschg16-2-8', article: '§ 16 Abs. 2 Nr. 8 JArbSchG', url: jarbschg('16'),
      text: 'Zulässig ist die Beschäftigung Jugendlicher an Samstagen bei ausserbetrieblichen Ausbildungsmassnahmen.',
      if: { course: 'day' },
      lifts: { 'jarbschg16-1': [{}] },
    },
    {
      id: 'jarbschg21a-1-4', article: '§ 21a Abs. 1 Nr. 4 JArbSchG', url: jarbschg('21a'),
      text: 'Ein Tarifvertrag oder eine Betriebsvereinbarung auf seiner Grundlage kann zulassen, Jugendliche an 26 Samstagen im Jahr oder an jedem Samstag zu beschäftigen, wenn sie statt dessen an einem anderen Werktag derselben Woche freigestellt werden.',
      if: { agreement: ['yes'] },
      lifts: { 'jarbschg16-1': [{}] },
      more: true,
    },
    {
      id: 'jarbschg17-2', article: '§ 17 Abs. 2 und § 18 Abs. 2 JArbSchG', url: jarbschg('17'),
      text: 'Zulässig ist die Beschäftigung an Sonn- und Feiertagen in Krankenanstalten und Heimen, in Landwirtschaft und Tierhaltung mit naturnotwendigen Arbeiten, im Familienhaushalt bei Aufnahme in die häusliche Gemeinschaft, im Schaustellergewerbe, bei Aufführungen und Direktsendungen, beim Sport, im ärztlichen Notdienst und im Gaststättengewerbe. Jeder zweite Sonntag soll, mindestens zwei Sonntage im Monat müssen beschäftigungsfrei bleiben.',
      if: { sector: SUNDAYS },
      lifts: { 'jarbschg17-1': [{ freeSundaysPerMonth: 2 }] },
      more: true,
    },
    {
      id: 'jarbschg21a-1-6', article: '§ 21a Abs. 1 Nr. 6 JArbSchG', url: jarbschg('21a'),
      text: 'Ein Tarifvertrag oder eine Betriebsvereinbarung auf seiner Grundlage kann zulassen, Jugendliche im Gaststätten- und Schaustellergewerbe sowie in der Landwirtschaft während der Saison oder der Erntezeit an drei Sonntagen im Monat zu beschäftigen.',
      if: { agreement: ['yes'], sector: ['hospitality', 'fairground', 'farm'], harvest: ['yes'] },
      lifts: { 'jarbschg17-1': [{ sundaysOnlyPerMonth: 3 }] },
      more: true,
    },
    {
      id: 'jarbschg21-1', article: '§ 21 JArbSchG', url: jarbschg('21'),
      text: 'Die §§ 8 und 11 bis 18 finden keine Anwendung auf die Beschäftigung Jugendlicher mit vorübergehenden und unaufschiebbaren Arbeiten in Notfällen, soweit erwachsene Beschäftigte nicht zur Verfügung stehen. Mehrarbeit ist innerhalb der folgenden drei Wochen auszugleichen.',
      if: { emergency: 'day' },
      lifts: Object.fromEntries(IN_EMERGENCY.map((id) => [id, [{}]])),
      more: true,
    },
  ] satisfies RulebookException[]),
};

/** So many days from the due date; where only the birth is known, from that. */
const due = (days: number): RulebookBound => ({ date: 'dueDate', orDate: 'birthDate', days });
/** So many days from the due date itself. */
const told = (days: number): RulebookBound => ({ date: 'dueDate', days });
/** So many days from the birth; once the due date is past and no birth is told, that is unclear. */
const birth = (days: number): RulebookBound => ({ date: 'birthDate', expected: 'dueDate', days });
const PREGNANT: RulebookSpan = { from: due(-40 * WEEK), until: birth(0) };
const NURSING: RulebookSpan = { from: birth(0), only: { nursing: ['yes'] } };

const MATERNITY: Rulebook = {
  key: 'maternity',
  title: { en: 'Pregnant women and nursing mothers', de: 'Schwangere und Stillende', fr: 'Femmes enceintes et mères qui allaitent', it: 'Donne incinte e madri che allattano' },
  source: {
    en: 'Maternity Protection Act (MuSchG) §§ 3–6 and 28',
    de: 'Mutterschutzgesetz (MuSchG) §§ 3–6 und 28',
    fr: 'Loi sur la protection de la maternité (MuSchG) §§ 3–6 et 28',
    it: 'Legge sulla protezione della maternità (MuSchG) §§ 3–6 e 28',
  },
  asOf: '2026-12-29',
  contextHint: {
    en: 'For example: due on 14 March 2027, wants to work until the birth and has said so. Or: due on 10 November 2026, gave birth to twins on 3 November 2026, nursing.',
    de: 'Zum Beispiel: Entbindungstermin 14. März 2027, will bis zur Geburt arbeiten und hat das erklärt. Oder: Termin 10. November 2026, am 3. November 2026 Zwillinge bekommen, stillt.',
    fr: 'Par exemple : terme prévu le 14 mars 2027, souhaite travailler jusqu’à la naissance et l’a déclaré. Ou : terme le 10 novembre 2026, jumeaux nés le 3 novembre 2026, allaite.',
    it: 'Per esempio: parto previsto il 14 marzo 2027, vuole lavorare fino al parto e lo ha dichiarato. Oppure: termine il 10 novembre 2026, gemelli nati il 3 novembre 2026, allatta.',
  },
  note: {
    en: 'Only write what the woman has told herself, and no diagnosis. After a miscarriage or the death of the child other rules apply: do not write it here. What is saved is deleted automatically one year after the birth or due date.',
    de: 'Nur eintragen, was die Frau selbst mitgeteilt hat, und keine Diagnose. Nach einer Fehlgeburt oder dem Tod des Kindes gelten andere Regeln: das hier nicht eintragen. Gespeichertes wird ein Jahr nach der Geburt oder dem Geburtstermin automatisch gelöscht.',
    fr: 'N’indiquer que ce que la femme a communiqué elle-même, sans diagnostic. Après une fausse couche ou le décès de l’enfant, d’autres règles s’appliquent : ne pas l’écrire ici. Les données enregistrées sont supprimées automatiquement un an après l’accouchement ou le terme prévu.',
    it: 'Indicare solo ciò che la donna ha comunicato personalmente, senza diagnosi. Dopo un aborto spontaneo o la morte del bambino valgono altre regole: non scriverlo qui. I dati salvati vengono eliminati automaticamente un anno dopo il parto o la data prevista.',
  },
  told: { dates: ['birthDate', 'dueDate'], days: 365 },
  reading: 'Der Betrieb ist in Deutschland.',
  night: { fromHour: 20, toHour: 6 },
  circumstances: [
    {
      key: 'dueDate', kind: 'date', label: { en: 'Due date', de: 'Entbindungstermin', fr: 'Terme prévu', it: 'Data prevista del parto' },
      ask: 'Der voraussichtliche Tag der Entbindung (Entbindungstermin, ET, erwartet das Kind am ...). Nicht der Tag, an dem das Kind schon geboren ist, und nicht der Beginn von Mutterschutz oder Elternzeit.',
    },
    {
      key: 'birthDate', kind: 'date', otherwiseNone: true, label: { en: 'Birth', de: 'Entbindung', fr: 'Accouchement', it: 'Parto' },
      ask: 'Der Tag, an dem das Kind geboren wurde. Nur wenn die Geburt schon war.',
    },
    {
      key: 'birthKind', kind: 'choice', after: 'birthDate', label: { en: 'Premature or multiple birth, or disability of the child', de: 'Frühgeburt, Mehrlinge oder Behinderung des Kindes', fr: 'Naissance prématurée ou multiple, ou handicap de l’enfant', it: 'Parto prematuro o plurimo, o disabilità del bambino' },
      ask: 'War es eine Frühgeburt oder eine Mehrlingsgeburt, oder hat sie wegen einer Behinderung des Kindes die längere Schutzfrist beantragt? Ein Kaiserschnitt zählt nicht. Steht davon nichts im Text, lass die Angabe weg.',
      options: [
        { key: 'special', ask: 'Frühgeburt, Zwillinge, Mehrlinge oder verlängerte Schutzfrist beantragt', label: { en: 'Yes', de: 'Ja', fr: 'Oui', it: 'Sì' } },
        { key: 'normal', ask: 'ausdrücklich nichts davon, normale Geburt, ein Kind', label: { en: 'No', de: 'Nein', fr: 'Non', it: 'No' } },
      ],
    },
    {
      key: 'nursing', kind: 'choice', after: 'birthDate', label: { en: 'Nursing', de: 'Stillen', fr: 'Allaitement', it: 'Allattamento' },
      ask: 'Bekommt das geborene Kind Muttermilch (stillen, abpumpen, abgestillt)? Steht davon nichts im Text, lass die Angabe weg.',
      options: [
        { key: 'yes', ask: 'sie stillt oder pumpt ab', label: { en: 'Yes', de: 'Ja', fr: 'Oui', it: 'Sì' } },
        { key: 'no', ask: 'sie stillt nicht oder nicht mehr', label: { en: 'No', de: 'Nein', fr: 'Non', it: 'No' } },
      ],
    },
    {
      key: 'willing', kind: 'choice', otherwiseNone: true, label: { en: 'Has said she wants to work before the birth', de: 'Hat sich zur Arbeit vor der Entbindung bereit erklärt', fr: 'S’est déclarée prête à travailler avant l’accouchement', it: 'Si è dichiarata disposta a lavorare prima del parto' },
      ask: 'Hat sich die Frau ausdrücklich bereit erklärt, auch in den letzten sechs Wochen vor der Entbindung (bis zur Geburt) zu arbeiten? Mit Abendarbeit, Arbeit bis 22 Uhr oder Sonntagsarbeit einverstanden zu sein gehört nicht hierher: dann lass die Angabe weg.',
      options: [
        { key: 'yes', ask: 'ja, sie will es und hat es erklärt', label: { en: 'Yes', de: 'Ja', fr: 'Oui', it: 'Sì' } },
        { key: 'no', ask: 'nein, oder sie hat es widerrufen', label: { en: 'No, or withdrawn', de: 'Nein oder widerrufen', fr: 'Non, ou retiré', it: 'No, o revocato' } },
      ],
    },
    {
      key: 'eveningConsent', kind: 'days', otherwiseNone: true, label: { en: 'Evening work until 10 p.m. applied for', de: 'Arbeit bis 22 Uhr beantragt', fr: 'Travail jusqu’à 22 h demandé', it: 'Lavoro fino alle 22 richiesto' },
      ask: 'Für welche Tage ist die Arbeit am Abend bis 22 Uhr bei der Aufsichtsbehörde beantragt oder von ihr genehmigt? Ohne nähere Angabe: "all". Hat die Behörde abgelehnt oder fehlt der Antrag: "none".',
    },
    {
      key: 'sundayConsent', kind: 'days', otherwiseNone: true, label: { en: 'Agreed to work on Sundays and holidays', de: 'Mit Sonn- und Feiertagsarbeit einverstanden', fr: 'D’accord de travailler les dimanches et jours fériés', it: 'D’accordo con il lavoro domenicale e festivo' },
      ask: 'Für welche Sonn- oder Feiertage hat sich die Frau ausdrücklich zur Arbeit bereit erklärt? Ohne nähere Angabe: "all".',
    },
  ],
  rules: [
    {
      id: 'muschg3-1', article: '§ 3 Abs. 1 MuSchG', url: muschg('3'),
      text: 'Der Arbeitgeber darf eine schwangere Frau in den letzten sechs Wochen vor der Entbindung nicht beschäftigen, soweit sie sich nicht zur Arbeitsleistung ausdrücklich bereit erklärt. Massgeblich ist der voraussichtliche Tag; entbindet sie nicht an diesem Tag, verkürzt oder verlängert sich die Schutzfrist entsprechend.',
      when: [{ workedOver: 0 }],
      during: [{ from: due(-6 * WEEK), until: birth(0) }],
    },
    {
      id: 'muschg3-2', article: '§ 3 Abs. 2 MuSchG', url: muschg('3'),
      text: 'Der Arbeitgeber darf eine Frau bis zum Ablauf von acht Wochen nach der Entbindung nicht beschäftigen.',
      when: [{ workedOver: 0 }],
      during: [{ from: birth(1), until: birth(8 * WEEK + 1) }],
    },
    {
      id: 'muschg3-2-long', article: '§ 3 Abs. 2 MuSchG', url: muschg('3'),
      text: 'Die Schutzfrist nach der Entbindung verlängert sich auf zwölf Wochen bei Frühgeburten, bei Mehrlingsgeburten und, wenn die Frau es beantragt, bei einer vor Ablauf von acht Wochen ärztlich festgestellten Behinderung des Kindes.',
      when: [{ workedOver: 0 }],
      only: { birthKind: ['special'] },
      during: [{ from: birth(8 * WEEK + 1), until: birth(12 * WEEK + 1) }],
    },
    {
      id: 'muschg3-2-early', article: '§ 3 Abs. 2 MuSchG', url: muschg('3'),
      text: 'Bei vorzeitiger Entbindung verlängert sich die Schutzfrist nach der Entbindung um den Zeitraum, um den die Schutzfrist vor der Entbindung verkürzt war.',
      when: [{ workedOver: 0 }],
      // So many days early, so many days longer: it ends as if the child had been born on the due date, but no more than
      // the six weeks before the birth can have been lost.
      during: [
        { from: birth(8 * WEEK + 1), until: [told(8 * WEEK + 1), birth(14 * WEEK + 1)] },
        { from: birth(12 * WEEK + 1), until: [told(12 * WEEK + 1), birth(18 * WEEK + 1)], only: { birthKind: ['special'] } },
      ],
    },
    {
      id: 'muschg4-1-day', article: '§ 4 Abs. 1 MuSchG', url: muschg('4'),
      text: 'Der Arbeitgeber darf eine schwangere oder stillende Frau, die 18 Jahre oder älter ist, nicht mit einer Arbeit beschäftigen, die sie über achteinhalb Stunden täglich hinaus zu leisten hat.',
      when: [{ workedOver: 8.5 * H }],
      during: [PREGNANT, NURSING],
    },
    {
      id: 'muschg4-1-weeks', article: '§ 4 Abs. 1 MuSchG', url: muschg('4'),
      text: 'Der Arbeitgeber darf eine schwangere oder stillende Frau, die 18 Jahre oder älter ist, nicht über 90 Stunden in der Doppelwoche hinaus beschäftigen; die Sonntage werden eingerechnet. Hier zählen die Woche und die davor.',
      when: [{ twoWeeksWorkedOver: 90 * H }],
      during: [PREGNANT, NURSING],
    },
    {
      id: 'muschg4-2', article: '§ 4 Abs. 2 MuSchG', url: muschg('4'),
      text: 'Der Arbeitgeber muss der schwangeren oder stillenden Frau nach Beendigung der täglichen Arbeitszeit eine ununterbrochene Ruhezeit von mindestens elf Stunden gewähren.',
      when: [{ restUnder: 11 * H }],
      during: [PREGNANT, NURSING],
    },
    {
      id: 'muschg5-1', article: '§ 5 Abs. 1 MuSchG', url: muschg('5'),
      text: 'Der Arbeitgeber darf eine schwangere oder stillende Frau nicht zwischen 20 Uhr und 6 Uhr beschäftigen.',
      when: [{ night: true }],
      during: [PREGNANT, NURSING],
    },
    {
      id: 'muschg6-1', article: '§ 6 Abs. 1 MuSchG', url: muschg('6'),
      text: 'Der Arbeitgeber darf eine schwangere oder stillende Frau nicht an Sonn- und Feiertagen beschäftigen.',
      when: [{ sunday: true }],
      during: [PREGNANT, NURSING],
    },
    {
      id: 'muschg6-1-3', article: '§ 6 Abs. 1 Nr. 3 MuSchG', url: muschg('6'),
      text: 'Bei Arbeit an Sonn- und Feiertagen muss der Frau in jeder Woche im Anschluss an eine ununterbrochene Nachtruhezeit von mindestens elf Stunden ein Ersatzruhetag gewährt werden.',
      when: [{ sunday: true, weekFreeDaysUnder: 1 }, { sunday: true, weekRestUnder: 35 * H }],
      during: [PREGNANT, NURSING],
    },
  ],
  exceptions: [
    {
      id: 'muschg3-1-willing', article: '§ 3 Abs. 1 MuSchG', url: muschg('3'),
      text: 'Die Frau darf in den letzten sechs Wochen vor der Entbindung arbeiten, wenn sie sich dazu ausdrücklich bereit erklärt. Sie kann die Erklärung jederzeit mit Wirkung für die Zukunft widerrufen.',
      if: { willing: ['yes'] },
      lifts: { 'muschg3-1': [{}] },
      more: true,
    },
    {
      id: 'muschg28-1', article: '§ 5 Abs. 1 und § 28 MuSchG', url: muschg('28'),
      text: 'Die Beschäftigung bis 22 Uhr ist möglich, wenn die Aufsichtsbehörde sie genehmigt oder den vollständigen Antrag nicht abgelehnt hat, die Frau sich ausdrücklich bereit erklärt, nach ärztlichem Zeugnis nichts dagegen spricht und insbesondere eine unverantwortbare Gefährdung durch Alleinarbeit ausgeschlossen ist.',
      if: { eveningConsent: 'day' },
      lifts: { 'muschg5-1': [{ earliestStart: 6 * H, latestEnd: 22 * H }] },
      more: true,
    },
    {
      id: 'muschg6-1-consent', article: '§ 6 Abs. 1 MuSchG', url: muschg('6'),
      text: 'Die Beschäftigung an Sonn- und Feiertagen ist möglich, wenn die Frau sich dazu ausdrücklich bereit erklärt, eine Ausnahme nach § 10 des Arbeitszeitgesetzes zugelassen ist, ihr in jeder Woche ein Ersatzruhetag gewährt wird und insbesondere eine unverantwortbare Gefährdung durch Alleinarbeit ausgeschlossen ist.',
      if: { sundayConsent: 'day' },
      lifts: { 'muschg6-1': [{}] },
      more: true,
    },
  ],
};

/** Germany's rulebooks. */
export const DE_RULEBOOKS: readonly Rulebook[] = [YOUNG_WORKERS, MATERNITY];
