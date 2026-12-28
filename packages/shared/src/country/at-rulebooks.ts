/**
 * Austria's rulebooks (`laborLaw.rulebooks`, `../rulebook.ts`; the pattern is ch-rulebooks.ts), compared with the
 * consolidated texts of the RIS on 28 December 2026. The texts follow the law's wording, shortened to what recorded times
 * can show, in the app's spelling (ss).
 *
 * Young workers: KJBG 1987 §§ 5 to 20. The day's limits, breaks and nights apply to children as to the young: what a
 * child may do at all is narrower (§§ 5a, 7). The Bäckereiarbeiter/innengesetz takes §§ 11 and 15 away for bakeries (§ 1
 * Abs. 4 KJBG). Not looked at: the hours of vocational school in the week (§ 11 Abs. 5), its courses (§ 11 Abs. 8),
 * averaging periods, driving time, piecework, pay.
 *
 * Pregnant women and nursing mothers: MSchG §§ 3, 4 Abs. 2 Z 2, 5 to 8. The 20th week of pregnancy ends 20 weeks before
 * the due date (day 280). Not looked at: dangerous and heavy work, the time for nursing (§ 9), the rest after work on a
 * holiday (§ 7 Abs. 4), what the labour inspectorate ordered.
 */

import type { Rulebook, RulebookBound, RulebookSpan } from './types.ts';

const ris = (law: number) => (paragraph: string) => `https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=${law}&Paragraf=${paragraph}`;
const kjbg = ris(10008632);
const mschg = ris(10008464);

const H = 60;
const WEEK = 7;
const SATURDAY = 5;
const SUNDAY = 6;
const YES_NO = [
  { key: 'yes', ask: 'ja', label: { en: 'Yes', de: 'Ja', fr: 'Oui', it: 'Sì' } },
  { key: 'no', ask: 'nein', label: { en: 'No', de: 'Nein', fr: 'Non', it: 'No' } },
] as const;

/** Where § 18 Abs. 2 KJBG allows work on Sundays and holidays. */
const OPEN_SUNDAYS = ['hospitality', 'care', 'performance', 'sports'];

const youngWorkers = (isHoliday: (day: string) => boolean): Rulebook => ({
  key: 'youngWorkers',
  title: { en: 'Young workers', de: 'Jugendliche', fr: 'Jeunes travailleurs', it: 'Giovani lavoratori' },
  source: {
    en: 'Act on the Employment of Children and Young People (KJBG) §§ 5–20',
    de: 'Kinder- und Jugendlichen-Beschäftigungsgesetz (KJBG) §§ 5–20',
    fr: 'Loi sur l’emploi des enfants et des jeunes (KJBG) §§ 5–20',
    it: 'Legge sull’occupazione di bambini e giovani (KJBG) §§ 5–20',
  },
  asOf: '2026-12-28',
  contextHint: {
    en: 'For example: apprentice cook in a restaurant, vocational school on Tuesdays (9 hours). Or: apprentice in a shop, the week is spread so that Friday afternoon is free.',
    de: 'Zum Beispiel: Kochlehre im Gasthaus, Berufsschule am Dienstag (9 Stunden). Oder: Lehre im Handel, Arbeitszeit so verteilt, dass der Freitagnachmittag frei ist.',
    fr: 'Par exemple : apprentissage de cuisinier dans un restaurant, école professionnelle le mardi (9 heures). Ou : apprentissage dans le commerce, horaire réparti pour libérer le vendredi après-midi.',
    it: 'Per esempio: apprendistato di cuoco in un ristorante, scuola professionale il martedì (9 ore). Oppure: apprendistato nel commercio, orario ripartito in modo da avere libero il venerdì pomeriggio.',
  },
  underAge: 18,
  reading: 'Der Betrieb ist in Österreich. "schoolDays" sind nur Tage der Berufsschule von Lehrlingen, nicht der Pflichtschule.',
  night: { fromHour: 20, toHour: 6 },
  isHoliday,
  circumstances: [
    {
      key: 'sector', kind: 'choice', label: { en: 'Kind of business', de: 'Art des Betriebs', fr: 'Type d’entreprise', it: 'Tipo di azienda' },
      ask: 'In welcher Art Betrieb arbeitet die Person? Auch aus dem Beruf, der Lehre oder dem Arbeitsort (Koch: hospitality, Einzelhandel oder "im Geschäft": retail, Bürolehre, Tischler, Installateur, Kfz-Techniker und jedes andere Handwerk: other).',
      options: [
        { key: 'hospitality', ask: 'Gastgewerbe: Restaurant, Gasthaus, Café, Hotel, Koch/Köchin, Restaurantfachleute, Hotel- und Gastgewerbeassistenz', label: { en: 'Hospitality', de: 'Gastgewerbe', fr: 'Hôtellerie-restauration', it: 'Settore alberghiero e della ristorazione' } },
        { key: 'care', ask: 'Krankenhaus, Pflegeheim', label: { en: 'Hospital or nursing home', de: 'Krankenpflegeanstalt oder Pflegeheim', fr: 'Hôpital ou établissement de soins', it: 'Ospedale o casa di cura' } },
        { key: 'performance', ask: 'Konzert, Theater, sonstige Aufführung, Foto-, Film-, Fernseh- oder Tonaufnahme', label: { en: 'Performances, film and sound recording', de: 'Aufführungen, Film- und Tonaufnahmen', fr: 'Spectacles, prises de vues et de son', it: 'Spettacoli, riprese e registrazioni' } },
        { key: 'sports', ask: 'Sportplatz oder Spielplatz, Schwimmbad', label: { en: 'Sports ground or playground', de: 'Sport- oder Spielplatz', fr: 'Terrain de sport ou de jeu', it: 'Campo sportivo o parco giochi' } },
        { key: 'retail', ask: 'Verkaufsstelle, Handel, Supermarkt, Laden, Geschäft, auch der Verkauf einer Bäckerei', label: { en: 'Shop', de: 'Verkaufsstelle', fr: 'Point de vente', it: 'Punto vendita' } },
        { key: 'other', ask: 'jeder andere Betrieb: Büro, Werkstatt, Bau, Industrie, Friseur, Backstube', label: { en: 'Other', de: 'Anderer Betrieb', fr: 'Autre entreprise', it: 'Altra azienda' } },
      ],
    },
    {
      key: 'training', kind: 'choice', label: { en: 'Training', de: 'Ausbildung', fr: 'Formation', it: 'Formazione' },
      ask: 'Macht die Person eine Ausbildung?',
      options: [
        { key: 'apprentice', ask: 'Lehre, Lehrling (auch verlängerte Lehre oder Teilqualifikation)', label: { en: 'Apprenticeship', de: 'Lehre', fr: 'Apprentissage', it: 'Apprendistato' } },
        { key: 'nursing', ask: 'Ausbildung im gehobenen Dienst für Gesundheits- und Krankenpflege', label: { en: 'Nursing training', de: 'Ausbildung im gehobenen Pflegedienst', fr: 'Formation en soins infirmiers', it: 'Formazione infermieristica' } },
        { key: 'internship', ask: 'Ferialpraktikum oder Pflichtpraktikum der Schule', label: { en: 'School internship', de: 'Ferial- oder Pflichtpraktikum', fr: 'Stage scolaire', it: 'Tirocinio scolastico' } },
        { key: 'other', ask: 'anderes Ausbildungsverhältnis', label: { en: 'Other training', de: 'Andere Ausbildung', fr: 'Autre formation', it: 'Altra formazione' } },
        { key: 'none', ask: 'keine Ausbildung: Aushilfe, Ferialjob, Hilfskraft, Lehre abgebrochen', label: { en: 'None', de: 'Keine', fr: 'Aucune', it: 'Nessuna' } },
      ],
    },
    {
      key: 'distribution', kind: 'choice', label: { en: 'How the 40 hours are spread', de: 'Verteilung der Arbeitszeit', fr: 'Répartition des heures', it: 'Ripartizione dell’orario' },
      ask: 'Ist die Arbeitszeit ungleich auf die Tage oder Wochen verteilt? Ein Wechsel von Früh- und Spätschicht ist keine Verteilung.',
      options: [
        { key: 'longWeekend', ask: 'innerhalb der Woche, damit die Freizeit am Wochenende länger ist (kurzer oder freier Freitag)', label: { en: 'Within the week, for a longer weekend', de: 'In der Woche, für eine längere Wochenfreizeit', fr: 'Dans la semaine, pour un week-end plus long', it: 'Nella settimana, per un fine settimana più lungo' } },
        { key: 'averaging', ask: 'über mehrere Wochen nach Kollektivvertrag (Durchrechnung), oder Einarbeiten von Tagen um Feiertage', label: { en: 'Over several weeks', de: 'Über mehrere Wochen', fr: 'Sur plusieurs semaines', it: 'Su più settimane' } },
        { key: 'none', ask: 'nein, gleichmässig: "jeden Tag gleich lang", "sonst jeden Tag acht Stunden"', label: { en: 'Not spread', de: 'Keine andere Verteilung', fr: 'Aucune répartition particulière', it: 'Nessuna ripartizione particolare' } },
      ],
    },
    {
      key: 'schoolDays', kind: 'days', otherwiseNone: true, label: { en: 'Vocational school days', de: 'Berufsschultage', fr: 'Jours d’école professionnelle', it: 'Giorni di scuola professionale' },
      ask: 'An welchen Tagen besucht die Person die Berufsschule?',
    },
    {
      key: 'schoolHours', kind: 'choice', after: 'schoolDays', label: { en: 'Lessons on a school day', de: 'Unterricht am Berufsschultag', fr: 'Cours un jour d’école', it: 'Lezioni in un giorno di scuola' },
      ask: 'Wie lange dauert der Unterricht an einem Berufsschultag?',
      options: [
        { key: 'full', ask: 'acht Stunden oder mehr', label: { en: '8 hours or more', de: '8 Stunden oder mehr', fr: '8 heures ou plus', it: '8 ore o più' } },
        { key: 'less', ask: 'weniger als acht Stunden, zum Beispiel ein halber Tag', label: { en: 'Less than 8 hours', de: 'Weniger als 8 Stunden', fr: 'Moins de 8 heures', it: 'Meno di 8 ore' } },
      ],
    },
    {
      key: 'schooling', kind: 'choice', otherwiseNone: true, label: { en: 'Compulsory school', de: 'Schulpflicht', fr: 'Scolarité obligatoire', it: 'Obbligo scolastico' },
      ask: 'Hat die Person die Schulpflicht (neun Schuljahre) schon erfüllt? Nur wenn der Text davon spricht.',
      options: [
        { key: 'compulsory', ask: 'noch nicht erfüllt: geht noch in die Mittelschule oder Polytechnische Schule', label: { en: 'Not finished', de: 'Noch nicht beendet', fr: 'Pas terminée', it: 'Non terminato' } },
        { key: 'finished', ask: 'erfüllt', label: { en: 'Finished', de: 'Beendet', fr: 'Terminée', it: 'Terminato' } },
      ],
    },
    {
      key: 'lightWork', kind: 'choice', otherwiseNone: true, label: { en: 'Light work of a child', de: 'Leichte Arbeit eines Kindes', fr: 'Travail léger d’un enfant', it: 'Lavoro leggero di un bambino' },
      ask: 'Sind es leichte, vereinzelte Arbeiten im reinen Familienbetrieb, im Privathaushalt oder Botengänge ohne Dienstverhältnis?', options: YES_NO,
    },
    {
      key: 'bakery', kind: 'choice', otherwiseNone: true, label: { en: 'Making of baked goods', de: 'Erzeugung von Backwaren', fr: 'Fabrication de produits de boulangerie', it: 'Produzione di prodotti da forno' },
      ask: 'Arbeitet die Person in der Erzeugung von Backwaren (Backstube)? Der Verkauf in der Bäckerei zählt nicht.',
      options: [
        { key: 'baker', ask: 'macht die Lehre als Bäcker/in', label: { en: 'Apprentice baker', de: 'Bäckerlehre', fr: 'Apprentissage de boulanger', it: 'Apprendistato di panettiere' } },
        { key: 'yes', ask: 'arbeitet sonst in der Backstube', label: { en: 'Other work in the bakery', de: 'Andere Arbeit in der Backstube', fr: 'Autre travail au fournil', it: 'Altro lavoro nel panificio' } },
        { key: 'no', ask: 'nein', label: { en: 'No', de: 'Nein', fr: 'Non', it: 'No' } },
      ],
    },
    {
      key: 'shifts', kind: 'choice', otherwiseNone: true, label: { en: 'Business with several shifts', de: 'Mehrschichtiger Betrieb', fr: 'Entreprise à plusieurs équipes', it: 'Azienda a più turni' },
      ask: 'Arbeitet der Betrieb in mehreren Schichten (Frühschicht, Spätschicht)?', options: YES_NO,
    },
    {
      key: 'closing', kind: 'choice', otherwiseNone: true, label: { en: 'Preparation and closing work', de: 'Vor- und Abschlussarbeiten', fr: 'Travaux préparatoires et de clôture', it: 'Lavori preparatori e di chiusura' },
      ask: 'Macht die Person zwingend nötige Vor- oder Abschlussarbeiten: Reinigung nach dem Betrieb, letzte Kunden fertig bedienen, Betrieb hochfahren?', options: YES_NO,
    },
    {
      key: 'travel', kind: 'days', otherwiseNone: true, label: { en: 'Days with travel for work', de: 'Tage mit Reisezeit', fr: 'Jours avec temps de déplacement', it: 'Giorni con tempo di viaggio' },
      ask: 'An welchen Tagen war die Person im Auftrag des Betriebs auf Reisen (Montage, auswärtiger Einsatz), sodass Reisezeit dazukam? Nicht der Arbeitsweg.',
    },
    {
      key: 'emergency', kind: 'days', otherwiseNone: true, label: { en: 'Emergency', de: 'Notstand', fr: 'Situation d’urgence', it: 'Emergenza' },
      ask: 'An welchen Tagen war die Arbeit wegen eines Notstands sofort nötig (Hochwasser, Brand, Sturm)? Viel Arbeit oder Personalmangel ist kein Notstand. Nennt der Text ein solches Ereignis, aber keine Tage: "all".',
    },
    {
      key: 'sundayAgreement', kind: 'choice', otherwiseNone: true, label: { en: 'Collective agreement allows Sundays in a row', de: 'Kollektivvertrag erlaubt aufeinanderfolgende Sonntage', fr: 'La convention collective permet des dimanches consécutifs', it: 'Il contratto collettivo permette domeniche consecutive' },
      ask: 'Sagt der Text, dass der Kollektivvertrag Arbeit an aufeinanderfolgenden Sonntagen zulässt?', options: YES_NO,
    },
    {
      key: 'saturdayAgreement', kind: 'choice', otherwiseNone: true, label: { en: 'Agreement on Saturdays in shops', de: 'Vereinbarung über Samstage im Handel', fr: 'Accord sur les samedis dans le commerce', it: 'Accordo sui sabati nel commercio' },
      ask: 'Gibt es eine Betriebsvereinbarung, Einzelvereinbarung oder einen Kollektivvertrag über die Arbeit an mehreren Samstagen?', options: YES_NO,
    },
    {
      key: 'splitRest', kind: 'choice', otherwiseNone: true, label: { en: 'Weekly free time split or shortened', de: 'Wochenfreizeit geteilt oder verkürzt', fr: 'Temps libre hebdomadaire fractionné ou réduit', it: 'Tempo libero settimanale frazionato o ridotto' },
      ask: 'Sagt der Text, dass die zwei freien Tage der Woche absichtlich nicht aufeinanderfolgen (organisatorische Gründe, Wunsch der Person) oder ein Kollektivvertrag die Wochenfreizeit verkürzt?', options: YES_NO,
    },
    {
      key: 'closedDay', kind: 'choice', otherwiseNone: true, label: { en: 'The business has a closed day', de: 'Betrieblicher Sperrtag', fr: 'Jour de fermeture de l’entreprise', it: 'Giorno di chiusura dell’azienda' },
      ask: 'Hat der Betrieb einen Sperrtag oder Ruhetag, an dem die Person frei hat?', options: YES_NO,
    },
    {
      key: 'december8', kind: 'days', otherwiseNone: true, label: { en: 'Agreement for 8 December', de: 'Kollektivvertrag für den 8. Dezember', fr: 'Convention collective pour le 8 décembre', it: 'Contratto collettivo per l’8 dicembre' },
      ask: 'Sagt der Text, dass am 8. Dezember gearbeitet werden darf (Kollektivvertrag)? Dann ist "value" {"dates": ["<Jahr>-12-08"]} mit dem Jahr des Monats.',
    },
  ],
  rules: [
    {
      id: 'kjbg5', article: '§ 5 KJBG', url: kjbg('5'), ages: { under: 15 },
      text: 'Kinder (bis zur Vollendung des 15. Lebensjahres oder bis zur späteren Beendigung der Schulpflicht, § 2 Abs. 1) dürfen, soweit in diesem Bundesgesetz nicht anderes bestimmt ist, zu Arbeiten irgendwelcher Art nicht herangezogen werden.',
      when: [{}],
    },
    {
      id: 'kjbg5-school', article: '§§ 2 und 5 KJBG', url: kjbg('2'), ages: { from: 15 },
      text: 'Kinder sind Minderjährige bis zur Vollendung des 15. Lebensjahres oder bis zur späteren Beendigung der Schulpflicht. Sie dürfen, soweit in diesem Bundesgesetz nicht anderes bestimmt ist, zu Arbeiten irgendwelcher Art nicht herangezogen werden.',
      when: [{}],
      only: { schooling: ['compulsory'] },
    },
    {
      id: 'kjbg5a-3', article: '§ 5a Abs. 3 und 4 KJBG', url: kjbg('5a'), ages: { under: 15 },
      text: 'Kinder dürfen mit vereinzelten leichten Arbeiten an Schultagen wie an schulfreien Tagen nicht mehr als zwei Stunden in Anspruch genommen werden. Verboten ist die Beschäftigung an Sonntagen und gesetzlichen Feiertagen und in der Zeit zwischen 20 Uhr und acht Uhr.',
      when: [{ workedOver: 2 * H }, { sunday: true }, { startBefore: 8 * H }, { endAfter: 20 * H }],
      only: { lightWork: ['yes'] },
    },
    {
      id: 'kjbg7-2', article: '§ 7 Abs. 2 Z 1 KJBG', url: kjbg('7'), ages: { under: 15 },
      text: 'Kinder dürfen (bei bewilligten Aufführungen und Aufnahmen) nur in der Zeit zwischen acht und 23 Uhr und nicht vor dem Vormittagsunterricht beschäftigt werden; in diesen Grenzen muss auch der Weg zur und von der Arbeitsstätte liegen.',
      when: [{ startBefore: 8 * H }, { endAfter: 23 * H }],
      only: { sector: ['performance'] },
    },
    {
      id: 'kjbg13-2', article: '§ 13 Abs. 2 KJBG', url: kjbg('13'), ages: { under: 15 },
      text: 'Für Personen unter 15 Jahren im Ferialpraktikum oder Pflichtpraktikum darf während unterrichtsfreier Zeiten von mindestens einer Woche die tägliche Arbeitszeit sieben Stunden und die Wochenarbeitszeit 35 Stunden nicht überschreiten.',
      when: [{ workedOver: 7 * H }, { weekWorkedOver: 35 * H }],
      only: { training: ['internship'] },
    },
    {
      id: 'kjbg11-1-day', article: '§ 11 Abs. 1 KJBG', url: kjbg('11'),
      text: 'Die tägliche Arbeitszeit der Jugendlichen darf acht Stunden nicht überschreiten, soweit im Folgenden nicht anderes bestimmt wird.',
      when: [{ workedOver: 8 * H }],
    },
    {
      id: 'kjbg11-1-week', article: '§ 11 Abs. 1 KJBG', url: kjbg('11'),
      text: 'Die Wochenarbeitszeit der Jugendlichen darf 40 Stunden nicht überschreiten, soweit im Folgenden nicht anderes bestimmt wird. Die Unterrichtszeit in der Berufsschule ist anzurechnen (Abs. 5).',
      when: [{ weekWorkedOver: 40 * H }],
    },
    {
      id: 'kjbg11-7', article: '§ 11 Abs. 7 KJBG', url: kjbg('11'),
      text: 'Beträgt die Unterrichtszeit an einem Schultag mindestens acht Stunden, so ist eine Beschäftigung im Betrieb nicht mehr zulässig. Beträgt sie weniger als acht Stunden, so ist eine Beschäftigung nur insoweit zulässig, als Unterricht, notwendiger Weg und Arbeit die gesetzliche Arbeitszeit nicht überschreiten.',
      when: [{}],
      only: { schoolDays: 'day', schoolHours: ['full'] },
    },
    {
      id: 'kjbg15-1', article: '§ 15 Abs. 1 KJBG', url: kjbg('15'),
      text: 'Beträgt die Gesamtdauer der Tagesarbeitszeit mehr als viereinhalb Stunden, so ist die Arbeitszeit durch eine Ruhepause von mindestens einer halben Stunde zu unterbrechen.',
      when: [{ workedOver: 4.5 * H, breakUnder: 30 }],
    },
    {
      id: 'kjbg15-2', article: '§ 15 Abs. 2 KJBG', url: kjbg('15'),
      text: 'Die Ruhepause ist spätestens nach sechs Stunden zu gewähren.',
      when: [{ breakLate: { minutes: 30, after: 6 * H } }],
    },
    {
      id: 'kjbg16-1-14', article: '§ 16 Abs. 1 Z 1 KJBG', url: kjbg('16'), ages: { under: 15 },
      text: 'Nach Beendigung der täglichen Arbeitszeit ist Personen unter 15 Jahren eine ununterbrochene Ruhezeit von mindestens 14 Stunden zu gewähren.',
      when: [{ restUnder: 14 * H }],
    },
    {
      id: 'kjbg16-1', article: '§ 16 Abs. 1 Z 2 KJBG', url: kjbg('16'), ages: { from: 15 },
      text: 'Nach Beendigung der täglichen Arbeitszeit ist den Jugendlichen eine ununterbrochene Ruhezeit von mindestens zwölf Stunden zu gewähren.',
      when: [{ restUnder: 12 * H }],
    },
    {
      id: 'kjbg16-2', article: '§ 16 Abs. 2 KJBG', url: kjbg('16'), ages: { from: 15 },
      text: 'Die Ruhezeit von zwölf Stunden ist innerhalb von 24 Stunden nach Arbeitsbeginn zu gewähren (nicht im Gastgewerbe): Vom ersten Beginn bis zum letzten Ende eines Tages liegen also höchstens zwölf Stunden.',
      when: [{ spanOver: 12 * H }],
      only: { sector: { not: ['hospitality'] } },
    },
    {
      id: 'kjbg17-1', article: '§ 17 Abs. 1 KJBG', url: kjbg('17'),
      text: 'Jugendliche dürfen in der Nachtzeit von 20 bis sechs Uhr nicht beschäftigt werden.',
      when: [{ night: true }],
    },
    {
      id: 'kjbg18-1', article: '§ 18 Abs. 1 KJBG', url: kjbg('18'),
      text: 'An Sonntagen und an den gesetzlichen Feiertagen dürfen Jugendliche nicht beschäftigt werden.',
      when: [{ sunday: true }],
    },
    {
      id: 'kjbg19-1', article: '§ 19 Abs. 1 KJBG', url: kjbg('19'),
      text: 'Den Jugendlichen ist wöchentlich eine ununterbrochene Freizeit von zwei Kalendertagen zu gewähren. Sie hat den Sonntag zu umfassen und (ausser bei Tätigkeiten nach § 18 Abs. 2) spätestens um 13 Uhr am Samstag zu beginnen.',
      when: [{ weekdays: [SATURDAY], endAfter: 13 * H }],
    },
    {
      id: 'kjbg19-2', article: '§ 19 Abs. 2 KJBG', url: kjbg('19'),
      text: 'Werden Jugendliche am Samstag beschäftigt, so dürfen sie am Montag in der darauffolgenden Kalenderwoche nicht beschäftigt werden. Ist der Montag Berufsschultag, dürfen sie an einem anderen Arbeitstag dieser Woche nicht beschäftigt werden.',
      when: [{ weekdays: [0], weekBefore: { days: [SATURDAY] } }],
      only: { sector: { not: OPEN_SUNDAYS } },
    },
    {
      id: 'kjbg19-3', article: '§ 19 Abs. 3 KJBG', url: kjbg('19'),
      text: 'Jugendliche, die am Samstag und nach § 18 Abs. 2 unmittelbar darauf auch am Sonntag beschäftigt werden, haben in der folgenden Woche Anspruch auf eine ununterbrochene Freizeit von zwei zusammenhängenden Kalendertagen.',
      when: [{ weekBefore: { days: [SATURDAY, SUNDAY] }, weekFreeDaysUnder: 2 }],
      only: { sector: ['care', 'performance', 'sports'] },
    },
    {
      id: 'kjbg19-4', article: '§ 19 Abs. 4 KJBG', url: kjbg('19'),
      text: 'Jugendliche im Gastgewerbe haben Anspruch auf eine ununterbrochene wöchentliche Freizeit von zwei zusammenhängenden Kalendertagen.',
      when: [{ weekFreeDaysUnder: 2 }],
      only: { sector: ['hospitality'] },
    },
    {
      id: 'kjbg19-43', article: '§ 19 KJBG', url: kjbg('19'),
      text: 'Auch wo die Wochenfreizeit geteilt oder verkürzt werden darf (Abs. 1a, 3, 4, 5 und 7), beträgt sie mindestens 43 zusammenhängende Stunden.',
      when: [{ weekRestUnder: 43 * H }],
    },
    {
      id: 'kjbg19a-2', article: '§ 19a Abs. 2 KJBG', url: kjbg('19a'),
      text: 'Wird ein Jugendlicher in einer Verkaufsstelle an einem Samstag nach 13 Uhr beschäftigt, hat der folgende Samstag zur Gänze arbeitsfrei zu bleiben (nicht nach den letzten vier Samstagen vor dem 24. Dezember, Abs. 3 Z 1).',
      // A Saturday from 26 November to 23 December is one of the last four, so the one after it from 3 to 30 December.
      when: [{ weekdays: [SATURDAY], weekBefore: { days: [SATURDAY], endAfter: 13 * H }, outside: { from: '12-03', until: '12-30' } }],
      only: { sector: ['retail'] },
    },
  ],
  exceptions: [
    {
      id: 'kjbg2-1a', article: '§ 2 Abs. 1a KJBG', url: kjbg('2'),
      text: 'Für Minderjährige unter 15 Jahren, die die Schulpflicht vollendet haben und in einem Lehrverhältnis, im Rahmen eines Ferialpraktikums, eines Pflichtpraktikums oder einer Ausbildung nach § 8b Abs. 2 Berufsausbildungsgesetz beschäftigt werden, gelten die Bestimmungen für Jugendliche.',
      if: { training: ['apprentice', 'internship'], schooling: { not: ['compulsory'] } },
      lifts: { kjbg5: [{}] },
      more: true,
    },
    {
      id: 'kjbg5a-1', article: '§ 5a Abs. 1 KJBG', url: kjbg('5a'),
      text: 'Kinder, die das 13. Lebensjahr vollendet haben, dürfen ausserhalb der Schulstunden mit leichten und vereinzelten Arbeiten beschäftigt werden: in Betrieben, in denen ausschliesslich Mitglieder der Familie des Betriebsinhabers beschäftigt sind, in einem Privathaushalt oder mit Botengängen und Ähnlichem, wenn dies weder in einem gewerblichen Betrieb noch in einem Dienstverhältnis geschieht. Höchstens zwei Stunden am Tag, nicht an Sonn- und Feiertagen, nicht zwischen 20 und acht Uhr, nur mit Zustimmung des gesetzlichen Vertreters.',
      if: { lightWork: ['yes'] },
      lifts: { kjbg5: [{ ages: { from: 13 } }], 'kjbg5-school': [{}] },
      more: true,
    },
    {
      id: 'kjbg6', article: '§ 6 KJBG', url: kjbg('6'),
      text: 'Der Landeshauptmann kann die Verwendung von Kindern bei Musikaufführungen, Theatervorstellungen und sonstigen Aufführungen sowie bei Foto-, Film-, Fernseh- und Tonaufnahmen bewilligen; der gesetzliche Vertreter muss schriftlich zustimmen.',
      if: { sector: ['performance'] },
      lifts: { kjbg5: [{}], 'kjbg5-school': [{}] },
      more: true,
    },
    {
      id: 'kjbg11-2', article: '§ 11 Abs. 2 und 3 KJBG', url: kjbg('11'),
      text: 'Die Wochenarbeitszeit von 40 Stunden kann zur Erreichung einer längeren Freizeit, die mit der Wochenfreizeit zusammenhängen muss, anders auf die Tage verteilt werden. Die Tagesarbeitszeit darf neun Stunden nicht überschreiten.',
      if: { distribution: ['longWeekend'] },
      lifts: { 'kjbg11-1-day': [{ dayWorked: 9 * H }] },
    },
    {
      id: 'kjbg11-2a', article: '§ 11 Abs. 2a bis 3 KJBG', url: kjbg('11'),
      text: 'Die Arbeitszeit kann in einzelnen Wochen ausgedehnt werden, wenn sie im Durchrechnungszeitraum im Durchschnitt 40 Stunden nicht übersteigt, der Kollektivvertrag dies zulässt, für vergleichbare Erwachsene dieselbe Einteilung besteht und eine andere dem Arbeitgeber nicht zugemutet werden kann; ebenso zum Einarbeiten von Tagen in Verbindung mit Feiertagen. Höchstens neun Stunden am Tag und 45 Stunden in der Woche.',
      if: { distribution: ['averaging'] },
      lifts: { 'kjbg11-1-day': [{ dayWorked: 9 * H }], 'kjbg11-1-week': [{ weekWorked: 45 * H }] },
      more: true,
    },
    {
      id: 'kjbg12-2', article: '§ 12 Abs. 2 und 3 KJBG', url: kjbg('12'),
      text: 'Wenn zwingende betriebliche Gründe es erfordern, darf für Vor- und Abschlussarbeiten die Arbeitszeit für Jugendliche über 16 Jahre um eine halbe Stunde täglich, insgesamt höchstens drei Stunden in der Woche, ausgedehnt werden. Die tägliche Arbeitszeit darf keinesfalls neuneinhalb Stunden überschreiten.',
      if: { closing: ['yes'] },
      lifts: { 'kjbg11-1-day': [{ ages: { from: 16 }, dayWorked: 8.5 * H }], 'kjbg11-1-week': [{ ages: { from: 16 }, weekWorked: 43 * H }] },
      more: true,
    },
    {
      id: 'kjbg12-3-weekend', article: '§ 12 Abs. 2 und 3 KJBG', url: kjbg('12'),
      text: 'Wenn zwingende betriebliche Gründe es erfordern, darf für Vor- und Abschlussarbeiten die Arbeitszeit für Jugendliche über 16 Jahre um eine halbe Stunde täglich, insgesamt höchstens drei Stunden in der Woche, ausgedehnt werden. Die tägliche Arbeitszeit darf keinesfalls neuneinhalb Stunden überschreiten.',
      if: { closing: ['yes'], distribution: ['longWeekend'] },
      lifts: { 'kjbg11-1-day': [{ ages: { from: 16 }, dayWorked: 9.5 * H }] },
      more: true,
    },
    {
      id: 'kjbg12-3-averaging', article: '§ 12 Abs. 2 und 3 KJBG', url: kjbg('12'),
      text: 'Wenn zwingende betriebliche Gründe es erfordern, darf für Vor- und Abschlussarbeiten die Arbeitszeit für Jugendliche über 16 Jahre um eine halbe Stunde täglich, insgesamt höchstens drei Stunden in der Woche, ausgedehnt werden. Die tägliche Arbeitszeit darf keinesfalls neuneinhalb Stunden überschreiten.',
      if: { closing: ['yes'], distribution: ['averaging'] },
      lifts: { 'kjbg11-1-day': [{ ages: { from: 16 }, dayWorked: 9.5 * H }], 'kjbg11-1-week': [{ ages: { from: 16 }, weekWorked: 48 * H }] },
      more: true,
    },
    {
      id: 'kjbg11-3a', article: '§ 11 Abs. 3a KJBG', url: kjbg('11'),
      text: 'Durch Reisezeiten kann die Tagesarbeitszeit auf bis zu zehn Stunden ausgedehnt werden, wenn die/der Jugendliche in einem Lehr- oder sonstigen Ausbildungsverhältnis steht und das 16. Lebensjahr vollendet hat.',
      if: { travel: 'day', training: { not: ['none'] } },
      lifts: { 'kjbg11-1-day': [{ ages: { from: 16 }, dayWorked: 10 * H }] },
      more: true,
    },
    {
      id: 'kjbg1-4', article: '§ 1 Abs. 4 KJBG', url: kjbg('1'),
      text: 'Auf die Beschäftigung von Jugendlichen, für die das Bäckereiarbeiter/innengesetz 1996 gilt, sind die §§ 11 Abs. 1 bis 3a, 15, 17 Abs. 2 und 27 Abs. 1 nicht anzuwenden; an ihre Stelle treten die Regeln jenes Gesetzes.',
      if: { bakery: ['baker', 'yes'] },
      lifts: { 'kjbg11-1-day': [{}], 'kjbg11-1-week': [{}], 'kjbg15-1': [{}], 'kjbg15-2': [{}] },
      more: true,
    },
    {
      id: 'kjbg17-2', article: '§ 17 Abs. 2 KJBG', url: kjbg('17'),
      text: 'Im Gastgewerbe dürfen Jugendliche über 16 Jahre bis 23 Uhr beschäftigt werden (regelmässig nach 22 Uhr nur mit jährlicher Jugendlichenuntersuchung, Abs. 7).',
      if: { sector: ['hospitality'] },
      lifts: { 'kjbg17-1': [{ ages: { from: 16 }, earliestStart: 6 * H, latestEnd: 23 * H }] },
    },
    {
      id: 'kjbg17-3', article: '§ 17 Abs. 3 und 3a KJBG', url: kjbg('17'),
      text: 'In mehrschichtigen Betrieben dürfen Jugendliche über 16 Jahre im wöchentlichen Wechsel bis 22 Uhr beschäftigt werden, Jugendliche ab 15 Jahren ab 5 Uhr, wenn der Betrieb bei einem späteren Arbeitsbeginn nicht zumutbar zu erreichen ist (regelmässig vor 6 Uhr nur mit jährlicher Jugendlichenuntersuchung, Abs. 7).',
      if: { shifts: ['yes'] },
      lifts: { 'kjbg17-1': [{ ages: { from: 16 }, earliestStart: 5 * H, latestEnd: 22 * H }, { ages: { from: 15 }, earliestStart: 5 * H, latestEnd: 20 * H }] },
      more: true,
    },
    {
      id: 'kjbg17-4', article: '§ 17 Abs. 4 KJBG', url: kjbg('17'),
      text: 'Bei Musikaufführungen, Theatervorstellungen, sonstigen Aufführungen und bei Foto-, Film-, Fernseh- und Tonaufnahmen dürfen Jugendliche bis 23 Uhr beschäftigt werden.',
      if: { sector: ['performance'] },
      lifts: { 'kjbg17-1': [{ earliestStart: 6 * H, latestEnd: 23 * H }] },
    },
    {
      id: 'kjbg17-5', article: '§ 17 Abs. 5 KJBG, § 8 BäckAG', url: kjbg('17'),
      text: 'Lehrlinge im Lehrberuf «Bäcker», die das 15. Lebensjahr vollendet haben, dürfen ab 4 Uhr mit Arbeiten, die der Berufsausbildung dienen, beschäftigt werden (regelmässig vor 6 Uhr nur mit jährlicher Jugendlichenuntersuchung).',
      if: { bakery: ['baker'] },
      lifts: { 'kjbg17-1': [{ ages: { from: 15 }, earliestStart: 4 * H, latestEnd: 20 * H }] },
      more: true,
    },
    {
      id: 'kjbg17-6', article: '§ 17 Abs. 6 KJBG', url: kjbg('17'),
      text: 'Jugendliche in Ausbildung im gehobenen Dienst für Gesundheits- und Krankenpflege dürfen im letzten Ausbildungsjahr, soweit es der Ausbildungszweck erfordert, Nachtdienst leisten: höchstens 30 im Ausbildungsjahr und fünf im Monat, nicht aufeinanderfolgend, nur unter Aufsicht, danach mindestens zwölf Stunden Ruhezeit.',
      if: { training: ['nursing'] },
      lifts: { 'kjbg17-1': [{ noNightsInRow: true, nightsPerMonth: 5, nightsPerYear: 30 }] },
      more: true,
    },
    {
      id: 'kjbg18-2', article: '§ 18 Abs. 2 und 3 KJBG', url: kjbg('18'),
      text: 'Das Verbot gilt nicht im Gastgewerbe, in Krankenpflegeanstalten und Pflegeheimen, bei Musikaufführungen, Theatervorstellungen, sonstigen Aufführungen und für Arbeiten auf Sport- und Spielplätzen. Jeder zweite Sonntag muss arbeitsfrei bleiben.',
      if: { sector: OPEN_SUNDAYS },
      lifts: { 'kjbg18-1': [{ everySecondSunday: true }], 'kjbg19-1': [{}] },
    },
    {
      id: 'kjbg18-3a', article: '§ 18 Abs. 3a KJBG', url: kjbg('18'),
      text: 'Durch Kollektivvertrag kann für das Gastgewerbe die Beschäftigung an aufeinanderfolgenden Sonntagen innerhalb eines Zeitraumes von höchstens 23 Wochen pro Kalenderjahr zugelassen werden. Innerhalb eines Kalenderjahres dürfen die Jugendlichen höchstens an 23 Sonntagen beschäftigt werden.',
      if: { sector: ['hospitality'], sundayAgreement: ['yes'] },
      lifts: { 'kjbg18-1': [{ sundaysOnlyPerYear: 23 }] },
      more: true,
    },
    {
      id: 'kjbg18a', article: '§ 18a KJBG', url: kjbg('18a'),
      text: 'Die Beschäftigung von Jugendlichen am 8. Dezember in Verkaufsstellen kann durch Kollektivvertrag zugelassen werden, wenn der 8. Dezember auf einen Werktag fällt. Der Jugendliche hat das Recht, sie ohne Angabe von Gründen abzulehnen.',
      if: { sector: ['retail'], december8: 'day' },
      lifts: { 'kjbg18-1': [{}] },
      more: true,
    },
    {
      id: 'kjbg19a-1', article: '§ 19a Abs. 1 KJBG', url: kjbg('19a'),
      text: 'Jugendliche dürfen am Samstag nach 13 Uhr in Verkaufsstellen beschäftigt werden, soweit die Öffnungszeitenvorschriften ein Offenhalten vorsehen.',
      if: { sector: ['retail'] },
      lifts: { 'kjbg19-1': [{}] },
    },
    {
      id: 'kjbg19-1-closing', article: '§ 19 Abs. 1 KJBG', url: kjbg('19'),
      text: 'Für Jugendliche, die mit unbedingt notwendigen Abschlussarbeiten gemäss § 12 Abs. 2 beschäftigt sind, beginnt die Wochenfreizeit spätestens um 15 Uhr am Samstag.',
      if: { closing: ['yes'] },
      lifts: { 'kjbg19-1': [{ latestEnd: 15 * H }] },
      more: true,
    },
    {
      id: 'kjbg19-1a', article: '§ 19 Abs. 1a und 7 KJBG', url: kjbg('19'),
      text: 'Wenn dies aus organisatorischen Gründen notwendig oder im Interesse der Jugendlichen gelegen ist, müssen die beiden Kalendertage der Wochenfreizeit nicht aufeinanderfolgen; der Teil mit dem Sonntag muss mindestens 43 Stunden betragen. Der Kollektivvertrag kann die Wochenfreizeit in einzelnen Wochen auf 43 Stunden verkürzen, wenn sie im Durchschnitt mindestens 48 beträgt.',
      if: { splitRest: ['yes'] },
      lifts: { 'kjbg19-2': [{}] },
      more: true,
    },
    {
      id: 'kjbg19-2-school', article: '§ 19 Abs. 2 KJBG', url: kjbg('19'),
      text: 'Ist der Montag Berufsschultag, dürfen Jugendliche an einem anderen Arbeitstag (Dienstag bis Freitag) der auf die Samstagsarbeit folgenden Kalenderwoche nicht beschäftigt werden.',
      if: { schoolDays: 'day' },
      lifts: { 'kjbg19-2': [{}] },
      more: true,
    },
    {
      id: 'kjbg19-4-closed', article: '§ 19 Abs. 4 KJBG', url: kjbg('19'),
      text: 'Zwei zusammenhängende Kalendertage sind nicht nötig, wenn eine Wochenfreizeit von mindestens 43 Stunden, in die der Sonntag fällt, eingehalten wird und in die folgende Arbeitswoche ein betrieblicher Sperrtag fällt, an dem der Jugendliche nicht beschäftigt wird.',
      if: { closedDay: ['yes'] },
      lifts: { 'kjbg19-4': [{}] },
      more: true,
    },
    {
      id: 'kjbg19a-3', article: '§ 19a Abs. 3 bis 5 KJBG', url: kjbg('19a'),
      text: 'Der folgende Samstag darf gearbeitet werden, wenn der Jugendliche nach 13 Uhr nur mit Kundenbedienung oder Abschlussarbeiten bis 15 Uhr beschäftigt war. Betriebsvereinbarung oder schriftliche Einzelvereinbarung mit Zustimmung der Erziehungsberechtigten kann zwei Samstage in vier Wochen zulassen, die übrigen bleiben frei; der Kollektivvertrag kann weitere Abweichungen zulassen.',
      if: { saturdayAgreement: ['yes'] },
      lifts: { 'kjbg19a-2': [{}] },
      more: true,
    },
    {
      id: 'kjbg20-1', article: '§ 20 KJBG', url: kjbg('20'),
      text: 'Bei vorübergehenden Arbeiten, die bei Notstand sofort vorgenommen werden müssen und für die keine erwachsenen Arbeitnehmer zur Verfügung stehen, gilt für Jugendliche über 16 Jahre die Nachtruhe nicht, die Arbeitszeit darf überschritten und Pausen und Ruhezeiten dürfen verkürzt werden. Innerhalb von drei Wochen ist auszugleichen; die Arbeiten sind dem Arbeitsinspektorat unverzüglich anzuzeigen.',
      if: { emergency: 'day' },
      lifts: Object.fromEntries(['kjbg11-1-day', 'kjbg11-1-week', 'kjbg15-1', 'kjbg15-2', 'kjbg16-1', 'kjbg16-2', 'kjbg17-1'].map((id) => [id, [{ ages: { from: 16 } }]])),
      more: true,
    },
  ],
});

/** So many days from the due date; where only the birth is known, from that. */
const due = (days: number): RulebookBound => ({ date: 'dueDate', orDate: 'birthDate', days });
/** So many days from the due date itself. */
const told = (days: number): RulebookBound => ({ date: 'dueDate', days });
/** So many days from the birth; once the due date is past and no birth is told, that is unclear. */
const birth = (days: number): RulebookBound => ({ date: 'birthDate', expected: 'dueDate', days });
const PREGNANT: RulebookSpan = { from: due(-40 * WEEK), until: birth(0) };
const NURSING: RulebookSpan = { from: birth(0), only: { nursing: ['yes'] } };
const LONGEST = birth(16 * WEEK + 1);

const maternity = (isHoliday: (day: string) => boolean): Rulebook => ({
  key: 'maternity',
  title: { en: 'Pregnant women and nursing mothers', de: 'Schwangere und Stillende', fr: 'Femmes enceintes et mères qui allaitent', it: 'Donne incinte e madri che allattano' },
  source: {
    en: 'Maternity Protection Act (MSchG) §§ 3–8',
    de: 'Mutterschutzgesetz (MSchG) §§ 3–8',
    fr: 'Loi sur la protection de la maternité (MSchG) §§ 3–8',
    it: 'Legge sulla protezione della maternità (MSchG) §§ 3–8',
  },
  asOf: '2026-12-28',
  contextHint: {
    en: 'For example: due on 14 March 2027, hotel reception, mostly on her feet. Or: due on 10 November 2026, gave birth on 3 November 2026 by caesarean, nursing.',
    de: 'Zum Beispiel: Geburtstermin 14. März 2027, Hotelrezeption, arbeitet meist im Stehen. Oder: Termin 10. November 2026, Geburt am 3. November 2026 mit Kaiserschnitt, stillt.',
    fr: 'Par exemple : terme prévu le 14 mars 2027, réception d’hôtel, travaille surtout debout. Ou : terme le 10 novembre 2026, accouchement le 3 novembre 2026 par césarienne, allaite.',
    it: 'Per esempio: parto previsto il 14 marzo 2027, reception d’albergo, lavora soprattutto in piedi. Oppure: termine il 10 novembre 2026, parto il 3 novembre 2026 con cesareo, allatta.',
  },
  note: {
    en: 'Only write what the woman has told herself, and no diagnosis. What is saved is deleted automatically one year after the birth or due date.',
    de: 'Nur eintragen, was die Frau selbst mitgeteilt hat, und keine Diagnose. Gespeichertes wird ein Jahr nach der Geburt oder dem Geburtstermin automatisch gelöscht.',
    fr: 'N’indiquer que ce que la femme a communiqué elle-même, sans diagnostic. Les données enregistrées sont supprimées automatiquement un an après l’accouchement ou le terme prévu.',
    it: 'Indicare solo ciò che la donna ha comunicato personalmente, senza diagnosi. I dati salvati vengono eliminati automaticamente un anno dopo il parto o la data prevista.',
  },
  told: { dates: ['birthDate', 'dueDate'], days: 365 },
  reading: 'Der Betrieb ist in Österreich. Ein Wort kann zwei Angaben belegen: "Büro" heisst work "other" und standing "no".',
  night: { fromHour: 20, toHour: 6 },
  isHoliday,
  circumstances: [
    {
      key: 'dueDate', kind: 'date', label: { en: 'Due date', de: 'Geburtstermin', fr: 'Terme prévu', it: 'Data prevista del parto' },
      ask: 'Der errechnete Termin der Geburt (Geburtstermin, ET, erwartet das Kind am ...). Nicht der Tag, an dem das Kind schon geboren ist, und nicht der Beginn von Mutterschutz oder Karenz.',
    },
    {
      key: 'birthDate', kind: 'date', otherwiseNone: true, label: { en: 'Birth', de: 'Geburt', fr: 'Accouchement', it: 'Parto' },
      ask: 'Der Tag, an dem das Kind geboren wurde. Nur wenn die Geburt schon war.',
    },
    {
      key: 'birthKind', kind: 'choice', after: 'birthDate', label: { en: 'Premature or multiple birth or caesarean', de: 'Frühgeburt, Mehrlinge oder Kaiserschnitt', fr: 'Naissance prématurée ou multiple, césarienne', it: 'Parto prematuro, plurimo o cesareo' },
      ask: 'War es eine Frühgeburt, eine Mehrlingsgeburt oder ein Kaiserschnitt? Steht davon nichts im Text, lass die Angabe weg.',
      options: [
        { key: 'special', ask: 'Frühgeburt, Zwillinge, Mehrlinge oder Kaiserschnitt', label: { en: 'Yes', de: 'Ja', fr: 'Oui', it: 'Sì' } },
        { key: 'normal', ask: 'ausdrücklich nichts davon, normale oder spontane Geburt', label: { en: 'No', de: 'Nein', fr: 'Non', it: 'No' } },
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
      key: 'exemptFrom', kind: 'date', otherwiseNone: true, label: { en: 'Exempt from work since', de: 'Freigestellt ab', fr: 'Dispensée de travail depuis', it: 'Esonerata dal lavoro dal' },
      ask: 'Ab welchem Tag ist sie wegen der Schwangerschaft mit ärztlichem Zeugnis freigestellt (Freistellungszeugnis, vorzeitiger Mutterschutz)? Der gewöhnliche Mutterschutz acht Wochen vor der Geburt zählt nicht.',
    },
    {
      key: 'work', kind: 'choice', label: { en: 'Kind of business', de: 'Art des Betriebs', fr: 'Type d’entreprise', it: 'Tipo di azienda' },
      ask: 'In welcher Art Betrieb arbeitet sie? Auch aus dem Beruf, wenn er eindeutig ist (Kellnerin: Gastgewerbe, Krankenschwester: Pflege).',
      options: [
        { key: 'hospitality', ask: 'Gastgewerbe: Restaurant, Café, Hotel', label: { en: 'Hospitality', de: 'Gastgewerbe', fr: 'Hôtellerie-restauration', it: 'Settore alberghiero e della ristorazione' } },
        { key: 'care', ask: 'Pflegepersonal in Krankenhaus oder Pflegeheim', label: { en: 'Nursing in a hospital or home', de: 'Pflege in Krankenanstalt oder Heim', fr: 'Soins en hôpital ou en établissement', it: 'Cura in ospedale o in casa di cura' } },
        { key: 'transport', ask: 'Verkehrswesen: Bahn, Bus, Flug', label: { en: 'Transport', de: 'Verkehrswesen', fr: 'Transports', it: 'Trasporti' } },
        { key: 'theatre', ask: 'Bühnenmitglied eines Theaters: Schauspielerin, Sängerin, Tänzerin', label: { en: 'Member of a stage company', de: 'Bühnenmitglied', fr: 'Artiste de scène engagée', it: 'Membro di una compagnia teatrale' } },
        { key: 'performance', ask: 'andere Arbeit bei Konzert, Theater, Veranstaltung, Film oder Kino', label: { en: 'Performances, events, film, cinema', de: 'Aufführungen, Veranstaltungen, Film, Kino', fr: 'Spectacles, événements, film, cinéma', it: 'Spettacoli, eventi, film, cinema' } },
        { key: 'continuous', ask: 'Betrieb, der rund um die Uhr mit Schichtwechsel arbeitet', label: { en: 'Shifts around the clock', de: 'Ununterbrochener Schichtbetrieb', fr: 'Travail posté en continu', it: 'Turni a ciclo continuo' } },
        { key: 'shifts', ask: 'mehrschichtiger Betrieb, nicht rund um die Uhr', label: { en: 'Several shifts', de: 'Mehrschichtiger Betrieb', fr: 'Plusieurs équipes', it: 'Più turni' } },
        { key: 'other', ask: 'jeder andere Betrieb: Büro, Handel, Werkstatt', label: { en: 'Other', de: 'Anderer Betrieb', fr: 'Autre entreprise', it: 'Altra azienda' } },
      ],
    },
    {
      key: 'standing', kind: 'choice', label: { en: 'Work on her feet', de: 'Arbeit im Stehen', fr: 'Travail debout', it: 'Lavoro in piedi' },
      ask: 'Arbeitet die Frau im Stehen? Nur wenn der Text etwas zum Stehen oder Sitzen sagt oder die Arbeit klar im Büro ist; aus dem Beruf allein schliesst du nicht auf Stehen.',
      options: [
        { key: 'mostly', ask: 'hauptsächlich oder den ganzen Tag im Stehen', label: { en: 'Mostly', de: 'Hauptsächlich', fr: 'Surtout', it: 'Soprattutto' } },
        { key: 'limited', ask: 'im Stehen, aber höchstens vier Stunden am Tag', label: { en: 'At most 4 h a day', de: 'Höchstens 4 Std am Tag', fr: 'Au plus 4 h par jour', it: 'Al massimo 4 h al giorno' } },
        { key: 'no', ask: 'sitzend, im Büro oder nur selten im Stehen', label: { en: 'No', de: 'Nein', fr: 'Non', it: 'No' } },
      ],
    },
    {
      key: 'nightPermit', kind: 'days', otherwiseNone: true, label: { en: 'Permit for evening work', de: 'Bewilligung für Arbeit nach 20 Uhr', fr: 'Autorisation de travail après 20 h', it: 'Permesso per lavoro dopo le 20' },
      ask: 'Für welche Tage hat das Arbeitsinspektorat die Arbeit nach 20 Uhr bewilligt? Nur wenn ausdrücklich eine Bewilligung vorliegt.',
    },
    {
      key: 'sundayPermit', kind: 'days', otherwiseNone: true, label: { en: 'Permit for Sundays and holidays', de: 'Bewilligung für Sonn- und Feiertage', fr: 'Autorisation pour dimanches et jours fériés', it: 'Permesso per domeniche e giorni festivi' },
      ask: 'Für welche Tage hat das Arbeitsinspektorat Sonntags- oder Feiertagsarbeit bewilligt? Nur wenn ausdrücklich eine Bewilligung vorliegt.',
    },
    {
      key: 'sundayGround', kind: 'choice', otherwiseNone: true, label: { en: 'Ground for Sunday work', de: 'Grund für Sonntagsarbeit', fr: 'Motif du travail du dimanche', it: 'Motivo del lavoro domenicale' },
      ask: 'Nennt der Text einen dieser Gründe für Arbeit am Sonntag oder Feiertag?',
      options: [
        { key: 'closedDay', ask: 'die ganze Belegschaft hat ihre Wochenruhe an einem bestimmten Werktag (Ruhetag)', label: { en: 'The whole staff rests on a fixed weekday', de: 'Wochenruhe aller an einem festen Werktag', fr: 'Repos de tout le personnel un jour ouvrable fixe', it: 'Riposo di tutto il personale in un giorno feriale fisso' } },
        { key: 'small', ask: 'höchstens fünf Beschäftigte, und nur eine weitere Person kann ihre Arbeit machen', label: { en: 'At most five employees, one other can do the work', de: 'Höchstens fünf Beschäftigte, nur eine Vertretung', fr: 'Cinq employés au plus, une seule remplaçante', it: 'Al massimo cinque dipendenti, una sola sostituta' } },
        { key: 'weekendsOnly', ask: 'sie arbeitete schon vor der Meldung der Schwangerschaft nur an Samstagen, Sonntagen oder Feiertagen', label: { en: 'Worked only weekends and holidays before', de: 'Arbeitete schon vorher nur am Wochenende und an Feiertagen', fr: 'Ne travaillait déjà que les week-ends et jours fériés', it: 'Lavorava già solo nei fine settimana e nei festivi' } },
        { key: 'none', ask: 'keiner davon', label: { en: 'None of these', de: 'Keiner davon', fr: 'Aucun', it: 'Nessuno' } },
      ],
    },
  ],
  rules: [
    {
      id: 'mschg3-1', article: '§ 3 Abs. 1 MSchG', url: mschg('3'),
      text: 'Werdende Mütter dürfen in den letzten acht Wochen vor der voraussichtlichen Entbindung (Achtwochenfrist) nicht beschäftigt werden. Erfolgt die Entbindung früher oder später als im Zeugnis angegeben, so verkürzt oder verlängert sich diese Frist entsprechend (Abs. 2).',
      when: [{ workedOver: 0 }],
      during: [{ from: due(-8 * WEEK), until: birth(0) }],
    },
    {
      id: 'mschg3-3', article: '§ 3 Abs. 3 MSchG', url: mschg('3'),
      text: 'Über die Achtwochenfrist hinaus darf eine werdende Mutter auch dann nicht beschäftigt werden, wenn nach einem von ihr vorgelegten fachärztlichen Zeugnis Leben oder Gesundheit von Mutter oder Kind bei Fortdauer der Beschäftigung gefährdet wäre.',
      when: [{ workedOver: 0 }],
      // Without a day told nobody is exempt: it is its own `expected`, so it is never unclear.
      during: [{ from: { date: 'exemptFrom', expected: 'exemptFrom', days: 0 }, until: birth(0) }],
    },
    {
      id: 'mschg5-1', article: '§ 5 Abs. 1 MSchG', url: mschg('5'),
      text: 'Dienstnehmerinnen dürfen bis zum Ablauf von acht Wochen nach ihrer Entbindung nicht beschäftigt werden.',
      when: [{ workedOver: 0 }],
      during: [{ from: birth(1), until: birth(8 * WEEK + 1) }],
    },
    {
      id: 'mschg5-1-long', article: '§ 5 Abs. 1 MSchG', url: mschg('5'),
      text: 'Bei Frühgeburten, Mehrlingsgeburten oder Kaiserschnittentbindungen beträgt diese Frist mindestens zwölf Wochen.',
      when: [{ workedOver: 0 }],
      only: { birthKind: ['special'] },
      during: [{ from: birth(8 * WEEK + 1), until: birth(12 * WEEK + 1) }],
    },
    {
      id: 'mschg5-1-early', article: '§ 5 Abs. 1 MSchG', url: mschg('5'),
      text: 'Ist eine Verkürzung der Achtwochenfrist vor der Entbindung eingetreten, so verlängert sich die Schutzfrist nach der Entbindung im Ausmass dieser Verkürzung, höchstens jedoch auf 16 Wochen.',
      when: [{ workedOver: 0 }],
      // So many days early, so many days longer: the period ends as if the child had been born on the due date.
      during: [
        { from: birth(8 * WEEK + 1), until: [told(8 * WEEK + 1), LONGEST] },
        { from: birth(12 * WEEK + 1), until: [told(12 * WEEK + 1), LONGEST], only: { birthKind: ['special'] } },
      ],
    },
    {
      id: 'mschg4-2', article: '§ 4 Abs. 2 Z 2 MSchG', url: mschg('4'),
      text: 'Nach Ablauf der 20. Schwangerschaftswoche sind Arbeiten, die überwiegend im Stehen verrichtet werden müssen, verboten, sofern sie länger als vier Stunden verrichtet werden, auch dann, wenn Sitzgelegenheiten zum kurzen Ausruhen benützt werden können.',
      when: [{ workedOver: 4 * H }],
      only: { standing: ['mostly'] },
      during: [{ from: due(-20 * WEEK), until: birth(0) }],
    },
    {
      id: 'mschg6-1', article: '§ 6 Abs. 1 MSchG', url: mschg('6'),
      text: 'Werdende und stillende Mütter dürfen, abgesehen von den durch die Abs. 2 und 3 zugelassenen Ausnahmen, von zwanzig bis sechs Uhr nicht beschäftigt werden.',
      when: [{ night: true }],
      during: [PREGNANT, NURSING],
    },
    {
      id: 'mschg7-1', article: '§ 7 Abs. 1 MSchG', url: mschg('7'),
      text: 'Werdende und stillende Mütter dürfen, abgesehen von den durch die Abs. 2 und 3 zugelassenen Ausnahmen, an Sonn- und gesetzlichen Feiertagen nicht beschäftigt werden.',
      when: [{ sunday: true }],
      during: [PREGNANT, NURSING],
    },
    {
      id: 'mschg7-4', article: '§ 7 Abs. 4 MSchG', url: mschg('7'),
      text: 'Die Dienstnehmerin hat in der auf die Sonntagsarbeit folgenden Kalenderwoche Anspruch auf eine ununterbrochene Ruhezeit von mindestens 36 Stunden (Wochenruhe). Die Ruhezeit hat einen ganzen Wochentag einzuschliessen.',
      when: [{ weekBefore: { days: [SUNDAY] }, weekRestUnder: 36 * H }, { weekBefore: { days: [SUNDAY] }, weekFreeDaysUnder: 1 }],
      during: [PREGNANT, NURSING],
    },
    {
      id: 'mschg8-day', article: '§ 8 MSchG', url: mschg('8'),
      text: 'Keinesfalls darf die tägliche Arbeitszeit werdender und stillender Mütter neun Stunden übersteigen.',
      when: [{ workedOver: 9 * H }],
      during: [PREGNANT, NURSING],
    },
    {
      id: 'mschg8-week', article: '§ 8 MSchG', url: mschg('8'),
      text: 'Keinesfalls darf die wöchentliche Arbeitszeit werdender und stillender Mütter 40 Stunden übersteigen.',
      when: [{ weekWorkedOver: 40 * H }],
      during: [PREGNANT, NURSING],
    },
    {
      id: 'mschg8-agreed', article: '§ 8 MSchG', url: mschg('8'),
      text: 'Werdende und stillende Mütter dürfen über die gesetzlich oder in einem Kollektivvertrag festgesetzte tägliche Normalarbeitszeit hinaus nicht beschäftigt werden.',
      when: [{ agreedOver: 15, workedUpTo: 9 * H }],
      during: [PREGNANT, NURSING],
    },
  ],
  exceptions: [
    {
      id: 'mschg6-2', article: '§ 6 Abs. 2 MSchG', url: mschg('6'),
      text: 'Werdende und stillende Mütter, die im Verkehrswesen, bei Musikaufführungen, Theatervorstellungen, öffentlichen Schaustellungen, Darbietungen, Lustbarkeiten, Filmaufnahmen und in Lichtspieltheatern oder als Krankenpflegepersonal in Kranken-, Heil-, Pflege- oder Wohlfahrtsanstalten oder in mehrschichtigen Betrieben beschäftigt sind, dürfen bis zweiundzwanzig Uhr beschäftigt werden, sofern im Anschluss eine ununterbrochene Ruhezeit von mindestens elf Stunden gewährt wird.',
      if: { work: ['transport', 'performance', 'care', 'shifts', 'continuous'] },
      lifts: { 'mschg6-1': [{ earliestStart: 6 * H, latestEnd: 22 * H, restAfter: 11 * H }] },
    },
    {
      id: 'mschg6-2-tag', article: '§ 6 Abs. 2 MSchG', url: mschg('6'),
      text: 'Dienstnehmerinnen im Sinne des § 1 Abs. 1 und 2 des Theaterarbeitsgesetzes dürfen bis vierundzwanzig Uhr beschäftigt werden, sofern im Anschluss eine ununterbrochene Ruhezeit von mindestens elf Stunden gewährt wird.',
      if: { work: ['theatre'] },
      lifts: { 'mschg6-1': [{ earliestStart: 6 * H, latestEnd: 24 * H, restAfter: 11 * H }] },
    },
    {
      id: 'mschg6-3', article: '§ 6 Abs. 3 MSchG', url: mschg('6'),
      text: 'Auf Antrag des Dienstgebers kann das Arbeitsinspektorat im Einzelfall die Beschäftigung im Gastgewerbe bis zweiundzwanzig Uhr bewilligen, wenn dies aus betrieblichen Gründen notwendig ist, es der Gesundheitszustand der Dienstnehmerin erlaubt und danach eine ununterbrochene Ruhezeit von mindestens elf Stunden gesichert ist.',
      if: { nightPermit: 'day', work: ['hospitality'] },
      lifts: { 'mschg6-1': [{ earliestStart: 6 * H, latestEnd: 22 * H, restAfter: 11 * H }] },
      more: true,
    },
    {
      id: 'mschg6-3-stage', article: '§ 6 Abs. 3 MSchG', url: mschg('6'),
      text: 'Auf Antrag des Dienstgebers kann das Arbeitsinspektorat im Einzelfall die Beschäftigung bei Musikaufführungen, Theatervorstellungen, öffentlichen Schaustellungen, Darbietungen, Lustbarkeiten und in Lichtspieltheatern bis dreiundzwanzig Uhr bewilligen, wenn dies aus betrieblichen Gründen notwendig ist, es der Gesundheitszustand der Dienstnehmerin erlaubt und danach eine ununterbrochene Ruhezeit von mindestens elf Stunden gesichert ist.',
      if: { nightPermit: 'day', work: ['performance'] },
      lifts: { 'mschg6-1': [{ earliestStart: 6 * H, latestEnd: 23 * H, restAfter: 11 * H }] },
      more: true,
    },
    {
      id: 'mschg7-2-1', article: '§ 7 Abs. 2 Z 1 MSchG', url: mschg('7'),
      text: 'Das Verbot gilt nicht für die Beschäftigung bei Musikaufführungen, Theatervorstellungen, öffentlichen Schaustellungen, Darbietungen, Lustbarkeiten, Filmaufnahmen, im Gastgewerbe und in Betrieben, in denen ununterbrochen mit Schichtwechsel gearbeitet wird (auch eine Krankenanstalt oder ein Heim nur dann), im Rahmen der sonst zulässigen Sonn- und Feiertagsarbeit.',
      if: { work: ['hospitality', 'performance', 'theatre', 'continuous', 'care'] },
      lifts: { 'mschg7-1': [{}] },
      more: true,
    },
    {
      id: 'mschg7-2-2', article: '§ 7 Abs. 2 Z 2 bis 4 MSchG', url: mschg('7'),
      text: 'Das Verbot gilt nicht in Betrieben, für die Sonn- und Feiertagsarbeit zugelassen ist, wenn die wöchentliche Ruhezeit der gesamten Belegschaft auf einen bestimmten Werktag fällt oder wenn nicht mehr als fünf Dienstnehmer regelmässig beschäftigt sind und ausser ihr nur noch einer eine gleichartige Beschäftigung ausüben kann; ferner nicht für Dienstnehmerinnen, die vor der Meldung der Schwangerschaft ausschliesslich an Samstagen, Sonntagen oder Feiertagen beschäftigt wurden, im bisherigen Ausmass.',
      if: { sundayGround: ['closedDay', 'small', 'weekendsOnly'] },
      lifts: { 'mschg7-1': [{}] },
      more: true,
    },
    {
      id: 'mschg7-3', article: '§ 7 Abs. 3 MSchG', url: mschg('7'),
      text: 'Auf Antrag des Dienstgebers kann das Arbeitsinspektorat im Einzelfall weitere Ausnahmen bewilligen, wenn dies aus betrieblichen Gründen unerlässlich ist.',
      if: { sundayPermit: 'day' },
      lifts: { 'mschg7-1': [{}] },
    },
  ],
});

/** Austria's rulebooks; `isHoliday` says which days are public holidays (the pack's own). */
export const atRulebooks = (isHoliday: (day: string) => boolean): readonly Rulebook[] => [youngWorkers(isHoliday), maternity(isHoliday)];
