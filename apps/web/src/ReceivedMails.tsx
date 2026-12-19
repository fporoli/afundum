import { useEffect, useState } from 'react';
import {
  Alert, Autocomplete, Box, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, LinearProgress, Paper,
  Switch, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import { ApiErrorAlert } from './ApiErrorAlert';
import { apiRequest } from './apiRequest';
import { Button } from './Button';
import { ConfirmDialog, TableEmptyRow } from './components';
import { errorText } from './errorText';
import { useI18n } from './i18n';
import { ContentCopyIcon, InboxIcon, RefreshIcon } from './icons';
import { formatFileSize, formatLocaleDateTime } from './localeFormat';
import { SortHeader, TableExport, TableSearch, useTableView, type ExportColumn, type TableColumn } from './TableView';
import { useApi } from './useApi';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface Member { id: string; name: string; email: string }
interface ReceivedSummary { id: string; from: string; fromName: string; subject: string; forwarded: number; forwardedTo?: string[] | null; repliedBy?: string | null; repliedAt?: string | null; at: string; snippet: string; attachments: number }
interface ReceivedList {
  address?: string | null; canEdit?: boolean; forwardTo?: string[] | null; readers?: string[]; members?: Member[]; forwardMax?: number;
  mails?: ReceivedSummary[]; more?: boolean;
}
interface ReceivedMail {
  id: string; from: string; fromName: string; subject: string; text: string; cc: string[]; forwarded: number; forwardedTo?: string[] | null; repliedBy?: string | null; repliedAt?: string | null; at: string;
  attachments: { filename: string; bytes: number }[];
}

/**
 * Incoming mail (docs/dev/FEATURES.md "Incoming mail"): the organization's address, whom what comes there is forwarded
 * to (chosen people, or everyone who reads it here), and the mails that came, newest first; a click shows one.
 */
export default function ReceivedMails({ orgId, authHeaders }: { orgId: string; authHeaders: () => Promise<Record<string, string>> }) {
  const { t, locale } = useI18n();
  /** Whom a mail went to: their names (older mails: how many), or that it went to nobody. */
  const forwardedLabel = (m: { forwarded: number; forwardedTo?: string[] | null }) =>
    m.forwarded <= 0 ? t('mails.inbox.notForwarded')
      : m.forwardedTo?.length ? t('mails.inbox.forwardedNames', { names: m.forwardedTo.join(', ') })
        : t('mails.inbox.forwardedCount', { count: String(m.forwarded) });
  const list = useApi<ReceivedList>(`${API}/organizations/${orgId}/received-mails`, authHeaders, { live: ['received_mails'] });
  const [openId, setOpenId] = useState<string | null>(null);
  const one = useApi<{ mail?: ReceivedMail }>(openId ? `${API}/organizations/${orgId}/received-mails/${openId}` : null, authHeaders);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** The answer being written (null: none open), and what went wrong sending it. */
  const [reply, setReply] = useState<string | null>(null);
  const [replyError, setReplyError] = useState<string | null>(null);
  useEffect(() => { setReply(null); setReplyError(null); }, [openId]);
  const [copied, setCopied] = useState(false);
  // The choice being edited: null = everyone who reads the mail here.
  const [chosen, setChosen] = useState<string[] | null>(null);
  const saved = list.data?.forwardTo ?? null;
  useEffect(() => { setChosen(saved); }, [saved?.join(',') ?? 'all']); // eslint-disable-line react-hooks/exhaustive-deps
  const mails = list.data?.mails ?? [];
  const members = list.data?.members ?? [];
  const mail = openId ? one.data?.mail : null;
  const changed = (chosen === null) !== (saved === null) || (chosen ?? []).join(',') !== (saved ?? []).join(',');
  const byId = new Map(members.map((m) => [m.id, m]));
  const max = list.data?.forwardMax ?? 10;

  const columns: TableColumn<ReceivedSummary>[] = [
    { key: 'when', value: (m) => m.at, search: false },
    { key: 'from', value: (m) => `${m.fromName} ${m.from}` },
    { key: 'subject', value: (m) => `${m.subject} ${m.snippet}` },
    { key: 'forwarded', value: (m) => m.forwarded, search: false },
  ];
  const view = useTableView('core.receivedMails', mails, columns);
  const exportColumns: ExportColumn<ReceivedSummary>[] = [
    { header: t('mails.inbox.col.when'), value: (m) => formatLocaleDateTime(m.at, locale) },
    { header: t('mails.inbox.col.from'), value: (m) => (m.fromName ? `${m.fromName} <${m.from}>` : m.from) },
    { header: t('mails.inbox.col.subject'), value: (m) => m.subject },
    { header: t('mails.inbox.col.forwarded'), value: (m) => m.forwardedTo?.length ? m.forwardedTo.join(', ') : String(m.forwarded) },
  ];

  async function saveForward() {
    setBusy(true);
    setMessage(null);
    const r = await apiRequest(`${API}/organizations/${orgId}/received-mails/forward`, { method: 'PUT', headers: await authHeaders(), body: { forwardTo: chosen } });
    setBusy(false);
    if (!r.ok) { setMessage(errorText(t, r)); return; }
    await list.reload();
  }

  /** Answers the open mail from the app (in the organization's name; answers come back here). */
  async function sendReply() {
    if (!openId || !reply?.trim()) return;
    setBusy(true);
    setReplyError(null);
    const r = await apiRequest(`${API}/organizations/${orgId}/received-mails/${openId}/reply`, { method: 'POST', headers: await authHeaders(), body: { text: reply } });
    setBusy(false);
    if (!r.ok) { setReplyError(errorText(t, r)); return; }
    setReply(null);
    setMessage(null);
    await Promise.all([one.reload(), list.reload()]);
  }

  async function remove() {
    if (!openId) return;
    setBusy(true);
    const r = await apiRequest(`${API}/organizations/${orgId}/received-mails/${openId}`, { method: 'DELETE', headers: await authHeaders() });
    setBusy(false);
    setConfirmDelete(false);
    if (!r.ok) { setMessage(errorText(t, r)); return; }
    setOpenId(null);
    await list.reload();
  }

  const address = list.data?.address;
  const whoGets = saved === null
    ? t('mails.inbox.toReaders')
    : saved.length === 0 ? t('mails.inbox.toNobody') : saved.map((id) => byId.get(id)?.name ?? '?').join(', ');

  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <ApiErrorAlert error={list.error} errorRef={list.errorRef} onRetry={() => void list.reload()} onClose={list.clearError} />
      {message && <Alert severity="error" onClose={() => setMessage(null)}>{message}</Alert>}
      <Paper sx={{ p: 2, display: 'grid', gap: 1.5 }}>
        {address ? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Typography variant="body2" color="text.secondary">{t('mails.inbox.address')}</Typography>
            <Typography variant="body1" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{address}</Typography>
            <Button size="small" startIcon={<ContentCopyIcon fontSize="small" />} onClick={() => { void navigator.clipboard?.writeText(address); setCopied(true); }}>
              {t(copied ? 'mails.inbox.copyDone' : 'mails.inbox.copy')}
            </Button>
          </Box>
        ) : list.data && <Alert severity="info">{t('mails.inbox.noAddress')}</Alert>}
        {!list.data?.canEdit && list.data && <Typography variant="body2">{t('mails.inbox.forwardedTo', { who: whoGets })}</Typography>}
        {list.data?.canEdit && (
          <Box sx={{ display: 'grid', gap: 1 }}>
            <FormControlLabel
              control={<Switch checked={chosen === null} onChange={(e) => setChosen(e.target.checked ? null : (saved ?? []))} />}
              label={t('mails.inbox.forwardReaders')}
            />
            {chosen !== null && (
              <Autocomplete
                multiple
                options={members}
                value={chosen.map((id) => byId.get(id)).filter((m): m is Member => !!m)}
                onChange={(_, v) => setChosen(v.slice(0, max).map((m) => m.id))}
                getOptionLabel={(m) => `${m.name} (${m.email})`}
                isOptionEqualToValue={(a, b) => a.id === b.id}
                renderInput={(params) => <TextField {...params} size="small" label={t('mails.inbox.forwardPeople')} helperText={chosen.length === 0 ? t('mails.inbox.toNobody') : t('mails.inbox.forwardMax', { max: String(max) })} />}
                sx={{ maxWidth: 640 }}
              />
            )}
            <Box><Button variant="contained" size="small" disabled={!changed || busy} onClick={() => void saveForward()}>{t('mails.inbox.save')}</Button></Box>
          </Box>
        )}
        <Typography variant="caption" color="text.secondary">{t('mails.inbox.hint')}</Typography>
      </Paper>

      <Paper sx={{ p: 2 }}>
        <Box sx={{ mb: 2, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <TableSearch view={view} placeholder={t('mails.inbox.search')} sx={{ minWidth: { xs: '100%', sm: 320 } }} />
          <TableExport view={view} name={t('mails.tab.inbox')} columns={exportColumns} />
          <Box sx={{ flex: 1 }} />
          <Button size="small" variant="outlined" startIcon={<RefreshIcon fontSize="small" />} onClick={() => void list.reload()}>{t('sentMails.refresh')}</Button>
        </Box>
        {list.loading && <LinearProgress sx={{ mb: 1.5 }} />}
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <SortHeader view={view} column="when">{t('mails.inbox.col.when')}</SortHeader>
                <SortHeader view={view} column="from">{t('mails.inbox.col.from')}</SortHeader>
                <SortHeader view={view} column="subject">{t('mails.inbox.col.subject')}</SortHeader>
                <SortHeader view={view} column="forwarded">{t('mails.inbox.col.forwarded')}</SortHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {view.rows.map((m) => (
                <TableRow key={m.id} hover onClick={() => setOpenId(m.id)} sx={{ cursor: 'pointer' }}>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatLocaleDateTime(m.at, locale)}</TableCell>
                  <TableCell sx={{ maxWidth: 260 }}>
                    <Typography variant="body2" noWrap>{m.fromName || m.from}</Typography>
                    {m.fromName && <Typography variant="caption" color="text.secondary" noWrap component="div">{m.from}</Typography>}
                  </TableCell>
                  <TableCell sx={{ maxWidth: 420 }}>
                    <Typography variant="body2" noWrap>
                      {m.subject}
                      {m.repliedAt && <Chip size="small" color="info" variant="outlined" label={t('mails.inbox.repliedChip')} sx={{ ml: 1, height: 20 }} />}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" noWrap component="div">{m.snippet}</Typography>
                  </TableCell>
                  <TableCell>
                    <Chip size="small" variant="outlined" color={m.forwarded > 0 ? 'success' : 'default'} label={forwardedLabel(m)} sx={{ maxWidth: 260 }} />
                  </TableCell>
                </TableRow>
              ))}
              {view.rows.length === 0 && !list.loading && (
                <TableEmptyRow colSpan={4} icon={<InboxIcon fontSize="inherit" />} title={t(mails.length ? 'table.noMatch' : 'mails.inbox.empty')} />
              )}
            </TableBody>
          </Table>
        </TableContainer>
        {list.data?.more && <Typography variant="caption" color="text.secondary">{t('sentMails.more')}</Typography>}
      </Paper>

      {openId && (
        <Dialog open onClose={() => setOpenId(null)} fullWidth maxWidth="md">
          <DialogTitle>{mail?.subject || t('mails.tab.inbox')}</DialogTitle>
          <DialogContent dividers sx={{ minHeight: 240 }}>
            <ApiErrorAlert error={one.error} errorRef={one.errorRef} onRetry={() => void one.reload()} />
            {one.loading && !mail && <CircularProgress size={24} />}
            {mail && (
              <Box>
                <Typography variant="body2" color="text.secondary">
                  {t('sentMails.from')} {mail.fromName ? `${mail.fromName} <${mail.from}>` : mail.from}
                  {mail.cc.length > 0 && <> · {t('sentMails.cc')} {mail.cc.join(', ')}</>} · {formatLocaleDateTime(mail.at, locale)}
                  {' · '}{forwardedLabel(mail)}
                </Typography>
                <Typography component="pre" variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: 'inherit', mt: 2 }}>{mail.text}</Typography>
                {mail.attachments.length > 0 && (
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
                    {t('sentMails.attachments')} {mail.attachments.map((a) => `${a.filename} (${formatFileSize(a.bytes, locale)})`).join(', ')}
                  </Typography>
                )}
                {mail.repliedAt && (
                  <Alert severity="info" sx={{ mt: 2 }}>{t('mails.inbox.replied', { name: mail.repliedBy || '?', date: formatLocaleDateTime(mail.repliedAt, locale) })}</Alert>
                )}
                {reply !== null && (
                  <Box sx={{ mt: 2, display: 'grid', gap: 1 }}>
                    {replyError && <Alert severity="error" onClose={() => setReplyError(null)}>{replyError}</Alert>}
                    <TextField multiline minRows={5} maxRows={16} fullWidth autoFocus label={t('mails.inbox.replyText')} value={reply}
                      onChange={(e) => setReply(e.target.value)} disabled={busy} slotProps={{ htmlInput: { maxLength: 20000 } }}
                      helperText={t('mails.inbox.replyHint', { to: mail.fromName ? `${mail.fromName} <${mail.from}>` : mail.from })} />
                  </Box>
                )}
              </Box>
            )}
          </DialogContent>
          <DialogActions>
            {mail && list.data?.canEdit && <Button onClick={() => setConfirmDelete(true)} disabled={busy}>{t('mails.inbox.delete')}</Button>}
            {/* An answer from the app, in the organization's name, for who may edit (the API checks it too). */}
            {mail && list.data?.canEdit && reply === null && <Button variant="contained" onClick={() => setReply('')} disabled={busy}>{t('mails.inbox.mailReply')}</Button>}
            {mail && reply !== null && <Button onClick={() => setReply(null)} disabled={busy}>{t('common.cancel')}</Button>}
            {mail && reply !== null && <Button variant="contained" onClick={() => void sendReply()} disabled={busy || !reply.trim()}>{t('mails.inbox.sendReply')}</Button>}
            <Button onClick={() => setOpenId(null)}>{t('common.close')}</Button>
          </DialogActions>
          <ConfirmDialog
            open={confirmDelete}
            title={t('mails.inbox.deleteTitle')}
            message={t('mails.inbox.deleteConfirm')}
            confirmLabel={t('mails.inbox.delete')}
            cancelLabel={t('common.cancel')}
            confirmColor="error"
            onConfirm={() => remove()}
            onClose={() => setConfirmDelete(false)}
          />
        </Dialog>
      )}
    </Box>
  );
}
