import { useState } from 'react';
import { Box, Chip, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import { Button } from './Button';
import { useI18n } from './i18n';
import { useApi } from './useApi';
import { ApiErrorAlert } from './ApiErrorAlert';
import { TableEmptyRow } from './components';
import { formatLocaleDate, formatLocaleDateTime, regionalLocale } from './localeFormat';
import { HistoryIcon } from './icons';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface SessionState {
  checkIn: string | null;
  checkOut: string | null;
  comment: string | null;
  homeOffice: boolean;
}

interface SessionChange {
  sessionId: string;
  action: 'added' | 'changed' | 'deleted';
  at: string;
  byName: string | null;
  before: SessionState | null;
  after: SessionState | null;
  lateReason: string | null;
}

/**
 * The change history of a person's sessions in a period (record keeping, docs/dev/COUNTRIES.md): every session added,
 * changed or deleted, by whom and when, with a late change's reason; deleted sessions stay in it
 * (`GET organizations/:orgId/users/:userId/work-time/history`).
 */
export function SessionHistoryDialog({ open, orgId, userId, from, to, authHeaders, onClose }: {
  open: boolean;
  orgId: string;
  userId: string;
  /** The days shown (YYYY-MM-DD, inclusive). */
  from: string;
  to: string;
  authHeaders: () => Promise<Record<string, string>>;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const history = useSessionHistory(open, orgId, userId, from, to, authHeaders);
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="lg">
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <HistoryIcon fontSize="small" />
        {t('workTime.history.title', { from: formatLocaleDate(from, locale), to: formatLocaleDate(to, locale) })}
      </DialogTitle>
      <DialogContent sx={{ display: 'grid', gap: 1.5 }}>
        <Typography variant="body2" color="text.secondary">{t('workTime.history.intro')}</Typography>
        {history.loading && <LinearProgress />}
        <ApiErrorAlert error={history.error} errorRef={history.errorRef} onRetry={history.reload} />
        <SessionHistoryTable changes={history.data?.changes ?? []} timeZone={history.data?.timeZone} loading={history.loading} />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common.close')}</Button>
      </DialogActions>
    </Dialog>
  );
}

/** The changes of a person's sessions in the days from–to (live: another change reloads them). */
function useSessionHistory(enabled: boolean, orgId: string, userId: string, from: string, to: string, authHeaders: () => Promise<Record<string, string>>) {
  return useApi<{ ok?: boolean; timeZone?: string; changes?: SessionChange[] }>(
    enabled ? `${API}/organizations/${orgId}/users/${userId}/work-time/history?from=${from}&to=${to}` : null,
    authHeaders,
    { live: ['work_times'] },
  );
}

/** The changes as a table: when, who, what, the session before and after, a late change's reason. */
function SessionHistoryTable({ changes, timeZone, loading }: { changes: SessionChange[]; timeZone?: string; loading: boolean }) {
  const { t, locale } = useI18n();
  const clock = (iso: string) => new Date(iso).toLocaleTimeString(regionalLocale(locale), { hour: '2-digit', minute: '2-digit', timeZone });
  const day = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
  const session = (s: SessionState | null) =>
    !s || !s.checkIn ? '—' : `${formatLocaleDate(day(s.checkIn), locale)} ${clock(s.checkIn)}–${s.checkOut ? clock(s.checkOut) : '…'}${s.comment ? ` · ${s.comment}` : ''}`;
  return (
    <TableContainer>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>{t('workTime.history.when')}</TableCell>
            <TableCell>{t('workTime.history.who')}</TableCell>
            <TableCell>{t('workTime.history.what')}</TableCell>
            <TableCell>{t('workTime.history.before')}</TableCell>
            <TableCell>{t('workTime.history.after')}</TableCell>
            <TableCell>{t('workTime.history.reason')}</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {changes.length === 0 && !loading && <TableEmptyRow colSpan={6} icon={<HistoryIcon fontSize="inherit" />} title={t('workTime.history.empty')} />}
          {changes.map((c, i) => (
            <TableRow key={`${c.sessionId}-${c.at}-${i}`}>
              <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatLocaleDateTime(c.at, locale)}</TableCell>
              <TableCell>{c.byName ?? '—'}</TableCell>
              <TableCell>
                <Chip size="small" variant="outlined" color={c.action === 'deleted' ? 'error' : c.action === 'added' ? 'success' : 'default'} label={t(`workTime.history.${c.action}`)} />
              </TableCell>
              <TableCell>{session(c.before)}</TableCell>
              <TableCell>{session(c.after)}</TableCell>
              <TableCell>{c.lateReason ?? '—'}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

/**
 * A day's history inside the dialog that edits one of its sessions: a quiet line "last changed on … by …" at its foot
 * that opens every change of the day's sessions in place, deleted ones too, so no second dialog opens over the first.
 */
export function SessionHistoryLine({ orgId, userId, date, authHeaders }: {
  orgId: string; userId: string; date: string; authHeaders: () => Promise<Record<string, string>>;
}) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const history = useSessionHistory(true, orgId, userId, date, date, authHeaders);
  const changes = history.data?.changes ?? [];
  const last = changes.reduce<SessionChange | null>((a, c) => (!a || c.at > a.at ? c : a), null);
  if (!last) return null;
  const text = t(last.byName ? 'history.lastBy' : 'history.last', { date: formatLocaleDateTime(last.at, locale), name: last.byName ?? '' });
  return (
    <Box sx={{ display: 'grid', gap: 1 }}>
      <Box component="button" type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        sx={{ all: 'unset', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 0.5, color: 'text.disabled', typography: 'caption',
          '&:hover, &:focus-visible': { color: 'text.secondary' } }}>
        <HistoryIcon sx={{ fontSize: 14 }} />
        {`${t('workTime.history.day')} · ${text}`}
      </Box>
      {open && <SessionHistoryTable changes={changes} timeZone={history.data?.timeZone} loading={history.loading} />}
    </Box>
  );
}
