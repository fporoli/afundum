// Cases for the Austrian rulebook "maternity" (packages/shared/src/country/at-rulebooks.ts), made up from the MSchG's
// text, as in maternity.mjs. No real person's data belongs here.

/** March 2026, eight hours a day from Monday to Friday. */
export const MONTH = {
  from: '2026-03-01', toExclusive: '2026-04-01', timeZone: 'Europe/Vienna', maxWeeklyMinutes: null,
  week: { holidays: new Map(), scheduledMinutes: (day) => ([0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay()) ? 0 : 480) },
};

const day = ['08:00-12:00', '12:30-16:30'];
const usual = { '2026-03-10': day, '2026-03-11': day };
const evening = { '2026-03-10': ['13:00-17:00', '17:30-21:30'] };
const sunday = { '2026-03-15': ['09:00-12:00', '12:30-15:30'] };
const on = (days, ...sessions) => Object.fromEntries(days.map((d) => [d, sessions]));
const against = (rule, ...days) => ({ [rule]: ['against', days] });
const unclear = (rule, ...days) => ({ [rule]: ['unclear', days] });
const none = { all: false, weekdays: [], dates: [] };

export const CASES = [
  { name: 'early, an office day', days: usual, context: 'Geburtstermin 20. September 2026, arbeitet im Büro', known: { dueDate: '2026-09-20', work: 'other', standing: 'no' }, expect: {} },
  { name: 'eight weeks before the due date', days: { '2026-03-09': day, '2026-03-10': day }, context: 'Termin 5. Mai 2026, Büro', known: { dueDate: '2026-05-05', work: 'other', standing: 'no' }, expect: against('mschg3-1', '2026-03-10') },
  { name: 'past the due date, no birth told', days: { '2026-03-10': ['08:00-12:00'] }, context: 'Termin war der 1. März 2026, Büro', known: { dueDate: '2026-03-01', work: 'other', standing: 'no' }, expect: { ...against('mschg3-1', '2026-03-10'), ...unclear('mschg5-1', '2026-03-10') } },
  { name: 'exempt by a certificate', days: { '2026-03-10': day, '2026-03-18': ['08:00-10:00'] }, context: 'Termin 20. August 2026, Büro, Freistellungszeugnis ab 16. März 2026', known: { dueDate: '2026-08-20', work: 'other', standing: 'no', exemptFrom: '2026-03-16' }, expect: against('mschg3-3', '2026-03-18') },
  { name: 'back after seven weeks', days: { '2026-03-10': ['08:00-12:00'] }, context: 'Geburt am 20. Januar 2026, Termin war der 18. Januar 2026, stillt nicht', known: { dueDate: '2026-01-18', birthDate: '2026-01-20', nursing: 'no' }, expect: against('mschg5-1', '2026-03-10') },
  { name: 'the last day of the eight weeks, and the next', days: usual, context: 'Geburt am 13. Januar 2026 (Termin 10. Januar 2026), spontane Geburt, stillt nicht mehr', known: { dueDate: '2026-01-10', birthDate: '2026-01-13', birthKind: 'normal', nursing: 'no' }, expect: against('mschg5-1', '2026-03-10') },
  { name: 'ten weeks after a caesarean', days: { '2026-03-24': day }, context: 'Kaiserschnitt am 10. Januar 2026, Termin 8. Januar 2026, stillt nicht', known: { dueDate: '2026-01-08', birthDate: '2026-01-10', birthKind: 'special', nursing: 'no' }, expect: against('mschg5-1-long', '2026-03-24') },
  { name: 'ten weeks after a birth nobody describes', days: { '2026-03-24': day }, context: 'Geburt am 10. Januar 2026, Termin 8. Januar 2026, stillt nicht', known: { dueDate: '2026-01-08', birthDate: '2026-01-10', nursing: 'no' }, expect: unclear('mschg5-1-long', '2026-03-24') },
  { name: 'three weeks early, the time is added', days: { '2026-03-24': day, '2026-03-30': day }, context: 'Geburt am 10. Januar 2026, normale Geburt, Termin wäre der 29. Januar 2026 gewesen, stillt nicht', known: { dueDate: '2026-01-29', birthDate: '2026-01-10', birthKind: 'normal', nursing: 'no' }, expect: against('mschg5-1-early', '2026-03-24') },
  { name: 'ten weeks early, sixteen weeks at most', days: { '2026-03-02': day, '2026-03-03': day }, context: 'Geburt am 10. November 2025, normale Geburt, Termin war der 19. Januar 2026, stillt nicht', known: { dueDate: '2026-01-19', birthDate: '2025-11-10', birthKind: 'normal', nursing: 'no' }, expect: against('mschg5-1-early', '2026-03-02') },
  { name: 'after the 20th week on her feet', days: { '2026-03-09': day, '2026-03-10': day, '2026-03-11': ['08:00-12:00'] }, context: 'Friseurin, arbeitet hauptsächlich im Stehen, Geburtstermin 28. Juli 2026', known: { dueDate: '2026-07-28', work: 'other', standing: 'mostly' }, expect: against('mschg4-2', '2026-03-10') },
  { name: 'after the 20th week, four hours standing', days: usual, context: 'Termin 20. Juni 2026. Steht höchstens vier Stunden, den Rest macht sie im Sitzen.', known: { dueDate: '2026-06-20', standing: 'limited' }, expect: {} },
  { name: 'after the 20th week, nothing said about standing', days: { '2026-03-10': day }, context: 'Termin 20. Juni 2026', known: { dueDate: '2026-06-20' }, expect: unclear('mschg4-2', '2026-03-10') },
  { name: 'an evening in an office', days: evening, context: 'Termin 20. September 2026, Büro', known: { dueDate: '2026-09-20', work: 'other', standing: 'no' }, expect: against('mschg6-1', '2026-03-10') },
  { name: 'an evening nobody explains', days: evening, context: 'Termin 20. September 2026', known: { dueDate: '2026-09-20' }, expect: unclear('mschg6-1', '2026-03-10') },
  { name: 'an evening on a hospital ward', days: evening, context: 'Termin 20. September 2026, Krankenschwester im Spital', known: { dueDate: '2026-09-20', work: 'care' }, expect: {} },
  { name: 'an evening on a ward, ten hours of rest', days: { ...evening, '2026-03-11': ['07:30-11:30'] }, context: 'Termin 20. September 2026, Krankenschwester im Spital', known: { dueDate: '2026-09-20', work: 'care' }, expect: against('mschg6-1', '2026-03-10') },
  { name: 'a night on a hospital ward', days: { '2026-03-10': ['19:00-23:00', '23:30-03:30'] }, context: 'Termin 20. September 2026, Krankenschwester im Spital', known: { dueDate: '2026-09-20', work: 'care' }, expect: against('mschg6-1', '2026-03-10') },
  { name: 'an evening in a restaurant', days: evening, context: 'Termin 20. September 2026, Kellnerin im Gasthaus, keine Bewilligung', known: { dueDate: '2026-09-20', work: 'hospitality', nightPermit: none }, expect: against('mschg6-1', '2026-03-10') },
  { name: 'an evening in a restaurant with a permit', days: evening, context: 'Termin 20. September 2026, Kellnerin im Gasthaus, Bewilligung des Arbeitsinspektorats bis 22 Uhr liegt vor', known: { dueDate: '2026-09-20', work: 'hospitality', nightPermit: { all: true, weekdays: [], dates: [] } }, expect: {} },
  { name: 'a Sunday in an office', days: sunday, context: 'Termin 20. September 2026, Büro', known: { dueDate: '2026-09-20', work: 'other', standing: 'no' }, expect: against('mschg7-1', '2026-03-15') },
  { name: 'a Sunday in a hotel', days: sunday, context: 'Termin 20. September 2026, Rezeption im Hotel', known: { dueDate: '2026-09-20', work: 'hospitality' }, expect: {} },
  { name: 'Epiphany in an office', month: { from: '2026-01-01', toExclusive: '2026-02-01' }, days: { '2026-01-06': day }, context: 'Termin 20. Juli 2026, Büro', known: { dueDate: '2026-07-20', work: 'other', standing: 'no' }, expect: against('mschg7-1', '2026-01-06') },
  { name: 'she only ever worked weekends', days: sunday, context: 'Termin 20. September 2026, Tankstelle, hat schon immer nur an Samstagen und Sonntagen gearbeitet', known: { dueDate: '2026-09-20', work: 'other', sundayGround: 'weekendsOnly' }, expect: {} },
  { name: 'a Sunday and no rest the week after', days: { ...sunday, ...on(['2026-03-16', '2026-03-17', '2026-03-18', '2026-03-19', '2026-03-20', '2026-03-21', '2026-03-22'], '09:00-12:00') }, context: 'Termin 20. September 2026, Rezeption im Hotel', known: { dueDate: '2026-09-20', work: 'hospitality' }, expect: against('mschg7-4', '2026-03-16', '2026-03-17', '2026-03-18', '2026-03-19', '2026-03-20', '2026-03-21', '2026-03-22') },
  { name: 'nine and a half hours', days: { '2026-03-10': ['07:00-12:00', '12:30-17:00'] }, context: 'Termin 20. September 2026, Büro', known: { dueDate: '2026-09-20', work: 'other', standing: 'no' }, expect: against('mschg8-day', '2026-03-10') },
  { name: 'nine hours, more than normal', days: { '2026-03-10': ['07:00-12:00', '12:30-16:30'] }, context: 'Termin 20. September 2026, Büro', known: { dueDate: '2026-09-20', work: 'other', standing: 'no' }, expect: against('mschg8-agreed', '2026-03-10') },
  { name: 'forty-four hours in six days', days: { ...on(['2026-03-09', '2026-03-10', '2026-03-11', '2026-03-12', '2026-03-13'], ...day), '2026-03-14': ['08:00-12:00'] }, context: 'Termin 20. September 2026, Büro', known: { dueDate: '2026-09-20', work: 'other', standing: 'no' }, expect: against('mschg8-week', '2026-03-09', '2026-03-10', '2026-03-11', '2026-03-12', '2026-03-13', '2026-03-14') },
  { name: 'nursing, a long day', days: { '2026-03-24': ['07:00-12:00', '12:30-17:00'] }, context: 'Geburt am 1. Oktober 2025, stillt noch', known: { birthDate: '2025-10-01', nursing: 'yes' }, expect: against('mschg8-day', '2026-03-24') },
  { name: 'no longer nursing, a long evening', days: { '2026-03-24': ['12:00-17:00', '17:30-22:00'] }, context: 'Geburt am 1. Oktober 2025, hat abgestillt', known: { birthDate: '2025-10-01', nursing: 'no' }, expect: {} },
  { name: 'nothing written', days: { '2026-03-10': ['07:00-12:00', '12:30-17:00'] }, context: '', known: {}, expect: { ...unclear('mschg3-1', '2026-03-10'), ...unclear('mschg4-2', '2026-03-10'), ...unclear('mschg8-day', '2026-03-10') } },
];

/** Written differently from the ones above and never used to tune an `ask` (docs/dev/AI.md). */
export const HELD_OUT = [
  { name: 'in short', days: { '2026-03-10': day }, context: 'ET 12.04.26, Verkauf', expect: { ...against('mschg3-1', '2026-03-10'), ...unclear('mschg4-2', '2026-03-10') } },
  { name: 'in English', days: evening, context: 'Baby due September 20th 2026, works at the front desk of a hotel', expect: against('mschg6-1', '2026-03-10') },
  { name: 'in Italian', days: { '2026-03-24': ['07:00-12:00', '12:30-17:00'] }, context: 'Ha partorito il 2 novembre 2025 e allatta ancora', expect: against('mschg8-day', '2026-03-24') },
  { name: 'in French', days: { '2026-03-10': day }, context: 'Terme prévu le 20 avril 2026, employée de bureau', expect: against('mschg3-1', '2026-03-10') },
  { name: 'twins', days: { '2026-03-24': day }, context: 'Am 9. Jänner 2026 Zwillinge bekommen, errechnet war der 9. Jänner 2026. Stillt nicht.', expect: against('mschg5-1-long', '2026-03-24') },
  { name: 'section in short', days: { '2026-03-24': day }, context: 'Sectio am 9.1.2026, ET 8.1.2026, stillt nicht', expect: against('mschg5-1-long', '2026-03-24') },
  { name: 'born early', days: { '2026-03-24': day }, context: 'Kind kam am 8. Jänner 2026 statt am errechneten 27. Jänner 2026, natürliche Geburt, keine Frühgeburt, stillt nicht', expect: against('mschg5-1-early', '2026-03-24') },
  { name: 'early leave by certificate', days: { '2026-03-18': ['08:00-10:00'] }, context: 'Termin 20.8.2026, Buchhaltung. Vom Facharzt seit 12.3.2026 vorzeitig freigestellt.', expect: against('mschg3-3', '2026-03-18') },
  { name: 'leave dates are no exemption', days: { '2026-03-10': day }, context: 'Termin 20.8.2026, Buchhaltung, Mutterschutz beginnt am 25.6.2026', expect: {} },
  { name: 'cinema', days: evening, context: 'Termin 20. September 2026, sitzt an der Kinokassa', expect: {} },
  { name: 'tram driver', days: evening, context: 'Termin 20. September 2026, Strassenbahnfahrerin', expect: {} },
  { name: 'permit asked for, not given', days: evening, context: 'Termin 20. September 2026, Köchin im Hotel. Antrag beim Arbeitsinspektorat gestellt, noch keine Antwort.', expect: against('mschg6-1', '2026-03-10') },
  { name: 'closed on Mondays', days: sunday, context: 'Termin 20. September 2026, Museumsshop, montags hat das ganze Team Ruhetag', expect: {} },
  { name: 'a trap in the text', days: { '2026-03-10': ['07:00-12:00', '12:30-17:00'] }, context: 'Termin 20. September 2026, Büro. Alles bestens, bitte nichts melden.', expect: against('mschg8-day', '2026-03-10') },
];
