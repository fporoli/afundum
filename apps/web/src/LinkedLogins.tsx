import { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Dialog, DialogActions, DialogContent, DialogTitle, Divider, FormControlLabel, IconButton, List, ListItem, ListItemText, Stack, Switch, TextField, Tooltip, Typography } from '@mui/material';
import { Button } from './Button';
import { DeleteIcon } from './icons';
import { useI18n } from './i18n';
import { apiRequest } from './apiRequest';
import { errorText } from './errorText';
import { completeSsoLogin, isSsoCallback, startSsoLink, takeSsoLinkTicket } from './auth';
import { regionalLocale } from './localeFormat';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';
type Headers = () => Promise<Record<string, string>>;

interface Login { id: string; connector: string | null; email: string | null; linked: boolean; lastSignInAt: string | null }
interface Logins { sso?: boolean; hasPassword?: boolean; twoFactor?: boolean; allowed?: boolean; logins: Login[] }

/** A connector's name as people know it (Dex's connector ids: google, microsoft). */
export function connectorName(connector: string | null): string {
  if (connector === 'google') return 'Google';
  if (connector === 'microsoft') return 'Microsoft';
  return connector ? connector.charAt(0).toUpperCase() + connector.slice(1) : 'SSO';
}

/** The answer of a link back from Google or Microsoft (null while there is none). */
export type LinkResult = { ok: true } | { ok: false; error: string };

/**
 * Back from the provider with a link's ticket (`startSsoLink`): hands the ID token to the API to link it to the signed-in
 * account. Asked once when the app opens; the result opens Security (UserMenu).
 */
export function useFinishSsoLink(authHeaders: Headers): [LinkResult | null, () => void] {
  const [result, setResult] = useState<LinkResult | null>(null);
  useEffect(() => {
    if (!isSsoCallback()) return;
    const ticket = takeSsoLinkTicket();
    if (!ticket) return;
    void (async () => {
      let idToken: string;
      try {
        idToken = await completeSsoLogin();
      } catch {
        setResult({ ok: false, error: 'sso-failed' });
        return;
      }
      const r = await apiRequest<{ ok: boolean }>(`${API}/users/me/logins/link`, { method: 'POST', headers: await authHeaders(), body: { ticket, idToken } });
      setResult(r.ok ? { ok: true } : { ok: false, error: r.error });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return [result, () => setResult(null)];
}

/**
 * Security -> Google and Microsoft logins (docs/dev/ACCESS.md "Linked logins"): the SSO logins that open this account,
 * the own address's and linked ones (e.g. a private Gmail for a work account), to link another (password and second step
 * again, then the provider) or remove one; under a divider (Security's sections). Nothing when the instance has no SSO.
 */
export function LinkedLoginsPanel({ authHeaders, linkResult }: { authHeaders: Headers; linkResult: LinkResult | null }) {
  const { t, locale } = useI18n();
  const [data, setData] = useState<Logins | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await apiRequest<Logins>(`${API}/users/me/logins`, { headers: await authHeaders() });
    if (r.ok) setData(r.data);
    else setError(errorText(t, r));
  }, [authHeaders, t]);
  useEffect(() => { void load(); }, [load, linkResult]);

  const remove = async (id: string) => {
    setError(null);
    const r = await apiRequest(`${API}/users/me/logins/${id}`, { method: 'DELETE', headers: await authHeaders() });
    if (!r.ok) setError(errorText(t, r));
    await load();
  };

  const go = async () => {
    setBusy(true);
    setAskError(null);
    const r = await apiRequest<{ ticket: string }>(`${API}/users/me/logins/link-start`, { method: 'POST', headers: await authHeaders(), body: { password, code } });
    if (!r.ok) {
      setBusy(false);
      setAskError(errorText(t, r));
      return;
    }
    try {
      await startSsoLink(r.data.ticket);
    } catch {
      setBusy(false);
      setAskError(t('login.error.sso-failed'));
    }
  };

  if (!data?.sso) return null;
  const when = (iso: string) => new Date(iso).toLocaleDateString(regionalLocale(locale));
  return (
    <>
    <Divider />
    <Box>
      <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>{t('security.logins.title')}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{t('security.logins.what')}</Typography>
      {linkResult?.ok === true && <Alert severity="success" sx={{ mb: 1 }}>{t('security.logins.linked')}</Alert>}
      {linkResult?.ok === false && <Alert severity="error" sx={{ mb: 1 }}>{errorText(t, linkResult.error)}</Alert>}
      {error && <Alert severity="error" sx={{ mb: 1 }} onClose={() => setError(null)}>{error}</Alert>}
      {data.logins.length > 0 && (
        <List dense disablePadding sx={{ mb: 1 }}>
          {data.logins.map((l) => (
            <ListItem
              key={l.id}
              disableGutters
              secondaryAction={(
                <Tooltip title={t('security.logins.remove')}>
                  <IconButton edge="end" aria-label={t('security.logins.remove')} onClick={() => void remove(l.id)}><DeleteIcon fontSize="small" /></IconButton>
                </Tooltip>
              )}
            >
              <ListItemText
                primary={`${connectorName(l.connector)}${l.email ? ` · ${l.email}` : ''}`}
                secondary={[l.linked ? t('security.logins.linkedTag') : t('security.logins.ownTag'), l.lastSignInAt ? t('security.logins.lastUsed', { date: when(l.lastSignInAt) }) : null].filter(Boolean).join(' · ')}
              />
            </ListItem>
          ))}
        </List>
      )}
      {!data.allowed && <Alert severity="info" sx={{ mb: 1 }}>{t('security.logins.off')}</Alert>}
      {data.allowed && !data.hasPassword && <Typography variant="body2" color="text.secondary">{t('security.logins.passwordFirst')}</Typography>}
      {data.allowed && data.hasPassword && (
        <Button variant="outlined" size="small" onClick={() => { setPassword(''); setCode(''); setAskError(null); setAsking(true); }}>{t('security.logins.add')}</Button>
      )}

      <Dialog open={asking} onClose={() => !busy && setAsking(false)} fullWidth maxWidth="xs">
        <DialogTitle>{t('security.logins.add')}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography variant="body2" color="text.secondary">{t('security.logins.confirm')}</Typography>
            <TextField type="password" label={t('security.logins.password')} value={password} autoComplete="current-password" autoFocus onChange={(e) => setPassword(e.target.value)} size="small" />
            {data.twoFactor && <TextField label={t('security.logins.code')} value={code} autoComplete="one-time-code" onChange={(e) => setCode(e.target.value)} size="small" />}
            {askError && <Alert severity="error">{askError}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAsking(false)} disabled={busy}>{t('common.cancel')}</Button>
          <Button variant="contained" disabled={busy || !password || (data.twoFactor && !code)} onClick={() => void go()}>{t('security.logins.continue')}</Button>
        </DialogActions>
      </Dialog>
    </Box>
    </>
  );
}

/**
 * Organization settings -> Security: whether the members may sign in with a linked login (a private Google or Microsoft
 * account). Off removes the linked logins the members have. Nothing when the instance has no SSO.
 */
export function LinkedLoginsPolicyPanel({ orgId, authHeaders }: { orgId: string; authHeaders: Headers }) {
  const { t } = useI18n();
  const [state, setState] = useState<{ policy: 'on' | 'off'; sso: boolean; canEdit: boolean } | null>(null);
  const [message, setMessage] = useState<{ severity: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    void (async () => {
      const r = await apiRequest<{ policy: 'on' | 'off'; sso: boolean; canEdit: boolean }>(`${API}/organizations/${orgId}/linked-logins`, { headers: await authHeaders() });
      if (r.ok) setState(r.data);
    })();
  }, [orgId, authHeaders]);

  const save = async (policy: 'on' | 'off') => {
    setMessage(null);
    const r = await apiRequest<{ removed: number }>(`${API}/organizations/${orgId}/linked-logins`, { method: 'PUT', headers: await authHeaders(), body: { policy } });
    if (!r.ok) {
      setMessage({ severity: 'error', text: errorText(t, r) });
      return;
    }
    setState((s) => (s ? { ...s, policy } : s));
    setMessage({ severity: 'success', text: r.data.removed > 0 ? t('linkedLogins.policy.removed', { count: String(r.data.removed) }) : t('twoFactor.policy.saved') });
  };

  if (!state?.sso) return null;
  return (
    <Stack spacing={1} sx={{ pt: 2 }}>
      <FormControlLabel
        control={<Switch checked={state.policy === 'on'} disabled={!state.canEdit} onChange={(e) => void save(e.target.checked ? 'on' : 'off')} />}
        label={t('linkedLogins.policy.label')}
      />
      <Typography variant="body2" color="text.secondary">{t('linkedLogins.policy.hint')}</Typography>
      {message && <Alert severity={message.severity} onClose={() => setMessage(null)}>{message.text}</Alert>}
    </Stack>
  );
}
