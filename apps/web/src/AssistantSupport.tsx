import { useEffect, useState } from 'react';
import { Alert, Badge, Box, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Paper, TextField, Tooltip, Typography } from '@mui/material';
import { apiRequest } from './apiRequest';
import { Button } from './Button';
import { errorText } from './errorText';
import { useI18n, useT } from './i18n';
import { ForumIcon } from './icons';
import { formatLocaleDateTime } from './localeFormat';
import { useApi } from './useApi';
import { PRODUCT } from '@worktime3/shared/product';

/**
 * The assistant's way to a person (support.controller.ts `assistant/support*`): a dialog that sends what the person
 * writes (never the conversation with the assistant, which may hold the organization's data) to the instance's
 * operators, and the conversation with their answers (live, kept 30 days after the last message).
 */

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface Message { id: string; author: 'requester' | 'operator'; body: string; at: string; by?: string | null }
interface Conversation { id: string; status: 'open' | 'closed'; createdAt: string; unread: boolean; messages: Message[] }

export function useSupport(orgId: string, authHeaders: () => Promise<Record<string, string>>) {
  return useApi<{ conversations: Conversation[] }>(`${API}/assistant/support?orgId=${encodeURIComponent(orgId)}`, authHeaders, { live: ['support_conversations'] });
}

/** The header's button: opens the dialog; a dot while an answer is unread. */
export function SupportButton({ unread, onClick }: { unread: boolean; onClick: () => void }) {
  const t = useT();
  return (
    <Tooltip title={t('assistant.support.person')}>
      <IconButton size="small" aria-label={t('assistant.support.person')} onClick={onClick}>
        <Badge color="primary" variant="dot" invisible={!unread}>
          <ForumIcon fontSize="small" />
        </Badge>
      </IconButton>
    </Tooltip>
  );
}

/** Asking the support: the message (the last question as a start) and what goes with it. */
export function SupportDialog({ open, orgId, authHeaders, initial, onClose, onSent }: {
  open: boolean;
  orgId: string;
  authHeaders: () => Promise<Record<string, string>>;
  initial: string;
  onClose: () => void;
  onSent: () => void;
}) {
  const t = useT();
  const [message, setMessage] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setMessage(initial);
      setError(null);
    }
  }, [open, initial]);

  async function send() {
    setBusy(true);
    setError(null);
    const answer = await apiRequest(`${API}/assistant/support`, { method: 'POST', body: { orgId, message }, headers: await authHeaders() });
    setBusy(false);
    if (!answer.ok) {
      setError(answer.error === 'rate-limited' ? t('assistant.support.rateLimited') : errorText(t, answer));
      return;
    }
    onSent();
  }

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>{t('assistant.support.title')}</DialogTitle>
      <DialogContent sx={{ display: 'grid', gap: 2, pt: '8px !important' }}>
        <Typography variant="body2" color="text.secondary">{t('assistant.support.intro')}</Typography>
        {error && <Alert severity="error">{error}</Alert>}
        <TextField autoFocus multiline minRows={4} maxRows={12} fullWidth label={t('assistant.support.message')} value={message}
          onChange={(e) => setMessage(e.target.value)} inputProps={{ maxLength: 3000 }} disabled={busy} />
        <Typography variant="caption" color="text.secondary">{t('assistant.support.privacy')}</Typography>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{t('assistant.support.cancel')}</Button>
        <Button variant="contained" onClick={() => void send()} disabled={busy || message.trim().length < 2}>{t('assistant.support.send')}</Button>
      </DialogActions>
    </Dialog>
  );
}

/** The latest conversation with the support, with the answers and a field to write on; marks it read when shown. */
export function SupportThread({ conversation, orgId, authHeaders, onChanged }: {
  conversation: Conversation;
  orgId: string;
  authHeaders: () => Promise<Record<string, string>>;
  onChanged: () => void;
}) {
  const t = useT();
  const { locale } = useI18n();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!conversation.unread) return;
    void (async () => {
      await apiRequest(`${API}/assistant/support/${conversation.id}/read`, { method: 'POST', body: { orgId }, headers: await authHeaders() });
      onChanged();
    })();
    // Once per answer that arrived.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation.id, conversation.unread]);

  async function write() {
    setBusy(true);
    setError(null);
    const answer = await apiRequest(`${API}/assistant/support/${conversation.id}/messages`, { method: 'POST', body: { orgId, body: text }, headers: await authHeaders() });
    setBusy(false);
    if (!answer.ok) {
      setError(answer.error === 'rate-limited' ? t('assistant.support.rateLimited') : errorText(t, answer));
      return;
    }
    setText('');
    onChanged();
  }

  const waiting = conversation.messages.at(-1)?.author === 'requester';
  return (
    <Paper variant="outlined" sx={{ p: 1.5, display: 'grid', gap: 1, mb: 2 }}>
      <Typography variant="subtitle2" sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
        <ForumIcon fontSize="small" color="primary" /> {t('assistant.support.thread')}
      </Typography>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, maxHeight: 260, overflowY: 'auto' }}>
        {conversation.messages.map((m) => (
          <Box key={m.id} sx={{ alignSelf: m.author === 'requester' ? 'flex-end' : 'flex-start', maxWidth: '90%' }}>
            <Box sx={{
              bgcolor: m.author === 'requester' ? 'primary.main' : 'action.hover',
              color: m.author === 'requester' ? 'primary.contrastText' : 'text.primary',
              px: 1.25, py: 0.75, borderRadius: 2, whiteSpace: 'pre-wrap',
            }}>
              <Typography variant="body2">{m.body}</Typography>
            </Box>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', textAlign: m.author === 'requester' ? 'right' : 'left' }}>
              {[m.author === 'operator' ? t('assistant.support.from', { name: m.by || PRODUCT.name }) : null, formatLocaleDateTime(m.at, locale)].filter(Boolean).join(' · ')}
            </Typography>
          </Box>
        ))}
      </Box>
      {waiting && <Typography variant="caption" color="text.secondary">{t('assistant.support.waiting')}</Typography>}
      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      <Box component="form" sx={{ display: 'flex', gap: 1 }} onSubmit={(e) => { e.preventDefault(); if (text.trim()) void write(); }}>
        <TextField size="small" fullWidth multiline maxRows={4} placeholder={t('assistant.support.writeOn')} value={text}
          onChange={(e) => setText(e.target.value)} inputProps={{ maxLength: 3000 }} disabled={busy} />
        <Button type="submit" disabled={busy || !text.trim()}>{t('assistant.support.send')}</Button>
      </Box>
    </Paper>
  );
}

/** The conversation the assistant shows: the newest one, while it is open or has an unread answer. */
export function shownConversation(conversations: readonly Conversation[] | undefined): Conversation | null {
  const latest = conversations?.[0];
  return latest && (latest.status === 'open' || latest.unread) ? latest : null;
}
