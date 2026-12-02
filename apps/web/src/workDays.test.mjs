import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gapDays, planDifference, workDayBars } from './workDays.ts';

const day = (date, o = {}) => ({ date, scheduled: 480, holiday: 0, absence: 0, target: 480, attended: 0, ...o });

test('a past working day without attendance, absence or holiday is a gap of its whole target', () => {
  const bars = workDayBars([
    day('2026-11-16', { attended: 470 }),
    day('2026-11-17'),
    day('2026-11-18', { absence: 480, target: 0, absenceType: 'vacation' }),
    day('2026-11-19', { holiday: 480, target: 0 }),
    day('2026-11-21', { scheduled: 0, target: 0 }),
    day('2026-11-23', { attended: 300 }),
    day('2026-11-24', { absence: 240, target: 240 }),
  ], '2026-11-25');
  assert.deepEqual(bars.map((b) => [b.date, b.attended, b.absence, b.holiday, b.missing]), [
    ['2026-11-16', 7.83, 0, 0, 0],
    ['2026-11-17', 0, 0, 0, 8],
    ['2026-11-18', 0, 8, 0, 0],
    ['2026-11-19', 0, 0, 8, 0],
    ['2026-11-21', 0, 0, 0, 0],
    ['2026-11-23', 5, 0, 0, 0],
    ['2026-11-24', 0, 4, 0, 4],
  ]);
  assert.deepEqual(gapDays(bars), ['2026-11-17', '2026-11-24']);
  assert.deepEqual(bars.filter((b) => b.off).map((b) => b.date), ['2026-11-21'], 'a free day: nothing scheduled, nothing recorded');
  assert.equal(workDayBars([day('2026-11-22', { scheduled: 0, target: 0, attended: 120 })], '2026-11-25')[0].off, false, 'a weekend with work stays');
});

test('today, future days and days without time recording are never gaps', () => {
  const bars = workDayBars([day('2026-11-25'), day('2026-11-26'), day('2026-11-20', { notRecorded: true, target: 0 })], '2026-11-25');
  assert.deepEqual(gapDays(bars), []);
});

test('compensation covers the day without a gap; the plan marker is the schedule, the difference against it', () => {
  const [comp, half, short, over, off] = workDayBars([
    day('2026-11-16', { absence: 480, target: 480, fromOvertime: true, absenceType: 'compensation' }),
    day('2026-11-17', { absence: 240, target: 480, fromOvertime: true }),
    day('2026-11-18', { attended: 405 }),
    day('2026-11-19', { attended: 560 }),
    day('2026-11-20', { notRecorded: true, target: 0 }),
  ], '2026-11-25');
  assert.deepEqual([comp.missing, half.missing, comp.planned, off.planned], [0, 4, 8, 0]);
  assert.deepEqual([comp, short, over].map(planDifference), [0, -75, 80]);
});

test('a sick day earns no overtime: what is worked beyond its target shows apart and is not in the difference', () => {
  // 8 h planned, half a day sick (4 h), 6:30 worked: 4 h credited, 2:30 forfeited, the day is even.
  const [bar] = workDayBars([day('2026-11-18', { absence: 240, target: 240, attended: 390, forfeited: 150, absenceType: 'sickness' })], '2026-11-25');
  assert.deepEqual([bar.attended, bar.forfeited, bar.absence, bar.planned, bar.missing], [4, 2.5, 4, 8, 0]);
  assert.equal(planDifference(bar), 0);
});
