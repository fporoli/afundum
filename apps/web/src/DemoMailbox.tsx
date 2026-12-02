import { useState } from 'react';
import { Box, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, List, ListItemButton, ListItemText, Typography } from '@mui/material';
import { Button } from './Button';
import { formatLocaleDateTime } from './localeFormat';
import { useI18n } from './i18n';
import { useApi } from './useApi';
import { ApiErrorAlert } from './ApiErrorAlert';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface MailSummary { id: string; from: string; to: string[]; subject: string; at: string; snippet?: string }
interface Mail { id: string; from: string; to: string[]; subject: string; at: string; text: string }

/**
 * The Demo-Postfach (user menu, demo companies only): the mails the instance sent to the people of one's demo company
 * (invitations, flows, reminders), newest first; a click shows one as text. The instance sends no mail out.
 */
export default function DemoMailbox({ orgId, authHeaders, onClose }: { orgId: string; authHeaders: () => Promise<Record<string, string>>; onClose: () => void }) {
  const { t, locale } = useI18n();
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useApi<{ mails?: MailSummary[] }>(`${API}/organizations/${orgId}/demo-mail`, authHeaders);
  const one = useApi<{ mail?: Mail }>(openId ? `${API}/organizations/${orgId}/demo-mail/${openId}` : null, authHeaders);
  const mails = list.data?.mails ?? [];
  const mail = openId ? one.data?.mail : null;

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle>{mail ? mail.subject : t('demo.mailbox.title')}</DialogTitle>
      <DialogContent dividers sx={{ minHeight: 360 }}>
        <ApiErrorAlert error={list.error ?? one.error} errorRef={list.errorRef ?? one.errorRef} message={t('demo.mailbox.error')} onRetry={() => { void list.reload(); void one.reload(); }} />
        {!openId && (
          <>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{t('demo.mailbox.hint')}</Typography>
            {list.loading && !list.data && <CircularProgress size={24} />}
            {list.data && !mails.length && <Typography variant="body2">{t('demo.mailbox.empty')}</Typography>}
            <List dense disablePadding>
              {mails.map((m) => (
                <ListItemButton key={m.id} onClick={() => setOpenId(m.id)} divider>
                  <ListItemText
                    primary={<Box sx={{ display: 'flex', gap: 2, justifyContent: 'space-between' }}><span>{m.subject}</span><Typography variant="caption" color="text.secondary">{formatLocaleDateTime(m.at, locale)}</Typography></Box>}
                    secondary={`${t('demo.mailbox.to')} ${m.to.join(', ')}${m.snippet ? ` · ${m.snippet}` : ''}`}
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
            <Typography variant="body2" color="text.secondary">{t('demo.mailbox.from')} {mail.from} · {t('demo.mailbox.to')} {mail.to.join(', ')} · {formatLocaleDateTime(mail.at, locale)}</Typography>
            <Typography component="pre" variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: 'inherit', mt: 2 }}>{mail.text}</Typography>
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        {openId && <Button onClick={() => setOpenId(null)}>{t('demo.mailbox.back')}</Button>}
        {!openId && <Button onClick={() => void list.reload()}>{t('demo.mailbox.refresh')}</Button>}
        <Button onClick={onClose}>{t('common.close')}</Button>
      </DialogActions>
    </Dialog>
  );
}
