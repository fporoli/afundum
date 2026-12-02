import { useState } from 'react';
import {
  Box, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, LinearProgress, Table, TableBody, TableCell, TableHead, TableRow,
  Tooltip, Typography,
} from '@mui/material';
import { ApiErrorAlert } from './ApiErrorAlert';
import { Button } from './Button';
import { HistoryIcon } from './icons';
import { useI18n } from './i18n';
import { formatLocaleDateTime } from './localeFormat';
import { historyValueText, type HistoryEntry } from './historyText';
import { useApi } from './useApi';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

export interface RecordHistoryProps {
  orgId: string;
  authHeaders: () => Promise<Record<string, string>>;
  /** The table as the API registered it (`customers`, a module's `notes.notes`) and the record's id. */
  table: string;
  id: string;
  /** What the record is called (shown under the title). */
  title?: string;
  /** The fields' labels, by recorded name (`owner_user_id`); a field without one shows its name. */
  labels: Record<string, string>;
  /** A field's own texts for its values (an enum's labels); undefined falls back to the usual formatting. */
  format?: Record<string, (value: string | number | boolean) => string | undefined>;
}

/**
 * A record's history (Verlauf, docs/dev/FEATURES.md "Record history"): who changed which field from what to what, newest
 * first. The API decides who sees it and which fields; values it does not show (an object, a sealed value) read "hidden".
 */
export function RecordHistoryDialog({ orgId, authHeaders, table, id, title, labels, format, onClose }: RecordHistoryProps & { onClose: () => void }) {
  const { t, locale } = useI18n();
  const url = `${API}/organizations/${orgId}/history/${encodeURIComponent(table)}/${encodeURIComponent(id)}`;
  const { data, error, errorRef, loading, reload, clearError } = useApi<{ entries: HistoryEntry[]; names: Record<string, string> }>(url, authHeaders);
  const texts = { none: '—', yes: t('common.yes'), no: t('common.no'), hidden: t('history.hidden') };
  const names = data?.names ?? {};
  const value = (field: string, v: HistoryEntry['changes'][number]['from']) => historyValueText(v, { names, locale, texts, own: format?.[field] });

  return (
    <Dialog open onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>
        {t('history.title')}
        {title && <Typography variant="body2" color="text.secondary">{title}</Typography>}
      </DialogTitle>
      <DialogContent sx={{ display: 'grid', gap: 2 }}>
        <ApiErrorAlert error={error} errorRef={errorRef} onRetry={() => void reload()} onClose={clearError} />
        {loading && !data && <LinearProgress />}
        {data && data.entries.length === 0 && <Typography variant="body2" color="text.secondary">{t('history.empty')}</Typography>}
        {data?.entries.map((e) => (
          <Box key={e.version} sx={{ display: 'grid', gap: 0.5 }}>
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
              <Chip size="small" variant="outlined" color={e.action === 'delete' ? 'error' : e.action === 'insert' ? 'success' : 'default'} label={t(`history.action.${e.action}`)} />
              <Typography variant="body2">{e.at ? formatLocaleDateTime(e.at, locale) : ''}</Typography>
              <Typography variant="body2" color="text.secondary">
                {e.by ? t('history.by', { name: names[e.by] ?? t('history.someone') }) : t('history.system')}
              </Typography>
            </Box>
            {e.changes.length > 0 && (
              <Table size="small">
                {e.action === 'update' && (
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ width: '30%' }}>{t('history.field')}</TableCell>
                      <TableCell>{t('history.before')}</TableCell>
                      <TableCell>{t('history.after')}</TableCell>
                    </TableRow>
                  </TableHead>
                )}
                <TableBody>
                  {e.changes.map((c) => (
                    <TableRow key={c.field}>
                      <TableCell sx={{ width: '30%', color: 'text.secondary' }}>{labels[c.field] ?? c.field}</TableCell>
                      {e.action === 'update' && <TableCell sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{value(c.field, c.from)}</TableCell>}
                      <TableCell sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{value(c.field, c.to)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Box>
        ))}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common.close')}</Button>
      </DialogActions>
    </Dialog>
  );
}

/** The history icon that opens a record's RecordHistoryDialog (e.g. in an edit dialog's title). */
export function RecordHistoryButton(props: RecordHistoryProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Tooltip title={t('history.open')}>
        <IconButton size="small" aria-label={t('history.open')} onClick={() => setOpen(true)}><HistoryIcon fontSize="small" /></IconButton>
      </Tooltip>
      {open && <RecordHistoryDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}
