import { useEffect, useState } from 'react';
import { Alert, Box, Checkbox, FormControlLabel, Stack, TextField, Typography } from '@mui/material';
import { ApiErrorAlert } from './ApiErrorAlert';
import { apiRequest } from './apiRequest';
import { Button } from './Button';
import { errorText } from './errorText';
import { useI18n } from './i18n';
import { useApi } from './useApi';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

export interface MailStatus {
  /** Recipients of the mails that wait. */
  waiting: number;
  /** Recipients in the last 24 hours, over the instance's sender and over the organization's own account. */
  sentShared: number;
  sentOwn: number;
  /** The organization's limits per 24 hours (null: none). */
  limit: number | null;
  ownLimit: number | null;
  /** Mails that failed for good in the last two weeks. */
  failed: number;
  channel: 'shared' | 'own';
}

interface MailSettingsData {
  settings: {
    smtpHost: string; smtpPort: number | null; smtpSecure: boolean; smtpUser: string; hasPassword: boolean;
    fromAddress: string; fromName: string; useOwn: boolean; ownDailyLimit: number | null;
  };
  status: MailStatus;
  bulkAccount: boolean;
  canEdit: boolean;
}

/** How the organization's bulk mail stands: used and limit in the last 24 hours, what waits, what failed. */
export function MailStatusLine({ status }: { status: MailStatus }) {
  const { t } = useI18n();
  const own = status.channel === 'own';
  const sent = own ? status.sentOwn : status.sentShared;
  const limit = own ? status.ownLimit : status.limit;
  return (
    <Stack spacing={0.5}>
      <Typography variant="body2">
        {limit === null ? t('mailSettings.usedNoLimit', { sent: String(sent) }) : t('mailSettings.used', { sent: String(sent), limit: String(limit) })}
        {' · '}{t(own ? 'mailSettings.viaOwn' : 'mailSettings.viaShared')}
      </Typography>
      {status.waiting > 0 && <Typography variant="body2" color="warning.main">{t('mailSettings.waiting', { count: String(status.waiting) })}</Typography>}
      {status.failed > 0 && <Typography variant="body2" color="error.main">{t('mailSettings.failed', { count: String(status.failed) })}</Typography>}
    </Stack>
  );
}

/**
 * What a page that sends bulk mail (the club's mailings) shows of the queue: the line above, only while mails wait or
 * failed. Reads `organizations/:orgId/mail-status` (every member).
 */
export function MailQueueNotice({ orgId, authHeaders }: { orgId: string; authHeaders: () => Promise<Record<string, string>> }) {
  const { data } = useApi<{ status: MailStatus }>(`${API}/organizations/${orgId}/mail-status`, authHeaders);
  const status = data?.status;
  if (!status || (status.waiting === 0 && status.failed === 0)) return null;
  return (
    <Alert severity={status.failed > 0 ? 'warning' : 'info'}>
      <MailStatusLine status={status} />
    </Alert>
  );
}

/**
 * Organization settings -> E-Mail-Versand (docs/dev/FEATURES.md "Mail sending"): the organization's bulk mail (club
 * mailings, bills and reminders, news by mail, Termine invitations) goes through a queue, over the instance's sender
 * within a limit a day, or through the organization's own SMTP account (password sealed on the server, never shown).
 */
export default function MailSettings({ orgId, authHeaders }: { orgId: string; authHeaders: () => Promise<Record<string, string>> }) {
  const { t } = useI18n();
  const url = `${API}/organizations/${orgId}/mail-settings`;
  const { data, error, errorRef, reload, clearError } = useApi<MailSettingsData>(url, authHeaders);
  const [draft, setDraft] = useState<(MailSettingsData['settings'] & { smtpPassword: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ severity: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (data?.settings) setDraft({ ...data.settings, smtpPassword: '' });
  }, [data]);

  if (!data || !draft) return <ApiErrorAlert error={error} errorRef={errorRef} onRetry={() => void reload()} onClose={clearError} />;
  const set = (patch: Partial<typeof draft>) => setDraft({ ...draft, ...patch });
  const edit = data.canEdit && !busy;

  async function save() {
    setBusy(true);
    setMessage(null);
    const r = await apiRequest(url, { method: 'PUT', headers: await authHeaders(), body: { ...draft, smtpPort: draft!.smtpPort ?? '', ownDailyLimit: draft!.ownDailyLimit ?? '' } });
    setBusy(false);
    if (!r.ok) { setMessage({ severity: 'error', text: errorText(t, r) }); return; }
    setMessage({ severity: 'success', text: t('mailSettings.saved') });
    await reload();
  }

  async function test() {
    setBusy(true);
    setMessage(null);
    const r = await apiRequest(`${url}/test`, { method: 'POST', headers: await authHeaders() });
    setBusy(false);
    setMessage(r.ok ? { severity: 'success', text: t('mailSettings.testOk') } : { severity: 'error', text: errorText(t, r) });
  }

  return (
    <Stack spacing={2} sx={{ pt: 1 }}>
      <ApiErrorAlert error={error} errorRef={errorRef} onRetry={() => void reload()} onClose={clearError} />
      <MailStatusLine status={data.status} />
      <Typography variant="body2" color="text.secondary">
        {data.status.limit === null ? t('mailSettings.introNoLimit') : t('mailSettings.intro', { limit: String(data.status.limit) })}
      </Typography>
      <FormControlLabel disabled={!edit} control={<Checkbox size="small" checked={draft.useOwn} onChange={(e) => set({ useOwn: e.target.checked })} />}
        label={t('mailSettings.useOwn')} />
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, maxWidth: 720 }}>
        <TextField size="small" label={t('mailSettings.fromName')} value={draft.fromName} disabled={!edit} inputProps={{ maxLength: 120 }} onChange={(e) => set({ fromName: e.target.value })} />
        <TextField size="small" label={t('mailSettings.fromAddress')} value={draft.fromAddress} disabled={!edit} type="email" onChange={(e) => set({ fromAddress: e.target.value })} />
        <TextField size="small" label={t('mailSettings.host')} value={draft.smtpHost} disabled={!edit} placeholder="mail.example.ch" onChange={(e) => set({ smtpHost: e.target.value })} />
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
          <TextField size="small" label={t('mailSettings.port')} value={draft.smtpPort ?? ''} disabled={!edit} placeholder="587" sx={{ width: 110 }}
            onChange={(e) => set({ smtpPort: e.target.value ? Number(e.target.value.replace(/\D/g, '')) || null : null })} />
          <FormControlLabel disabled={!edit} control={<Checkbox size="small" checked={draft.smtpSecure} onChange={(e) => set({ smtpSecure: e.target.checked })} />}
            label={t('mailSettings.secure')} slotProps={{ typography: { variant: 'body2' } }} />
        </Stack>
        <TextField size="small" label={t('mailSettings.user')} value={draft.smtpUser} disabled={!edit} autoComplete="off" onChange={(e) => set({ smtpUser: e.target.value })} />
        <TextField size="small" label={t('mailSettings.password')} value={draft.smtpPassword} disabled={!edit} type="password" autoComplete="new-password"
          placeholder={draft.hasPassword ? t('mailSettings.passwordKept') : ''} onChange={(e) => set({ smtpPassword: e.target.value })} />
        <TextField size="small" label={t('mailSettings.ownLimit')} value={draft.ownDailyLimit ?? ''} disabled={!edit} placeholder="500" helperText={t('mailSettings.ownLimitHelp')}
          onChange={(e) => set({ ownDailyLimit: e.target.value ? Number(e.target.value.replace(/\D/g, '')) || null : null })} />
      </Box>
      <Typography variant="body2" color="text.secondary">{t('mailSettings.eventsNote')}</Typography>
      {message && <Alert severity={message.severity} onClose={() => setMessage(null)}>{message.text}</Alert>}
      {data.canEdit && (
        <Stack direction="row" spacing={1}>
          <Button variant="contained" onClick={() => void save()} disabled={busy}>{t('common.save')}</Button>
          <Button onClick={() => void test()} disabled={busy || !data.settings.smtpHost}>{t('mailSettings.test')}</Button>
        </Stack>
      )}
    </Stack>
  );
}
