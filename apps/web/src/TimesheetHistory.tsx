import { useEffect, useMemo, useState } from 'react';
import { Box, Chip, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip, Typography } from '@mui/material';
import { useI18n } from './i18n';
import { useLive } from './liveEvents';
import { formatDurationMinutes, formatSignedMinutes } from './localeFormat';
import { monthName, type MonthBalance } from './BalancesPanel';
import { SortHeader, TableExport, TableSearch, useTableView, type ExportColumn, type TableColumn } from './TableView';
import { historyRows, type HistoryRow, type HistoryStatus } from './timesheetHistoryRows';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

const STATUS_COLOR: Record<HistoryStatus, 'default' | 'warning' | 'success' | 'error' | 'info'> = {
  current: 'info',
  open: 'default',
  submitted: 'warning',
  approved: 'success',
  rejected: 'error',
  not_recorded: 'default',
};

/**
 * The person's months with their numbers: target, worked, the difference and the overtime balance after the month
 * (with HR's bookings in it, such as a payout), newest first, the current month on top so far. A row opens the month.
 */
export function TimesheetHistory({ orgId, personId, authHeaders, notes, shown, onOpen }: {
  orgId: string;
  personId: string;
  authHeaders: () => Promise<Record<string, string>>;
  /** The timesheet's note per month ('YYYY-MM-01'), e.g. why it was sent back. */
  notes: ReadonlyMap<string, string | null>;
  /** The month shown above ('YYYY-MM-01'), marked in the table. */
  shown: string;
  onOpen: (month: string) => void;
}) {
  const { t, locale } = useI18n();
  const [months, setMonths] = useState<MonthBalance[] | null>(null);
  const [reloads, setReloads] = useState(0);
  useLive(() => setReloads((n) => n + 1), ['timesheet_periods', 'balance_adjustments']);

  useEffect(() => {
    let gone = false;
    (async () => {
      try {
        const headers = await authHeaders();
        const yearOf = async (year: number) => {
          const res = await fetch(`${API}/organizations/${orgId}/balances/year?year=${year}&userId=${personId}`, { headers });
          return res.json() as Promise<{ start?: string; today?: string; months?: MonthBalance[] }>;
        };
        const now = await yearOf(new Date().getFullYear());
        const thisYear = Number((now.today ?? new Date().toISOString()).slice(0, 4));
        const first = Math.max(Number((now.start ?? `${thisYear}`).slice(0, 4)), thisYear - 20);
        const before = await Promise.all(Array.from({ length: thisYear - first }, (_, i) => yearOf(first + i)));
        if (!gone) setMonths([...before, now].flatMap((y) => (Array.isArray(y.months) ? y.months : [])));
      } catch {
        if (!gone) setMonths([]);
      }
    })();
    return () => { gone = true; };
  }, [orgId, personId, reloads]);

  const rows = useMemo(() => historyRows(months ?? [], notes), [months, notes]);
  const statusText = (s: HistoryStatus) => t(s === 'current' ? 'timesheet.history.current' : `timesheet.status.${s}`);
  const columns = useMemo<TableColumn<HistoryRow>[]>(() => [
    { key: 'month', value: (r) => r.month },
    { key: 'status', value: (r) => statusText(r.status) },
    { key: 'target', value: (r) => r.target, search: false },
    { key: 'actual', value: (r) => r.actual, search: false },
    { key: 'delta', value: (r) => r.delta, search: false },
    { key: 'adjustments', value: (r) => r.adjustments, search: false },
    { key: 'balance', value: (r) => r.balance, search: false },
    { key: 'note', value: (r) => r.note },
  ], [t]);
  const view = useTableView('core.timesheet.history', rows, columns, { key: 'month', dir: 'desc' });
  if (!rows.length) return null;
  const withAdjustments = rows.some((r) => r.adjustments !== 0);
  const exportColumns: ExportColumn<HistoryRow>[] = [
    { header: t('balances.month'), value: (r) => `${monthName(r.month, locale)} ${r.month.slice(0, 4)}` },
    { header: t('timesheet.status'), value: (r) => statusText(r.status) },
    { header: t('balances.target'), value: (r) => formatDurationMinutes(r.target) },
    { header: t('balances.actual'), value: (r) => formatDurationMinutes(r.actual) },
    { header: t('balances.difference'), value: (r) => formatSignedMinutes(r.delta) },
    ...(withAdjustments ? [{ header: t('balances.adjustments'), value: (r: HistoryRow) => (r.adjustments ? formatSignedMinutes(r.adjustments) : null) }] : []),
    { header: t('timesheet.history.balance'), value: (r) => formatSignedMinutes(r.balance) },
    { header: t('timesheet.note'), value: (r) => r.note },
  ];

  return (
    <Paper sx={{ p: 2 }}>
      <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>{t('timesheet.history')}</Typography>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 1 }}>
        {rows.length > 12 && <TableSearch view={view} sx={{ maxWidth: 320 }} />}
        <TableExport view={view} name={t('timesheet.history')} columns={exportColumns} />
      </Box>
      <TableContainer>
        <Table size="small">
          <TableHead>
            <TableRow>
              <SortHeader view={view} column="month">{t('balances.month')}</SortHeader>
              <SortHeader view={view} column="status">{t('timesheet.status')}</SortHeader>
              <SortHeader view={view} column="target" align="right">{t('balances.target')}</SortHeader>
              <SortHeader view={view} column="actual" align="right">{t('balances.actual')}</SortHeader>
              <SortHeader view={view} column="delta" align="right">{t('balances.difference')}</SortHeader>
              {withAdjustments && <SortHeader view={view} column="adjustments" align="right">{t('balances.adjustments')}</SortHeader>}
              <SortHeader view={view} column="balance" align="right">{t('timesheet.history.balance')}</SortHeader>
              <SortHeader view={view} column="note">{t('timesheet.note')}</SortHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {view.rows.map((r) => (
              <TableRow key={r.month} hover selected={r.month === shown} onClick={() => onOpen(r.month)} sx={{ cursor: 'pointer' }}>
                <TableCell>{monthName(r.month, locale)} {r.month.slice(0, 4)}</TableCell>
                <TableCell><Chip label={statusText(r.status)} size="small" color={STATUS_COLOR[r.status]} /></TableCell>
                <TableCell align="right">
                  {r.status === 'current'
                    ? <Tooltip title={t('timesheet.history.soFar', { month: formatDurationMinutes(r.monthTarget) })}><span>{formatDurationMinutes(r.target)}</span></Tooltip>
                    : formatDurationMinutes(r.target)}
                </TableCell>
                <TableCell align="right">{formatDurationMinutes(r.actual)}</TableCell>
                <TableCell align="right" sx={{ color: r.delta < 0 ? 'error.main' : undefined }}>{formatSignedMinutes(r.delta)}</TableCell>
                {withAdjustments && <TableCell align="right">{r.adjustments ? formatSignedMinutes(r.adjustments) : ''}</TableCell>}
                <TableCell align="right" sx={{ fontWeight: 600, color: r.balance < 0 ? 'error.main' : undefined }}>{formatSignedMinutes(r.balance)}</TableCell>
                <TableCell>{r.note ?? ''}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Paper>
  );
}
