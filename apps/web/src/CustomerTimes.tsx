import { useMemo, useState } from 'react';
import { Box, CircularProgress, IconButton, MenuItem, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { ApiErrorAlert } from './ApiErrorAlert';
import { useI18n } from './i18n';
import { ChevronLeftIcon, ChevronRightIcon } from './icons';
import { formatDurationMinutes, formatLocaleDate, regionalLocale } from './localeFormat';
import { SectionPaper } from './SettingsSection';
import { SortHeader, TableExport, TableSearch, useTableView, type ExportColumn, type TableColumn } from './TableView';
import { useApi } from './useApi';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface Entry {
  id: string; date: string; start: string; end: string; minutes: number; projectId: string; projectName: string;
  subprojectId: string | null; subprojectName: string | null; userName: string; text: string | null;
}
interface Others { projectId: string; projectName: string; subprojectId: string | null; subprojectName: string | null; minutes: number; entries: number }
interface Times { month: string; projectId: string | null; projects: { id: string; name: string }[]; entries: Entry[]; others: Others[]; minutes: number }

/** The month before or after `YYYY-MM`. */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number);
  const i = y * 12 + (m - 1) + by;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
}

const project = (r: { projectName: string; subprojectName: string | null }) => [r.projectName, r.subprojectName].filter(Boolean).join(' · ');

/**
 * A customer's project time in a month (GET customers/:id/times), on its overview's Times tab: the entries with their
 * person for whom the caller may see, the others' time summed per project without names or texts.
 */
export default function CustomerTimes({ orgId, authHeaders, customerId }: {
  orgId: string; authHeaders: () => Promise<Record<string, string>>; customerId: string;
}) {
  const { t, locale } = useI18n();
  const [month, setMonth] = useState<string | null>(null);
  const [projectId, setProjectId] = useState('');
  const query = new URLSearchParams();
  if (month) query.set('month', month);
  if (projectId) query.set('projectId', projectId);
  const { data, error, errorRef, loading, reload, clearError } = useApi<Times>(
    `${API}/organizations/${orgId}/customers/${customerId}/times${query.size ? `?${query}` : ''}`, authHeaders, { live: ['project_times'] });
  const shown = data?.month ?? month;
  const columns = useMemo<TableColumn<Entry>[]>(() => [
    { key: 'date', value: (r) => r.start },
    { key: 'person', value: (r) => r.userName },
    { key: 'project', value: (r) => project(r) },
    { key: 'text', value: (r) => r.text ?? '' },
    { key: 'minutes', value: (r) => r.minutes, search: false },
  ], []);
  const view = useTableView('core.customer.times', data?.entries, columns);
  const monthLabel = shown ? new Date(`${shown}-01T12:00:00Z`).toLocaleDateString(regionalLocale(locale), { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
  const time = (iso: string) => new Date(iso).toLocaleTimeString(regionalLocale(locale), { hour: '2-digit', minute: '2-digit' });
  const exportColumns: ExportColumn<Entry>[] = [
    { header: t('customers.times.date'), value: (r) => r.date, kind: 'date' },
    { header: t('customers.times.person'), value: (r) => r.userName },
    { header: t('customers.times.project'), value: (r) => project(r) },
    { header: t('customers.times.text'), value: (r) => r.text },
    { header: t('customers.times.duration'), value: (r) => formatDurationMinutes(r.minutes) },
  ];
  const othersTotal = (data?.others ?? []).reduce((s, o) => s + o.minutes, 0);

  return (
    <SectionPaper title={t('customers.times.title')} subtitle={t('customers.times.hint')}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 2, alignItems: { sm: 'center' } }}>
        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
          <IconButton size="small" aria-label={t('customers.times.prev')} disabled={!shown} onClick={() => shown && setMonth(shiftMonth(shown, -1))}><ChevronLeftIcon /></IconButton>
          <Typography sx={{ minWidth: 150, textAlign: 'center', fontWeight: 600 }}>{monthLabel}</Typography>
          <IconButton size="small" aria-label={t('customers.times.next')} disabled={!shown} onClick={() => shown && setMonth(shiftMonth(shown, 1))}><ChevronRightIcon /></IconButton>
        </Stack>
        <TextField select size="small" label={t('customers.times.project')} value={projectId} onChange={(e) => setProjectId(e.target.value)} sx={{ minWidth: 220 }}>
          <MenuItem value="">{t('customers.times.allProjects')}</MenuItem>
          {(data?.projects ?? []).map((p) => <MenuItem key={p.id} value={p.id}>{p.name}</MenuItem>)}
        </TextField>
        <TableSearch view={view} placeholder={t('customers.times.search')} sx={{ minWidth: { xs: '100%', sm: 240 } }} />
        <TableExport view={view} name={shown ? `${t('customers.times.title')} ${shown}` : t('customers.times.title')} columns={exportColumns} />
        <Box sx={{ flex: 1 }} />
        {data && <Typography sx={{ fontWeight: 600 }}>{t('customers.times.total', { hours: formatDurationMinutes(data.minutes) })}</Typography>}
      </Stack>
      <ApiErrorAlert error={error} errorRef={errorRef} onRetry={() => void reload()} onClose={clearError} sx={{ mb: 2 }} />
      {loading && !data && <CircularProgress size={24} />}
      {data && data.entries.length === 0 && data.others.length === 0 && (
        <Typography variant="body2" color="text.secondary">{t('customers.times.none')}</Typography>
      )}
      {data && data.entries.length > 0 && (
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <SortHeader view={view} column="date">{t('customers.times.date')}</SortHeader>
                <SortHeader view={view} column="person">{t('customers.times.person')}</SortHeader>
                <SortHeader view={view} column="project">{t('customers.times.project')}</SortHeader>
                <SortHeader view={view} column="text">{t('customers.times.text')}</SortHeader>
                <SortHeader view={view} column="minutes" align="right">{t('customers.times.duration')}</SortHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {view.rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>
                    {formatLocaleDate(r.date, locale)}
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{time(r.start)}–{time(r.end)}</Typography>
                  </TableCell>
                  <TableCell>{r.userName}</TableCell>
                  <TableCell>{project(r)}</TableCell>
                  <TableCell sx={{ whiteSpace: 'pre-wrap' }}>{r.text ?? ''}</TableCell>
                  <TableCell align="right">{formatDurationMinutes(r.minutes)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {data && data.others.length > 0 && (
        <Box sx={{ mt: 3 }}>
          <Typography variant="subtitle2">{t('customers.times.others')}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{t('customers.times.othersHint')}</Typography>
          <TableContainer>
            <Table size="small">
              <TableBody>
                {data.others.map((o) => (
                  <TableRow key={`${o.projectId}:${o.subprojectId ?? ''}`}>
                    <TableCell>{project(o)}</TableCell>
                    <TableCell>{t('customers.times.entries', { count: String(o.entries) })}</TableCell>
                    <TableCell align="right">{formatDurationMinutes(o.minutes)}</TableCell>
                  </TableRow>
                ))}
                <TableRow>
                  <TableCell colSpan={2} sx={{ fontWeight: 600 }}>{t('customers.overview.sum')}</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 600 }}>{formatDurationMinutes(othersTotal)}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </TableContainer>
        </Box>
      )}
    </SectionPaper>
  );
}
