import { Fragment, useMemo, useRef, useState } from 'react';
import { Alert, Box, CircularProgress, IconButton, Link, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Tooltip, Typography } from '@mui/material';
import { ApiErrorAlert } from './ApiErrorAlert';
import { apiRequest } from './apiRequest';
import { Button } from './Button';
import { getCustomerFiles } from './CustomerCards';
import { errorText } from './errorText';
import { useI18n } from './i18n';
import { ConfirmDialog } from './components';
import { DeleteIcon } from './icons';
import { formatFileSize, formatLocaleDateTime } from './localeFormat';
import { SectionPaper } from './SettingsSection';
import { SortHeader, TableExport, TableSearch, useTableView, type ExportColumn, type TableColumn } from './TableView';
import { useApi } from './useApi';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface CustomerFile {
  id: string; title: string | null; fileName: string; mimeType: string; sizeBytes: number; addedAt: string; uploadedBy: string | null; deletable: boolean;
}

/**
 * A customer's files on its overview's Files tab: its own (a contract, an offer, a letter; GET/POST/DELETE
 * customers/:id/documents), then the modules' sections (customerFiles, e.g. Billing's invoice PDFs) the person may see.
 */
export default function CustomerFiles({ orgId, authHeaders, customerId, permissions, sees }: {
  orgId: string; authHeaders: () => Promise<Record<string, string>>; customerId: string; permissions?: Set<string> | null; sees: (object: string) => boolean;
}) {
  const { t, locale } = useI18n();
  const base = `${API}/organizations/${orgId}/customers/${customerId}/documents`;
  const { data, error, errorRef, loading, reload, clearError } = useApi<{ documents: CustomerFile[] }>(base, authHeaders);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<CustomerFile | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const columns = useMemo<TableColumn<CustomerFile>[]>(() => [
    { key: 'name', value: (r) => r.title || r.fileName },
    { key: 'added', value: (r) => r.addedAt },
    { key: 'by', value: (r) => r.uploadedBy ?? '' },
    { key: 'size', value: (r) => r.sizeBytes, search: false },
  ], []);
  const view = useTableView('core.customer.files', data?.documents, columns);
  const exportColumns: ExportColumn<CustomerFile>[] = [
    { header: t('customers.files.name'), value: (r) => r.title || r.fileName },
    { header: t('customers.files.added'), value: (r) => formatLocaleDateTime(r.addedAt, locale) },
    { header: t('customers.files.by'), value: (r) => r.uploadedBy },
    { header: t('customers.files.size'), value: (r) => formatFileSize(r.sizeBytes, locale) },
  ];
  const sections = getCustomerFiles().filter((s) => sees(s.object));

  async function upload() {
    if (!file) return;
    setBusy(true);
    setActionError(null);
    const form = new FormData();
    form.append('file', file);
    if (title.trim()) form.append('title', title.trim());
    try {
      const res = await fetch(base, { method: 'POST', headers: await authHeaders(), body: form });
      const answer = await res.json().catch(() => ({ ok: false, error: res.status === 413 ? 'http-413' : 'bad-response' }));
      if (!answer.ok) setActionError(errorText(t, answer));
      else {
        setFile(null);
        setTitle('');
        if (input.current) input.current.value = '';
        await reload();
      }
    } catch {
      setActionError(errorText(t, 'cannot-reach-api'));
    }
    setBusy(false);
  }

  async function download(f: CustomerFile) {
    setActionError(null);
    try {
      const res = await fetch(`${base}/${f.id}/download`, { headers: await authHeaders() });
      if (!res.ok) {
        setActionError(errorText(t, 'not-found'));
        return;
      }
      const href = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = href;
      a.download = f.fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch {
      setActionError(errorText(t, 'cannot-reach-api'));
    }
  }

  async function remove(f: CustomerFile) {
    setActionError(null);
    const answer = await apiRequest(`${base}/${f.id}`, { method: 'DELETE', headers: await authHeaders() });
    if (!answer.ok) setActionError(errorText(t, answer));
    await reload();
  }

  return (
    <>
      <SectionPaper title={t('customers.files.title')} subtitle={t('customers.files.hint')}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'center' } }}>
          <Button variant="outlined" onClick={() => input.current?.click()}>{t('customers.files.choose')}</Button>
          <input ref={input} type="file" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          {file && <Typography variant="body2">{file.name} ({formatFileSize(file.size, locale)})</Typography>}
          <TextField size="small" label={t('customers.files.fileTitle')} value={title} onChange={(e) => setTitle(e.target.value)} slotProps={{ htmlInput: { maxLength: 200 } }} sx={{ minWidth: 240 }} />
          <Button variant="contained" disabled={!file || busy} onClick={() => void upload()}>{t('customers.files.upload')}</Button>
        </Stack>
        {actionError && <Alert severity="error" onClose={() => setActionError(null)}>{actionError}</Alert>}
        <ApiErrorAlert error={error} errorRef={errorRef} onRetry={() => void reload()} onClose={clearError} />
        {loading && !data && <CircularProgress size={24} />}
        {data && data.documents.length === 0 && <Typography variant="body2" color="text.secondary">{t('customers.files.none')}</Typography>}
        {data && data.documents.length > 0 && (
          <>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
              {data.documents.length > 8 && <TableSearch view={view} placeholder={t('customers.files.search')} sx={{ maxWidth: 320 }} />}
              <TableExport view={view} name={t('customers.files.title')} columns={exportColumns} />
            </Box>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <SortHeader view={view} column="name">{t('customers.files.name')}</SortHeader>
                    <SortHeader view={view} column="added">{t('customers.files.added')}</SortHeader>
                    <SortHeader view={view} column="by">{t('customers.files.by')}</SortHeader>
                    <SortHeader view={view} column="size" align="right">{t('customers.files.size')}</SortHeader>
                    <TableCell />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {view.rows.map((f) => (
                    <TableRow key={f.id}>
                      <TableCell>
                        <Link component="button" type="button" onClick={() => void download(f)} sx={{ textAlign: 'left' }}>{f.title || f.fileName}</Link>
                        {f.title && <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{f.fileName}</Typography>}
                      </TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatLocaleDateTime(f.addedAt, locale)}</TableCell>
                      <TableCell>{f.uploadedBy ?? ''}</TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{formatFileSize(f.sizeBytes, locale)}</TableCell>
                      <TableCell align="right">
                        {f.deletable && (
                          <Tooltip title={t('customers.files.delete')}>
                            <IconButton size="small" aria-label={t('customers.files.delete')} onClick={() => setDeleting(f)}><DeleteIcon fontSize="small" /></IconButton>
                          </Tooltip>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </>
        )}
      </SectionPaper>
      <ConfirmDialog open={!!deleting} title={t('customers.files.deleteTitle')}
        message={deleting ? t('customers.files.confirmDelete', { name: deleting.title || deleting.fileName }) : ''}
        confirmLabel={t('common.delete')} cancelLabel={t('common.cancel')} onClose={() => setDeleting(null)}
        onConfirm={() => (deleting ? remove(deleting) : undefined)} />
      {sections.map((s) => <Fragment key={s.id}>{s.render({ orgId, authHeaders, customerId, permissions })}</Fragment>)}
    </>
  );
}
