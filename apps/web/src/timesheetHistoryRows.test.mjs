import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { historyRows } from './timesheetHistoryRows.ts';

const month = (m, status, delta, balance, adjustments = 0) => ({
  month: m, status, target: 9600, monthTarget: 10080, actual: 9600 + delta, delta, adjustmentMinutes: adjustments, overtimeBalance: balance,
});

test('historyRows: worked months only, newest first, with the note and HR\'s bookings', () => {
  const rows = historyRows([
    month('2026-01-01', 'before-start', 0, 0),
    month('2026-02-01', 'closed', 120, 120),
    month('2026-03-01', 'closed', -60, -1140, -1200),
    month('2026-04-01', 'rejected', 30, -1110),
    month('2026-05-01', 'current', 15, -1095),
    month('2026-06-01', 'future', 0, -1095),
  ], new Map([['2026-04-01', 'A day is missing']]));
  assert.deepEqual(rows.map((r) => [r.month, r.status]), [
    ['2026-05-01', 'current'], ['2026-04-01', 'rejected'], ['2026-03-01', 'approved'], ['2026-02-01', 'approved'],
  ]);
  assert.equal(rows[1].note, 'A day is missing');
  assert.equal(rows[2].adjustments, -1200);
  assert.equal(rows[2].balance, -1140);
});

test('historyRows: a month asked twice counts once', () => {
  assert.equal(historyRows([month('2026-02-01', 'closed', 0, 0), month('2026-02-01', 'closed', 0, 0)], new Map()).length, 1);
});
