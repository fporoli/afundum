import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { absenceDaysInMonth, absenceOn, awayOn, blocksOn, datedByDay, daysOfMonth, isWeekend, peopleInFilter, shiftMonth, totalsByCurrency } from './teamOverview.ts';

test('months: shift across years and list their days', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(daysOfMonth('2028-02').length, 29);
  assert.equal(daysOfMonth('2026-11')[0], '2026-11-01');
  assert.equal(isWeekend('2026-11-14'), true);
  assert.equal(isWeekend('2026-11-13'), false);
});

test('absence days in a month skip weekends and holidays and halve half days', () => {
  const base = { id: 'a', user_id: 'u', status: 'approved', absence_type: 'vacation', note: null };
  // Mon 2026-12-21 .. Fri 2027-01-01: in December, 21-25 and 28-31 are weekdays; 25 is a holiday.
  const xmas = { ...base, date_start: '2026-12-21', date_end: '2027-01-01', half_day: false };
  assert.equal(absenceDaysInMonth(xmas, '2026-12', new Set(['2026-12-25'])), 8);
  assert.equal(absenceDaysInMonth({ ...xmas, date_start: '2026-12-22', date_end: '2026-12-22', half_day: true }, '2026-12', new Set()), 0.5);
});

test('the calendar shows the approved absence of a day before a pending one, never a rejected one', () => {
  const rows = [
    { id: 'p', user_id: 'u', date_start: '2026-11-02', date_end: '2026-11-06', status: 'pending', absence_type: 'vacation', half_day: false, note: null },
    { id: 'a', user_id: 'u', date_start: '2026-11-04', date_end: '2026-11-04', status: 'approved', absence_type: 'sickness', half_day: false, note: null },
    { id: 'r', user_id: 'u', date_start: '2026-11-09', date_end: '2026-11-09', status: 'rejected', absence_type: 'vacation', half_day: false, note: null },
  ];
  assert.equal(absenceOn(rows, 'u', '2026-11-04')?.id, 'a');
  assert.equal(absenceOn(rows, 'u', '2026-11-03')?.id, 'p');
  assert.equal(absenceOn(rows, 'u', '2026-11-09'), undefined);
  assert.equal(absenceOn(rows, 'other', '2026-11-04'), undefined);
});

test('totals by currency', () => {
  assert.deepEqual(totalsByCurrency([{ value: '10.5', currency: 'CHF' }, { value: 4, currency: 'EUR' }, { value: 2, currency: 'CHF' }]), [['CHF', 12.5], ['EUR', 4]]);
});

test('calendar filter: everyone, direct reports, one group; an unknown group keeps nobody', () => {
  const groups = { departments: [{ id: 'd1', name: 'R&D', userIds: ['a', 'b'] }], locations: [], teams: [{ id: 't1', name: 'Core', userIds: ['c'] }], projects: [], directReports: ['b'] };
  assert.equal(peopleInFilter(groups, 'all'), null);
  assert.deepEqual([...peopleInFilter(groups, 'reports')], ['b']);
  assert.deepEqual([...peopleInFilter(groups, 'departments:d1')], ['a', 'b']);
  assert.deepEqual([...peopleInFilter(groups, 'teams:t1')], ['c']);
  assert.equal(peopleInFilter(groups, 'projects:p9').size, 0);
  assert.equal(peopleInFilter(groups, 'nonsense:x').size, 0);
});

test('away on a day: approved and requested apart, rejected not at all', () => {
  const abs = [
    { id: '1', user_id: 'a', date_start: '2027-03-01', date_end: '2027-03-05', status: 'approved', absence_type: 'vacation', half_day: false, note: null },
    { id: '2', user_id: 'b', date_start: '2027-03-02', date_end: '2027-03-02', status: 'pending', absence_type: 'vacation', half_day: false, note: null },
    { id: '3', user_id: 'c', date_start: '2027-03-02', date_end: '2027-03-02', status: 'rejected', absence_type: 'vacation', half_day: false, note: null },
  ];
  assert.deepEqual(awayOn(abs, ['a', 'b', 'c'], '2027-03-02'), { approved: 1, pending: 1 });
  assert.deepEqual(awayOn(abs, ['b', 'c'], '2027-03-03'), { approved: 0, pending: 0 });
});

test('blocks on a day, strictest first', () => {
  const blocks = [
    { id: 'w', date_start: '2027-03-01', date_end: '2027-03-10', mode: 'warn' },
    { id: 'b', date_start: '2027-03-05', date_end: '2027-03-06', mode: 'block' },
  ];
  assert.deepEqual(blocksOn(blocks, '2027-03-05').map((b) => b.id), ['b', 'w']);
  assert.deepEqual(blocksOn(blocks, '2027-03-11'), []);
});

test('band of dates: entries by local day, each day by time', () => {
  const e = (key, startsAt) => ({ key, kind: 'event', source: '', title: key, startsAt, allDay: false, cancelled: false, color: null, hash: '' });
  // 23:30 UTC is the next day in Zurich in winter.
  const dayOf = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(new Date(iso));
  const by = datedByDay([e('late', '2026-12-03T18:00:00Z'), e('early', '2026-12-03T07:00:00Z'), e('night', '2026-12-03T23:30:00Z')], dayOf);
  assert.deepEqual(by.get('2026-12-03').map((x) => x.key), ['early', 'late']);
  assert.deepEqual(by.get('2026-12-04').map((x) => x.key), ['night']);
});
