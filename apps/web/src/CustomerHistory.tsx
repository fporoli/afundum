import { useState } from 'react';
import {
  Alert, Box, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, MenuItem, Stack, TextField, Tooltip, Typography,
} from '@mui/material';
import { CUSTOMER_NOTE_KINDS } from '@apensum/shared/customers';
import { ApiErrorAlert } from './ApiErrorAlert';
import { apiRequest } from './apiRequest';
import { Button } from './Button';
import { customerErrorText } from './CustomerDialog';
import { useTermT } from './customerTerm';
import { DateInput } from './ConfigField';
import { todayDate } from './aggregate';
import { ArticleIcon, DeleteIcon, EditIcon, EventIcon, ForumIcon, MailIcon, PhoneIcon } from './icons';
import { useI18n } from './i18n';
import { formatLocaleDate } from './localeFormat';
import { useApi } from './useApi';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface Note {
  id: string; projectId: string | null; projectName: string | null; kind: string; happenedOn: string; happenedTime: string | null; subject: string; body: string | null;
  authorName: string | null; mine: boolean;
}
interface Draft { id?: string; kind: string; happenedOn: string; happenedTime: string; subject: string; body: string; projectId: string }

const KIND_ICON: Record<string, typeof ArticleIcon> = { note: ArticleIcon, call: PhoneIcon, meeting: EventIcon, mail: MailIcon, chat: ForumIcon };

/**
 * A customer's history (its overview's tab, `customer_notes`, 143): notes, calls, meetings, mails and chats (188), newest first, each
 * on a day and optionally about one of its projects. Whoever sees customers reads and adds; one's own entries (all with
 * `nav.customers` edit) are changed and removed.
 */
export default function CustomerHistory({ orgId, authHeaders, customerId, projects }: {
  orgId: string; authHeaders: () => Promise<Record<string, string>>; customerId: string; projects: { id: string; name: string }[];
}) {
  const t = useTermT();
  const { locale } = useI18n();
  const url = `${API}/organizations/${orgId}/customers/${customerId}/notes`;
  const { data, error, errorRef, reload, clearError } = useApi<{ notes: Note[]; editsAll?: boolean }>(url, authHeaders);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');

  const today = todayDate();
  const startNew = () => setDraft({ kind: 'note', happenedOn: today, happenedTime: '', subject: '', body: '', projectId: '' });

  async function save() {
    if (!draft) return;
    setBusy(true);
    setSaveError(null);
    const r = await apiRequest(draft.id ? `${url}/${draft.id}` : url, {
      method: draft.id ? 'PUT' : 'POST', headers: await authHeaders(),
      body: { kind: draft.kind, happenedOn: draft.happenedOn, happenedTime: draft.happenedTime || null, subject: draft.subject, body: draft.body, projectId: draft.projectId || null },
    });
    setBusy(false);
    if (!r.ok) { setSaveError(customerErrorText(t, r.error)); return; }
    setDraft(null);
    await reload();
  }

  async function remove(n: Note) {
    if (!confirm(t('customers.history.deleteConfirm', { subject: n.subject }))) return;
    setSaveError(null);
    const r = await apiRequest(`${url}/${n.id}`, { method: 'DELETE', headers: await authHeaders() });
    if (!r.ok) { setSaveError(customerErrorText(t, r.error)); return; }
    await reload();
  }

  const notes = (data?.notes ?? []).filter((n) => !filter || n.kind === filter);

  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <ApiErrorAlert error={error} errorRef={errorRef} onRetry={() => void reload()} onClose={clearError} />
      {saveError && !draft && <Alert severity="error" onClose={() => setSaveError(null)}>{saveError}</Alert>}
      <Stack direction="row" spacing={1.5} useFlexGap flexWrap="wrap" sx={{ alignItems: 'center' }}>
        <Button variant="contained" onClick={startNew}>{t('customers.history.add')}</Button>
        <TextField select size="small" label={t('customers.history.kind')} value={filter} sx={{ minWidth: 160 }} onChange={(e) => setFilter(e.target.value)}>
          <MenuItem value="">{t('customers.history.kindAll')}</MenuItem>
          {CUSTOMER_NOTE_KINDS.map((k) => <MenuItem key={k} value={k}>{t(`customers.history.kind.${k}`)}</MenuItem>)}
        </TextField>
      </Stack>
      {data && notes.length === 0 && <Typography variant="body2" color="text.secondary">{t('customers.history.empty')}</Typography>}
      <Box component="ol" sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gap: 1.5 }}>
        {notes.map((n) => {
          const Icon = KIND_ICON[n.kind] ?? ArticleIcon;
          const mayEdit = n.mine || data?.editsAll === true;
          return (
            <Box component="li" key={n.id} sx={{ display: 'grid', gridTemplateColumns: 'auto 1fr auto', gap: 1.5, alignItems: 'start', p: 1.5, border: 1, borderColor: 'divider', borderRadius: 1 }}>
              <Tooltip title={t(`customers.history.kind.${n.kind}`)}><Icon fontSize="small" color="action" sx={{ mt: 0.25 }} /></Tooltip>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="subtitle2">{n.subject}</Typography>
                <Typography variant="caption" color="text.secondary">
                  {[[formatLocaleDate(n.happenedOn, locale), n.happenedTime].filter(Boolean).join(', '), n.authorName].filter(Boolean).join(' · ')}
                </Typography>
                {n.projectName && <Chip size="small" variant="outlined" label={n.projectName} sx={{ ml: 1 }} />}
                {n.body && <Typography variant="body2" sx={{ mt: 0.5, whiteSpace: 'pre-wrap' }}>{n.body}</Typography>}
              </Box>
              {mayEdit && (
                <Stack direction="row">
                  <Tooltip title={t('customers.history.edit')}>
                    <IconButton size="small" aria-label={t('customers.history.edit')}
                      onClick={() => setDraft({ id: n.id, kind: n.kind, happenedOn: n.happenedOn, happenedTime: n.happenedTime ?? '', subject: n.subject, body: n.body ?? '', projectId: n.projectId ?? '' })}>
                      <EditIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title={t('customers.history.delete')}>
                    <IconButton size="small" aria-label={t('customers.history.delete')} onClick={() => void remove(n)}><DeleteIcon fontSize="small" /></IconButton>
                  </Tooltip>
                </Stack>
              )}
            </Box>
          );
        })}
      </Box>

      {draft && (
        <Dialog open onClose={() => !busy && setDraft(null)} maxWidth="sm" fullWidth>
          <DialogTitle>{draft.id ? t('customers.history.edit') : t('customers.history.add')}</DialogTitle>
          <DialogContent sx={{ display: 'grid', gap: 2, pt: '8px !important' }}>
            {saveError && <Alert severity="error" onClose={() => setSaveError(null)}>{saveError}</Alert>}
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr 120px' } }}>
              <TextField select size="small" label={t('customers.history.kind')} value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })}>
                {CUSTOMER_NOTE_KINDS.map((k) => <MenuItem key={k} value={k}>{t(`customers.history.kind.${k}`)}</MenuItem>)}
              </TextField>
              <DateInput label={t('customers.history.day')} value={draft.happenedOn} clearable={false} onChange={(v) => setDraft({ ...draft, happenedOn: v })} />
              <TextField size="small" type="time" label={t('customers.history.time')} value={draft.happenedTime} InputLabelProps={{ shrink: true }}
                onChange={(e) => setDraft({ ...draft, happenedTime: e.target.value })} />
            </Box>
            <TextField size="small" required autoFocus label={t('customers.history.subject')} value={draft.subject} inputProps={{ maxLength: 200 }}
              onChange={(e) => setDraft({ ...draft, subject: e.target.value })} />
            <TextField size="small" multiline minRows={3} maxRows={14} label={t('customers.history.body')} value={draft.body} inputProps={{ maxLength: 5000 }}
              onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
            {projects.length > 0 && (
              <TextField select size="small" label={t('customers.history.project')} value={draft.projectId} onChange={(e) => setDraft({ ...draft, projectId: e.target.value })}>
                <MenuItem value="">{t('customers.history.projectNone')}</MenuItem>
                {projects.map((p) => <MenuItem key={p.id} value={p.id}>{p.name}</MenuItem>)}
              </TextField>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDraft(null)} disabled={busy}>{t('common.cancel')}</Button>
            <Button variant="contained" onClick={() => void save()} disabled={busy || !draft.subject.trim()}>{t('common.save')}</Button>
          </DialogActions>
        </Dialog>
      )}
    </Box>
  );
}
