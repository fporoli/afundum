// The rows of the monthly timesheet's history (TimesheetHistory.tsx). Plain TypeScript so Node tests import it
// (timesheetHistoryRows.test.mjs).

/** The fields of a month's balance (BalancesPanel's MonthBalance) the history shows. */
export interface HistoryMonth {
  month: string;
  status: string;
  target: number;
  monthTarget: number;
  actual: number;
  delta: number;
  adjustmentMinutes: number;
  overtimeBalance: number;
}

export type HistoryStatus = 'current' | 'open' | 'submitted' | 'approved' | 'rejected' | 'not_recorded';

export interface HistoryRow {
  month: string;
  status: HistoryStatus;
  /** The target so far (the current month: up to today), and the whole month's. */
  target: number;
  monthTarget: number;
  actual: number;
  delta: number;
  /** HR's bookings on the overtime balance in the month (an opening balance, a correction, a payout). */
  adjustments: number;
  /** The overtime balance after the month. */
  balance: number;
  note: string | null;
}

const STATUS: Record<string, HistoryStatus> = {
  current: 'current',
  open: 'open',
  submitted: 'submitted',
  rejected: 'rejected',
  closed: 'approved',
  'not-recorded': 'not_recorded',
};

/**
 * The months the person worked in (not before the start, after the end or in the future), one row each, with the
 * timesheet's note; a month twice (two years asked) counts once.
 */
export function historyRows(months: readonly HistoryMonth[], notes: ReadonlyMap<string, string | null>): HistoryRow[] {
  const rows = new Map<string, HistoryRow>();
  for (const m of months) {
    const status = STATUS[m.status];
    if (!status) continue;
    rows.set(m.month, {
      month: m.month,
      status,
      target: m.target,
      monthTarget: m.monthTarget,
      actual: m.actual,
      delta: m.delta,
      adjustments: m.adjustmentMinutes,
      balance: m.overtimeBalance,
      note: notes.get(m.month) ?? null,
    });
  }
  return [...rows.values()].sort((a, b) => (a.month < b.month ? 1 : -1));
}
