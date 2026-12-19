import { useState } from 'react';
import {
  Alert, Box, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, Paper, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, Typography,
} from '@mui/material';
import { ApiErrorAlert } from './ApiErrorAlert';
import { Button } from './Button';
import { PageHeader, TableEmptyRow } from './components';
import { useI18n } from './i18n';
import { RefreshIcon, SendIcon } from './icons';
import { formatFileSize, formatLocaleDateTime } from './localeFormat';
import { SortHeader, TableExport, TableSearch, useTableView, type ExportColumn, type TableColumn } from './TableView';
import { useApi } from './useApi';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface SentSummary {
  id: string; to: string[]; bulk: boolean; status: 'sent' | 'failed'; error: string | null; at: string;
  from: string; subject: string; snippet: string; attachments: number;
}
interface SentMail extends Omit<SentSummary, 'snippet' | 'attachments'> {
  text: string; cc: string[]; replyTo: string | null; attachments: { filename: string; bytes: number }[];
}

/**
 * The sent-mail record (docs/dev/FEATURES.md "Sent mail"): every mail the organization sent in the last 365 days, newest
 * first, searched and sorted; a click shows one as text, its links and codes removed when it was recorded.
 */
export default function SentMails({ orgId, authHeaders }: { orgId: string; authHeaders: () => Promise<Record<string, string>> }) {
  const { t, locale } = useI18n();
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useApi<{ mails?: SentSummary[]; more?: boolean }>(`${API}/organizations/${orgId}/sent-mails`, authHeaders);
  const one = useApi<{ mail?: SentMail }>(openId ? `${API}/organizations/${orgId}/sent-mails/${openId}` : null, authHeaders);
  const mails = list.data?.mails ?? [];
  const mail = openId ? one.data?.mail : null;
  const statusText = (m: Pick<SentSummary, 'status'>) => t(m.status === 'sent' ? 'sentMails.status.sent' : 'sentMails.status.failed');

  const columns: TableColumn<SentSummary>[] = [
    { key: 'when', value: (m) => m.at, search: false },
    { key: 'to', value: (m) => m.to.join(' ') },
    { key: 'subject', value: (m) => `${m.subject} ${m.snippet}` },
    { key: 'from', value: (m) => m.from || null },
    { key: 'status', value: (m) => statusText(m) },
  ];
  const view = useTableView('core.sentMails', mails, columns);
  const exportColumns: ExportColumn<SentSummary>[] = [
    { header: t('sentMails.col.when'), value: (m) => formatLocaleDateTime(m.at, locale) },
    { header: t('sentMails.col.to'), value: (m) => m.to.join(', ') },
    { header: t('sentMails.col.subject'), value: (m) => m.subject },
    { header: t('sentMails.col.from'), value: (m) => m.from },
    { header: t('sentMails.col.status'), value: (m) => statusText(m) },
  ];

  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <PageHeader
        title={t('sentMails.title')}
        subtitle={t('sentMails.subtitle')}
        end={
          <Button size="small" variant="outlined" startIcon={<RefreshIcon fontSize="small" />} onClick={() => void list.reload()}>
            {t('sentMails.refresh')}
          </Button>
        }
      />
      <ApiErrorAlert error={list.error} errorRef={list.errorRef} onRetry={() => void list.reload()} onClose={list.clearError} />
      <Paper sx={{ p: 2 }}>
        <Box sx={{ mb: 2, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <TableSearch view={view} placeholder={t('sentMails.search')} sx={{ minWidth: { xs: '100%', sm: 320 } }} />
          <TableExport view={view} name={t('sentMails.title')} columns={exportColumns} />
        </Box>
        {list.loading && <LinearProgress sx={{ mb: 1.5 }} />}
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <SortHeader view={view} column="when">{t('sentMails.col.when')}</SortHeader>
                <SortHeader view={view} column="to">{t('sentMails.col.to')}</SortHeader>
                <SortHeader view={view} column="subject">{t('sentMails.col.subject')}</SortHeader>
                <SortHeader view={view} column="from">{t('sentMails.col.from')}</SortHeader>
                <SortHeader view={view} column="status">{t('sentMails.col.status')}</SortHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {view.rows.map((m) => (
                <TableRow key={m.id} hover onClick={() => setOpenId(m.id)} sx={{ cursor: 'pointer' }}>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatLocaleDateTime(m.at, locale)}</TableCell>
                  <TableCell sx={{ maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={m.to.join(', ')}>
                    {m.to.join(', ')}
                  </TableCell>
                  <TableCell sx={{ maxWidth: 420 }}>
                    <Typography variant="body2" noWrap>{m.subject}</Typography>
                    <Typography variant="caption" color="text.secondary" noWrap component="div">{m.snippet}</Typography>
                  </TableCell>
                  <TableCell>{m.from || t('sentMails.fromApp')}</TableCell>
                  <TableCell>
                    <Chip size="small" variant="outlined" color={m.status === 'sent' ? 'success' : 'error'} label={statusText(m)} title={m.error ?? undefined} />
                  </TableCell>
                </TableRow>
              ))}
              {view.rows.length === 0 && !list.loading && (
                <TableEmptyRow colSpan={5} icon={<SendIcon fontSize="inherit" />} title={t(mails.length ? 'table.noMatch' : 'sentMails.empty')} />
              )}
            </TableBody>
          </Table>
        </TableContainer>
        {list.data?.more && <Typography variant="caption" color="text.secondary">{t('sentMails.more')}</Typography>}
      </Paper>

      {openId && (
        <Dialog open onClose={() => setOpenId(null)} fullWidth maxWidth="md">
          <DialogTitle>{mail?.subject ?? t('sentMails.title')}</DialogTitle>
          <DialogContent dividers sx={{ minHeight: 240 }}>
            <ApiErrorAlert error={one.error} errorRef={one.errorRef} onRetry={() => void one.reload()} />
            {one.loading && !mail && <CircularProgress size={24} />}
            {mail && (
              <Box>
                <Typography variant="body2" color="text.secondary">
                  {t('sentMails.from')} {mail.from || t('sentMails.fromApp')} · {t('sentMails.to')} {mail.to.join(', ')}
                  {mail.cc.length > 0 && <> · {t('sentMails.cc')} {mail.cc.join(', ')}</>}
                  {mail.replyTo && <> · {t('sentMails.replyTo')} {mail.replyTo}</>} · {formatLocaleDateTime(mail.at, locale)}
                </Typography>
                {mail.status === 'failed' && <Alert severity="error" sx={{ mt: 1 }}>{t('sentMails.failed', { code: mail.error ?? '' })}</Alert>}
                <Alert severity="info" sx={{ mt: 1 }}>{t('sentMails.linksRemoved')}</Alert>
                <Typography component="pre" variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: 'inherit', mt: 2 }}>{mail.text}</Typography>
                {mail.attachments.length > 0 && (
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
                    {t('sentMails.attachments')} {mail.attachments.map((a) => `${a.filename} (${formatFileSize(a.bytes, locale)})`).join(', ')}
                  </Typography>
                )}
              </Box>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setOpenId(null)}>{t('common.close')}</Button>
          </DialogActions>
        </Dialog>
      )}
    </Box>
  );
}
