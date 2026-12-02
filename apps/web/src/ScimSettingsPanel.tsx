import { useState } from 'react';
import {
  Alert, Box, Chip, IconButton, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import { Button } from './Button';
import { apiRequest } from './apiRequest';
import { TableEmptyRow } from './components';
import { ContentCopyIcon, DeleteIcon, KeyIcon } from './icons';
import { useI18n } from './i18n';
import { formatLocaleDateTime } from './localeFormat';
import { useApi } from './useApi';
import { ApiErrorAlert } from './ApiErrorAlert';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface ScimTokenRow {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

/**
 * Organization settings -> SCIM 2.0 provisioning: shows the SCIM endpoint URL for Microsoft Entra ID / Okta
 * and lets organization admins generate (shown once) and revoke organization-scoped SCIM bearer tokens.
 */
export function ScimSettingsPanel({ orgId, authHeaders }: { orgId: string; authHeaders: () => Promise<Record<string, string>> }) {
  const { t, locale } = useI18n();
  const { data, error: loadError, errorRef: loadErrorRef, reload } = useApi<{ baseUrl: string; editable: boolean; tokens: ScimTokenRow[] }>(
    `${API}/organizations/${orgId}/scim/tokens`, authHeaders,
  );
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [copied, setCopied] = useState<'url' | 'token' | null>(null);

  const copy = (text: string, which: 'url' | 'token') => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(which);
      setTimeout(() => setCopied(null), 2000);
    });
  };

  const create = async () => {
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    setCreatedToken(null);
    const r = await apiRequest<{ ok?: boolean; token?: string; error?: string }>(`${API}/organizations/${orgId}/scim/tokens`, {
      method: 'POST', headers: await authHeaders(), body: { name: name.trim() },
    });
    setBusy(false);
    if (!r.ok) { setError(t('common.cannotReachApi')); return; }
    if (!r.data.ok || !r.data.token) { setError(r.data.error ?? t('scim.error.failed')); return; }
    setCreatedToken(r.data.token);
    setName('');
    void reload();
  };

  const revoke = async (id: string) => {
    setBusy(true);
    setError(null);
    const r = await apiRequest<{ ok?: boolean; error?: string }>(`${API}/organizations/${orgId}/scim/tokens/${id}`, {
      method: 'DELETE', headers: await authHeaders(),
    });
    setBusy(false);
    if (!r.ok || r.data.ok === false) { setError(t('scim.error.failed')); return; }
    void reload();
  };

  const tokens = data?.tokens ?? [];
  const editable = !!data?.editable;
  const baseUrl = data?.baseUrl ?? `${API}/organizations/${orgId}/scim/v2`;

  return (
    <Stack spacing={2}>
      <ApiErrorAlert error={loadError} errorRef={loadErrorRef} message={t('scim.error.load')} onRetry={() => void reload()} />
      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}

      <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
        <TextField size="small" label={t('scim.baseUrl')} value={baseUrl} InputProps={{ readOnly: true }} sx={{ minWidth: 340, flex: 1 }} />
        <Button size="small" variant="outlined" startIcon={<ContentCopyIcon />} onClick={() => copy(baseUrl, 'url')}>
          {copied === 'url' ? t('common.copied') : t('common.copy')}
        </Button>
      </Box>

      {createdToken && (
        <Alert severity="success" onClose={() => setCreatedToken(null)}>
          <Typography variant="body2" sx={{ mb: 1 }}>{t('scim.tokenCreated')}</Typography>
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
            <Typography variant="body2" sx={{ fontFamily: 'monospace', wordBreak: 'break-all' }}>{createdToken}</Typography>
            <Button size="small" variant="outlined" startIcon={<ContentCopyIcon />} onClick={() => copy(createdToken, 'token')}>
              {copied === 'token' ? t('common.copied') : t('common.copy')}
            </Button>
          </Box>
        </Alert>
      )}

      {editable && (
        <Box component="form" onSubmit={(e) => { e.preventDefault(); void create(); }} sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
          <TextField size="small" label={t('scim.tokenName')} placeholder="Microsoft Entra ID" value={name} onChange={(e) => setName(e.target.value)} sx={{ minWidth: 240 }} />
          <Button type="submit" variant="contained" disabled={busy || !name.trim()}>{t('scim.createToken')}</Button>
        </Box>
      )}

      <TableContainer>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>{t('scim.col.name')}</TableCell>
              <TableCell>{t('scim.col.prefix')}</TableCell>
              <TableCell>{t('scim.col.created')}</TableCell>
              <TableCell>{t('scim.col.lastUsed')}</TableCell>
              <TableCell>{t('scim.col.status')}</TableCell>
              {editable && <TableCell align="right" />}
            </TableRow>
          </TableHead>
          <TableBody>
            {tokens.map((tok) => (
              <TableRow key={tok.id}>
                <TableCell>{tok.name}</TableCell>
                <TableCell sx={{ fontFamily: 'monospace' }}>{tok.prefix}…</TableCell>
                <TableCell>{formatLocaleDateTime(tok.createdAt, locale)}</TableCell>
                <TableCell>{tok.lastUsedAt ? formatLocaleDateTime(tok.lastUsedAt, locale) : '—'}</TableCell>
                <TableCell>
                  <Chip size="small" color={tok.revokedAt ? 'default' : 'success'} label={t(tok.revokedAt ? 'scim.status.revoked' : 'scim.status.active')} />
                </TableCell>
                {editable && (
                  <TableCell align="right">
                    {!tok.revokedAt && (
                      <Tooltip title={t('scim.revoke')}>
                        <IconButton size="small" disabled={busy} onClick={() => void revoke(tok.id)}><DeleteIcon fontSize="small" /></IconButton>
                      </Tooltip>
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
            {tokens.length === 0 && (
              <TableEmptyRow colSpan={editable ? 6 : 5} icon={<KeyIcon fontSize="inherit" />} title={t('scim.empty')} />
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </Stack>
  );
}
