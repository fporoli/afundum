import { useState } from 'react';
import { Alert, Box, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, List, ListItemButton, ListItemText, Switch, Typography } from '@mui/material';
import { ApiErrorAlert } from './ApiErrorAlert';
import { apiRequest } from './apiRequest';
import { Button } from './Button';
import { ConfirmDialog } from './components';
import { errorText } from './errorText';
import { useI18n } from './i18n';
import { formatFileSize, formatLocaleDateTime } from './localeFormat';
import { useApi } from './useApi';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface MailSummary { id: string; from: string; to: string[]; subject: string; at: string; snippet?: string }
interface Mail {
  id: string; from: string; to: string[]; cc: string[]; replyTo: string | null; subject: string; at: string; text: string;
  linksHidden: boolean; attachments: { filename: string; bytes: number }[]; realRecipients: number;
}
export interface TestMailboxSummary { testMode: boolean; seeAll: boolean; canSwitch: boolean; count: number }

/** Test mode and how many held mails the signed-in person may read here (banner, user menu); live on new ones. */
export function useTestMailboxSummary(orgId: string | null, authHeaders: () => Promise<Record<string, string>>) {
  return useApi<TestMailboxSummary>(orgId ? `${API}/organizations/${orgId}/test-mailbox?summary=1` : null, authHeaders, { live: ['test_mails'] });
}

/** While the organization is in test mode: no mail goes out, everything lands in the test mailbox. */
export function TestModeNotice({ orgId, authHeaders }: { orgId: string | null; authHeaders: () => Promise<Record<string, string>> }) {
  const { t } = useI18n();
  const summary = useTestMailboxSummary(orgId, authHeaders);
  if (!summary.data?.testMode) return null;
  return <Alert severity="warning">{t('testMailbox.banner')}</Alert>;
}

/**
 * The test mailbox (user menu, docs/dev/FEATURES.md "Test mailbox"): the organization's mails it held instead of sending
 * (to test addresses, or all in test mode), those to one's own address, with the permission all of them; a click shows
 * one as text. A held mail to a real address can be sent for real.
 */
export default function TestMailbox({ orgId, authHeaders, onClose }: { orgId: string; authHeaders: () => Promise<Record<string, string>>; onClose: () => void }) {
  const { t, locale } = useI18n();
  const [openId, setOpenId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmSend, setConfirmSend] = useState(false);
  const [busy, setBusy] = useState(false);
  const list = useApi<{ mails?: MailSummary[]; seeAll?: boolean; testMode?: boolean; canSwitch?: boolean }>(`${API}/organizations/${orgId}/test-mailbox`, authHeaders, { live: ['test_mails'] });
  const one = useApi<{ mail?: Mail }>(openId ? `${API}/organizations/${orgId}/test-mailbox/${openId}` : null, authHeaders);
  const mails = list.data?.mails ?? [];
  const mail = openId ? one.data?.mail : null;

  async function switchTestMode(on: boolean) {
    setBusy(true);
    setMessage(null);
    const r = await apiRequest(`${API}/organizations/${orgId}/test-mode`, { method: 'PUT', headers: await authHeaders(), body: { on } });
    setBusy(false);
    if (!r.ok) { setMessage(errorText(t, r)); return; }
    await list.reload();
  }

  async function act(method: 'POST' | 'DELETE') {
    if (!openId) return;
    setBusy(true);
    setMessage(null);
    const r = await apiRequest(`${API}/organizations/${orgId}/test-mailbox/${openId}${method === 'POST' ? '/send' : ''}`, { method, headers: await authHeaders() });
    setBusy(false);
    setConfirmSend(false);
    if (!r.ok) { setMessage(errorText(t, r)); return; }
    setOpenId(null);
    await list.reload();
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle>{mail ? mail.subject : t('testMailbox.title')}</DialogTitle>
      <DialogContent dividers sx={{ minHeight: 360 }}>
        <ApiErrorAlert error={list.error ?? one.error} errorRef={list.errorRef ?? one.errorRef} onRetry={() => { void list.reload(); void one.reload(); }} />
        {message && <Alert severity="error" onClose={() => setMessage(null)} sx={{ mb: 1 }}>{message}</Alert>}
        {!openId && (
          <>
            {list.data?.canSwitch && (
              <Box sx={{ mb: 1 }}>
                <FormControlLabel
                  control={<Switch checked={!!list.data.testMode} disabled={busy} onChange={(e) => void switchTestMode(e.target.checked)} />}
                  label={t('testMailbox.testMode')}
                />
                <Typography variant="caption" color="text.secondary" component="p">{t('testMailbox.testModeHint')}</Typography>
              </Box>
            )}
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{t(list.data?.seeAll ? 'testMailbox.hintAll' : 'testMailbox.hintMine')}</Typography>
            {list.loading && !list.data && <CircularProgress size={24} />}
            {list.data && !mails.length && <Typography variant="body2">{t('testMailbox.empty')}</Typography>}
            <List dense disablePadding>
              {mails.map((m) => (
                <ListItemButton key={m.id} onClick={() => setOpenId(m.id)} divider>
                  <ListItemText
                    primary={<Box sx={{ display: 'flex', gap: 2, justifyContent: 'space-between' }}><span>{m.subject}</span><Typography variant="caption" color="text.secondary">{formatLocaleDateTime(m.at, locale)}</Typography></Box>}
                    secondary={`${t('testMailbox.to')} ${m.to.join(', ')}${m.snippet ? ` · ${m.snippet}` : ''}`}
                    secondaryTypographyProps={{ noWrap: true }}
                  />
                </ListItemButton>
              ))}
            </List>
          </>
        )}
        {openId && one.loading && !mail && <CircularProgress size={24} />}
        {mail && (
          <Box>
            <Typography variant="body2" color="text.secondary">
              {mail.from && <>{t('testMailbox.from')} {mail.from} · </>}{t('testMailbox.to')} {mail.to.join(', ')}
              {mail.cc.length > 0 && <> · {t('testMailbox.cc')} {mail.cc.join(', ')}</>} · {formatLocaleDateTime(mail.at, locale)}
            </Typography>
            {mail.linksHidden && <Alert severity="info" sx={{ mt: 1 }}>{t('testMailbox.linkHidden')}</Alert>}
            <Typography component="pre" variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: 'inherit', mt: 2 }}>{mail.text}</Typography>
            {mail.attachments.length > 0 && (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
                {t('testMailbox.attachments')} {mail.attachments.map((a) => `${a.filename} (${formatFileSize(a.bytes, locale)})`).join(', ')}
              </Typography>
            )}
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        {openId && <Button onClick={() => setOpenId(null)}>{t('testMailbox.back')}</Button>}
        {mail && <Button onClick={() => void act('DELETE')} disabled={busy}>{t('testMailbox.delete')}</Button>}
        {mail && mail.realRecipients > 0 && <Button onClick={() => setConfirmSend(true)} disabled={busy}>{t('testMailbox.send')}</Button>}
        {!openId && <Button onClick={() => void list.reload()}>{t('testMailbox.refresh')}</Button>}
        <Button onClick={onClose}>{t('common.close')}</Button>
      </DialogActions>
      <ConfirmDialog
        open={confirmSend}
        title={t('testMailbox.sendTitle')}
        message={t('testMailbox.sendConfirm', { count: String(mail?.realRecipients ?? 0) })}
        confirmLabel={t('testMailbox.send')}
        cancelLabel={t('common.cancel')}
        confirmColor="warning"
        onConfirm={() => act('POST')}
        onClose={() => setConfirmSend(false)}
      />
    </Dialog>
  );
}
