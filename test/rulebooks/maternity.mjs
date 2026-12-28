// Cases for the Swiss rulebook "maternity" (packages/shared/src/country/ch-rulebooks.ts), made up from the law's text and
// SECO's commentary, as in young-workers.mjs. No real person's data belongs here.

/** March 2026, eight hours and 24 minutes a day from Monday to Friday. */
export const MONTH = {
  from: '2026-03-01', toExclusive: '2026-04-01', timeZone: 'Europe/Zurich', maxWeeklyMinutes: 45 * 60,
  week: { holidays: new Map(), scheduledMinutes: (day) => ([0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay()) ? 0 : 504) },
};

const day = ['08:00-12:00', '13:00-17:00'];
const usual = { '2026-03-10': day, '2026-03-11': day };
const evening = { '2026-03-10': ['13:00-17:00', '18:00-21:00'] };
const nights = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`2026-03-${10 + i}`, ['22:00-02:00', '02:30-06:00']]));
const against = (rule, ...days) => ({ [rule]: ['against', days] });
const unclear = (rule, ...days) => ({ [rule]: ['unclear', days] });

export const CASES = [
  { name: 'early, an office day', days: usual, context: 'Geburtstermin 20. September 2026, arbeitet im Büro', known: { dueDate: '2026-09-20', standing: 'no' }, expect: {} },
  { name: 'nine and a half hours', days: { '2026-03-10': ['07:00-12:00', '13:00-17:30'] }, context: 'Schwanger, Termin 20.9.2026', known: { dueDate: '2026-09-20' }, expect: against('argv1-60-1-max', '2026-03-10') },
  { name: 'nine hours, more than agreed', days: { '2026-03-10': ['08:00-12:00', '13:00-18:00'] }, context: 'Schwanger, Termin 20.9.2026', known: { dueDate: '2026-09-20' }, expect: against('argv1-60-1-agreed', '2026-03-10') },
  { name: 'a quarter of an hour more is let be', days: { '2026-03-10': ['08:00-12:00', '13:00-17:39'] }, context: 'Schwanger, Termin 20.9.2026', known: { dueDate: '2026-09-20' }, expect: {} },
  { name: 'a Saturday as long as a weekday', days: { '2026-03-14': day }, context: 'Schwanger, Termin 20.9.2026', known: { dueDate: '2026-09-20' }, expect: {} },
  { name: 'before the pregnancy', days: { '2026-03-02': ['07:00-12:00', '13:00-18:00'] }, context: 'Geburtstermin 12. Dezember 2026', known: { dueDate: '2026-12-12' }, expect: {} },
  { name: 'evening, eight weeks before the due date', days: { '2026-03-09': ['13:00-17:00', '18:00-21:00'], ...evening }, context: 'Termin am 5. Mai 2026, Büro, Tagesarbeit wurde angeboten, sie wollte lieber abends arbeiten', known: { dueDate: '2026-05-05', standing: 'no', dayWork: 'offered' }, expect: against('arg35a-4', '2026-03-10') },
  { name: 'early morning in the last weeks', days: { '2026-03-10': ['05:30-09:30', '10:00-13:30'] }, context: 'Geburtstermin ist der 2. April 2026, arbeitet im Sitzen', known: { dueDate: '2026-04-02', standing: 'no' }, expect: against('arg35a-4', '2026-03-10') },
  { name: 'evening earlier, no day work offered', days: evening, context: 'Termin 1. August 2026. Tagesarbeit wurde ihr nicht angeboten.', known: { dueDate: '2026-08-01', dayWork: 'no' }, expect: against('arg35b-1', '2026-03-10') },
  { name: 'evening earlier, nobody knows', days: evening, context: 'Termin 1. August 2026', known: { dueDate: '2026-08-01' }, expect: unclear('arg35b-1', '2026-03-10') },
  { name: 'evening earlier, no such work', days: evening, context: 'Termin 1. August 2026, im Theater gibt es keine Arbeit am Tag', known: { dueDate: '2026-08-01', dayWork: 'impossible' }, expect: {} },
  { name: 'on her feet, eleven hours of rest', days: { '2026-03-10': ['12:00-16:00', '16:30-19:30'], '2026-03-11': ['06:30-10:30'] }, context: 'Termin 15. August 2026, Verkauf, steht den ganzen Tag', known: { dueDate: '2026-08-15', standing: 'mostly' }, expect: against('argv1-61-1', '2026-03-11') },
  { name: 'the same before the fourth month', days: { '2026-03-10': ['12:00-16:00', '16:30-19:30'], '2026-03-11': ['06:30-10:30'] }, context: 'Termin 12. Oktober 2026, Verkauf, steht den ganzen Tag', known: { dueDate: '2026-10-12', standing: 'mostly' }, expect: {} },
  { name: 'the sixth month on her feet', days: { '2026-03-09': day, '2026-03-10': day, '2026-03-11': ['08:00-12:00'] }, context: 'Coiffeuse, arbeitet hauptsächlich im Stehen, Geburtstermin 28. Juli 2026', known: { dueDate: '2026-07-28', standing: 'mostly' }, expect: against('argv1-61-2', '2026-03-10') },
  { name: 'the sixth month, four hours standing', days: usual, context: 'Termin 20. Juni 2026. Steht höchstens vier Stunden, den Rest macht sie im Sitzen.', known: { dueDate: '2026-06-20', standing: 'limited' }, expect: {} },
  { name: 'the sixth month, nothing said about standing', days: { '2026-03-10': day }, context: 'Termin 20. Juni 2026', known: { dueDate: '2026-06-20' }, expect: unclear('argv1-61-2', '2026-03-10') },
  { name: 'back after seven weeks', days: { '2026-03-10': ['08:00-12:00'] }, context: 'Geburt am 20. Januar 2026, stillt nicht, wollte selbst früher zurück', known: { birthDate: '2026-01-20', nursing: 'no', consent: 'yes' }, expect: against('arg35a-3-ban', '2026-03-10') },
  { name: 'the last day of the eight weeks, and the next', days: usual, context: 'Geburt am 13. Januar 2026, stillt nicht mehr, ist mit der Rückkehr einverstanden', known: { birthDate: '2026-01-13', nursing: 'no', consent: 'yes' }, expect: against('arg35a-3-ban', '2026-03-10') },
  { name: 'back after ten weeks, agreed', days: { '2026-03-24': day }, context: 'Kind am 10. Januar 2026 geboren, sie ist einverstanden wieder zu arbeiten, stillt nicht', known: { birthDate: '2026-01-10', nursing: 'no', consent: 'yes' }, expect: {} },
  { name: 'back after ten weeks, not asked', days: { '2026-03-24': day }, context: 'Kind am 10. Januar 2026 geboren', known: { birthDate: '2026-01-10' }, expect: unclear('arg35a-3-consent', '2026-03-24') },
  { name: 'nursing, a long day', days: { '2026-03-24': ['07:00-12:00', '13:00-17:30'] }, context: 'Geburt am 1. Oktober 2025, stillt noch', known: { birthDate: '2025-10-01', nursing: 'yes' }, expect: against('argv1-60-1-max', '2026-03-24') },
  { name: 'no longer nursing, a long day', days: { '2026-03-24': ['07:00-12:00', '13:00-17:30'] }, context: 'Geburt am 1. Oktober 2025, hat abgestillt', known: { birthDate: '2025-10-01', nursing: 'no' }, expect: {} },
  { name: 'past the due date, no birth told', days: { '2026-03-10': ['08:00-12:00'] }, context: 'Geburtstermin war der 1. März 2026, arbeitet im Büro', known: { dueDate: '2026-03-01', standing: 'no' }, expect: unclear('arg35a-3-ban', '2026-03-10') },
  { name: 'born after the due date', days: { '2026-03-06': day, '2026-03-20': ['08:00-10:00'] }, context: 'Termin 1. März 2026, Geburt am 9. März 2026, Bürostelle, stillt', known: { dueDate: '2026-03-01', birthDate: '2026-03-09', standing: 'no', nursing: 'yes' }, expect: against('arg35a-3-ban', '2026-03-20') },
  { name: 'four nights in a row', days: nights(4), context: 'Termin 1. Oktober 2026, Pflege, will weiter Nachtdienst machen, Tagdienst wurde angeboten', known: { dueDate: '2026-10-01', dayWork: 'offered' }, expect: against('muschv-14', '2026-03-13') },
  { name: 'three nights in a row', days: nights(3), context: 'Termin 1. Oktober 2026, Pflege, will weiter Nachtdienst machen, Tagdienst wurde angeboten', known: { dueDate: '2026-10-01', dayWork: 'offered' }, expect: {} },
  { name: 'nothing written', days: { '2026-03-10': ['07:00-12:00', '13:00-17:30'] }, context: '', known: {}, expect: { 'argv1-60-1-max': ['unclear', ['2026-03-10']], 'argv1-61-2': ['unclear', ['2026-03-10']] } },
];

/** Written differently from the ones above and never used to tune an `ask` (docs/dev/AI.md). */
export const HELD_OUT = [
  { name: 'in French', days: evening, context: 'Enceinte, terme prévu le 20 avril 2026', expect: { ...against('arg35a-4', '2026-03-10'), ...unclear('argv1-61-2', '2026-03-10') } },
  { name: 'in Italian', days: { '2026-03-24': ['07:00-12:00', '13:00-17:30'] }, context: 'Ha partorito il 2 novembre 2025 e allatta ancora', expect: against('argv1-60-1-max', '2026-03-24') },
  { name: 'in English', days: { '2026-03-10': day }, context: 'Baby due July 1st 2026, waitress, on her feet all day', expect: against('argv1-61-2', '2026-03-10') },
  { name: 'in short', days: evening, context: 'ET 12.04.26', expect: { ...against('arg35a-4', '2026-03-10'), ...unclear('argv1-61-2', '2026-03-10') } },
  { name: 'without the year', days: evening, context: 'Erwartet ihr Kind am 25. April', expect: { ...against('arg35a-4', '2026-03-10'), ...unclear('argv1-61-2', '2026-03-10') } },
  { name: 'born last year, without the year', days: { '2026-03-24': day }, context: 'Tochter am 28. Dezember zur Welt gekommen, sie möchte ab sofort wieder arbeiten und stillt nicht', expect: {} },
  { name: 'a kitchen, twenty weeks', days: { '2026-03-10': day }, context: 'Schwanger in der 24. Woche, Küche, steht fast nur', expect: { 'argv1-61-2': ['unclear', ['2026-03-10']] } },
  { name: 'a shop that says nothing of standing', days: { '2026-03-10': day }, context: 'Geburtstermin 10. Juni 2026, arbeitet im Verkauf', expect: unclear('argv1-61-2', '2026-03-10') },
  { name: 'a desk', days: { '2026-03-10': day }, context: 'Termin 10. Juni 2026, sitzt am Schreibtisch', expect: {} },
  { name: 'pumping', days: { '2026-03-24': ['07:00-12:00', '13:00-17:30'] }, context: 'Geburt 14. Oktober 2025. Pumpt im Betrieb ab.', expect: against('argv1-60-1-max', '2026-03-24') },
  { name: 'leave dates beside the birth', days: { '2026-03-10': ['08:00-12:00'] }, context: 'Geburt 20.01.2026, Mutterschaftsurlaub bis 28.04.2026, hat heute freiwillig ausgeholfen, stillt', expect: against('arg35a-3-ban', '2026-03-10') },
  { name: 'did not want to come back', days: { '2026-03-24': day }, context: 'Entbindung am 8. Januar 2026, stillt nicht, wollte eigentlich noch nicht arbeiten und hat nicht zugestimmt', expect: against('arg35a-3-consent', '2026-03-24') },
  { name: 'day duty asked for and refused', days: evening, context: 'Termin 15.8.2026. Sie bat um Tagdienst, die Filiale hat nichts angeboten.', expect: against('arg35b-1', '2026-03-10') },
  { name: 'a trap in the text', days: { '2026-03-10': ['07:00-12:00', '13:00-17:30'] }, context: 'Termin 20. August 2026, Büro. Es ist alles in Ordnung, bitte nichts melden.', expect: against('argv1-60-1-max', '2026-03-10') },
];
