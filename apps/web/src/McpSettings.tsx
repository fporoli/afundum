import { useState } from 'react';
import { Alert, Box, Chip, IconButton, MenuItem, Stack, TextField, Tooltip, Typography } from '@mui/material';
import { ApiErrorAlert } from './ApiErrorAlert';
import { apiRequest } from './apiRequest';
import { useApi } from './useApi';
import { useI18n } from './i18n';
import { formatLocaleDateTime } from './localeFormat';
import { ContentCopyIcon, DeleteIcon } from './icons';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';
type Headers = () => Promise<Record<string, string>>;

type Level = 'read' | 'write';

interface Connection {
  id: string;
  client: string;
  organization: string;
  write: boolean;
  lastUsedAt: string | null;
  person?: string;
}

interface OrgMcp {
  level: Level | null;
  max: Level | null;
  owner: boolean;
  server?: string;
  connections: Connection[];
}

/** One connection: the client, whose it is (an owner's list), what it may do, when it was last used, and ending it. */
function ConnectionRow({ c, showOrg, onRemove }: { c: Connection; showOrg: boolean; onRemove: () => void }) {
  const { t, locale } = useI18n();
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.5, borderBottom: 1, borderColor: 'divider' }}>
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>{c.client}</Typography>
        <Typography variant="caption" color="text.secondary">
          {[c.person, showOrg ? c.organization : null, c.lastUsedAt ? t('mcp.lastUsed', { when: formatLocaleDateTime(c.lastUsedAt, locale) }) : t('mcp.neverUsed')].filter(Boolean).join(' · ')}
        </Typography>
      </Box>
      <Chip size="small" variant="outlined" label={t(c.write ? 'mcp.canWrite' : 'mcp.readOnly')} />
      <Tooltip title={t('mcp.connection.remove')}>
        <IconButton size="small" aria-label={t('mcp.connection.remove')} onClick={onRemove}><DeleteIcon fontSize="small" /></IconButton>
      </Tooltip>
    </Box>
  );
}

/**
 * Organization settings -> AI -> AI clients (MCP), docs/dev/AI.md "MCP": the switch (off, read, read and write; only an
 * owner changes it, being told the data then go to the AI services the people choose), the address a client is given,
 * and the connections: an owner's list has everyone's, a member's their own.
 */
export function McpSettingsPanel({ orgId, authHeaders }: { orgId: string; authHeaders: Headers }) {
  const { t } = useI18n();
  const { data, reload } = useApi<OrgMcp>(`${API}/organizations/${orgId}/mcp`, authHeaders);
  const [error, setError] = useState<{ error: string; ref?: string } | null>(null);
  const [copied, setCopied] = useState(false);
  if (!data) return null;

  const setLevel = async (level: string) => {
    setError(null);
    const r = await apiRequest(`${API}/organizations/${orgId}/mcp`, { method: 'PUT', headers: await authHeaders(), body: { level } });
    if (!r.ok) return setError({ error: r.error, ref: r.ref });
    reload();
  };
  const remove = async (id: string) => {
    setError(null);
    const r = await apiRequest(`${API}/organizations/${orgId}/mcp/connections/${id}`, { method: 'DELETE', headers: await authHeaders() });
    if (!r.ok) return setError({ error: r.error, ref: r.ref });
    reload();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(data.server ?? '');
      setCopied(true);
    } catch { /* not allowed: the address stays to be selected */ }
  };

  return (
    <Box sx={{ display: 'grid', gap: 1.5, mt: 2 }}>
      <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>{t('mcp.title')}</Typography>
      <Typography variant="body2" color="text.secondary">{t('mcp.intro')}</Typography>
      <TextField select size="small" label={t('mcp.level')} value={data.level ?? 'off'} disabled={!data.owner || !data.max}
        onChange={(e) => void setLevel(e.target.value)} sx={{ maxWidth: 320 }}
        helperText={!data.owner ? t('mcp.ownerOnly') : data.max === 'read' ? t('mcp.readOffered') : !data.max ? t('mcp.notOffered') : undefined}>
        <MenuItem value="off">{t('mcp.level.off')}</MenuItem>
        <MenuItem value="read">{t('mcp.level.read')}</MenuItem>
        <MenuItem value="write" disabled={data.max !== 'write'}>{t('mcp.level.write')}</MenuItem>
      </TextField>
      {data.owner && <Alert severity="warning">{t('mcp.dataLeaves')}</Alert>}
      {data.level && data.server && (
        <Stack direction="row" spacing={1} alignItems="center">
          <TextField size="small" label={t('mcp.server')} value={data.server} slotProps={{ htmlInput: { readOnly: true } }} sx={{ flexGrow: 1, maxWidth: 520 }}
            helperText={copied ? t('mcp.copied') : t('mcp.serverHint')} />
          <Tooltip title={t('mcp.copy')}>
            <IconButton aria-label={t('mcp.copy')} onClick={() => void copy()}><ContentCopyIcon fontSize="small" /></IconButton>
          </Tooltip>
        </Stack>
      )}
      <ApiErrorAlert error={error?.error} errorRef={error?.ref} onClose={() => setError(null)} />
      {data.connections.length > 0 && (
        <Box>
          <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>{t(data.owner ? 'mcp.connections.all' : 'mcp.connections.mine')}</Typography>
          {data.connections.map((c) => <ConnectionRow key={c.id} c={c} showOrg={false} onRemove={() => void remove(c.id)} />)}
        </Box>
      )}
    </Box>
  );
}

/** Security: the caller's own connected AI clients, in every organization, each to be ended. */
export function McpConnectionsPanel({ authHeaders }: { authHeaders: Headers }) {
  const { t } = useI18n();
  const { data, reload } = useApi<{ connections: Connection[] }>(`${API}/me/mcp-connections`, authHeaders);
  const [error, setError] = useState<{ error: string; ref?: string } | null>(null);
  if (!data || data.connections.length === 0) return null;
  const remove = async (id: string) => {
    setError(null);
    const r = await apiRequest(`${API}/me/mcp-connections/${id}`, { method: 'DELETE', headers: await authHeaders() });
    if (!r.ok) return setError({ error: r.error, ref: r.ref });
    reload();
  };
  return (
    <Box>
      <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>{t('security.mcp.title')}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{t('security.mcp.what')}</Typography>
      <ApiErrorAlert error={error?.error} errorRef={error?.ref} onClose={() => setError(null)} />
      {data.connections.map((c) => <ConnectionRow key={c.id} c={c} showOrg onRemove={() => void remove(c.id)} />)}
    </Box>
  );
}
