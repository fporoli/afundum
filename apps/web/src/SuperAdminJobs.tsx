import { useState } from 'react';
import { Alert, Chip, Paper, Table, TableBody, TableCell, TableHead, TableRow, Tooltip, Typography } from '@mui/material';
import { ApiErrorAlert } from './ApiErrorAlert';
import { apiRequest } from './apiRequest';
import { Button } from './Button';
import { errorText } from './errorText';
import { useI18n } from './i18n';
import { formatLocaleDateTime, formatLocaleNumber } from './localeFormat';
import { useApi } from './useApi';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface JobStatus {
  name: string; everyMs: number; everyInstance: boolean; scheduled: boolean; running: boolean; runs: number; failures: number; skipped: number;
  lastStartedAt: string | null; lastFinishedAt: string | null; lastMs: number | null; lastResult: string | null; lastError: string | null; nextAt: string | null;
}

/** "every 10 min", "every 1 h": a job's interval, roughly. */
function every(ms: number, t: (k: string, v?: Record<string, string>) => string): string {
  return ms >= 3_600_000 && ms % 3_600_000 === 0 ? t('superAdmin.jobs.everyHours', { n: String(ms / 3_600_000) })
    : ms >= 60_000 ? t('superAdmin.jobs.everyMinutes', { n: String(Math.round(ms / 60_000)) })
      : t('superAdmin.jobs.everySeconds', { n: String(Math.round(ms / 1000)) });
}

/**
 * This instance's background jobs (jobs.service.ts): how often, the last run (when, how long, what it did, its error) and
 * the next; an operator starts one now. Each instance keeps its own: what another instance ran shows as skipped turns.
 */
export function SuperAdminJobs({ authHeaders }: { authHeaders: () => Promise<Record<string, string>> }) {
  const { t, locale } = useI18n();
  const { data, error, errorRef, reload, clearError } = useApi<{ jobs: JobStatus[] }>(`${API}/operator/jobs`, authHeaders, { refreshMs: 30_000 });
  const [busy, setBusy] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  async function runNow(name: string) {
    setBusy(name);
    setRunError(null);
    const r = await apiRequest(`${API}/operator/jobs/${encodeURIComponent(name)}/run`, { method: 'POST', headers: await authHeaders() });
    setBusy(null);
    if (!r.ok) setRunError(errorText(t, r));
    await reload();
  }

  const when = (iso: string | null) => (iso ? formatLocaleDateTime(iso, locale) : '—');

  return (
    <Paper variant="outlined" sx={{ p: 2, display: 'grid', gap: 1 }}>
      <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>{t('superAdmin.jobs.title')}</Typography>
      <Typography variant="body2" color="text.secondary">{t('superAdmin.jobs.subtitle')}</Typography>
      <ApiErrorAlert error={error} errorRef={errorRef} onRetry={() => void reload()} onClose={clearError} />
      {runError && <Alert severity="error" onClose={() => setRunError(null)}>{runError}</Alert>}
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>{t('superAdmin.jobs.name')}</TableCell>
            <TableCell>{t('superAdmin.jobs.every')}</TableCell>
            <TableCell>{t('superAdmin.jobs.last')}</TableCell>
            <TableCell>{t('superAdmin.jobs.result')}</TableCell>
            <TableCell>{t('superAdmin.jobs.next')}</TableCell>
            <TableCell />
          </TableRow>
        </TableHead>
        <TableBody>
          {(data?.jobs ?? []).map((j) => (
            <TableRow key={j.name}>
              <TableCell>
                <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>{j.name}</Typography>
                {!j.scheduled && <Chip size="small" label={t('superAdmin.jobs.off')} sx={{ mt: 0.5 }} />}
                {j.everyInstance && <Chip size="small" variant="outlined" label={t('superAdmin.jobs.everyInstance')} sx={{ mt: 0.5, ml: j.scheduled ? 0 : 0.5 }} />}
              </TableCell>
              <TableCell>{every(j.everyMs, t)}</TableCell>
              <TableCell>
                {j.running ? <Chip size="small" color="info" label={t('superAdmin.jobs.running')} /> : when(j.lastStartedAt)}
                {j.lastMs !== null && !j.running && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                    {t('superAdmin.jobs.took', { seconds: formatLocaleNumber(Math.round(j.lastMs / 100) / 10, locale) })}
                    {' · '}{t('superAdmin.jobs.counts', { runs: String(j.runs), failures: String(j.failures), skipped: String(j.skipped) })}
                  </Typography>
                )}
              </TableCell>
              <TableCell>
                {j.lastError
                  ? <Tooltip title={j.lastError}><Chip size="small" color="error" label={t('superAdmin.jobs.failed')} /></Tooltip>
                  : (j.lastResult ?? '—')}
              </TableCell>
              <TableCell>{j.scheduled ? when(j.nextAt) : '—'}</TableCell>
              <TableCell align="right">
                <Button size="small" disabled={busy !== null || j.running} onClick={() => void runNow(j.name)}>{t('superAdmin.jobs.runNow')}</Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Paper>
  );
}
