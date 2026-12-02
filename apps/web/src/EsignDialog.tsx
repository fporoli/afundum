import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  Alert,
  Box,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  MenuItem,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { Button } from './Button';
import { ContentCopyIcon, DownloadIcon, RefreshIcon, VerifiedUserIcon } from './icons';
import { useI18n } from './i18n';
import { formatLocaleDateTime } from './localeFormat';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

export type EsignQuality = 'FES' | 'QES';
export type EsignStatus = 'pending' | 'signed' | 'declined' | 'cancelled' | 'expired';

export interface EsignRequest {
  id: string;
  provider: 'skribble' | 'deepsign';
  quality: EsignQuality;
  external_id: string | null;
  signing_url: string | null;
  signer_email: string;
  signer_name: string;
  title: string;
  status: EsignStatus;
  signed_document_id: string | null;
  created_at: string;
  completed_at: string | null;
}

const STATUS_COLOR: Record<EsignStatus, 'default' | 'warning' | 'success' | 'error'> = {
  pending: 'warning',
  signed: 'success',
  declined: 'error',
  cancelled: 'default',
  expired: 'error',
};

interface Props {
  open: boolean;
  onClose: () => void;
  orgId: string;
  /** `personnel_documents`, or a module's registered kind (ApiPlugin.esignSources, e.g. `cases.assessments`). */
  sourceTable: string;
  sourceId: string;
  title: string;
  defaultSignerName?: string;
  defaultSignerEmail?: string;
  authHeaders: () => Promise<Record<string, string>>;
  canInitiate: boolean;
  extraNote?: ReactNode;
  onSubmit: (payload: { signerEmail: string; signerName: string; quality: EsignQuality }) => Promise<{ ok: boolean; error?: string; request?: EsignRequest }>;
  onUpdated?: (requests: EsignRequest[]) => void;
  /**
   * An end-to-end encrypted record (an encrypted case): before sending, the person confirms that the document goes in
   * plain text to the provider, through our server, which keeps nothing of it.
   */
  endToEnd?: boolean;
  /** Keeps a signed PDF where it belongs (an encrypted case seals it as one of its documents): a button on signed requests. */
  onSignedPdf?: (request: EsignRequest, pdf: Blob) => Promise<void>;
}

/**
 * Shared BYOK Swiss E-Signature dialog for Personnel Documents and Case Assessments:
 * shows prior signing requests with live status refresh, signing link copy/open, signed PDF
 * download, and a form to initiate a new signature request.
 */
export function EsignDialog({
  open,
  onClose,
  orgId,
  sourceTable,
  sourceId,
  title,
  defaultSignerName = '',
  defaultSignerEmail = '',
  authHeaders,
  canInitiate,
  extraNote,
  onSubmit,
  onUpdated,
  endToEnd = false,
  onSignedPdf,
}: Props) {
  const { t, locale } = useI18n();
  const [loading, setLoading] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [requests, setRequests] = useState<EsignRequest[]>([]);
  const [signerName, setSignerName] = useState(defaultSignerName);
  const [signerEmail, setSignerEmail] = useState(defaultSignerEmail);
  const [quality, setQuality] = useState<EsignQuality>('FES');
  const [submitting, setSubmitting] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [provider, setProvider] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [keepingId, setKeepingId] = useState<string | null>(null);
  const [keptIds, setKeptIds] = useState<Set<string>>(() => new Set());

  const load = useCallback(async () => {
    if (!open || !sourceId) return;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ sourceTable, sourceId }).toString();
      const res = await fetch(`${API}/organizations/${orgId}/esign/requests?${qs}`, {
        headers: await authHeaders(),
      });
      const data = await res.json();
      if (data?.ok) {
        setConfigured(!!data.configured);
        setProvider(typeof data.provider === 'string' ? data.provider : null);
        if (data.defaultQuality === 'FES' || data.defaultQuality === 'QES') setQuality(data.defaultQuality);
        const list = Array.isArray(data.requests) ? (data.requests as EsignRequest[]) : [];
        setRequests(list);
      }
    } catch {
      setError(t('common.cannotReachApi'));
    } finally {
      setLoading(false);
    }
  }, [open, orgId, sourceTable, sourceId, authHeaders, t]);

  useEffect(() => {
    if (open) {
      setSignerName(defaultSignerName);
      setSignerEmail(defaultSignerEmail);
      setError(null);
      setConsent(false);
      void load();
    }
  }, [open, defaultSignerName, defaultSignerEmail, load]);

  function errText(code?: string): string {
    if (!code) return t('esign.submitFailed');
    const key = `esign.error.${code}`;
    return t(key) !== key ? t(key) : t('esign.submitFailed');
  }

  async function handleSubmit() {
    setSubmitting(true);
    setError(null);
    try {
      const res = await onSubmit({
        signerEmail: signerEmail.trim(),
        signerName: signerName.trim(),
        quality,
      });
      if (!res.ok) {
        setError(errText(res.error));
        return;
      }
      if (res.request) {
        const next = [res.request, ...requests];
        setRequests(next);
        onUpdated?.(next);
      } else {
        await load();
      }
    } catch {
      setError(t('common.cannotReachApi'));
    } finally {
      setSubmitting(false);
    }
  }

  async function sync(requestId: string) {
    setSyncingId(requestId);
    setError(null);
    try {
      const res = await fetch(`${API}/organizations/${orgId}/esign/requests/${requestId}/sync`, {
        method: 'POST',
        headers: await authHeaders(),
      });
      const data = await res.json();
      if (!data?.ok) {
        setError(errText(data?.error));
        return;
      }
      const next = requests.map((r) => (r.id === requestId && data.request ? (data.request as EsignRequest) : r));
      setRequests(next);
      onUpdated?.(next);
    } catch {
      setError(t('common.cannotReachApi'));
    } finally {
      setSyncingId(null);
    }
  }

  async function downloadSigned(reqItem: EsignRequest) {
    try {
      const res = await fetch(`${API}/organizations/${orgId}/esign/requests/${reqItem.id}/signed-pdf`, {
        headers: await authHeaders(),
      });
      if (!res.ok) {
        setError(t('esign.signedPdfUnavailable'));
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${reqItem.title || 'signed'}-signed.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError(t('common.cannotReachApi'));
    }
  }

  /** The signed PDF, fetched through our server (which, for an end-to-end record, only passes it on), handed to the module. */
  async function keepSigned(reqItem: EsignRequest) {
    if (!onSignedPdf) return;
    setKeepingId(reqItem.id);
    setError(null);
    try {
      const res = await fetch(`${API}/organizations/${orgId}/esign/requests/${reqItem.id}/signed-pdf`, { headers: await authHeaders(), cache: 'no-store' });
      if (!res.ok) {
        setError(t('esign.signedPdfUnavailable'));
        return;
      }
      await onSignedPdf(reqItem, await res.blob());
      setKeptIds((prev) => new Set(prev).add(reqItem.id));
    } catch (e) {
      setError(t('esign.keepFailed', { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setKeepingId(null);
    }
  }

  async function copySigningLink(id: string, url: string) {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    await navigator.clipboard.writeText(url).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <VerifiedUserIcon fontSize="small" color="primary" />
        <span>{t('esign.dialogTitle', { title })}</span>
      </DialogTitle>
      <DialogContent dividers sx={{ display: 'grid', gap: 2 }}>
        {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
        {extraNote}

        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
            <CircularProgress size={24} />
          </Box>
        ) : (
          <>
            {!configured && <Alert severity="info">{t('esign.notConfiguredHint')}</Alert>}

            {canInitiate && configured && (
              <Box sx={{ display: 'grid', gap: 1.5, p: 1.5, border: 1, borderColor: 'divider', borderRadius: 1 }}>
                <Typography variant="subtitle2">{t('esign.newRequest')}</Typography>
                <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
                  <TextField
                    size="small"
                    label={t('esign.signerName')}
                    value={signerName}
                    onChange={(e) => setSignerName(e.target.value)}
                  />
                  <TextField
                    size="small"
                    type="email"
                    required
                    label={t('esign.signerEmail')}
                    value={signerEmail}
                    onChange={(e) => setSignerEmail(e.target.value)}
                  />
                </Box>
                {endToEnd && (
                  <Alert severity="warning" sx={{ '& .MuiAlert-message': { width: '100%' } }}>
                    <Typography variant="body2">{t('esign.endToEnd.notice', { provider: provider ? t(`esign.provider.${provider}`) : t('esign.endToEnd.theProvider') })}</Typography>
                    <FormControlLabel
                      sx={{ mt: 0.5 }}
                      control={<Checkbox size="small" checked={consent} onChange={(e) => setConsent(e.target.checked)} />}
                      label={<Typography variant="body2">{t('esign.endToEnd.confirm')}</Typography>}
                    />
                  </Alert>
                )}
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap' }}>
                  <TextField
                    select
                    size="small"
                    label={t('esign.qualityLabel')}
                    value={quality}
                    onChange={(e) => setQuality(e.target.value as EsignQuality)}
                    sx={{ minWidth: 200 }}
                  >
                    <MenuItem value="FES">{t('esign.quality.FES')}</MenuItem>
                    <MenuItem value="QES">{t('esign.quality.QES')}</MenuItem>
                  </TextField>
                  <Button
                    variant="contained"
                    size="small"
                    disabled={submitting || !signerEmail.trim() || (endToEnd && !consent)}
                    onClick={() => void handleSubmit()}
                  >
                    {submitting ? <CircularProgress size={16} /> : t('esign.send')}
                  </Button>
                </Box>
              </Box>
            )}

            <Box sx={{ display: 'grid', gap: 1 }}>
              <Typography variant="subtitle2">{t('esign.history')}</Typography>
              {requests.length === 0 ? (
                <Typography variant="body2" color="text.secondary">{t('esign.historyEmpty')}</Typography>
              ) : (
                requests.map((r) => (
                  <Box
                    key={r.id}
                    sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, p: 1.25, border: 1, borderColor: 'divider', borderRadius: 1, flexWrap: 'wrap' }}
                  >
                    <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                        <Chip size="small" color={STATUS_COLOR[r.status]} label={t(`esign.status.${r.status}`)} />
                        <Chip size="small" variant="outlined" label={r.quality} />
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>{r.signer_name || r.signer_email}</Typography>
                      </Box>
                      <Typography variant="caption" color="text.secondary">
                        {r.signer_email} · {t(`esign.provider.${r.provider}`)} · {formatLocaleDateTime(r.created_at, locale)}
                      </Typography>
                    </Box>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                      {r.signing_url && r.status === 'pending' && (
                        <>
                          <Tooltip title={copiedId === r.id ? t('common.copied') : t('esign.copyLink')}>
                            <IconButton size="small" onClick={() => void copySigningLink(r.id, r.signing_url!)} aria-label={t('esign.copyLink')}>
                              <ContentCopyIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                          <a href={r.signing_url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }}>
                            <Button size="small" variant="outlined">{t('esign.openSigning')}</Button>
                          </a>
                        </>
                      )}
                      {r.status === 'pending' && (
                        <Tooltip title={t('esign.sync')}>
                          <span>
                            <IconButton size="small" disabled={syncingId === r.id} onClick={() => void sync(r.id)} aria-label={t('esign.sync')}>
                              <RefreshIcon fontSize="small" />
                            </IconButton>
                          </span>
                        </Tooltip>
                      )}
                      {r.status === 'signed' && (
                        <Button size="small" variant="outlined" startIcon={<DownloadIcon fontSize="small" />} onClick={() => void downloadSigned(r)}>
                          {t('esign.signedPdf')}
                        </Button>
                      )}
                      {r.status === 'signed' && onSignedPdf && (
                        <Button size="small" variant="outlined" disabled={keepingId === r.id || keptIds.has(r.id)} onClick={() => void keepSigned(r)}>
                          {keepingId === r.id ? <CircularProgress size={16} /> : keptIds.has(r.id) ? t('esign.kept') : t('esign.keepSealed')}
                        </Button>
                      )}
                    </Box>
                  </Box>
                ))
              )}
            </Box>
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common.close')}</Button>
      </DialogActions>
    </Dialog>
  );
}
