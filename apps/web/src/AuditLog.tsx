import {
  Box,
  InputAdornment,
  LinearProgress,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
} from '@mui/material';
import { useApi } from './useApi';
import { Button } from './Button';
import { useI18n } from './i18n';
import { PageHeader, TableEmptyRow } from './components';
import { HistoryIcon, RefreshIcon, SearchIcon } from './icons';
import { SortHeader, TableExport, TableSearch, useTableView, type ExportColumn, type TableColumn } from './TableView';
import { regionalLocale } from './localeFormat';
import { ApiErrorAlert } from './ApiErrorAlert';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface AuditLogItem {
  id: string;
  action: string;
  target_type: string;
  target_id: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
  actor_display_name: string | null;
  actor_email: string | null;
}

interface AuditLogProps {
  orgId: string;
  authHeaders: () => Promise<Record<string, string>>;
}

function formatMetadata(metadata: Record<string, unknown> | null): string {
  if (!metadata || Object.keys(metadata).length === 0) return '—';
  return Object.entries(metadata)
    .map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
    .join(', ');
}

/** An action as people read it (`audit.action.<action>`, the core's and the modules' texts); else its code. */
export function actionLabel(t: (key: string) => string, action: string): string {
  const key = `audit.action.${action}`;
  const label = t(key);
  return label === key ? action : label;
}

export default function AuditLog({ orgId, authHeaders }: AuditLogProps) {
  const { t, locale } = useI18n();
  const audit = useApi<AuditLogItem[]>(`${API}/audit-logs?orgId=${orgId}`, authHeaders);
  const entries = Array.isArray(audit.data) ? audit.data : [];
  const loading = audit.loading;
  const error = audit.error ? t('audit.loadFailed') : null;

  const columns: TableColumn<AuditLogItem>[] = [
    { key: 'when', value: (e) => e.created_at, search: false },
    { key: 'actor', value: (e) => [e.actor_display_name, e.actor_email].filter(Boolean).join(' ') || null },
    // Sorted by its label, found by its label and by its code.
    { key: 'action', value: (e) => `${actionLabel(t, e.action)} ${e.action}` },
    { key: 'target', value: (e) => [e.target_type, e.target_id].filter(Boolean).join(' ') },
    { key: 'details', value: (e) => formatMetadata(e.metadata) },
  ];
  const view = useTableView('core.audit', entries, columns);
  const filtered = view.rows;
  const exportColumns: ExportColumn<AuditLogItem>[] = [
    { header: t('audit.col.when'), value: (e) => new Date(e.created_at).toLocaleString(regionalLocale(locale)) },
    { header: t('audit.col.actor'), value: (e) => e.actor_display_name ?? e.actor_email ?? t('common.unknown') },
    { header: t('audit.col.action'), value: (e) => actionLabel(t, e.action) },
    { header: t('audit.col.target'), value: (e) => (e.target_id ? `${e.target_type} (${e.target_id})` : e.target_type) },
    { header: t('audit.col.details'), value: (e) => formatMetadata(e.metadata) },
  ];

  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <PageHeader
        title={t('audit.title')}
        subtitle={t('audit.subtitle')}
        end={
          <Button size="small" variant="outlined" startIcon={<RefreshIcon fontSize="small" />} onClick={() => void audit.reload()}>
            {t('audit.refresh')}
          </Button>
        }
      />

      <ApiErrorAlert error={audit.error} errorRef={audit.errorRef} message={error ?? undefined} onRetry={() => void audit.reload()} onClose={audit.clearError} />

      <Paper sx={{ p: 2 }}>
        <Box sx={{ mb: 2, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <TableSearch view={view} placeholder={t('audit.searchPlaceholder')} sx={{ minWidth: { xs: '100%', sm: 320 } }} />
          <TableExport view={view} name={t('audit.title')} columns={exportColumns} />
        </Box>

        {loading && <LinearProgress sx={{ mb: 1.5 }} />}

        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <SortHeader view={view} column="when">{t('audit.col.when')}</SortHeader>
                <SortHeader view={view} column="actor">{t('audit.col.actor')}</SortHeader>
                <SortHeader view={view} column="action">{t('audit.col.action')}</SortHeader>
                <SortHeader view={view} column="target">{t('audit.col.target')}</SortHeader>
                <SortHeader view={view} column="details">{t('audit.col.details')}</SortHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {filtered.map((entry) => (
                <TableRow key={entry.id} hover>
                  <TableCell>{new Date(entry.created_at).toLocaleString(regionalLocale(locale))}</TableCell>
                  <TableCell>{entry.actor_display_name ?? entry.actor_email ?? t('common.unknown')}</TableCell>
                  <TableCell title={entry.action}>{actionLabel(t, entry.action)}</TableCell>
                  <TableCell>{entry.target_type}{entry.target_id ? ` (${entry.target_id.slice(0, 8)}…)` : ''}</TableCell>
                  <TableCell>{formatMetadata(entry.metadata)}</TableCell>
                </TableRow>
              ))}
              {filtered.length === 0 && !loading && (
                <TableEmptyRow colSpan={5} icon={<HistoryIcon fontSize="inherit" />} title={t(entries.length ? 'table.noMatch' : 'audit.empty')} />
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Paper>
    </Box>
  );
}
