import { useEffect, useState } from 'react';
import {
  Alert, Box, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, LinearProgress, Link, Paper, Stack, Switch, Tab, Tabs,
  TextField, Tooltip, Typography,
} from '@mui/material';
import { SIGNUP_CAPACITY_MAX, SIGNUP_KEEP_DAYS, type SignupStatus } from '@apensum/shared/eventSignup';
import type { ContactField } from '@apensum/shared/website';
import { buildXlsx, type Cell, type SheetColumn } from '@apensum/shared/xlsx';
import { Button } from './Button';
import { useApi } from './useApi';
import { apiRequest } from './apiRequest';
import { ApiErrorAlert } from './ApiErrorAlert';
import { errorText } from './errorText';
import { useI18n } from './i18n';
import { formatLocaleDateTime } from './localeFormat';
import { EmbedCode } from './EmbedCode';
import { ContactQuestions, questionsIncomplete, questionsOf, typedAnswers } from './ContactQuestions';
import { DeleteIcon, DownloadIcon, GroupIcon, SettingsIcon } from './icons';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface SignupItem {
  id: string;
  name: string;
  email: string;
  phone: string;
  answers: { label: string; answer: string }[];
  message: string;
  status: SignupStatus;
  signedUpAt: string;
  confirmedAt: string | null;
}

interface SignupsAnswer {
  ok: boolean;
  editable: boolean;
  settings: { open: boolean; capacity: number | null; deadline: string; fields: ContactField[] } | null;
  onWebsite?: boolean;
  page: string | null;
  embed?: string | null;
  signups: SignupItem[];
}

const STATUS_COLOR: Record<SignupStatus, 'success' | 'warning' | 'default'> = { confirmed: 'success', waiting: 'warning', pending: 'default', cancelled: 'default' };

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * A date's sign-ups from the website (event-signups.controller.ts): who signed up (with a seat, waiting, not yet
 * confirmed, cancelled), their answers, an Excel list; and the settings: taking sign-ups, seats, the last day, the
 * questions. Only for who may edit the date.
 */
export function EventSignupsDialog({ orgId, authHeaders, event, onClose, onChanged }: {
  orgId: string; authHeaders: () => Promise<Record<string, string>>; event: { id: string; title: string }; onClose: () => void; onChanged: () => void;
}) {
  const { t, locale } = useI18n();
  const url = `${API}/organizations/${orgId}/events/${event.id}/signups`;
  const api = useApi<SignupsAnswer>(url, authHeaders);
  const [tab, setTab] = useState<'people' | 'settings'>('people');
  const [open, setOpen] = useState(false);
  const [capacity, setCapacity] = useState('');
  const [deadline, setDeadline] = useState('');
  const [fields, setFields] = useState<ContactField[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<SignupItem | null>(null);
  const settings = api.data?.settings ?? null;

  useEffect(() => {
    if (!settings) return;
    setOpen(settings.open);
    setCapacity(settings.capacity === null ? '' : String(settings.capacity));
    setDeadline(settings.deadline);
    setFields(settings.fields);
    setAnswers(typedAnswers(settings.fields));
    // A date nobody can sign up to yet starts with its settings.
    if (!settings.open && !(api.data?.signups.length)) setTab('settings');
  }, [settings, api.data?.signups.length]);

  const signups = api.data?.signups ?? [];
  const count = (s: SignupStatus) => signups.filter((x) => x.status === s).length;
  const capacityNumber = capacity.trim() === '' ? null : Number(capacity);
  const capacityBad = capacityNumber !== null && (!Number.isInteger(capacityNumber) || capacityNumber < 1 || capacityNumber > SIGNUP_CAPACITY_MAX);

  async function call(path: string, init: { method: 'PUT' | 'DELETE'; body?: unknown }): Promise<boolean> {
    setBusy(true);
    setError(null);
    const answer = await apiRequest(`${url}${path}`, { ...init, headers: await authHeaders() });
    setBusy(false);
    if (!answer.ok) {
      setError(errorText(t, answer));
      return false;
    }
    api.reload();
    onChanged();
    return true;
  }

  function exportXlsx() {
    const questions = [...new Set(signups.flatMap((s) => s.answers.map((a) => a.label)))];
    const header = [t('events.signups.col.status'), t('events.signups.col.name'), t('events.signups.col.email'), t('events.signups.col.phone'), ...questions, t('events.signups.col.message'), t('events.signups.col.signedUpAt')];
    const rows: Cell[][] = signups.map((s) => [
      t(`events.signups.status.${s.status}`), s.name, s.email, s.phone || null,
      ...questions.map((q) => s.answers.find((a) => a.label === q)?.answer ?? null),
      s.message || null, formatLocaleDateTime(s.signedUpAt, locale),
    ]);
    const sheet: SheetColumn[] = header.map((h) => ({ header: h, kind: 'text', width: Math.max(12, Math.min(40, h.length + 2)) }));
    const name = `${event.title}`.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || 'signups';
    download(new Blob([buildXlsx(t('events.signups.title').slice(0, 31), sheet, rows)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${name}.xlsx`);
  }

  return (
    <Dialog open onClose={() => !busy && onClose()} maxWidth="md" fullWidth>
      <DialogTitle>{t('events.signups.title')}: {event.title}</DialogTitle>
      <DialogContent sx={{ display: 'grid', gap: 2 }}>
        {api.loading && <LinearProgress />}
        {api.error && <ApiErrorAlert error={api.error} onRetry={api.reload} />}
        {error && <Alert severity="error">{error}</Alert>}
        {api.data && !api.data.editable && <Alert severity="info">{t('events.signups.notEditable')}</Alert>}
        {api.data?.editable && <>
          {!api.data.onWebsite && <Alert severity="warning">{t('events.signups.notOnWebsite')}</Alert>}
          {api.data.onWebsite && !api.data.page && <Alert severity="warning">{t('events.signups.noSite')}</Alert>}
          {api.data.page && settings?.open && (
            <Typography variant="body2">{t('events.signups.page')}: <Link href={api.data.page} target="_blank" rel="noopener noreferrer">{api.data.page}</Link></Typography>
          )}
          {api.data.embed && settings?.open && (
            <EmbedCode label={t('website.embed.code')} hint={t('website.embed.signupHint')} src={api.data.embed} title={`${t('events.signups.title')}: ${event.title}`} height={900} />
          )}
          <Tabs value={tab} onChange={(_, v) => setTab(v)}>
            <Tab value="people" icon={<GroupIcon fontSize="small" />} iconPosition="start" label={t('events.signups.people', { n: String(count('confirmed')) })} />
            <Tab value="settings" icon={<SettingsIcon fontSize="small" />} iconPosition="start" label={t('events.signups.settings')} />
          </Tabs>
          {tab === 'people' && (
            <Box sx={{ display: 'grid', gap: 1.5 }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
                <Chip color="success" label={`${t('events.signups.status.confirmed')}: ${count('confirmed')}${settings?.capacity ? ` / ${settings.capacity}` : ''}`} />
                <Chip color="warning" label={`${t('events.signups.status.waiting')}: ${count('waiting')}`} />
                <Chip variant="outlined" label={`${t('events.signups.status.pending')}: ${count('pending')}`} />
                <Box sx={{ flex: 1 }} />
                <Button startIcon={<DownloadIcon />} disabled={!signups.length} onClick={exportXlsx}>{t('events.signups.export')}</Button>
              </Stack>
              {!signups.length && !api.loading && <Typography color="text.secondary">{t('events.signups.none')}</Typography>}
              <Typography variant="body2" color="text.secondary">{t('events.signups.kept', { days: String(SIGNUP_KEEP_DAYS) })}</Typography>
              {signups.map((s) => (
                <Paper key={s.id} variant="outlined" sx={{ p: 1.5, opacity: s.status === 'cancelled' ? 0.6 : 1 }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
                        <Typography sx={{ fontWeight: 600 }}>{s.name}</Typography>
                        <Chip size="small" color={STATUS_COLOR[s.status]} variant={s.status === 'confirmed' || s.status === 'waiting' ? 'filled' : 'outlined'} label={t(`events.signups.status.${s.status}`)} />
                      </Stack>
                      <Typography variant="body2" color="text.secondary">
                        <Link href={`mailto:${s.email}`}>{s.email}</Link>{s.phone ? ` · ${s.phone}` : ''} · {formatLocaleDateTime(s.signedUpAt, locale)}
                      </Typography>
                      {s.answers.map((a, i) => <Typography key={i} variant="body2">{a.label}: {a.answer}</Typography>)}
                      {s.message && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', fontStyle: 'italic' }}>{s.message}</Typography>}
                    </Box>
                    <Tooltip title={t('events.signups.remove')}>
                      <IconButton size="small" color="error" aria-label={t('events.signups.remove')} disabled={busy} onClick={() => setRemoving(s)}><DeleteIcon fontSize="small" /></IconButton>
                    </Tooltip>
                  </Stack>
                </Paper>
              ))}
            </Box>
          )}
          {tab === 'settings' && (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <FormControlLabel control={<Switch checked={open} onChange={(e) => setOpen(e.target.checked)} />} label={t('events.signups.open')} />
              <Typography variant="body2" color="text.secondary" sx={{ mt: -1.5, ml: 6 }}>{t('events.signups.openHint')}</Typography>
              <Stack direction="row" spacing={2} useFlexGap sx={{ flexWrap: 'wrap' }}>
                <TextField type="number" label={t('events.signups.capacity')} value={capacity} onChange={(e) => setCapacity(e.target.value)} error={capacityBad}
                  helperText={t('events.signups.capacityHint')} slotProps={{ htmlInput: { min: 1, max: SIGNUP_CAPACITY_MAX, step: 1 } }} sx={{ width: 220 }} />
                <TextField type="date" label={t('events.signups.deadline')} value={deadline} onChange={(e) => setDeadline(e.target.value)}
                  helperText={t('events.signups.deadlineHint')} InputLabelProps={{ shrink: true }} sx={{ width: 220 }} />
              </Stack>
              <Typography variant="subtitle2">{t('events.signups.questions')}</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: -1.5 }}>{t('events.signups.questionsHint')}</Typography>
              <ContactQuestions fields={fields} answers={answers} onChange={(f, a) => { setFields(f); setAnswers(a); }} />
              <Box>
                <Button variant="contained" disabled={busy || capacityBad || questionsIncomplete(fields, answers)}
                  onClick={() => void call('', { method: 'PUT', body: { open, capacity: capacityNumber, deadline, fields: questionsOf(fields, answers) } })}>
                  {t('common.save')}
                </Button>
              </Box>
            </Box>
          )}
        </>}
      </DialogContent>
      <DialogActions><Button onClick={onClose} disabled={busy}>{t('common.close')}</Button></DialogActions>
      {removing && (
        <Dialog open onClose={() => setRemoving(null)} maxWidth="xs" fullWidth>
          <DialogTitle>{t('events.signups.remove')}</DialogTitle>
          <DialogContent><Typography>{t('events.signups.removeConfirm', { name: removing.name })}</Typography></DialogContent>
          <DialogActions>
            <Button onClick={() => setRemoving(null)}>{t('common.cancel')}</Button>
            <Button variant="contained" color="error" disabled={busy} onClick={() => { const r = removing; setRemoving(null); void call(`/${r.id}`, { method: 'DELETE' }); }}>{t('common.delete')}</Button>
          </DialogActions>
        </Dialog>
      )}
    </Dialog>
  );
}
