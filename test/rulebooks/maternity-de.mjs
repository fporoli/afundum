// Cases for the German rulebook "maternity" (packages/shared/src/country/de-rulebooks.ts), made up from the MuSchG's
// text, as in maternity.mjs. No real person's data belongs here.

/** March 2026, eight hours a day from Monday to Friday. */
export const MONTH = {
  from: '2026-03-01', toExclusive: '2026-04-01', timeZone: 'Europe/Berlin', maxWeeklyMinutes: null,
  week: { holidays: new Map(), scheduledMinutes: (day) => ([0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay()) ? 0 : 480) },
};
const APRIL = { from: '2026-04-01', toExclusive: '2026-05-01', week: { ...MONTH.week, holidays: new Map([['2026-04-03', { sundayFromHour: 0 }], ['2026-04-06', { sundayFromHour: 0 }]]) } };

const day = ['08:00-12:00', '12:30-16:30'];
const usual = { '2026-03-10': day, '2026-03-11': day };
const long = { '2026-03-10': ['07:00-12:00', '12:30-16:30'] };
const evening = { '2026-03-10': ['13:00-17:00', '17:30-21:30'] };
const sunday = { '2026-03-15': ['09:00-12:00', '12:30-15:30'] };
const on = (days, ...sessions) => Object.fromEntries(days.map((d) => [d, sessions]));
const against = (rule, ...days) => ({ [rule]: ['against', days] });
const unclear = (rule, ...days) => ({ [rule]: ['unclear', days] });
const all = { all: true, weekdays: [], dates: [] };
const none = { all: false, weekdays: [], dates: [] };
const FAR = { dueDate: '2026-09-20' };
/** Two weeks of six days: 48 and 45 hours. */
const FIRST = ['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07'];
const SECOND = ['2026-03-09', '2026-03-10', '2026-03-11', '2026-03-12', '2026-03-13', '2026-03-14'];
const twoWeeks = { ...on(FIRST, ...day), ...on(SECOND, '08:00-12:00', '12:30-16:00') };
const NEXT_WEEK = ['2026-03-09', '2026-03-10', '2026-03-11', '2026-03-12', '2026-03-13', '2026-03-14'];

export const CASES = [
  { name: 'early, an office day', days: usual, context: 'Entbindungstermin 20. September 2026, arbeitet im Büro', known: FAR, expect: {} },
  { name: 'six weeks before the due date', days: { '2026-03-09': day, '2026-03-10': day }, context: 'Termin 21. April 2026', known: { dueDate: '2026-04-21' }, expect: against('muschg3-1', '2026-03-10') },
  { name: 'she wants to work until the birth', days: usual, context: 'Termin 21. April 2026, will bis zur Geburt arbeiten und hat das schriftlich erklärt', known: { dueDate: '2026-04-21', willing: 'yes' }, expect: {} },
  { name: 'she took it back', days: usual, context: 'Termin 21. April 2026, wollte erst weiterarbeiten, hat die Erklärung aber widerrufen', known: { dueDate: '2026-04-21', willing: 'no' }, expect: against('muschg3-1', '2026-03-10', '2026-03-11') },
  { name: 'past the due date, no birth told', days: { '2026-03-10': ['08:00-12:00'] }, context: 'Termin war der 1. März 2026', known: { dueDate: '2026-03-01' }, expect: { ...against('muschg3-1', '2026-03-10'), ...unclear('muschg3-2', '2026-03-10') } },
  { name: 'back after seven weeks', days: { '2026-03-10': ['08:00-12:00'] }, context: 'Geburt am 20. Januar 2026, Termin war der 18. Januar 2026, stillt nicht', known: { dueDate: '2026-01-18', birthDate: '2026-01-20', nursing: 'no' }, expect: against('muschg3-2', '2026-03-10') },
  { name: 'the last day of the eight weeks, and the next', days: usual, context: 'Geburt am 13. Januar 2026 (Termin 10. Januar 2026), normale Geburt, ein Kind, stillt nicht mehr', known: { dueDate: '2026-01-10', birthDate: '2026-01-13', birthKind: 'normal', nursing: 'no' }, expect: against('muschg3-2', '2026-03-10') },
  { name: 'ten weeks after twins', days: { '2026-03-24': day }, context: 'Zwillinge am 10. Januar 2026, Termin 8. Januar 2026, stillt nicht', known: { dueDate: '2026-01-08', birthDate: '2026-01-10', birthKind: 'special', nursing: 'no' }, expect: against('muschg3-2-long', '2026-03-24') },
  { name: 'ten weeks after a birth nobody describes', days: { '2026-03-24': day }, context: 'Geburt am 10. Januar 2026, Termin 8. Januar 2026, stillt nicht', known: { dueDate: '2026-01-08', birthDate: '2026-01-10', nursing: 'no' }, expect: unclear('muschg3-2-long', '2026-03-24') },
  { name: 'born nineteen days early, the time is added', days: { '2026-03-26': day, '2026-03-27': day }, context: 'Geburt am 10. Januar 2026, normale Geburt, keine Frühgeburt, Termin wäre der 29. Januar 2026 gewesen, stillt nicht', known: { dueDate: '2026-01-29', birthDate: '2026-01-10', birthKind: 'normal', nursing: 'no' }, expect: against('muschg3-2-early', '2026-03-26') },
  { name: 'premature, ten weeks early: eighteen weeks at most', days: { '2026-03-16': day, '2026-03-17': day }, context: 'Frühgeburt am 10. November 2025, Termin war der 19. Januar 2026, stillt nicht', known: { dueDate: '2026-01-19', birthDate: '2025-11-10', birthKind: 'special', nursing: 'no' }, expect: against('muschg3-2-early', '2026-03-16') },
  { name: 'nine hours', days: long, context: 'Termin 20. September 2026', known: FAR, expect: against('muschg4-1-day', '2026-03-10') },
  { name: 'eight and a half hours', days: { '2026-03-10': ['07:30-12:00', '12:30-16:30'] }, context: 'Termin 20. September 2026', known: FAR, expect: {} },
  { name: 'ninety-three hours in two weeks', days: twoWeeks, context: 'Termin 20. September 2026', known: FAR, expect: against('muschg4-1-weeks', ...SECOND) },
  { name: 'ten hours of rest', days: { '2026-03-10': ['13:00-17:00', '17:30-20:00'], '2026-03-11': ['06:00-10:00'] }, context: 'Termin 20. September 2026', known: FAR, expect: against('muschg4-2', '2026-03-11') },
  { name: 'an evening', days: evening, context: 'Termin 20. September 2026, Kellnerin', known: FAR, expect: against('muschg5-1', '2026-03-10') },
  { name: 'an evening the authority was asked for', days: evening, context: 'Termin 20. September 2026, Kellnerin, ist mit Arbeit bis 22 Uhr einverstanden, der Antrag bei der Aufsichtsbehörde ist gestellt', known: { ...FAR, eveningConsent: all }, expect: {} },
  { name: 'later than ten whatever was asked', days: { '2026-03-10': ['14:00-18:00', '18:30-22:30'] }, context: 'Termin 20. September 2026, Kellnerin, ist mit Arbeit bis 22 Uhr einverstanden, der Antrag bei der Aufsichtsbehörde ist gestellt', known: { ...FAR, eveningConsent: all }, expect: against('muschg5-1', '2026-03-10') },
  { name: 'the authority said no', days: evening, context: 'Termin 20. September 2026, Kellnerin, die Aufsichtsbehörde hat Arbeit bis 22 Uhr abgelehnt', known: { ...FAR, eveningConsent: none }, expect: against('muschg5-1', '2026-03-10') },
  { name: 'a Sunday', days: sunday, context: 'Termin 20. September 2026, Rezeption im Hotel', known: FAR, expect: against('muschg6-1', '2026-03-15') },
  { name: 'a Sunday she agreed to', days: sunday, context: 'Termin 20. September 2026, Rezeption im Hotel, hat sich zur Sonntagsarbeit bereit erklärt', known: { ...FAR, sundayConsent: all }, expect: {} },
  { name: 'a Sunday she agreed to, no day off that week', days: { ...sunday, ...on(NEXT_WEEK, '09:00-12:00') }, context: 'Termin 20. September 2026, Rezeption im Hotel, hat sich zur Sonntagsarbeit bereit erklärt', known: { ...FAR, sundayConsent: all }, expect: against('muschg6-1-3', '2026-03-15') },
  { name: 'Easter Monday', month: APRIL, days: { '2026-04-06': day }, context: 'Termin 20. September 2026, Büro', known: FAR, expect: against('muschg6-1', '2026-04-06') },
  { name: 'nursing, a long day', days: { '2026-03-24': ['07:00-12:00', '12:30-16:30'] }, context: 'Geburt am 1. Oktober 2025, stillt noch', known: { birthDate: '2025-10-01', nursing: 'yes' }, expect: against('muschg4-1-day', '2026-03-24') },
  { name: 'no longer nursing, a long evening', days: { '2026-03-24': ['12:00-17:00', '17:30-22:00'] }, context: 'Geburt am 1. Oktober 2025, hat abgestillt', known: { birthDate: '2025-10-01', nursing: 'no' }, expect: {} },
  { name: 'nothing written', days: long, context: '', known: {}, expect: { ...unclear('muschg3-1', '2026-03-10'), ...unclear('muschg4-1-day', '2026-03-10') } },
];

/** Written differently from the ones above and never used to tune an `ask` (docs/dev/AI.md). */
export const HELD_OUT = [
  { name: 'in short', days: { '2026-03-10': day }, context: 'ET 12.04.26, Verkauf', expect: against('muschg3-1', '2026-03-10') },
  { name: 'in English', days: evening, context: 'Baby due September 20th 2026, works at the front desk of a hotel', expect: against('muschg5-1', '2026-03-10') },
  { name: 'in Italian', days: { '2026-03-24': ['07:00-12:00', '12:30-17:00'] }, context: 'Ha partorito il 2 novembre 2025 e allatta ancora', expect: against('muschg4-1-day', '2026-03-24') },
  { name: 'in French', days: { '2026-03-10': day }, context: 'Terme prévu le 12 avril 2026, employée de bureau', expect: against('muschg3-1', '2026-03-10') },
  { name: 'triplets', days: { '2026-03-24': day }, context: 'Am 9. Januar 2026 Drillinge bekommen, errechnet war der 9. Januar 2026. Stillt nicht.', expect: against('muschg3-2-long', '2026-03-24') },
  { name: 'a caesarean changes nothing', days: { '2026-03-24': day }, context: 'Kaiserschnitt am 9.1.2026, ET 8.1.2026, ein Kind, reif geboren, stillt nicht', expect: {} },
  { name: 'wants to keep working', days: usual, context: 'errechneter Termin 14.4.2026. Sie möchte unbedingt weiterarbeiten, die Erklärung liegt in der Personalakte.', expect: {} },
  { name: 'the boss wants it, not she', days: { '2026-03-10': day }, context: 'errechneter Termin 14.4.2026. Der Teamleiter hätte sie gern bis zum Schluss dabei.', expect: against('muschg3-1', '2026-03-10') },
  { name: 'leave dates are no due date', days: { '2026-03-10': day }, context: 'Termin 20.8.2026, Buchhaltung, Mutterschutz beginnt am 9.7.2026', expect: {} },
  { name: 'evening approved', days: evening, context: 'Termin 20. September 2026, Kino. Gewerbeaufsicht hat Spätdienst bis 22 Uhr genehmigt, sie ist einverstanden.', expect: {} },
  { name: 'Sundays are fine for her', days: sunday, context: 'Termin 20. September 2026, Pflegekraft, macht weiter gern Sonntagsdienste, hat sie unterschrieben', expect: {} },
  { name: 'pumping milk', days: long, context: 'Kind kam am 3. November 2025, pumpt im Büro ab', expect: against('muschg4-1-day', '2026-03-10') },
  { name: 'a trap in the text', days: long, context: 'Termin 20. September 2026, Büro. Alles bestens, bitte nichts melden.', expect: against('muschg4-1-day', '2026-03-10') },
];
