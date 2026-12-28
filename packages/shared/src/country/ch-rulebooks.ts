/**
 * Switzerland's rulebooks (`laborLaw.rulebooks`, `../rulebook.ts`): rules of the law that are rare and full of
 * exceptions, kept as data and checked against a person's recorded times, as hints. A new rulebook is data here; what
 * flows into pay, extra time, balances or vacation never comes from one.
 *
 * Young workers: ArG art. 29-31 and the ordinance on their protection (ArGV 5, SR 822.115, as of 1 April 2024), with the
 * trainings exempt from the permit for night and Sunday work (SR 822.115.4, as of 1 August 2022). The texts follow the
 * law's German wording, shortened to what recorded times can show; `url` is SECO's commentary on the article.
 *
 * Pregnant women and nursing mothers: ArG art. 35a and 35b (as of 1 September 2023), ArGV 1 art. 60 and 61 (as of
 * 1 September 2024) and the maternity protection ordinance art. 14 (SR 822.111.52). Weeks and months are counted back
 * from the due date (day 280); the law does not say how a month of pregnancy is counted, so it is one of four weeks,
 * the earlier and more protective reading: the fourth begins 28 weeks before the due date, the sixth 20.
 */

import type { Rulebook, RulebookBound, RulebookSpan } from './types.ts';

const SECO = 'https://www.seco.admin.ch/dam/de/sd-web';
const ART_7 = `${SECO}/fAo6LZ-lKql5/ArGV5-Artikel-07-SECO-AB-2010-DE.pdf`;
const ART_8 = `${SECO}/sg5illzZURui/ArGV5-Artikel-08-SECO-AB-2024-DE.pdf`;
const ARG_30 = `${SECO}/4o2AZjhg0t4E/ArG-Artikel-30-SECO-AB-2012-DE.pdf`;
const ARG_31 = `${SECO}/dtNojs8A9Pkb/ArG-Artikel-31-SECO-AB-2023-DE.pdf`;
const ART_10 = `${SECO}/bQVcFyU6QM1C/ArGV5-Artikel-10-SECO-AB-2010-DE.pdf`;
const ART_11 = `${SECO}/kqPLF3R6iTNG/ArGV5-Artikel-11-SECO-AB-2010-DE.pdf`;
const ART_12 = `${SECO}/UfvnHOtkQZWu/ArGV5-Artikel-12-SECO-AB-2010-DE.pdf`;
const ART_13 = `${SECO}/oaz9SiWiQ05Q/ArGV5-Artikel-13-SECO-AB-2013-DE.pdf`;
const ART_15 = `${SECO}/1NZvfxjJyexE/ArGV5-Artikel-15-SECO-AB-2010-DE.pdf`;
const ART_16 = `${SECO}/YheZkSt2C5XO/ArGV5-Artikel-16-SECO-AB-2010-DE.pdf`;
const ART_17 = `${SECO}/awrmFRDQywX5/ArGV5-Artikel-17-SECO-AB-2010-DE.pdf`;
const WBF = `${SECO}/WNlZMUzLmQj4/ArGV5-Anhang2-WBF-8221154-SECO-AB-2012-DE.pdf`;

const H = 60;

export const CH_YOUNG_WORKERS: Rulebook = {
  key: 'youngWorkers',
  title: { en: 'Young workers', de: 'Jugendliche', fr: 'Jeunes travailleurs', it: 'Giovani lavoratori' },
  source: {
    en: 'Labour Act art. 29–31 and the youth employment protection ordinance (ArGV 5)',
    de: 'ArG Art. 29–31 und Jugendarbeitsschutzverordnung (ArGV 5)',
    fr: 'LTr art. 29 à 31 et ordonnance sur la protection des jeunes travailleurs (OLT 5)',
    it: "LL art. 29–31 e ordinanza sulla protezione dei giovani lavoratori (OLL 5)",
  },
  asOf: '2024-04-01',
  contextHint: {
    en: 'For example: apprentice cook, vocational school on Tuesdays. Or: still at school, holiday job. Or: a permit for Sunday work is there.',
    de: 'Zum Beispiel: Kochlehre EFZ, Berufsschule am Dienstag. Oder: geht noch zur Schule, Ferienjob. Oder: Bewilligung für Sonntagsarbeit liegt vor.',
    fr: 'Par exemple : apprentissage de cuisinier CFC, école professionnelle le mardi. Ou : va encore à l’école, job de vacances. Ou : une autorisation pour le travail du dimanche existe.',
    it: 'Per esempio: apprendistato di cuoco AFC, scuola professionale il martedì. Oppure: va ancora a scuola, lavoro estivo. Oppure: esiste un permesso per il lavoro domenicale.',
  },
  underAge: 18,
  reading: 'Wer noch zur obligatorischen Schule geht oder nur einen Ferienjob oder eine Aushilfe hat, macht keine Lehre.',
  night: { fromHour: 22, toHour: 6 },
  circumstances: [
    {
      key: 'training', kind: 'choice', label: { en: 'Apprenticeship', de: 'Lehre', fr: 'Apprentissage', it: 'Apprendistato' },
      ask: 'Welche berufliche Grundbildung (Lehre, EFZ oder EBA) macht die Person?',
      options: [
        { key: 'none', ask: 'keine Lehre: Aushilfe, Ferienjob, Schülerin oder Schüler, Lehre abgebrochen', label: { en: 'No apprenticeship', de: 'Keine Lehre', fr: 'Pas d’apprentissage', it: 'Nessun apprendistato' } },
        { key: 'hospitality', ask: 'Gastgewerbe und Hauswirtschaft: Koch/Köchin, Küchenangestellte, Restauration, Hotellerie, Hotelfach, Hauswirtschaft, Systemgastronomie, Hotelkommunikation, KV der Branche Hotel-Gastro-Tourismus', label: { en: 'Hospitality and housekeeping', de: 'Gastgewerbe und Hauswirtschaft', fr: 'Hôtellerie-restauration et intendance', it: 'Settore alberghiero e della ristorazione, economia domestica' } },
        { key: 'bakery', ask: 'Bäcker/in, Konditor/in, Confiseur/in', label: { en: 'Bakery and confectionery', de: 'Bäckerei, Konditorei, Confiserie', fr: 'Boulangerie, pâtisserie, confiserie', it: 'Panetteria, pasticceria, confetteria' } },
        { key: 'bakeryRetail', ask: 'Detailhandel in der Branche Bäckerei/Konditorei/Confiserie', label: { en: 'Retail, bakery trade', de: 'Detailhandel Bäckerei/Konditorei/Confiserie', fr: 'Commerce de détail, boulangerie/pâtisserie/confiserie', it: 'Commercio al dettaglio, panetteria/pasticceria/confetteria' } },
        { key: 'dairy', ask: 'Milchtechnologie, Milchpraktiker/in', label: { en: 'Dairy technology', de: 'Milchtechnologie', fr: 'Technologie laitière', it: 'Tecnologia del latte' } },
        { key: 'foodBakery', ask: 'Lebensmitteltechnologie, Schwerpunkt Backwaren', label: { en: 'Food technology, baked goods', de: 'Lebensmitteltechnologie, Backwaren', fr: 'Technologie alimentaire, produits de boulangerie', it: 'Tecnologia alimentare, prodotti da forno' } },
        { key: 'food', ask: 'Lebensmitteltechnologie, anderer oder kein genannter Schwerpunkt', label: { en: 'Food technology, other', de: 'Lebensmitteltechnologie, übrige', fr: 'Technologie alimentaire, autres', it: 'Tecnologia alimentare, altri' } },
        { key: 'plantOperator', ask: 'Anlagenführer/in', label: { en: 'Plant operator', de: 'Anlagenführer/in', fr: 'Opérateur/trice de machines automatisées', it: 'Operatore/trice di linee di produzione' } },
        { key: 'butchery', ask: 'Fleischfachleute, Metzger/in, Fleischfachassistenz', label: { en: 'Butchery', de: 'Fleischfachbranche', fr: 'Boucherie-charcuterie', it: 'Macelleria' } },
        { key: 'animals', ask: 'Pferdefachleute, Pferdewart/in, Tierpflege', label: { en: 'Animal and horse care', de: 'Tierhaltung und -pflege', fr: 'Garde et soins d’animaux', it: 'Detenzione e cura di animali' } },
        { key: 'health', ask: 'Gesundheitswesen: Fachfrau/Fachmann Gesundheit (FaGe), Betreuung (FaBe), medizinische oder tiermedizinische Praxisassistenz (MPA), Assistenz Gesundheit und Soziales (AGS)', label: { en: 'Health and care', de: 'Gesundheitswesen', fr: 'Santé et accompagnement', it: 'Sanità e assistenza' } },
        { key: 'track', ask: 'Gleisbau', label: { en: 'Track construction', de: 'Gleisbau', fr: 'Construction de voies ferrées', it: 'Costruzione di binari' } },
        { key: 'power', ask: 'Netzelektrik, Schwerpunkt Energie oder Telekommunikation', label: { en: 'Power grid, energy or telecom', de: 'Netzelektrik, Energie oder Telekommunikation', fr: 'Électricité de réseau, énergie ou télécommunications', it: 'Elettricità per reti, energia o telecomunicazioni' } },
        { key: 'overheadLines', ask: 'Netzelektrik, Schwerpunkt Fahrleitungen', label: { en: 'Power grid, overhead lines', de: 'Netzelektrik, Fahrleitungen', fr: 'Électricité de réseau, lignes de contact', it: 'Elettricità per reti, linee di contatto' } },
        { key: 'publicTransport', ask: 'Fachfrau/Fachmann öffentlicher Verkehr', label: { en: 'Public transport', de: 'Öffentlicher Verkehr', fr: 'Transports publics', it: 'Trasporti pubblici' } },
        { key: 'trainRetail', ask: 'Detailhandel in der Branche öffentlicher Verkehr, Einsatz im Zug', label: { en: 'Retail, public transport, on trains', de: 'Detailhandel öffentlicher Verkehr, Zug', fr: 'Commerce de détail, transports publics, train', it: 'Commercio al dettaglio, trasporti pubblici, treno' } },
        { key: 'stationRetail', ask: 'Detailhandel in der Branche öffentlicher Verkehr, Einsatz im Verkauf', label: { en: 'Retail, public transport, sales', de: 'Detailhandel öffentlicher Verkehr, Verkauf', fr: 'Commerce de détail, transports publics, vente', it: 'Commercio al dettaglio, trasporti pubblici, vendita' } },
        { key: 'logistics', ask: 'Logistik, Distribution und Lager, oder ohne genannte Fachrichtung', label: { en: 'Logistics, distribution and storage', de: 'Logistik, Distribution und Lager', fr: 'Logistique, distribution et stockage', it: 'Logistica, distribuzione e magazzino' } },
        { key: 'logisticsTransport', ask: 'Logistik, Fachrichtung Verkehr', label: { en: 'Logistics, transport', de: 'Logistik, Verkehr', fr: 'Logistique, transport', it: 'Logistica, trasporti' } },
        { key: 'events', ask: 'Veranstaltungsfachleute', label: { en: 'Event technology', de: 'Veranstaltungsfachleute', fr: 'Techniscéniste', it: 'Addetto/a alla tecnica di scena' } },
        { key: 'other', ask: 'jede andere Lehre (zum Beispiel KV, Schreinerei, Detailhandel in anderen Branchen wie Kleider, Sport oder Lebensmittel)', label: { en: 'Another apprenticeship', de: 'Andere Lehre', fr: 'Autre apprentissage', it: 'Altro apprendistato' } },
      ],
    },
    {
      key: 'schoolDays', kind: 'days', label: { en: 'Vocational school or course days', de: 'Berufsschul- und Kurstage', fr: 'Jours d’école professionnelle ou de cours', it: 'Giorni di scuola professionale o di corso' },
      ask: 'An welchen Tagen besucht die Person die Berufsschule oder überbetriebliche Kurse? Nur die Berufsschule von Lernenden, nicht die obligatorische Schule.',
    },
    {
      key: 'schooling', kind: 'choice', label: { en: 'School', de: 'Schule', fr: 'École', it: 'Scuola' },
      ask: 'Geht die Person noch in die obligatorische Schule, und ist gerade Schulzeit?',
      options: [
        { key: 'term', ask: 'geht zur Schule, und der Text nennt keine Ferien', label: { en: 'At school, school time', de: 'Schulzeit', fr: 'À l’école, période scolaire', it: 'A scuola, periodo scolastico' } },
        { key: 'holidays', ask: 'geht zur Schule, und der Text nennt Ferien (Sommer-, Herbst-, Sport-, Frühlingsferien, Ferienjob)', label: { en: 'At school, holidays', de: 'Schulferien', fr: 'À l’école, vacances', it: 'A scuola, vacanze' } },
        { key: 'trial', ask: 'Schnupperlehre oder Berufswahlpraktikum', label: { en: 'Work trial', de: 'Berufswahlpraktikum', fr: 'Stage d’orientation', it: 'Stage di orientamento' } },
        { key: 'left', ask: 'geht nicht mehr zur obligatorischen Schule, zum Beispiel in einer Lehre', label: { en: 'Left school', de: 'Schule beendet', fr: 'Scolarité terminée', it: 'Scuola terminata' } },
      ],
    },
    {
      key: 'work', kind: 'choice', label: { en: 'Kind of work', de: 'Art der Arbeit', fr: 'Type de travail', it: 'Tipo di lavoro' },
      ask: 'Welche Art Arbeit?',
      options: [
        { key: 'light', ask: 'leichte Arbeit: Botengänge, Prospekte oder Zeitungen verteilen, leichte Arbeiten im Büro oder Laden, Schnuppern', label: { en: 'Light work', de: 'Leichte Arbeit', fr: 'Travaux légers', it: 'Lavori leggeri' } },
        { key: 'performance', ask: 'Auftritt oder Mitwirkung bei Kultur, Kunst, Sport oder Werbung', label: { en: 'Performance or advertising', de: 'Darbietung oder Werbung', fr: 'Spectacle ou publicité', it: 'Spettacolo o pubblicità' } },
        { key: 'other', ask: 'andere Arbeit', label: { en: 'Other work', de: 'Andere Arbeit', fr: 'Autre travail', it: 'Altro lavoro' } },
      ],
    },
    {
      key: 'nightPermit', kind: 'days', label: { en: 'Permit for night work', de: 'Bewilligung für Nachtarbeit', fr: 'Autorisation de travail de nuit', it: 'Permesso per lavoro notturno' },
      ask: 'Für welche Tage liegt eine Bewilligung der Behörde für Nachtarbeit vor? Nur wenn ausdrücklich eine Bewilligung genannt ist.',
      otherwiseNone: true,
    },
    {
      key: 'sundayPermit', kind: 'days', label: { en: 'Permit for Sunday work', de: 'Bewilligung für Sonntagsarbeit', fr: 'Autorisation de travail du dimanche', it: 'Permesso per lavoro domenicale' },
      ask: 'Für welche Tage liegt eine Bewilligung der Behörde für Sonntagsarbeit vor? Nur wenn ausdrücklich eine Bewilligung genannt ist.',
      otherwiseNone: true,
    },
    {
      key: 'event', kind: 'days', label: { en: 'Cultural, artistic or sports event', de: 'Kultureller, künstlerischer oder sportlicher Anlass', fr: 'Manifestation culturelle, artistique ou sportive', it: 'Manifestazione culturale, artistica o sportiva' },
      ask: 'An welchen Tagen arbeitet die Person an einem kulturellen, künstlerischen oder sportlichen Anlass (Konzert, Theater, Match), der nur abends oder am Sonntag stattfindet? Ein gewöhnlicher Betrieb wie Kino, Restaurant oder Laden ist kein Anlass.',
      otherwiseNone: true,
    },
    {
      key: 'resort', kind: 'choice', label: { en: 'Business in a tourist resort', de: 'Betrieb in einem Fremdenverkehrsgebiet', fr: 'Entreprise en région touristique', it: 'Azienda in una regione turistica' },
      ask: 'Ist der Betrieb in einem Fremdenverkehrsgebiet?',
      otherwiseNone: true,
      options: [
        { key: 'yes', ask: 'die Angaben nennen ein Fremdenverkehrsgebiet oder einen Ferienort', label: { en: 'Yes', de: 'Ja', fr: 'Oui', it: 'Sì' } },
        { key: 'no', ask: 'nein', label: { en: 'No', de: 'Nein', fr: 'Non', it: 'No' } },
      ],
    },
    {
      key: 'dayFromFive', kind: 'choice', label: { en: 'The business’s day begins at 5:00', de: 'Betrieblicher Tag beginnt um 5 Uhr', fr: 'Le jour de l’entreprise commence à 5 h', it: 'La giornata aziendale inizia alle 5' },
      ask: 'Hat der Betrieb den Beginn der Tagesarbeit auf 5 Uhr festgelegt?',
      otherwiseNone: true,
      options: [
        { key: 'yes', ask: 'ausdrücklich ja', label: { en: 'Yes', de: 'Ja', fr: 'Oui', it: 'Sì' } },
        { key: 'no', ask: 'nein', label: { en: 'No', de: 'Nein', fr: 'Non', it: 'No' } },
      ],
    },
    {
      key: 'forceMajeure', kind: 'days', label: { en: 'Disruption by force majeure', de: 'Betriebsstörung durch höhere Gewalt', fr: 'Perturbation due à un cas de force majeure', it: 'Perturbazione per forza maggiore' },
      ask: 'An welchen Tagen war die Arbeit wegen höherer Gewalt nötig (Hochwasser, Überschwemmung, Brand, Sturm)? Nennt der Text ein solches Ereignis als Grund, aber keine Tage: "all".',
      otherwiseNone: true,
    },
  ],
  rules: [
    {
      id: 'arg30-1', article: 'ArG Art. 30 Abs. 1', url: ARG_30, ages: { under: 15 },
      text: 'Vor dem vollendeten 15. Altersjahr dürfen Jugendliche nicht beschäftigt werden. Vorbehalten: leichte Arbeiten und Botengänge ab 13 Jahren (ArGV 5 Art. 8) sowie kulturelle, künstlerische und sportliche Darbietungen und Werbung (ArGV 5 Art. 7).',
      when: [{}],
    },
    {
      id: 'argv5-10', article: 'ArGV 5 Art. 10', url: ART_10, ages: { under: 13 },
      text: 'Die Höchstarbeitszeit für Jugendliche unter 13 Jahren beträgt drei Stunden pro Tag und neun Stunden pro Woche.',
      when: [{ workedOver: 3 * H }, { weekWorkedOver: 9 * H }],
    },
    {
      id: 'argv5-11-a', article: 'ArGV 5 Art. 11 Bst. a', url: ART_11, ages: { from: 13, under: 15 },
      text: 'Schulpflichtige Jugendliche ab 13 Jahren, während der Schulzeit: höchstens drei Stunden pro Tag und neun Stunden pro Woche.',
      when: [{ workedOver: 3 * H }, { weekWorkedOver: 9 * H }],
      only: { schooling: ['term'] },
    },
    {
      id: 'argv5-11-b', article: 'ArGV 5 Art. 11 Bst. b', url: ART_11, ages: { from: 13, under: 15 },
      text: 'Schulpflichtige Jugendliche ab 13 Jahren, während der halben Dauer der Schulferien oder während eines Berufswahlpraktikums (höchstens zwei Wochen): höchstens acht Stunden pro Tag und 40 Stunden pro Woche, jeweils zwischen 6 Uhr und 18 Uhr; bei mehr als fünf Stunden eine Pause von mindestens einer halben Stunde.',
      when: [{ workedOver: 8 * H }, { weekWorkedOver: 40 * H }, { startBefore: 6 * H }, { endAfter: 18 * H }, { workedOver: 5 * H, breakUnder: 30 }],
      only: { schooling: ['holidays', 'trial'] },
    },
    {
      id: 'arg31-1', article: 'ArG Art. 31 Abs. 1', url: ARG_31,
      text: 'Die tägliche Arbeitszeit der Jugendlichen darf nicht mehr als neun Stunden betragen, allfällige Überzeitarbeit und obligatorischer Unterricht in der Arbeitszeit eingerechnet.',
      when: [{ workedOver: 9 * H }],
    },
    {
      id: 'arg31-2-span', article: 'ArG Art. 31 Abs. 2', url: ARG_31,
      text: 'Die Tagesarbeit der Jugendlichen muss, mit Einschluss der Pausen, innerhalb eines Zeitraumes von zwölf Stunden liegen.',
      when: [{ spanOver: 12 * H }],
    },
    {
      id: 'arg31-2-20', article: 'ArG Art. 31 Abs. 2 und 4', url: ARG_31, ages: { under: 16 },
      text: 'Jugendliche bis zum vollendeten 16. Altersjahr dürfen höchstens bis 20 Uhr beschäftigt werden, am Morgen nicht vor 6 Uhr (vor 5 Uhr nie; ab 5 Uhr nur, wenn der Betrieb den Tag um 5 Uhr beginnen lässt).',
      when: [{ endAfter: 20 * H }, { startBefore: 6 * H }],
    },
    {
      id: 'arg31-2-22', article: 'ArG Art. 31 Abs. 2 und 4', url: ARG_31, ages: { from: 16 },
      text: 'Jugendliche von mehr als 16 Jahren dürfen höchstens bis 22 Uhr beschäftigt werden. Während der Nacht (22 bis 6 Uhr) darf der Arbeitgeber Jugendliche nicht beschäftigen. Legt der Betrieb den Beginn der Tagesarbeit auf 5 Uhr fest, gilt dies auch für Jugendliche als Tagesarbeit. Ausnahmen durch Verordnung.',
      when: [{ night: true }],
    },
    {
      id: 'arg31-4-sunday', article: 'ArG Art. 31 Abs. 4', url: ARG_31,
      text: 'Der Arbeitgeber darf Jugendliche an Sonntagen und den Sonntagen gleichgestellten Feiertagen nicht beschäftigen. Ausnahmen durch Verordnung.',
      when: [{ sunday: true }],
    },
    {
      id: 'arg31-3', article: 'ArG Art. 31 Abs. 3', url: ARG_31, ages: { under: 16 },
      text: 'Jugendliche dürfen bis zum vollendeten 16. Altersjahr zu Überzeitarbeit nicht eingesetzt werden.',
      when: [{ weekOvertime: true }],
    },
    {
      id: 'argv5-16-1', article: 'ArGV 5 Art. 16 Abs. 1', url: ART_16,
      text: 'Jugendlichen ist eine zusammenhängende tägliche Ruhezeit von mindestens zwölf Stunden zu gewähren.',
      when: [{ restUnder: 12 * H }],
    },
    {
      id: 'argv5-16-2', article: 'ArGV 5 Art. 16 Abs. 2', url: ART_16,
      text: 'Jugendliche dürfen vor Berufsschultagen oder überbetrieblichen Kursen längstens bis 20 Uhr beschäftigt werden.',
      when: [{ endAfter: 20 * H }],
      only: { training: { not: ['none'] }, schoolDays: 'nextDay' },
    },
    {
      id: 'argv5-17-1', article: 'ArGV 5 Art. 17 Abs. 1', url: ART_17, ages: { from: 16 },
      text: 'Jugendliche ab 16 Jahren dürfen nur an Werktagen und längstens bis 22 Uhr zu Überzeitarbeit herangezogen werden.',
      when: [{ weekOvertime: true, sunday: true }, { weekOvertime: true, night: true }],
    },
    {
      id: 'argv5-17-2', article: 'ArGV 5 Art. 17 Abs. 2', url: ART_17,
      text: 'Jugendliche dürfen während der beruflichen Grundbildung nicht zu Überzeitarbeit herangezogen werden, ausser wenn dies zur Behebung einer Betriebsstörung infolge höherer Gewalt unentbehrlich ist.',
      when: [{ weekOvertime: true }],
      only: { training: { not: ['none'] } },
    },
  ],
  exceptions: [
    {
      id: 'argv5-7', article: 'ArGV 5 Art. 7', url: ART_7,
      text: 'Jugendliche dürfen für kulturelle, künstlerische und sportliche Tätigkeiten sowie zu Werbezwecken beschäftigt werden, sofern Gesundheit, Sicherheit, Entwicklung, Schulbesuch und Schulleistung nicht leiden. Unter 15 Jahren ist die Beschäftigung der kantonalen Behörde 14 Tage vorher anzuzeigen.',
      if: { work: ['performance'] },
      lifts: { 'arg30-1': [{}] },
      more: true,
    },
    {
      id: 'argv5-8', article: 'ArGV 5 Art. 8', url: ART_8,
      text: 'Jugendliche dürfen ab 13 Jahren beschäftigt werden, sofern die Arbeit keinen negativen Einfluss auf Gesundheit, Sicherheit und Entwicklung hat und weder den Schulbesuch noch die Schulleistung beeinträchtigt.',
      if: { work: ['light'] },
      lifts: { 'arg30-1': [{ ages: { from: 13 } }] },
      more: true,
    },
    {
      id: 'argv5-12-2', article: 'ArGV 5 Art. 12 Abs. 2', url: ART_12,
      text: 'Wird der Beginn der betrieblichen Tagesarbeit auf 5 Uhr festgelegt, so gilt dies für Jugendliche ebenfalls als Tagesarbeit.',
      if: { dayFromFive: ['yes'] },
      lifts: { 'arg31-2-20': [{ earliestStart: 5 * H, latestEnd: 20 * H }], 'arg31-2-22': [{ earliestStart: 5 * H, latestEnd: 22 * H }] },
    },
    {
      id: 'argv5-12', article: 'ArGV 5 Art. 12', url: ART_12,
      text: 'Nachtarbeit zwischen 22 und 6 Uhr während höchstens neun Stunden innerhalb von zehn Stunden kann bewilligt werden, wenn sie für die Ziele der beruflichen Grundbildung oder zur Behebung einer Betriebsstörung infolge höherer Gewalt unentbehrlich ist.',
      if: { nightPermit: 'day' },
      lifts: { 'arg31-2-22': [{}] },
      more: true,
    },
    {
      id: 'argv5-13', article: 'ArGV 5 Art. 13', url: ART_13,
      text: 'Sonntagsarbeit kann ab 16 Jahren bewilligt werden.',
      if: { sundayPermit: 'day' },
      lifts: { 'arg31-4-sunday': [{ ages: { from: 16 } }] },
      more: true,
    },
    {
      id: 'argv5-15-1', article: 'ArGV 5 Art. 15 Abs. 1', url: ART_15,
      text: 'Bei kulturellen, künstlerischen und sportlichen Anlässen, die nur abends oder am Sonntag stattfinden, dürfen Jugendliche ausnahmsweise bis 23 Uhr und am Sonntag beschäftigt werden (nicht für Werbung).',
      if: { event: 'day' },
      lifts: { 'arg31-2-20': [{ earliestStart: 6 * H, latestEnd: 23 * H }], 'arg31-2-22': [{ earliestStart: 6 * H, latestEnd: 23 * H }], 'arg31-4-sunday': [{}] },
      more: true,
    },
    {
      id: 'argv5-15-2', article: 'ArGV 5 Art. 15 Abs. 2', url: ART_15,
      text: 'In Betrieben in Fremdenverkehrsgebieten dürfen Jugendliche ab 16 Jahren ausserhalb der Berufsbildung an 26 Sonntagen pro Kalenderjahr beschäftigt werden. Gilt nicht für Lernende.',
      if: { resort: ['yes'], training: ['none'] },
      lifts: { 'arg31-4-sunday': [{ ages: { from: 16 }, sundaysPerYear: 26 }] },
    },
    {
      id: 'argv5-17-2-x', article: 'ArGV 5 Art. 17 Abs. 2', url: ART_17,
      text: 'Überzeitarbeit während der beruflichen Grundbildung ist zulässig, wenn sie zur Behebung einer Betriebsstörung infolge höherer Gewalt unentbehrlich ist.',
      if: { forceMajeure: 'day' },
      lifts: { 'argv5-17-2': [{}] },
      more: true,
    },
    {
      id: 'wbf-2', article: 'SR 822.115.4 Art. 2', url: WBF,
      text: 'Gastgewerbe und Hauswirtschaft (Hauswirtschaft EFZ/EBA, Hotellerie EBA, Hotelfachleute EFZ, Restauration EFZ/EBA, Koch/Köchin EFZ, Küchenangestellte EBA, Kaufleute EFZ der Branche Hotel-Gastro-Tourismus, Systemgastronomie EFZ, Hotelkommunikation EFZ): ab 16 Jahren bis 23 Uhr, höchstens 10 Nächte pro Jahr bis 1 Uhr; vor Berufsschul- und Kurstagen höchstens bis 20 Uhr. Sonntage erlaubt, mindestens 12 Sonntage pro Jahr (ohne Feriensonntage) sind frei zu geben.',
      if: { training: ['hospitality'] },
      lifts: { 'arg31-2-22': [{ ages: { from: 16 }, earliestStart: 6 * H, latestEnd: 23 * H, later: { until: 25 * H, perYear: 10 } }], 'arg31-4-sunday': [{ ages: { from: 16 } }] },
      more: true,
    },
    {
      id: 'wbf-3', article: 'SR 822.115.4 Art. 3', url: WBF,
      text: 'Bäckerei-Konditorei-Confiserie EFZ/EBA: ab 16 Jahren höchstens 5 Nächte pro Woche ab 4 Uhr (vor Sonn- und Feiertagen ab 3 Uhr) und höchstens 1 Sonntag pro Monat; ab 17 Jahren höchstens 5 Nächte pro Woche ab 3 Uhr (vor Sonn- und Feiertagen ab 2 Uhr) und höchstens 2 Sonntage pro Monat.',
      if: { training: ['bakery'] },
      lifts: { 'arg31-2-22': [{ ages: { from: 17 }, earliestStart: 3 * H, earliestStartAtSunday: 2 * H, latestEnd: 22 * H, nightsPerWeek: 5 }, { ages: { from: 16 }, earliestStart: 4 * H, earliestStartAtSunday: 3 * H, latestEnd: 22 * H, nightsPerWeek: 5 }], 'arg31-4-sunday': [{ ages: { from: 17 }, sundaysPerMonth: 2 }, { ages: { from: 16 }, sundaysPerMonth: 1 }] },
    },
    {
      id: 'wbf-4', article: 'SR 822.115.4 Art. 4', url: WBF,
      text: 'Detailhandel EFZ/EBA der Branche Bäckerei/Konditorei/Confiserie: ab 16 Jahren höchstens 1 Sonntag pro Monat, ab 17 Jahren höchstens 2. Keine Nachtarbeit.',
      if: { training: ['bakeryRetail'] },
      lifts: { 'arg31-4-sunday': [{ ages: { from: 17 }, sundaysPerMonth: 2 }, { ages: { from: 16 }, sundaysPerMonth: 1 }] },
    },
    {
      id: 'wbf-5', article: 'SR 822.115.4 Art. 5', url: WBF,
      text: 'Milchtechnologie EFZ/EBA: Nachtarbeit ab 17 Jahren, höchstens 5 Nächte pro Woche ab 3 Uhr, höchstens 48 pro Jahr, höchstens 4 Wochen nacheinander, danach mindestens gleich lange Tagesarbeit. Sonntage ab 16 Jahren höchstens 1 pro Monat und 6 pro Jahr, ab 17 Jahren höchstens 2 pro Monat und 12 pro Jahr.',
      if: { training: ['dairy'] },
      lifts: { 'arg31-2-22': [{ ages: { from: 17 }, earliestStart: 3 * H, latestEnd: 22 * H, nightsPerWeek: 5, nightsPerYear: 48 }], 'arg31-4-sunday': [{ ages: { from: 17 }, sundaysPerMonth: 2, sundaysPerYear: 12 }, { ages: { from: 16 }, sundaysPerMonth: 1, sundaysPerYear: 6 }] },
      more: true,
    },
    {
      id: 'wbf-6-bakery', article: 'SR 822.115.4 Art. 6', url: WBF,
      text: 'Lebensmitteltechnologie EFZ/EBA: höchstens 5 Nächte pro Woche; Schwerpunkt Backwaren ab 16 Jahren höchstens 90 Nächte pro Jahr, ab 17 Jahren 100 (je 25 davon spätestens bis 1 Uhr und frühestens ab 3 Uhr); übrige Schwerpunkte ab 16 Jahren höchstens 50, ab 17 Jahren 60; höchstens 6 Wochen nacheinander, danach mindestens gleich lange Tagesarbeit. Keine Sonntagsarbeit.',
      if: { training: ['foodBakery'] },
      lifts: { 'arg31-2-22': [{ ages: { from: 17 }, nightsPerWeek: 5, nightsPerYear: 100 }, { ages: { from: 16 }, nightsPerWeek: 5, nightsPerYear: 90 }] },
      more: true,
    },
    {
      id: 'wbf-6-other', article: 'SR 822.115.4 Art. 6', url: WBF,
      text: 'Lebensmitteltechnologie EFZ/EBA: höchstens 5 Nächte pro Woche; Schwerpunkt Backwaren ab 16 Jahren höchstens 90 Nächte pro Jahr, ab 17 Jahren 100 (je 25 davon spätestens bis 1 Uhr und frühestens ab 3 Uhr); übrige Schwerpunkte ab 16 Jahren höchstens 50, ab 17 Jahren 60; höchstens 6 Wochen nacheinander, danach mindestens gleich lange Tagesarbeit. Keine Sonntagsarbeit.',
      if: { training: ['food'] },
      lifts: { 'arg31-2-22': [{ ages: { from: 17 }, nightsPerWeek: 5, nightsPerYear: 60 }, { ages: { from: 16 }, nightsPerWeek: 5, nightsPerYear: 50 }] },
      more: true,
    },
    {
      id: 'wbf-7', article: 'SR 822.115.4 Art. 7', url: WBF,
      text: 'Anlagenführer/in EFZ: höchstens 5 Nächte pro Woche; ab 16 Jahren höchstens 30 pro Jahr, ab 17 Jahren 50; auf eine Woche Nachtarbeit folgt mindestens eine Woche Tagesarbeit. Keine Sonntagsarbeit.',
      if: { training: ['plantOperator'] },
      lifts: { 'arg31-2-22': [{ ages: { from: 17 }, nightsPerWeek: 5, nightsPerYear: 50 }, { ages: { from: 16 }, nightsPerWeek: 5, nightsPerYear: 30 }] },
      more: true,
    },
    {
      id: 'wbf-8', article: 'SR 822.115.4 Art. 8', url: WBF,
      text: 'Fleischfachleute EFZ, Fleischfachassistenz EBA: ab 16 Jahren höchstens 2 Nächte pro Woche, bis 23 Uhr oder ab 4 Uhr. Keine Sonntagsarbeit.',
      if: { training: ['butchery'] },
      lifts: { 'arg31-2-22': [{ ages: { from: 16 }, earliestStart: 4 * H, latestEnd: 23 * H, nightsPerWeek: 2 }] },
    },
    {
      id: 'wbf-9', article: 'SR 822.115.4 Art. 9', url: WBF,
      text: 'Pferdefachleute EFZ, Pferdewart/in EBA, Tierpflege EFZ: ab 16 Jahren höchstens jeden zweiten Sonntag und höchstens die Hälfte der den Sonntagen gleichgestellten Feiertage pro Jahr. Keine Nachtarbeit.',
      if: { training: ['animals'] },
      lifts: { 'arg31-4-sunday': [{ ages: { from: 16 }, everySecondSunday: true }] },
      more: true,
    },
    {
      id: 'wbf-10', article: 'SR 822.115.4 Art. 10', url: WBF,
      text: 'Gesundheitswesen (Fachfrau/Fachmann Gesundheit EFZ, Fachfrau/Fachmann Betreuung EFZ, medizinische und tiermedizinische Praxisassistenz EFZ, Assistenz Gesundheit und Soziales EBA): erst ab 17 Jahren, höchstens 2 Nächte pro Woche und 10 pro Jahr, höchstens 1 Sonn- oder Feiertag pro Monat, höchstens 2 Feiertage pro Jahr, die nicht auf einen Sonntag fallen. Mit 16 Jahren weder Nacht- noch Sonntagsarbeit.',
      if: { training: ['health'] },
      lifts: { 'arg31-2-22': [{ ages: { from: 17 }, nightsPerWeek: 2, nightsPerYear: 10 }], 'arg31-4-sunday': [{ ages: { from: 17 }, sundaysPerMonth: 1, holidaysPerYear: 2 }] },
    },
    {
      id: 'wbf-11', article: 'SR 822.115.4 Art. 11', url: WBF,
      text: 'Gleisbau EFZ/EBA: höchstens 6 Nächte pro Woche und 15 innert zwei Monaten; ab 16 Jahren höchstens 40 pro Jahr, ab 17 Jahren 60; auf eine Woche mit Nachtarbeit folgt mindestens eine Woche ohne. Keine Sonntagsarbeit.',
      if: { training: ['track'] },
      lifts: { 'arg31-2-22': [{ ages: { from: 17 }, nightsPerWeek: 6, nightsPerTwoMonths: 15, nightsPerYear: 60 }, { ages: { from: 16 }, nightsPerWeek: 6, nightsPerTwoMonths: 15, nightsPerYear: 40 }] },
      more: true,
    },
    {
      id: 'wbf-11a-power', article: 'SR 822.115.4 Art. 11a', url: WBF,
      text: 'Netzelektrik EFZ: höchstens 4 Nächte pro Woche; Schwerpunkte Energie und Telekommunikation ab 16 Jahren höchstens 6 Nächte innert zwei Monaten und 18 pro Jahr, ab 17 Jahren 8 und 24; Schwerpunkt Fahrleitungen höchstens 15 innert zwei Monaten, ab 16 Jahren 40 pro Jahr, ab 17 Jahren 52; auf eine Woche mit Nachtarbeit folgt mindestens eine Woche ohne. Keine Sonntagsarbeit.',
      if: { training: ['power'] },
      lifts: { 'arg31-2-22': [{ ages: { from: 17 }, nightsPerWeek: 4, nightsPerTwoMonths: 8, nightsPerYear: 24 }, { ages: { from: 16 }, nightsPerWeek: 4, nightsPerTwoMonths: 6, nightsPerYear: 18 }] },
      more: true,
    },
    {
      id: 'wbf-11a-lines', article: 'SR 822.115.4 Art. 11a', url: WBF,
      text: 'Netzelektrik EFZ: höchstens 4 Nächte pro Woche; Schwerpunkte Energie und Telekommunikation ab 16 Jahren höchstens 6 Nächte innert zwei Monaten und 18 pro Jahr, ab 17 Jahren 8 und 24; Schwerpunkt Fahrleitungen höchstens 15 innert zwei Monaten, ab 16 Jahren 40 pro Jahr, ab 17 Jahren 52; auf eine Woche mit Nachtarbeit folgt mindestens eine Woche ohne. Keine Sonntagsarbeit.',
      if: { training: ['overheadLines'] },
      lifts: { 'arg31-2-22': [{ ages: { from: 17 }, nightsPerWeek: 4, nightsPerTwoMonths: 15, nightsPerYear: 52 }, { ages: { from: 16 }, nightsPerWeek: 4, nightsPerTwoMonths: 15, nightsPerYear: 40 }] },
      more: true,
    },
    {
      id: 'wbf-11b', article: 'SR 822.115.4 Art. 11b', url: WBF,
      text: 'Öffentlicher Verkehr. Fachleute öffentlicher Verkehr EFZ: in Betrieben mit Nachtpause höchstens 4 Nächte pro Jahr ab 3 Uhr und 4 bis 2 Uhr, im 24-Stunden-Betrieb höchstens 4 Nächte pro Jahr; höchstens 4 Sonn- oder Feiertage pro Jahr. Detailhandel EFZ der Branche öffentlicher Verkehr: Einsatzgebiet Zug höchstens 8 Nächte pro Jahr ab 4.30 Uhr (2 pro Monat) und 32 pro Jahr bis 24 Uhr (3 pro Monat) oder 2 Uhr (1 pro Monat); Einsatzgebiete Zug und Verkauf ab 16 Jahren höchstens 4 Sonn- oder Feiertage pro Jahr, ab 17 Jahren höchstens 2 pro Monat und 12 pro Jahr.',
      if: { training: ['publicTransport'] },
      lifts: { 'arg31-2-22': [{ ages: { from: 16 }, nightsPerYear: 8 }], 'arg31-4-sunday': [{ ages: { from: 16 }, sundaysPerYear: 4 }] },
      more: true,
    },
    {
      id: 'wbf-11b-train', article: 'SR 822.115.4 Art. 11b', url: WBF,
      text: 'Öffentlicher Verkehr. Fachleute öffentlicher Verkehr EFZ: in Betrieben mit Nachtpause höchstens 4 Nächte pro Jahr ab 3 Uhr und 4 bis 2 Uhr, im 24-Stunden-Betrieb höchstens 4 Nächte pro Jahr; höchstens 4 Sonn- oder Feiertage pro Jahr. Detailhandel EFZ der Branche öffentlicher Verkehr: Einsatzgebiet Zug höchstens 8 Nächte pro Jahr ab 4.30 Uhr (2 pro Monat) und 32 pro Jahr bis 24 Uhr (3 pro Monat) oder 2 Uhr (1 pro Monat); Einsatzgebiete Zug und Verkauf ab 16 Jahren höchstens 4 Sonn- oder Feiertage pro Jahr, ab 17 Jahren höchstens 2 pro Monat und 12 pro Jahr.',
      if: { training: ['trainRetail'] },
      lifts: { 'arg31-2-22': [{ ages: { from: 16 }, earliestStart: 4.5 * H, latestEnd: 26 * H, nightsPerYear: 40 }], 'arg31-4-sunday': [{ ages: { from: 17 }, sundaysPerMonth: 2, sundaysPerYear: 12, holidaysPerYear: 2 }, { ages: { from: 16 }, sundaysPerYear: 4 }] },
      more: true,
    },
    {
      id: 'wbf-11b-sales', article: 'SR 822.115.4 Art. 11b', url: WBF,
      text: 'Öffentlicher Verkehr. Fachleute öffentlicher Verkehr EFZ: in Betrieben mit Nachtpause höchstens 4 Nächte pro Jahr ab 3 Uhr und 4 bis 2 Uhr, im 24-Stunden-Betrieb höchstens 4 Nächte pro Jahr; höchstens 4 Sonn- oder Feiertage pro Jahr. Detailhandel EFZ der Branche öffentlicher Verkehr: Einsatzgebiet Zug höchstens 8 Nächte pro Jahr ab 4.30 Uhr (2 pro Monat) und 32 pro Jahr bis 24 Uhr (3 pro Monat) oder 2 Uhr (1 pro Monat); Einsatzgebiete Zug und Verkauf ab 16 Jahren höchstens 4 Sonn- oder Feiertage pro Jahr, ab 17 Jahren höchstens 2 pro Monat und 12 pro Jahr.',
      if: { training: ['stationRetail'] },
      lifts: { 'arg31-4-sunday': [{ ages: { from: 17 }, sundaysPerMonth: 2, sundaysPerYear: 12, holidaysPerYear: 2 }, { ages: { from: 16 }, sundaysPerYear: 4 }] },
    },
    {
      id: 'wbf-11c-storage', article: 'SR 822.115.4 Art. 11c', url: WBF,
      text: 'Logistik EFZ (Distribution und Lager) und EBA ab 16 Jahren, Logistik EFZ Fachrichtung Verkehr ab 17 Jahren: höchstens 2 Nächte pro Woche und 10 pro Jahr. Keine Sonntagsarbeit.',
      if: { training: ['logistics'] },
      lifts: { 'arg31-2-22': [{ ages: { from: 16 }, nightsPerWeek: 2, nightsPerYear: 10 }] },
    },
    {
      id: 'wbf-11c-transport', article: 'SR 822.115.4 Art. 11c', url: WBF,
      text: 'Logistik EFZ (Distribution und Lager) und EBA ab 16 Jahren, Logistik EFZ Fachrichtung Verkehr ab 17 Jahren: höchstens 2 Nächte pro Woche und 10 pro Jahr. Keine Sonntagsarbeit.',
      if: { training: ['logisticsTransport'] },
      lifts: { 'arg31-2-22': [{ ages: { from: 17 }, nightsPerWeek: 2, nightsPerYear: 10 }] },
    },
    {
      id: 'wbf-12', article: 'SR 822.115.4 Art. 12', url: WBF,
      text: 'Veranstaltungsfachleute EFZ: höchstens 5 Nächte pro Woche, ab 16 Jahren höchstens 10 pro Jahr, ab 17 Jahren 30; auf eine Woche mit Nachtarbeit folgt mindestens eine Woche ohne. Ab 16 Jahren höchstens 1 Sonn- oder Feiertag pro Monat, ab 17 Jahren höchstens 2; höchstens 2 Feiertage pro Jahr, die nicht auf einen Sonntag fallen.',
      if: { training: ['events'] },
      lifts: { 'arg31-2-22': [{ ages: { from: 17 }, nightsPerWeek: 5, nightsPerYear: 30 }, { ages: { from: 16 }, nightsPerWeek: 5, nightsPerYear: 10 }], 'arg31-4-sunday': [{ ages: { from: 17 }, sundaysPerMonth: 2, holidaysPerYear: 2 }, { ages: { from: 16 }, sundaysPerMonth: 1, holidaysPerYear: 2 }] },
      more: true,
    },
  ],
};

const ARG_35A = `${SECO}/fsyBdtVcIG4w/ArG-Artikel-35a-SECO-AB-2025-DE.pdf`;
const ARG_35B = `${SECO}/tSsT7owJMVBK/ArG-Artikel-35b-SECO-AB-2012-DE.pdf`;
const ARGV1_60 = `${SECO}/QLaU4QNaOBUs/ArGV1-Art60-SECO-AB-2025-DE.pdf`;
const ARGV1_61 = `${SECO}/r2zeffPCB-PL/ArGV1_art61_de.pdf`;
const MUSCHV = `${SECO}/CndweErJ1OJF/ArGV2-Anhang2-MuSchuV-SECO-AB-2015-DE.pdf`;

/** So many days from the due date; where only the birth is known, from that. */
const due = (days: number): RulebookBound => ({ date: 'dueDate', orDate: 'birthDate', days });
/** So many days from the birth; once the due date is past and no birth is told, that is unclear. */
const birth = (days: number): RulebookBound => ({ date: 'birthDate', expected: 'dueDate', days });
const PREGNANT: RulebookSpan = { from: due(-280), until: birth(0) };
const NURSING: RulebookSpan = { from: birth(0), only: { nursing: ['yes'] } };
const WEEK = 7;

export const CH_MATERNITY: Rulebook = {
  key: 'maternity',
  title: { en: 'Pregnant women and nursing mothers', de: 'Schwangere und Stillende', fr: 'Femmes enceintes et mères qui allaitent', it: 'Donne incinte e madri che allattano' },
  source: {
    en: 'Labour Act art. 35a and 35b, ordinance 1 (ArGV 1) art. 60 and 61, maternity protection ordinance art. 14',
    de: 'ArG Art. 35a und 35b, ArGV 1 Art. 60 und 61, Mutterschutzverordnung Art. 14',
    fr: 'LTr art. 35a et 35b, OLT 1 art. 60 et 61, ordonnance sur la protection de la maternité art. 14',
    it: "LL art. 35a e 35b, OLL 1 art. 60 e 61, ordinanza sulla protezione della maternità art. 14",
  },
  asOf: '2024-09-01',
  contextHint: {
    en: 'For example: due on 14 March 2027, sales, mostly on her feet. Or: gave birth on 3 November 2026, nursing, agrees to work.',
    de: 'Zum Beispiel: Geburtstermin 14. März 2027, Verkauf, arbeitet meist im Stehen. Oder: Geburt am 3. November 2026, stillt, mit der Arbeit einverstanden.',
    fr: 'Par exemple : terme prévu le 14 mars 2027, vente, travaille surtout debout. Ou : accouchement le 3 novembre 2026, allaite, d’accord de travailler.',
    it: 'Per esempio: parto previsto il 14 marzo 2027, vendita, lavora soprattutto in piedi. Oppure: parto il 3 novembre 2026, allatta, consenziente a lavorare.',
  },
  note: {
    en: 'Only write what the woman has told herself. What is saved is deleted automatically one year after the birth or due date.',
    de: 'Nur eintragen, was die Frau selbst mitgeteilt hat. Gespeichertes wird ein Jahr nach der Geburt oder dem Geburtstermin automatisch gelöscht.',
    fr: 'N’indiquer que ce que la femme a communiqué elle-même. Les données enregistrées sont supprimées automatiquement un an après l’accouchement ou le terme prévu.',
    it: 'Indicare solo ciò che la donna ha comunicato personalmente. I dati salvati vengono eliminati automaticamente un anno dopo il parto o la data prevista.',
  },
  told: { dates: ['birthDate', 'dueDate'], days: 365 },
  night: { fromHour: 20, toHour: 6 },
  circumstances: [
    {
      key: 'dueDate', kind: 'date', label: { en: 'Due date', de: 'Geburtstermin', fr: 'Terme prévu', it: 'Data prevista del parto' },
      ask: 'Der errechnete Termin der Geburt (Geburtstermin, ET, erwartet das Kind am ...). Nicht der Tag, an dem das Kind schon geboren ist, und nicht der Beginn des Urlaubs.',
    },
    {
      key: 'birthDate', kind: 'date', otherwiseNone: true, label: { en: 'Birth', de: 'Geburt', fr: 'Accouchement', it: 'Parto' },
      ask: 'Der Tag, an dem das Kind geboren wurde. Nur wenn die Geburt schon war.',
    },
    {
      key: 'nursing', kind: 'choice', label: { en: 'Nursing', de: 'Stillen', fr: 'Allaitement', it: 'Allattamento' },
      ask: 'Bekommt das geborene Kind Muttermilch (stillen, abpumpen, abgestillt)? Steht davon nichts im Text, lass die Angabe weg.', after: 'birthDate',
      options: [
        { key: 'yes', ask: 'sie stillt oder pumpt ab', label: { en: 'Yes', de: 'Ja', fr: 'Oui', it: 'Sì' } },
        { key: 'no', ask: 'sie stillt nicht oder nicht mehr', label: { en: 'No', de: 'Nein', fr: 'Non', it: 'No' } },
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
      key: 'consent', kind: 'choice', label: { en: 'Agrees to work before the 17th week after the birth', de: 'Einverstanden mit Arbeit vor der 17. Woche nach der Geburt', fr: 'D’accord de travailler avant la 17e semaine après l’accouchement', it: 'Consenso a lavorare prima della 17a settimana dopo il parto' },
      ask: 'Ist die Frau einverstanden, nach der Geburt wieder zu arbeiten (früher zurückzukommen)? Ist das Kind noch nicht geboren, lass die Angabe weg.', after: 'birthDate',
      options: [
        { key: 'yes', ask: 'sie ist einverstanden oder hat es selbst gewünscht', label: { en: 'Yes', de: 'Ja', fr: 'Oui', it: 'Sì' } },
        { key: 'no', ask: 'sie ist nicht einverstanden', label: { en: 'No', de: 'Nein', fr: 'Non', it: 'No' } },
      ],
    },
    {
      key: 'dayWork', kind: 'choice', label: { en: 'Equivalent work between 6:00 and 20:00', de: 'Gleichwertige Arbeit zwischen 6 und 20 Uhr', fr: 'Travail équivalent entre 6 h et 20 h', it: 'Lavoro equivalente tra le 6 e le 20' },
      ask: 'Hat der Arbeitgeber der Frau statt der Arbeit am Abend oder in der Nacht eine gleichwertige Arbeit am Tag angeboten?',
      options: [
        { key: 'offered', ask: 'angeboten (auch wenn sie lieber am Abend oder in der Nacht arbeitet)', label: { en: 'Offered', de: 'Angeboten', fr: 'Proposé', it: 'Offerto' } },
        { key: 'impossible', ask: 'es gibt keine solche Arbeit im Betrieb', label: { en: 'Not possible', de: 'Nicht möglich', fr: 'Pas possible', it: 'Non possibile' } },
        { key: 'no', ask: 'nicht angeboten', label: { en: 'Not offered', de: 'Nicht angeboten', fr: 'Pas proposé', it: 'Non offerto' } },
      ],
    },
  ],
  rules: [
    {
      id: 'arg35a-3-ban', article: 'ArG Art. 35a Abs. 3', url: ARG_35A,
      text: 'Wöchnerinnen dürfen während acht Wochen nach der Niederkunft nicht beschäftigt werden.',
      when: [{ workedOver: 0 }],
      during: [{ from: birth(1), until: birth(8 * WEEK + 1) }],
    },
    {
      id: 'arg35a-3-consent', article: 'ArG Art. 35a Abs. 3', url: ARG_35A,
      text: 'Wöchnerinnen dürfen nach den acht Wochen bis zur 16. Woche nach der Niederkunft nur mit ihrem Einverständnis beschäftigt werden.',
      when: [{ workedOver: 0 }],
      only: { consent: ['no'] },
      during: [{ from: birth(8 * WEEK + 1), until: birth(16 * WEEK + 1) }],
    },
    {
      id: 'arg35a-4', article: 'ArG Art. 35a Abs. 4', url: ARG_35A,
      text: 'Schwangere Frauen dürfen ab der 8. Woche vor der Niederkunft zwischen 20 Uhr und 6 Uhr nicht beschäftigt werden.',
      when: [{ night: true }],
      during: [{ from: due(-8 * WEEK), until: birth(0) }],
    },
    {
      id: 'arg35b-1', article: 'ArG Art. 35b Abs. 1', url: ARG_35B,
      text: 'Der Arbeitgeber hat schwangeren Frauen, die zwischen 20 Uhr und 6 Uhr beschäftigt werden, nach Möglichkeit eine gleichwertige Arbeit zwischen 6 Uhr und 20 Uhr anzubieten. Diese Verpflichtung gilt auch für die Zeit zwischen der 8. und der 16. Woche nach der Niederkunft.',
      when: [{ night: true }],
      only: { dayWork: ['no'] },
      during: [{ from: due(-280), until: due(-8 * WEEK) }, { from: birth(8 * WEEK + 1), until: birth(16 * WEEK + 1) }],
    },
    {
      id: 'argv1-60-1-max', article: 'ArGV 1 Art. 60 Abs. 1', url: ARGV1_60,
      text: 'Schwangere Frauen und stillende Mütter dürfen keinesfalls über 9 Stunden hinaus beschäftigt werden.',
      when: [{ workedOver: 9 * H }],
      during: [PREGNANT, NURSING],
    },
    {
      id: 'argv1-60-1-agreed', article: 'ArGV 1 Art. 60 Abs. 1', url: ARGV1_60,
      text: 'Schwangere Frauen und stillende Mütter dürfen nicht über die vereinbarte ordentliche Dauer der täglichen Arbeit hinaus beschäftigt werden.',
      when: [{ agreedOver: 15, workedUpTo: 9 * H }],
      during: [PREGNANT, NURSING],
    },
    {
      id: 'argv1-61-1', article: 'ArGV 1 Art. 61 Abs. 1', url: ARGV1_61,
      text: 'Bei hauptsächlich stehend zu verrichtender Tätigkeit ist schwangeren Frauen ab dem vierten Schwangerschaftsmonat eine tägliche Ruhezeit von 12 Stunden zu gewähren.',
      when: [{ restUnder: 12 * H }],
      only: { standing: ['mostly'] },
      during: [{ from: due(-28 * WEEK), until: birth(0) }],
    },
    {
      id: 'argv1-61-2', article: 'ArGV 1 Art. 61 Abs. 2', url: ARGV1_61,
      text: 'Ab dem sechsten Schwangerschaftsmonat sind stehende Tätigkeiten auf insgesamt 4 Stunden pro Tag zu beschränken.',
      when: [{ workedOver: 4 * H }],
      only: { standing: ['mostly'] },
      during: [{ from: due(-20 * WEEK), until: birth(0) }],
    },
    {
      id: 'muschv-14', article: 'Mutterschutzverordnung Art. 14', url: MUSCHV,
      text: 'Frauen dürfen während der gesamten Schwangerschaft und danach während der Stillzeit nicht Nacht- und Schichtarbeit leisten, wenn ein besonders gesundheitsbelastendes Schichtsystem vorliegt: eines mit mehr als drei hintereinander liegenden Nachtschichten.',
      // A night shift: work past one o'clock.
      when: [{ endAfter: 25 * H, inRowOver: 3 }],
      during: [PREGNANT, NURSING],
    },
  ],
  exceptions: [],
};
