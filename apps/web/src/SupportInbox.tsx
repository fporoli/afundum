import { useEffect, useState } from 'react';
import { Alert, Box, Chip, Collapse, List, ListItemButton, Paper, Stack, TextField, Typography } from '@mui/material';
import { ApiErrorAlert } from './ApiErrorAlert';
import { apiRequest } from './apiRequest';
import { Button } from './Button';
import { PageHeader } from './components';
import { errorText } from './errorText';
import { useI18n, useT } from './i18n';
import { formatLocaleDateTime } from './localeFormat';
import { useApi } from './useApi';

/**
 * Super Admin -> Support (`#/super-admin/support?id=`): the questions people handed over to the operators from the
 * website's chatbot or the app's assistant (support.controller.ts `operator/support*`, support.service.ts). An answer
 * shows in the person's chat or assistant, and goes by mail when they are not there. Kept 30 days after the last message.
 */

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

type AuthHeaders = () => Promise<Record<string, string>>;
type Channel = 'website' | 'assistant' | 'order';

interface ConversationItem {
  id: string;
  channel: Channel;
  name: string;
  email: string;
  status: 'open' | 'closed';
  lastMessageAt: string;
  organization: string | null;
  unread: boolean;
  last: string | null;
}

interface Message { id: string; author: 'requester' | 'operator'; body: string; at: string; by?: string | null }

interface Conversation {
  id: string;
  channel: Channel;
  name: string;
  email: string;
  phone: string | null;
  lang: string;
  status: 'open' | 'closed';
  organization: string | null;
  transcript: { role: string; content: string }[];
  messages: Message[];
}

/** The conversation the hash names (`#/super-admin/support?id=<uuid>`, the push's and the mail's link). */
function idFromHash(): string | null {
  const [path, query] = window.location.hash.split('?');
  return path === '#/super-admin/support' ? new URLSearchParams(query ?? '').get('id') : null;
}

export default function SupportInbox({ authHeaders }: { authHeaders: AuthHeaders }) {
  const t = useT();
  const { locale } = useI18n();
  const [selected, setSelected] = useState<string | null>(() => idFromHash());
  const list = useApi<{ conversations: ConversationItem[] }>(`${API}/operator/support`, authHeaders, { live: ['support_conversations'] });

  useEffect(() => {
    const onHash = () => {
      const id = idFromHash();
      if (id) setSelected(id);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const select = (id: string) => {
    setSelected(id);
    window.history.replaceState(null, '', `#/super-admin/support?id=${id}`);
  };

  const conversations = list.data?.conversations ?? [];
  const channel = (c: Channel) => t(c === 'website' ? 'superAdmin.support.website' : c === 'order' ? 'superAdmin.support.order' : 'superAdmin.support.assistant');

  return (
    <Stack spacing={2}>
      <PageHeader title={t('superAdmin.support.title')} subtitle={t('superAdmin.support.subtitle')} />
      <ApiErrorAlert error={list.error} errorRef={list.errorRef} onRetry={() => void list.reload()} onClose={list.clearError} />
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: 'minmax(260px, 360px) 1fr' }, alignItems: 'start' }}>
        <Paper variant="outlined">
          {!list.loading && conversations.length === 0 && (
            <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>{t('superAdmin.support.empty')}</Typography>
          )}
          <List dense disablePadding>
            {conversations.map((c) => (
              <ListItemButton key={c.id} selected={c.id === selected} onClick={() => select(c.id)} divider
                sx={{ display: 'block', opacity: c.status === 'closed' ? 0.6 : 1 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  {c.unread && <Box component="span" aria-label={t('superAdmin.support.unread')} sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'primary.main', flex: 'none' }} />}
                  <Typography variant="subtitle2" sx={{ flex: 1, fontWeight: c.unread ? 700 : 500 }} noWrap>{c.name}</Typography>
                  <Typography variant="caption" color="text.secondary">{formatLocaleDateTime(c.lastMessageAt, locale)}</Typography>
                </Box>
                <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center', my: 0.25 }}>
                  <Chip size="small" label={channel(c.channel)} variant="outlined" />
                  {c.organization && <Typography variant="caption" color="text.secondary" noWrap>{c.organization}</Typography>}
                  {c.status === 'closed' && <Chip size="small" label={t('superAdmin.support.closed')} />}
                </Box>
                {c.last && <Typography variant="body2" color="text.secondary" noWrap>{c.last}</Typography>}
              </ListItemButton>
            ))}
          </List>
        </Paper>
        {selected
          ? <Thread key={selected} id={selected} authHeaders={authHeaders} channelName={channel} onChanged={() => void list.reload()} />
          : conversations.length > 0 && <Typography variant="body2" color="text.secondary">{t('superAdmin.support.pick')}</Typography>}
      </Box>
    </Stack>
  );
}

function Thread({ id, authHeaders, channelName, onChanged }: { id: string; authHeaders: AuthHeaders; channelName: (c: Channel) => string; onChanged: () => void }) {
  const t = useT();
  const { locale } = useI18n();
  const thread = useApi<{ conversation: Conversation }>(`${API}/operator/support/${id}`, authHeaders, { live: ['support_conversations'] });
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);
  const c = thread.data?.conversation;

  // Opening it marked it read: the list's dot goes.
  useEffect(() => {
    if (c) onChanged();
    // Only when another conversation's thread arrived.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c?.id]);

  async function post(path: string, body: unknown): Promise<boolean> {
    setBusy(true);
    setError(null);
    const answer = await apiRequest(`${API}/operator/support/${id}/${path}`, { method: 'POST', body, headers: await authHeaders() });
    setBusy(false);
    if (!answer.ok) {
      setError(errorText(t, answer));
      return false;
    }
    await thread.reload();
    onChanged();
    return true;
  }

  if (!c) return <ApiErrorAlert error={thread.error} errorRef={thread.errorRef} onRetry={() => void thread.reload()} />;

  return (
    <Paper variant="outlined" sx={{ p: 2, display: 'grid', gap: 1.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, flexWrap: 'wrap' }}>
        <Box sx={{ flex: 1, minWidth: 200 }}>
          <Typography variant="h6">{c.name}</Typography>
          <Typography variant="body2" color="text.secondary">
            {[c.email, c.phone ? t('superAdmin.support.callBack', { phone: c.phone }) : null, c.organization, channelName(c.channel), c.lang.toUpperCase()].filter(Boolean).join(' · ')}
          </Typography>
        </Box>
        {c.status === 'open'
          ? <Button size="small" disabled={busy} onClick={() => void post('status', { status: 'closed' })}>{t('superAdmin.support.close')}</Button>
          : <Button size="small" disabled={busy} onClick={() => void post('status', { status: 'open' })}>{t('superAdmin.support.reopen')}</Button>}
      </Box>

      {c.transcript.length > 0 && (
        <Box>
          <Button size="small" onClick={() => setShowTranscript((v) => !v)}>
            {t(showTranscript ? 'superAdmin.support.hideTranscript' : 'superAdmin.support.showTranscript', { count: c.transcript.length })}
          </Button>
          <Collapse in={showTranscript}>
            <Box sx={{ display: 'grid', gap: 0.75, mt: 1, pl: 1.5, borderLeft: 2, borderColor: 'divider' }}>
              {c.transcript.map((m, i) => (
                <Typography key={i} variant="body2" sx={{ whiteSpace: 'pre-wrap' }} color={m.role === 'user' ? 'text.primary' : 'text.secondary'}>
                  <strong>{t(m.role === 'user' ? 'superAdmin.support.visitor' : 'superAdmin.support.chatbot')}:</strong> {m.content}
                </Typography>
              ))}
            </Box>
          </Collapse>
        </Box>
      )}

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        {c.messages.map((m) => (
          <Box key={m.id} sx={{ alignSelf: m.author === 'operator' ? 'flex-end' : 'flex-start', maxWidth: '85%' }}>
            <Box sx={{
              bgcolor: m.author === 'operator' ? 'primary.main' : 'action.hover',
              color: m.author === 'operator' ? 'primary.contrastText' : 'text.primary',
              px: 1.5, py: 1, borderRadius: 2, whiteSpace: 'pre-wrap',
            }}>
              <Typography variant="body2">{m.body}</Typography>
            </Box>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', textAlign: m.author === 'operator' ? 'right' : 'left' }}>
              {[m.author === 'operator' ? m.by : c.name, formatLocaleDateTime(m.at, locale)].filter(Boolean).join(' · ')}
            </Typography>
          </Box>
        ))}
      </Box>

      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      <Box component="form" sx={{ display: 'grid', gap: 1 }}
        onSubmit={async (e) => {
          e.preventDefault();
          if (reply.trim() && (await post('reply', { body: reply }))) setReply('');
        }}>
        <TextField multiline minRows={3} maxRows={12} fullWidth value={reply} onChange={(e) => setReply(e.target.value)}
          placeholder={t('superAdmin.support.replyPlaceholder')} inputProps={{ maxLength: 3000 }} disabled={busy} />
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography variant="caption" color="text.secondary" sx={{ flex: 1 }}>
            {t(c.channel === 'website' ? 'superAdmin.support.deliveryWebsite' : 'superAdmin.support.deliveryAssistant')}
          </Typography>
          <Button type="submit" variant="contained" disabled={busy || !reply.trim()}>{t('superAdmin.support.send')}</Button>
        </Box>
      </Box>
    </Paper>
  );
}
