import { useEffect, useRef, useState } from 'react';
import { Alert, Box, CircularProgress, Paper, Stack, TextField, Typography } from '@mui/material';
import { Button } from './Button';
import { LOCALES, useI18n } from './i18n';
import { CheckCircleIcon } from './icons';
import { errorText } from './errorText';
import { PRODUCT } from '@apensum/shared/product';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

/**
 * The link an organization's change of a person's address mails to the new address (API email-change.controller):
 * confirming changes it. Where the address has no password yet, the person sets one here. Then they sign in anew.
 */
export default function EmailChange({ token, lang }: { token: string; lang: string | null }) {
  const { t, locale, setLocale } = useI18n();
  const [state, setState] = useState<'loading' | 'ready' | 'done' | 'invalid'>('loading');
  const [email, setEmail] = useState('');
  const [needsPassword, setNeedsPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  const wanted = LOCALES.find((l) => l.code === lang)?.code;
  useEffect(() => {
    if (wanted && wanted !== locale) setLocale(wanted);
  }, [wanted]);

  const toLogin = () => window.location.assign(`${window.location.origin}${window.location.pathname}`);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        const res = await fetch(`${API}/auth/email-change/check`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
        const data = await res.json();
        if (data.ok) {
          setEmail(data.email ?? '');
          setNeedsPassword(data.needsPassword === true);
          setState('ready');
        } else {
          setError(errorText(t, data));
          setState('invalid');
        }
      } catch {
        setError(errorText(t, 'offline'));
        setState('invalid');
      }
    })();
  }, [token]);

  async function confirm() {
    setError(null);
    if (needsPassword) {
      if (password.length < 8) return setError(t('login.error.password-too-short'));
      if (password !== repeat) return setError(t('reset.mismatch'));
    }
    setBusy(true);
    try {
      const res = await fetch(`${API}/auth/email-change/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, ...(needsPassword ? { password } : {}) }),
      });
      const data = await res.json();
      if (data.ok) setState('done');
      else setError(t('emailChange.failed', { error: errorText(t, data.error ? data : `http-${res.status}`) }));
    } catch {
      setError(t('emailChange.failed', { error: 'offline' }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Box sx={{ minHeight: '100dvh', bgcolor: 'background.default', display: 'flex', justifyContent: 'center', p: 2 }}>
      <Paper sx={{ p: 3, width: '100%', maxWidth: 420, alignSelf: 'flex-start', mt: { xs: 1, sm: 8 } }}>
        <Typography variant="overline" color="text.secondary">{PRODUCT.name}</Typography>
        <Typography variant="h6" sx={{ mb: 2 }}>{t('emailChange.title')}</Typography>
        {state === 'loading' ? (
          <CircularProgress size={20} />
        ) : state === 'done' ? (
          <Stack spacing={2} alignItems="center" sx={{ textAlign: 'center', py: 1 }}>
            <CheckCircleIcon color="success" sx={{ fontSize: 56 }} />
            <Typography>{t('emailChange.done', { email })}</Typography>
            <Button variant="contained" onClick={toLogin}>{t('verify.toLogin')}</Button>
          </Stack>
        ) : state === 'invalid' ? (
          <Stack spacing={2}>
            <Alert severity="warning">{error}</Alert>
            <Button variant="contained" onClick={toLogin}>{t('verify.toLogin')}</Button>
          </Stack>
        ) : (
          <Box component="form" onSubmit={(e) => { e.preventDefault(); void confirm(); }} sx={{ display: 'grid', gap: 2 }}>
            <Typography>{t('emailChange.intro', { email })}</Typography>
            {needsPassword && (
              <>
                <Typography variant="body2" color="text.secondary">{t('emailChange.passwordIntro')}</Typography>
                {/* Lets password managers store the password for the new address. */}
                <input type="text" name="username" autoComplete="username" hidden readOnly value={email} />
                <TextField label={t('login.resetPasswordMin')} type="password" value={password} onChange={(e) => setPassword(e.target.value)} size="small" autoComplete="new-password" autoFocus />
                <TextField label={t('reset.repeat')} type="password" value={repeat} onChange={(e) => setRepeat(e.target.value)} size="small" autoComplete="new-password" />
              </>
            )}
            {error && <Alert severity="error">{error}</Alert>}
            <Button type="submit" variant="contained" disabled={busy} startIcon={busy ? <CircularProgress size={18} color="inherit" /> : undefined}>
              {t('emailChange.confirm')}
            </Button>
          </Box>
        )}
      </Paper>
    </Box>
  );
}
