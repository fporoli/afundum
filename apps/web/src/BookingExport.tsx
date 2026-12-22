import { useMemo, useState } from 'react';
import { Alert, Box, LinearProgress, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import dayjs, { type Dayjs } from 'dayjs';
import { bookingsBanana, bookingsBexio, bookingsCsv, type BookingFile, type SourcedBookingLine } from '@apensum/shared/bookings';
import { ApiErrorAlert } from './ApiErrorAlert';
import { Button } from './Button';
import { PageHeader, TableEmptyRow } from './components';
import { useI18n } from './i18n';
import { DownloadIcon, MenuBookIcon } from './icons';
import { formatLocaleDate, formatMoney, orgTimeZone, todayInZone } from './localeFormat';
import { saveFile } from './tableExport';
import { SortHeader, TableSearch, useTableView, type TableColumn } from './TableView';
import { useApi } from './useApi';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface Part { key: string; caption: string; count: number; problem: { key: string; vars?: Record<string, string> } | null }
interface Answer {
  parts?: Part[];
  lines?: SourcedBookingLine[];
  totals?: { currency: string; amount: number; vatAmount: number; count: number }[];
  baseCurrency?: string;
}

/** The month before the one `today` (YYYY-MM-DD) is in: [first, last]. */
export function lastMonth(today: string): [string, string] {
  const first = dayjs(today).startOf('month').subtract(1, 'month');
  return [first.format('YYYY-MM-DD'), first.endOf('month').format('YYYY-MM-DD')];
}

/**
 * The booking export (docs/dev/FEATURES.md "Booking export"): what the modules hand over to the accounting for a
 * period (billing's invoices and payments, the expenses' payment runs, ...), each source only for who may see it, as
 * one file: a CSV that Abacus' import maps, Banana's import file, or the file importly.ch takes into Bexio. Read only.
 */
export default function BookingExport({ orgId, authHeaders }: { orgId: string; authHeaders: () => Promise<Record<string, string>> }) {
  const { t, locale } = useI18n();
  const [[from, to], setPeriod] = useState<[string, string]>(() => lastMonth(todayInZone(orgTimeZone())));
  const [notice, setNotice] = useState<string | null>(null);
  const valid = !!from && !!to && from <= to;
  const answer = useApi<Answer>(valid ? `${API}/organizations/${orgId}/bookings?from=${from}&to=${to}&lang=${locale}` : null, authHeaders);
  const lines = useMemo(() => answer.data?.lines ?? [], [answer.data]);
  const parts = answer.data?.parts ?? [];
  const base = answer.data?.baseCurrency ?? 'CHF';
  const captionOf = (key: string) => t(parts.find((p) => p.key === key)?.caption ?? key);

  const columns: TableColumn<SourcedBookingLine>[] = [
    { key: 'date', value: (l) => l.date, search: false },
    { key: 'doc', value: (l) => l.doc },
    { key: 'description', value: (l) => l.description },
    { key: 'debit', value: (l) => l.debit },
    { key: 'credit', value: (l) => l.credit },
    { key: 'amount', value: (l) => l.amount, search: false },
    { key: 'vatCode', value: (l) => l.vatCode || null },
    { key: 'source', value: (l) => captionOf(l.source) },
  ];
  const view = useTableView('core.bookingExport', lines, columns);
  const name = (ext: string) => `bookings-${from}-${to}.${ext}`;

  function downloadCsv() {
    setNotice(null);
    saveFile(bookingsCsv(lines), 'text/csv;charset=utf-8', name('csv'));
  }
  function download(file: BookingFile, type: string, fileName: string) {
    setNotice(null);
    if (!file.ok) { setNotice(t('bookingExport.otherCurrency', { currency: base, others: file.currencies.join(', ') })); return; }
    saveFile(file.text, type, fileName);
  }

  const picker = (label: string, value: string, set: (v: string) => void, min?: string) => (
    <DatePicker
      label={label}
      value={value ? dayjs(value) : null}
      minDate={min ? dayjs(min) : undefined}
      onChange={(d: Dayjs | null) => set(d && d.isValid() ? d.format('YYYY-MM-DD') : '')}
      slotProps={{ textField: { size: 'small', sx: { minWidth: 160 } } }}
    />
  );

  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <PageHeader title={t('bookingExport.title')} subtitle={t('bookingExport.subtitle')} />
      <ApiErrorAlert error={answer.error} errorRef={answer.errorRef} onRetry={() => void answer.reload()} onClose={answer.clearError} />
      <Paper sx={{ p: 2, display: 'grid', gap: 2 }}>
        <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
          {picker(t('bookingExport.from'), from, (v) => setPeriod([v, to && v && to < v ? v : to]))}
          {picker(t('bookingExport.to'), to, (v) => setPeriod([from, v]), from)}
          <Box sx={{ flex: 1 }} />
          <Button size="small" variant="contained" startIcon={<DownloadIcon fontSize="small" />} disabled={!lines.length} onClick={downloadCsv}>
            {t('bookingExport.csv')}
          </Button>
          <Button size="small" variant="outlined" startIcon={<DownloadIcon fontSize="small" />} disabled={!lines.length} onClick={() => download(bookingsBanana(lines, base), 'text/plain;charset=utf-8', name('txt'))}>
            {t('bookingExport.banana')}
          </Button>
          <Button size="small" variant="outlined" startIcon={<DownloadIcon fontSize="small" />} disabled={!lines.length} onClick={() => download(bookingsBexio(lines, base), 'text/csv;charset=utf-8', `bookings-bexio-${from}-${to}.csv`)}>
            {t('bookingExport.bexio')}
          </Button>
        </Box>
        {answer.loading && <LinearProgress />}
        {notice && <Alert severity="warning" onClose={() => setNotice(null)}>{notice}</Alert>}
        {parts.map((p) => p.problem
          ? <Alert key={p.key} severity="warning"><strong>{t(p.caption)}:</strong> {t(p.problem.key, p.problem.vars)}</Alert>
          : null)}
        <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
          {parts.filter((p) => !p.problem).map((p) => (
            <Typography key={p.key} variant="body2"><strong>{t(p.caption)}</strong> · {t('bookingExport.count', { count: String(p.count) })}</Typography>
          ))}
          {(answer.data?.totals ?? []).map((s) => (
            <Typography key={s.currency} variant="body2" color="text.secondary">
              {t('bookingExport.total', { currency: s.currency, amount: formatMoney(s.amount, locale), vat: formatMoney(s.vatAmount, locale) })}
            </Typography>
          ))}
        </Box>
        <Typography variant="caption" color="text.secondary">{t('bookingExport.formats')}</Typography>
      </Paper>

      <Paper sx={{ p: 2 }}>
        <Box sx={{ mb: 2 }}>
          <TableSearch view={view} placeholder={t('bookingExport.search')} sx={{ minWidth: { xs: '100%', sm: 320 } }} />
        </Box>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <SortHeader view={view} column="date">{t('bookingExport.col.date')}</SortHeader>
                <SortHeader view={view} column="doc">{t('bookingExport.col.doc')}</SortHeader>
                <SortHeader view={view} column="description">{t('bookingExport.col.description')}</SortHeader>
                <SortHeader view={view} column="debit">{t('bookingExport.col.debit')}</SortHeader>
                <SortHeader view={view} column="credit">{t('bookingExport.col.credit')}</SortHeader>
                <SortHeader view={view} column="amount" align="right">{t('bookingExport.col.amount')}</SortHeader>
                <SortHeader view={view} column="vatCode">{t('bookingExport.col.vatCode')}</SortHeader>
                <SortHeader view={view} column="source">{t('bookingExport.col.source')}</SortHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {view.rows.map((l, i) => (
                <TableRow key={`${l.source}-${l.doc}-${l.date}-${i}`}>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatLocaleDate(l.date, locale)}</TableCell>
                  <TableCell>{l.doc}</TableCell>
                  <TableCell>{l.description}{l.costCenter && <Typography component="span" variant="caption" color="text.secondary"> · {l.costCenter}</Typography>}</TableCell>
                  <TableCell>{l.debit}</TableCell>
                  <TableCell>{l.credit}</TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{l.currency} {formatMoney(l.amount, locale)}</TableCell>
                  <TableCell>{l.vatCode}</TableCell>
                  <TableCell>{captionOf(l.source)}</TableCell>
                </TableRow>
              ))}
              {view.rows.length === 0 && !answer.loading && (
                <TableEmptyRow colSpan={8} icon={<MenuBookIcon fontSize="inherit" />} title={t(lines.length ? 'table.noMatch' : 'bookingExport.empty')} />
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Paper>
    </Box>
  );
}
