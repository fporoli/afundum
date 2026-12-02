import { useEffect, useState } from 'react';
import { Alert, Box, Container, Divider, Paper, Stack, TextField, Typography } from '@mui/material';
import { ProductMark } from './ProductMark';
import { Button } from './Button';
import { demoLink, demoNameOfHash, rememberedDemoName, resumeDemo, startDemo } from './demoCompanies';
import { useI18n } from './i18n';
import type { Session } from './Login';

/**
 * The demo instance's start page for a visitor without a session: "Demo starten" (a company of one's own, signed in as
 * its user Ueli), "Demo fortsetzen" by the company's name (or the link #/demo/BlueBird9, which opens it at once), and
 * the way to the ordinary login.
 */
export default function DemoStart({ onSignedIn, onLogin }: { onSignedIn: (s: Session, name: string, fresh: boolean) => void; onLogin: () => void }) {
  const { t } = useI18n();
  const [name, setName] = useState(() => demoNameOfHash() ?? rememberedDemoName() ?? '');
  const [busy, setBusy] = useState<'start' | 'resume' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const errorText = (code: string) => {
    const key = `demo.error.${code}`;
    const text = t(key);
    return text === key ? t('demo.error.generic', { error: code }) : text;
  };
  const start = async () => {
    setBusy('start');
    setError(null);
    const r = await startDemo();
    setBusy(null);
    if (!r.ok) return setError(errorText(r.error));
    onSignedIn(r.session, r.name, true);
  };
  const resume = async (value = name) => {
    if (!value.trim()) return;
    setBusy('resume');
    setError(null);
    const r = await resumeDemo(value);
    setBusy(null);
    if (!r.ok) return setError(errorText(r.error));
    onSignedIn(r.session, r.name, false);
  };
  // A link to a company (#/demo/BlueBird9) opens it at once.
  useEffect(() => {
    const fromLink = demoNameOfHash();
    if (fromLink) void resume(fromLink);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Box sx={{
      minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', py: 6, px: 2,
      background: (th) => (th.palette.mode === 'dark' ? 'linear-gradient(180deg, #0f172a 0%, #0b1120 320px)' : 'linear-gradient(180deg, #eef2fb 0%, #f5f6fa 320px)'),
    }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 3 }}>
        <ProductMark size={40} sx={{ boxShadow: '0 6px 16px rgba(26,86,219,0.3)', borderRadius: '10px' }} />
        <Typography variant="h5" sx={{ fontWeight: 700 }}>{t('appbar.title')}</Typography>
      </Box>
      <Container maxWidth="sm" disableGutters>
        <Paper elevation={2} sx={{ p: 4, borderRadius: 3, display: 'grid', gap: 3 }}>
          <Box>
            <Typography variant="h6" sx={{ fontWeight: 700 }}>{t('demo.start.title')}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>{t('demo.start.text')}</Typography>
          </Box>
          {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
          <Button variant="contained" size="large" disabled={!!busy} onClick={() => void start()}>
            {busy === 'start' ? t('demo.start.busy') : t('demo.start.start')}
          </Button>
          <Divider>{t('demo.start.or')}</Divider>
          <Box component="form" onSubmit={(e) => { e.preventDefault(); void resume(); }}>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>{t('demo.start.resumeTitle')}</Typography>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
              <TextField size="small" fullWidth label={t('demo.start.name')} placeholder="BlueBird9" value={name} onChange={(e) => setName(e.target.value)} />
              <Button type="submit" variant="outlined" disabled={!!busy || !name.trim()}>{t('demo.start.continue')}</Button>
            </Stack>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>{t('demo.start.resumeHint')}</Typography>
          </Box>
          <Box sx={{ textAlign: 'center' }}>
            <Button variant="text" size="small" onClick={onLogin}>{t('demo.start.toLogin')}</Button>
          </Box>
        </Paper>
      </Container>
    </Box>
  );
}

/** Shown once after "Demo starten": the company's name and its link, to remember and to share. */
export function DemoWelcome({ name, onClose }: { name: string; onClose: () => void }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <Alert severity="success" onClose={onClose} sx={{ m: 2, mb: 0 }}>
      <Typography variant="body2">{t('demo.welcome.text', { name })}</Typography>
      <Stack direction="row" spacing={1} sx={{ mt: 1, alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
        <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>{demoLink(name)}</Typography>
        <Button size="small" variant="outlined" onClick={() => { void navigator.clipboard?.writeText(demoLink(name)).then(() => setCopied(true)); }}>
          {copied ? t('demo.welcome.copied') : t('demo.welcome.copy')}
        </Button>
      </Stack>
    </Alert>
  );
}
