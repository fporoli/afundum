import { useEffect, useState } from 'react';
import { Alert, Box, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, LinearProgress, Radio, RadioGroup, Typography } from '@mui/material';
import { Button } from './Button';
import { ApiErrorAlert } from './ApiErrorAlert';
import { apiRequest } from './apiRequest';
import { useT } from './i18n';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface Waiting {
  client: { name: string; redirect: string };
  organizations: { id: string; name: string; level: 'read' | 'write' | null }[];
}

/**
 * Connecting an AI client (MCP, docs/dev/AI.md "MCP"): the client sent the person here (`#/mcp-connect/<id>`, kept
 * over the sign-in by mcpConnectHash.ts). It names the client and where it sends back to, lets them choose one of their
 * organizations that allows clients and, where the organization allows it, changes too; allowing or refusing sends
 * them back to the client.
 */
export default function McpConnectDialog({ requestId, authHeaders, onClose }: { requestId: string; authHeaders: () => Promise<Record<string, string>>; onClose: () => void }) {
  const t = useT();
  const [data, setData] = useState<Waiting | null>(null);
  const [error, setError] = useState<{ error: string; ref?: string } | null>(null);
  const [orgId, setOrgId] = useState('');
  const [write, setWrite] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      const r = await apiRequest<Waiting>(`${API}/oauth/requests/${requestId}`, { headers: await authHeaders() });
      if (!r.ok) return setError({ error: r.error, ref: r.ref });
      setData(r.data);
      const first = r.data.organizations.find((o) => o.level);
      if (first) setOrgId(first.id);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestId]);

  const chosen = data?.organizations.find((o) => o.id === orgId);
  const answer = async (allow: boolean) => {
    setBusy(true);
    setError(null);
    const r = await apiRequest<{ redirect: string }>(`${API}/oauth/requests/${requestId}/${allow ? 'approve' : 'deny'}`, {
      method: 'POST', headers: await authHeaders(), body: allow ? { organizationId: orgId, write: write && chosen?.level === 'write' } : {},
    });
    if (!r.ok) {
      setBusy(false);
      return setError({ error: r.error, ref: r.ref });
    }
    window.location.assign(r.data.redirect);
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>{t('mcp.connect.title')}</DialogTitle>
      <DialogContent>
        {!data && !error && <LinearProgress />}
        <ApiErrorAlert error={error?.error} errorRef={error?.ref} />
        {data && (
          <Box sx={{ display: 'grid', gap: 2, pt: 1 }}>
            <Typography>{t('mcp.connect.asks', { client: data.client.name })}</Typography>
            <Typography variant="body2" color="text.secondary">{t('mcp.connect.returnsTo', { redirect: data.client.redirect })}</Typography>
            {data.organizations.some((o) => o.level) ? (
              <>
                <RadioGroup value={orgId} onChange={(e) => { setOrgId(e.target.value); setWrite(false); }}>
                  {data.organizations.map((o) => (
                    <FormControlLabel key={o.id} value={o.id} disabled={!o.level} control={<Radio size="small" />}
                      label={o.level ? o.name : `${o.name} – ${t('mcp.connect.notEnabled')}`} />
                  ))}
                </RadioGroup>
                {chosen?.level === 'write'
                  ? <FormControlLabel control={<Checkbox checked={write} onChange={(e) => setWrite(e.target.checked)} />} label={t('mcp.connect.write')} />
                  : chosen && <Typography variant="body2" color="text.secondary">{t('mcp.connect.readOnly')}</Typography>}
                <Alert severity="info">{t('mcp.connect.rights')}</Alert>
              </>
            ) : (
              <Alert severity="warning">{t('mcp.connect.none')}</Alert>
            )}
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        {data ? (
          <>
            <Button disabled={busy} onClick={() => void answer(false)}>{t('mcp.connect.deny')}</Button>
            <Button variant="contained" disabled={busy || !chosen?.level} onClick={() => void answer(true)}>{t('mcp.connect.approve')}</Button>
          </>
        ) : (
          <Button onClick={onClose}>{t('common.close')}</Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
