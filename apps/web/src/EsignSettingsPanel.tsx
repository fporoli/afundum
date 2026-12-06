import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Chip,
  IconButton,
  MenuItem,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { Button } from './Button';
import { ContentCopyIcon, VerifiedUserIcon } from './icons';
import { useI18n } from './i18n';
import { EncryptedFieldMark } from './ConfidentialMarks';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

type Provider = 'skribble' | 'deepsign';
type Quality = 'FES' | 'QES';

interface ConfigResponse {
  ok: boolean;
  configured: boolean;
  possible: boolean;
  canEdit?: boolean;
  provider: Provider | null;
  apiUser: string | null;
  baseUrl: string | null;
  defaultUrl: string | null;
  signatureQuality: Quality;
  keyHint: string | null;
  webhookUrl: string | null;
}

/**
 * BYOK Swiss E-Signature settings panel in Organization Settings (Skribble / DeepSign).
 * API secrets are encrypted at rest with DOCUMENTS_KEY and never sent back to the browser.
 */
export function EsignSettingsPanel({
  orgId,
  authHeaders,
}: {
  orgId: string;
  authHeaders: () => Promise<Record<string, string>>;
}) {
  const { t } = useI18n();
  const [cfg, setCfg] = useState<ConfigResponse | null>(null);
  const [provider, setProvider] = useState<Provider>('skribble');
  const [quality, setQuality] = useState<Quality>('FES');
  const [apiUser, setApiUser] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${API}/organizations/${orgId}/esign/config`, { headers: await authHeaders() });
      const data: ConfigResponse = await res.json();
      if (data?.ok) {
        setCfg(data);
        if (data.provider) setProvider(data.provider);
        if (data.signatureQuality) setQuality(data.signatureQuality);
        setApiUser(data.apiUser ?? '');
        setBaseUrl(data.baseUrl ?? '');
      }
    } catch {
      /* offline */
    }
  }, [orgId, authHeaders]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${API}/organizations/${orgId}/esign/config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({
          provider,
          signatureQuality: quality,
          apiUser: apiUser.trim() || null,
          apiKey: apiKey.trim() || undefined,
          baseUrl: baseUrl.trim() || null,
        }),
      });
      const data = await res.json();
      if (!data?.ok) {
        const key = `esign.error.${data?.error ?? 'unknown'}`;
        setError(t(key) !== key ? t(key) : t('esign.saveFailed'));
        return;
      }
      setApiKey('');
      setNotice(t('esign.saved'));
      await load();
    } catch {
      setError(t('common.cannotReachApi'));
    } finally {
      setSaving(false);
    }
  }

  async function clear() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${API}/organizations/${orgId}/esign/config`, {
        method: 'DELETE',
        headers: await authHeaders(),
      });
      const data = await res.json();
      if (data?.ok) {
        setApiKey('');
        setApiUser('');
        setBaseUrl('');
        setNotice(t('esign.cleared'));
        await load();
      }
    } catch {
      setError(t('common.cannotReachApi'));
    } finally {
      setSaving(false);
    }
  }

  async function copyWebhook() {
    if (!cfg?.webhookUrl || typeof navigator === 'undefined' || !navigator.clipboard) return;
    await navigator.clipboard.writeText(cfg.webhookUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const canEdit = cfg?.canEdit ?? false;

  return (
    <Box component="form" onSubmit={(e) => void save(e)} sx={{ display: 'grid', gap: 1.5, pt: 1 }}>
      {cfg && !cfg.possible && <Alert severity="warning">{t('esign.error.esign-master-key-missing')}</Alert>}
      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      {notice && <Alert severity="success" onClose={() => setNotice(null)}>{notice}</Alert>}

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Chip
          size="small"
          icon={<VerifiedUserIcon fontSize="small" />}
          color={cfg?.configured ? 'success' : 'default'}
          label={cfg?.configured ? t('esign.configured') : t('esign.notConfigured')}
        />
        {cfg?.keyHint && (
          <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>
            {t('esign.keyHint', { hint: cfg.keyHint })}
          </Typography>
        )}
      </Box>

      <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
        <TextField
          select
          size="small"
          label={t('esign.providerLabel')}
          value={provider}
          disabled={!canEdit || saving}
          onChange={(e) => setProvider(e.target.value as Provider)}
        >
          <MenuItem value="skribble">{t('esign.provider.skribble')}</MenuItem>
          <MenuItem value="deepsign">{t('esign.provider.deepsign')}</MenuItem>
        </TextField>

        <TextField
          select
          size="small"
          label={t('esign.qualityLabel')}
          value={quality}
          disabled={!canEdit || saving}
          onChange={(e) => setQuality(e.target.value as Quality)}
        >
          <MenuItem value="FES">{t('esign.quality.FES')}</MenuItem>
          <MenuItem value="QES">{t('esign.quality.QES')}</MenuItem>
        </TextField>
      </Box>

      <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
        <TextField
          size="small"
          label={t('esign.apiUser')}
          value={apiUser}
          disabled={!canEdit || saving}
          onChange={(e) => setApiUser(e.target.value)}
          placeholder={provider === 'skribble' ? 'api_demo_user' : 'client_id'}
        />
        <TextField
          size="small"
          type="password"
          label={<>{t('esign.apiKey')}<EncryptedFieldMark /></>}
          value={apiKey}
          disabled={!canEdit || saving}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder={cfg?.configured ? t('esign.apiKeyKeep') : t('esign.apiKeyPlaceholder')}
        />
      </Box>

      <TextField
        size="small"
        label={t('esign.baseUrl')}
        value={baseUrl}
        disabled={!canEdit || saving}
        onChange={(e) => setBaseUrl(e.target.value)}
        placeholder={provider === 'skribble' ? 'https://api.skribble.com/v2' : 'https://api.deepsign.swiss/v1'}
        helperText={t('esign.baseUrlHint')}
      />

      {cfg?.webhookUrl && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, p: 1, bgcolor: 'action.hover', borderRadius: 1, flexWrap: 'wrap' }}>
          <Typography variant="caption" color="text.secondary">{t('esign.webhookUrl')}:</Typography>
          <Typography variant="caption" sx={{ fontFamily: 'monospace', wordBreak: 'break-all', flexGrow: 1 }}>{cfg.webhookUrl}</Typography>
          <Tooltip title={copied ? t('common.copied') : t('common.copy')}>
            <IconButton size="small" onClick={() => void copyWebhook()} aria-label={t('common.copy')}>
              <ContentCopyIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
      )}

      {canEdit && (
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button type="submit" variant="contained" size="small" disabled={saving || (cfg ? !cfg.possible : false)}>
            {t('common.save')}
          </Button>
          {cfg?.configured && (
            <Button variant="outlined" color="error" size="small" disabled={saving} onClick={() => void clear()}>
              {t('common.delete')}
            </Button>
          )}
        </Box>
      )}
    </Box>
  );
}
