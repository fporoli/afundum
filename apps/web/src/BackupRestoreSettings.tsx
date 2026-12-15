import { useState } from 'react';
import {
  Alert, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, MenuItem, Stack, Table, TableBody,
  TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import { Button } from './Button';
import { useI18n } from './i18n';
import { useApi } from './useApi';
import { apiRequest } from './apiRequest';
import { ApiErrorAlert } from './ApiErrorAlert';
import { formatLocaleDateTime } from './localeFormat';
import { stampToIso } from './backupCopy';
import { SortHeader, TableSearch, useTableView, type TableColumn } from './TableView';
import { RESTORE_MAX, restoreTotals, type RestoreCounts, type RestoreItem } from './backupRestore';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

const STATUS_COLOR = { missing: 'warning', changed: 'info', same: 'default' } as const;

/**
 * Organization settings -> Take back from a backup (docs/dev/BACKUP.md "Taking things back"): when the operator has
 * loaded one of this organization's backups, who may edit a kind for everyone picks things of it (the core's, the
 * modules') and takes back what is missing today; what is there today stays as it is.
 */
export function BackupRestoreSettings({ orgId, authHeaders }: { orgId: string; authHeaders: () => Promise<Record<string, string>> }) {
  const { t, locale } = useI18n();
  const base = `${API}/organizations/${orgId}/backup-restore`;
  const status = useApi<{ allowed: boolean; loaded: { stamp: string; until: string } | null; kinds: { id: string; caption: string }[] }>(base, authHeaders);
  const [picked, setPicked] = useState<string | null>(null);
  const kind = picked ?? status.data?.kinds[0]?.id ?? 'project';
  const loaded = !!status.data?.loaded;
  const items = useApi<{ items: RestoreItem[] }>(loaded ? `${base}/${kind}` : null, authHeaders);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<RestoreCounts | null>(null);
  const [done, setDone] = useState<RestoreCounts | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ error: string; ref?: string } | null>(null);

  const columns: TableColumn<RestoreItem>[] = [
    { key: 'label', value: (r) => r.label },
    { key: 'status', value: (r) => t(`backupRestore.status.${r.status}`) },
  ];
  const view = useTableView(`core.backupRestore.${kind}`, items.data?.items, columns);

  if (status.error) return <ApiErrorAlert error={status.error} errorRef={status.errorRef} onRetry={() => void status.reload()} />;
  if (!status.data) return <LinearProgress />;
  if (!status.data.allowed) return <Alert severity="info">{t('backupRestore.notAllowed')}</Alert>;
  const backup = status.data.loaded;

  function toggle(id: string) {
    setChosen((was) => {
      const next = new Set(was);
      if (next.has(id)) next.delete(id);
      else if (next.size < RESTORE_MAX) next.add(id);
      return next;
    });
  }

  async function send(dryRun: boolean) {
    setBusy(true);
    setError(null);
    const answer = await apiRequest<RestoreCounts>(dryRun ? `${base}/${kind}/preview` : `${base}/${kind}`, {
      method: 'POST', headers: await authHeaders(), body: { ids: [...chosen] },
    });
    setBusy(false);
    if (!answer.ok) {
      setError(answer);
      return;
    }
    if (dryRun) {
      setPreview(answer.data);
    } else {
      setPreview(null);
      setDone(answer.data);
      setChosen(new Set());
      void items.reload();
    }
  }

  const totals = preview ? restoreTotals(preview) : null;
  const doneTotals = done ? restoreTotals(done) : null;
  const stamp = stampToIso(backup?.stamp);

  return (
    <Stack spacing={1.5}>
      <Typography variant="body2">{t('backupRestore.intro')}</Typography>
      {!backup || !stamp ? (
        <Alert severity="info">{t('backupRestore.none')}</Alert>
      ) : (
        <>
          <Alert severity="success">{t('backupRestore.isLoaded', { stamp: formatLocaleDateTime(stamp, locale), until: formatLocaleDateTime(backup.until, locale) })}</Alert>
          <Alert severity="warning">{t('backupRestore.rules')}</Alert>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }}>
            <TextField
              select size="small" label={t('backupRestore.kind')} value={kind} sx={{ minWidth: 200 }}
              onChange={(e) => { setPicked(e.target.value); setChosen(new Set()); setDone(null); }}
            >
              {status.data.kinds.map((k) => <MenuItem key={k.id} value={k.id}>{t(k.caption)}</MenuItem>)}
            </TextField>
            <TableSearch view={view} placeholder={t('backupRestore.search')} sx={{ minWidth: { xs: '100%', sm: 280 } }} />
          </Stack>
          <ApiErrorAlert error={items.error} errorRef={items.errorRef} onRetry={() => void items.reload()} />
          {items.loading && <LinearProgress />}
          {items.data && (items.data.items.length === 0 ? (
            <Alert severity="info">{t('backupRestore.empty')}</Alert>
          ) : (
            <TableContainer sx={{ maxHeight: 420 }}>
              <Table size="small" stickyHeader>
                <TableHead>
                  <TableRow>
                    <TableCell padding="checkbox" />
                    <SortHeader view={view} column="label">{t('backupRestore.col.name')}</SortHeader>
                    <SortHeader view={view} column="status">{t('backupRestore.col.status')}</SortHeader>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {view.rows.map((r) => (
                    <TableRow key={r.id} hover onClick={() => toggle(r.id)} sx={{ cursor: 'pointer' }}>
                      <TableCell padding="checkbox"><Checkbox size="small" checked={chosen.has(r.id)} /></TableCell>
                      <TableCell>{r.label || '—'}</TableCell>
                      <TableCell><Chip size="small" color={STATUS_COLOR[r.status]} label={t(`backupRestore.status.${r.status}`)} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          ))}
          <Stack direction="row" spacing={1.5} alignItems="center">
            <Button onClick={() => void send(true)} disabled={busy || chosen.size === 0}>{t('backupRestore.preview')}</Button>
            <Typography variant="body2" color="text.secondary">{t('backupRestore.chosen', { n: chosen.size, max: RESTORE_MAX })}</Typography>
          </Stack>
          {doneTotals && (
            <Alert severity={doneTotals.skipped ? 'warning' : 'success'} onClose={() => setDone(null)}>
              {t('backupRestore.done', { inserted: doneTotals.inserted, links: doneTotals.links })}
              {doneTotals.skipped > 0 && ` ${t('backupRestore.doneSkipped', { skipped: doneTotals.skipped })}`}
            </Alert>
          )}
          {!preview && <ApiErrorAlert error={error?.error} errorRef={error?.ref} onClose={() => setError(null)} />}
        </>
      )}
      <Dialog open={!!preview} onClose={() => !busy && setPreview(null)} maxWidth="sm" fullWidth>
        <DialogTitle>{t('backupRestore.previewTitle')}</DialogTitle>
        <DialogContent>
          {preview && totals && (
            <Stack spacing={1.5}>
              <Typography variant="body2">
                {totals.missing + totals.links === 0 ? t('backupRestore.nothing') : t('backupRestore.previewSummary', { rows: totals.missing, links: totals.links })}
              </Typography>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>{t('backupRestore.col.table')}</TableCell>
                    <TableCell align="right">{t('backupRestore.col.missing')}</TableCell>
                    <TableCell align="right">{t('backupRestore.col.already')}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {preview.tables.filter((x) => x.rows > 0).map((x) => (
                    <TableRow key={x.table}>
                      <TableCell sx={{ fontFamily: 'monospace' }}>{x.table}</TableCell>
                      <TableCell align="right">{x.rows - x.already}</TableCell>
                      <TableCell align="right">{x.already}</TableCell>
                    </TableRow>
                  ))}
                  {preview.links.map((l) => (
                    <TableRow key={`${l.table}.${l.column}`}>
                      <TableCell sx={{ fontFamily: 'monospace' }}>{l.table}.{l.column}</TableCell>
                      <TableCell align="right" colSpan={2}>{t('backupRestore.linksAgain', { n: l.rows })}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Alert severity="info">{t('backupRestore.limits')}</Alert>
              <ApiErrorAlert error={error?.error} errorRef={error?.ref} onClose={() => setError(null)} />
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPreview(null)} disabled={busy}>{t('common.cancel')}</Button>
          <Button variant="contained" onClick={() => void send(false)} disabled={busy || !totals || totals.missing + totals.links === 0}>
            {t('backupRestore.restore')}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
