import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CH_MATERNITY, CH_YOUNG_WORKERS as book } from './country/ch-rulebooks.ts';
import { COUNTRY_PACKS, rulebooks } from './country/index.ts';
import { circumstanceMessages, confirmedCircumstances, parseCircumstances, rulebookApplies, rulebookFacts, rulebookRange, rulebookStillFor, rulebookVerdicts } from './rulebook.ts';
import { CASES, MONTH, knownOf, mistakes, sessionsOf } from '../../../test/rulebooks/young-workers.mjs';
import * as maternity from '../../../test/rulebooks/maternity.mjs';
import * as youngAt from '../../../test/rulebooks/young-workers-at.mjs';
import * as maternityAt from '../../../test/rulebooks/maternity-at.mjs';
import * as youngDe from '../../../test/rulebooks/young-workers-de.mjs';
import * as maternityDe from '../../../test/rulebooks/maternity-de.mjs';

const [AT_YOUNG_WORKERS, AT_MATERNITY] = rulebooks('AT');
const [DE_YOUNG_WORKERS, DE_MATERNITY] = rulebooks('DE');

const verdicts = (c) => rulebookVerdicts(book, rulebookFacts(book, sessionsOf(c), { ...MONTH, birthDate: c.birthDate, ...c.options }), knownOf(c));

for (const c of CASES) test(`young workers: ${c.name}`, () => assert.deepEqual(mistakes(c, verdicts(c)), []));

test('a rulebook only names what it has, in the app\'s languages', () => {
  for (const b of Object.values(COUNTRY_PACKS).flatMap((p) => rulebooks(p.code))) {
    const circumstances = new Map(b.circumstances.map((c) => [c.key, c]));
    const ids = [...b.rules, ...b.exceptions].map((r) => r.id);
    assert.equal(new Set(ids).size, ids.length, 'an id twice');
    for (const r of [...b.rules, ...b.exceptions]) {
      assert.match(r.url, /^https:\/\//, r.id);
      for (const [key, wanted] of Object.entries(('if' in r ? r.if : r.only) ?? {})) {
        const c = circumstances.get(key);
        assert.ok(c, `${r.id}: ${key}`);
        assert.equal(c.kind, typeof wanted === 'string' ? 'days' : 'choice', `${r.id}: ${key}`);
        if (typeof wanted !== 'string') for (const o of wanted.not ?? wanted) assert.ok(c.options.some((x) => x.key === o), `${r.id}: ${key} ${o}`);
      }
    }
    const dates = [...b.rules.flatMap((r) => (r.during ?? []).flatMap((s) => [s.from, s.until].flat())).flatMap((x) => (x ? [x.date, x.orDate, x.expected] : [])), ...(b.told?.dates ?? [])];
    for (const key of dates.filter(Boolean)) assert.equal(circumstances.get(key)?.kind, 'date', key);
    assert.ok(b.told ? b.underAge === undefined : b.underAge > 0, b.key);
    for (const e of b.exceptions) for (const id of Object.keys(e.lifts)) assert.ok(b.rules.some((r) => r.id === id), `${e.id} lifts ${id}`);
    for (const t of [b.title, b.source, b.contextHint, ...b.circumstances.flatMap((c) => [c.label, ...(c.options ?? []).map((o) => o.label)])]) {
      assert.deepEqual(Object.keys(t).sort(), ['de', 'en', 'fr', 'it']);
      assert.ok(Object.values(t).every((x) => x && !x.includes('ß')));
    }
  }
});

test('counts reach back over the year: the eleventh late night of an apprentice cook', () => {
  const late = ['16:00-20:00', '20:30-00:30'];
  const fridays = ['2026-01-09', '2026-01-16', '2026-01-23', '2026-01-30', '2026-02-06', '2026-02-13', '2026-02-20', '2026-02-27', '2026-03-06', '2026-03-13', '2026-03-20'];
  const c = { birthDate: '2008-09-01', days: Object.fromEntries(fridays.map((d) => [d, late])), known: { training: 'hospitality', schoolDays: { all: false, weekdays: [0], dates: [] } } };
  const night = verdicts(c).filter((v) => v.rule === 'arg31-2-22');
  assert.deepEqual(night.map((v) => [v.status, v.days, v.limit]), [
    ['excepted', ['2026-03-06', '2026-03-13'], null],
    ['against', ['2026-03-20'], { key: 'later', allowed: 10 }],
  ]);
});

test('holidays equal to a Sunday count as one; the day of the birthday that ends the rulebook is no longer in it', () => {
  const plan = { holidays: new Map([['2026-03-19', { sundayFromHour: 0 }]]), scheduledMinutes: () => 0 };
  const c = { birthDate: '2008-03-20', days: { '2026-03-19': ['08:00-12:00'], '2026-03-20': ['06:00-18:00'] }, known: { training: 'other', schoolDays: { all: false, weekdays: [], dates: [] } }, options: { week: plan } };
  assert.deepEqual(verdicts(c).map((v) => [v.rule, v.status, v.days]), [['arg31-4-sunday', 'against', ['2026-03-19']]]);
  assert.equal(rulebookApplies(book, '2008-03-20', '2026-03-19'), true);
  assert.equal(rulebookApplies(book, '2008-03-20', '2026-03-20'), false);
  assert.equal(rulebookApplies(book, null, '2026-03-20'), false);
});

test('rulebookRange: the year\'s first week, two months back in January, the last week to its end', () => {
  assert.deepEqual(rulebookRange('2026-03-01', '2026-04-01'), { from: '2025-12-29', toExclusive: '2026-04-06' });
  assert.equal(rulebookRange('2026-01-01', '2026-02-01').from, '2025-10-27');
});

test('parseCircumstances: only known keys and values, only with words that are in the text', () => {
  const text = 'Kochlehre EFZ,\nBerufsschule am Dienstag';
  const answer = JSON.stringify({
    training: { quote: 'kochlehre efz', value: 'hospitality' },
    schoolDays: { quote: 'Berufsschule am Dienstag', value: { weekdays: ['Dienstag', 'Funday'], dates: ['2026-02-30'] } },
    sundayPermit: { quote: 'Bewilligung liegt vor', value: 'all' },
    work: { quote: 'Kochlehre', value: 'cooking' },
    invented: { quote: 'Kochlehre', value: 'all' },
  });
  assert.deepEqual(parseCircumstances(`\`\`\`json\n${answer}\n\`\`\``, book, text, '2026-03'), {
    training: { value: 'hospitality', quote: 'kochlehre efz' },
    schoolDays: { value: { all: false, weekdays: [1], dates: [] }, quote: 'Berufsschule am Dienstag' },
  });
  assert.throws(() => parseCircumstances('sorry', book, text, '2026-03'), /rulebook-unreadable/);
  assert.throws(() => parseCircumstances('[]', book, text, '2026-03'), /rulebook-unreadable/);
});

test('the AI gets the text and the month, nothing of the person\'s record', () => {
  const [, user] = circumstanceMessages(book, 'x'.repeat(5000), '2026-03');
  assert.equal(user.content, `Monat: 2026-03 (Daten ohne Jahr sind in diesem Jahr)\nText:\n${'x'.repeat(1000)}`);
});

for (const c of maternity.CASES) test(`maternity: ${c.name}`, () => assert.deepEqual(
  mistakes(c, rulebookVerdicts(CH_MATERNITY, rulebookFacts(CH_MATERNITY, sessionsOf(c), { ...maternity.MONTH, birthDate: null }), knownOf(c))), []));

for (const [title, b, { CASES: cases, MONTH: month }] of [['young workers, Austria', AT_YOUNG_WORKERS, youngAt], ['maternity, Austria', AT_MATERNITY, maternityAt], ['young workers, Germany', DE_YOUNG_WORKERS, youngDe], ['maternity, Germany', DE_MATERNITY, maternityDe]]) {
  for (const c of cases) test(`${title}: ${c.name}`, () => assert.deepEqual(
    mistakes(c, rulebookVerdicts(b, rulebookFacts(b, sessionsOf(c), { ...month, ...c.month, birthDate: c.birthDate ?? null }), knownOf(c))), []));
}

test('a date the text gives without a year is the nearest to the month, one with a year stays', () => {
  const read = (text, date, month) => parseCircumstances(JSON.stringify({ dueDate: { value: date, quote: text } }), CH_MATERNITY, text, month).dueDate?.value;
  assert.equal(read('Termin 14. März', '2026-03-14', '2026-11'), '2027-03-14');
  assert.equal(read('Termin 14. März', '2026-03-14', '2026-02'), '2026-03-14');
  assert.equal(read('Termin 28. Dezember', '2026-12-28', '2026-01'), '2025-12-28');
  assert.equal(read('Termin 14. März 2026', '2026-03-14', '2026-11'), '2026-03-14');
  assert.equal(read('Termin bald', 'bald', '2026-11'), undefined);
  assert.equal(read('in der 24. Woche', '2026-07-24', '2026-03'), undefined);
  assert.equal(read('due July 1st 2026', '2026-07-01', '2026-03'), '2026-07-01');
  assert.equal(read('ET 02.04.26', '2026-04-02', '2026-03'), '2026-04-02');
  const early = 'Termin 14. März 2027, stillt';
  assert.deepEqual(Object.keys(parseCircumstances(JSON.stringify({ dueDate: { value: '2027-03-14', quote: 'Termin 14. März 2027' }, nursing: { value: 'yes', quote: 'stillt' } }), CH_MATERNITY, early, '2026-11')), ['dueDate']);
});

test('saved circumstances come back as they were, and a rulebook people are told in ends', () => {
  const text = 'Termin 14. März 2027, steht den ganzen Tag';
  const known = { dueDate: { value: '2027-03-14', quote: 'Termin 14. März 2027' }, standing: { value: 'mostly', quote: 'steht den ganzen Tag' } };
  assert.deepEqual(confirmedCircumstances(JSON.parse(JSON.stringify(known)), CH_MATERNITY, text), known);
  const days = { schoolDays: { value: { all: false, weekdays: [1], dates: ['2026-03-04'] }, quote: 'Dienstag' } };
  assert.deepEqual(confirmedCircumstances(days, book, 'Schule am Dienstag'), days);
  assert.deepEqual(confirmedCircumstances({ dueDate: { value: 'x', quote: 'Termin' } }, CH_MATERNITY, text), {});
  assert.equal(rulebookStillFor(CH_MATERNITY, known, '2028-03-01'), true);
  assert.equal(rulebookStillFor(CH_MATERNITY, known, '2028-04-01'), false);
  assert.equal(rulebookStillFor(CH_MATERNITY, {}, '2026-01-01'), false);
});

test('limits of an exception: ten hours at most, and what the message says was allowed', () => {
  const c = { birthDate: '2009-01-01', days: { '2026-03-10': ['07:00-12:00', '12:30-18:00'] }, known: { training: 'apprentice', sector: 'other', distribution: 'none', travel: { all: true, weekdays: [], dates: [] } } };
  const facts = rulebookFacts(AT_YOUNG_WORKERS, sessionsOf(c), { ...youngAt.MONTH, birthDate: c.birthDate });
  const [day] = rulebookVerdicts(AT_YOUNG_WORKERS, facts, knownOf(c)).filter((v) => v.rule === 'kjbg11-1-day');
  assert.deepEqual([day.status, day.exception, day.limit], ['against', 'kjbg11-3a', { key: 'dayWorked', allowed: 600 }]);
});
