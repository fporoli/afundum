import { useEffect, useMemo, useState } from 'react';
import { Alert, Box, Container, Divider, MenuItem, Paper, Stack, Tab, Tabs, TextField, Typography } from '@mui/material';
import { AddBusinessIcon, BusinessIcon, LoginIcon } from './icons';
import type { ReactNode } from 'react';
import { nextDemoReset } from './demoReset';
import { regionalLocale } from './localeFormat';
import { ProductMark } from './ProductMark';
import { Button } from './Button';
import { demoLink, demoNameOfHash, rememberedDemoName, resumeDemo, startDemo, type DemoStatus } from './demoCompanies';
import { demoAsLink } from './demoLinks';
import { loadDemoAccounts, signInAsDemo, type DemoAccount } from './demoAccounts';
import { useI18n } from './i18n';
import type { Session } from './Login';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

/** The groups of shared demo organizations in the start page's order; others follow by their id. */
const GROUP_ORDER = ['club', 'sme', 'assessment', 'crm'];

/** The demo accounts by group (`other` for those without), in the start page's order. */
export function demoAccountGroups(accounts: DemoAccount[]): { group: string; accounts: DemoAccount[] }[] {
  const groups = new Map<string, DemoAccount[]>();
  for (const a of accounts) {
    const g = a.group ?? 'other';
    groups.set(g, [...(groups.get(g) ?? []), a]);
  }
  const rank = (g: string) => (GROUP_ORDER.includes(g) ? GROUP_ORDER.indexOf(g) : g === 'other' ? 1000 : 100);
  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([group, list]) => ({ group, accounts: list }));
}

/**
 * The demo instance's start page for a visitor without a session, three tabs: the ordinary login; the shared demo
 * organizations by kind (the seed's demo accounts, `group`: a club, small companies, ...; picking a person signs in
 * as them, in the account's organization `org`; they start over on the instance's schedule), where it opens; and a
 * company of one's own ("Demo starten", signed in as its user Ueli; "Demo fortsetzen" by the company's name or the
 * link #/demo/BlueBird9, which opens it at once, in this tab).
 */
export default function DemoStart({ status, onSignedIn, login }: {
  /** What the instance offers (GET demo/status). */
  status: DemoStatus;
  onSignedIn: (s: Session, name: string | null, fresh: boolean, org?: string) => void;
  /** The ordinary login (Login, embedded): the first tab. */
  login: ReactNode;
}) {
  const { t, locale } = useI18n();
  // The shared organizations' tab where they are here or elsewhere; "Eigene Demo" only with a pool.
  const sharedTab = status.shared || (status.elsewhere?.accounts.length ?? 0) > 0;
  const ownTab = status.enabled;
  // A demo instance opens on its shared organizations (or, by a link to a company of one's own, #/demo/BlueBird9, on
  // that tab); production, whose shared organizations are the demo's, on the login.
  const [tab, setTab] = useState<'login' | 'shared' | 'own'>(() => (ownTab && demoNameOfHash() ? 'own' : status.shared ? 'shared' : 'login'));
  // When the shared organizations start over next (GET health `demoReset`), shown in their tab.
  const [everyHours, setEveryHours] = useState<number | null>(null);
  useEffect(() => {
    if (!status.shared) return;
    void fetch(`${API}/health`, { cache: 'no-store' }).then((r) => r.json()).then((d) => setEveryHours(Number(d?.demoReset?.everyHours) || null)).catch(() => {});
  }, []);
  const resetAt = everyHours ? nextDemoReset(Date.now(), everyHours) : null; // real time: the server's reset schedule
  const [name, setName] = useState(() => demoNameOfHash() ?? rememberedDemoName() ?? '');
  const [busy, setBusy] = useState<'start' | 'resume' | 'shared' | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The shared organizations' people: this instance's demo accounts, or another's (without passwords: a link there).
  const [accounts, setAccounts] = useState<DemoAccount[]>([]);
  useEffect(() => {
    if (status.shared) void loadDemoAccounts().then((d) => setAccounts(d.accounts));
    else if (status.elsewhere) setAccounts(status.elsewhere.accounts.map((a) => ({ ...a, password: '' })));
  }, [status]);
  const groups = useMemo(() => demoAccountGroups(accounts), [accounts]);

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
  const signInShared = async (account: DemoAccount) => {
    // Another instance's organization: signed in there.
    if (!status.shared && status.elsewhere) {
      window.location.href = demoAsLink(status.elsewhere.url, account);
      return;
    }
    setBusy('shared');
    setError(null);
    try {
      onSignedIn(await signInAsDemo(account), null, false, account.org);
    } catch (e) {
      setError(errorText(e instanceof Error ? e.message : 'request-failed'));
    } finally {
      setBusy(null);
    }
  };
  const groupText = (group: string, part: 'label' | 'hint') => {
    const key = `demo.group.${group}.${part}`;
    const text = t(key);
    return text === key ? t(`demo.group.other.${part}`) : text;
  };
  // A link to a company (#/demo/BlueBird9) opens it at once.
  useEffect(() => {
    const fromLink = demoNameOfHash();
    if (fromLink && ownTab) void resume(fromLink);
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
      <Container maxWidth={false} disableGutters sx={{ maxWidth: 600 }}>
        <Paper elevation={2} sx={{ p: 4, pt: 2, borderRadius: 3 }}>
          <Tabs value={tab} onChange={(_, v) => { setTab(v); setError(null); }} variant="fullWidth" sx={{ mb: 3 }}>
            <Tab value="login" icon={<LoginIcon />} label={t('demo.tab.login')} />
            {sharedTab && <Tab value="shared" icon={<BusinessIcon />} label={t('demo.tab.shared')} />}
            {ownTab && <Tab value="own" icon={<AddBusinessIcon />} label={t('demo.tab.own')} />}
          </Tabs>
          {tab === 'login' && login}
          {tab !== 'login' && (
            <Box sx={{ display: 'grid', gap: 3 }}>
              {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
              {tab === 'shared' && (
                <>
                  <Box>
                    <Typography variant="h6" sx={{ fontWeight: 700 }}>{t('demo.shared.title')}</Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{t('demo.shared.text')}</Typography>
                    {resetAt && (
                      <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                        {t('demo.shared.reset', { hours: String(everyHours), time: new Intl.DateTimeFormat(regionalLocale(locale), { hour: '2-digit', minute: '2-digit' }).format(new Date(resetAt)) })}
                      </Typography>
                    )}
                  </Box>
                  {groups.map((g) => (
                    // Picking a person signs in as them right away.
                    <TextField
                      key={g.group}
                      select
                      size="small"
                      fullWidth
                      label={groupText(g.group, 'label')}
                      helperText={groupText(g.group, 'hint')}
                      value=""
                      disabled={!!busy}
                      onChange={(e) => {
                        const account = g.accounts[Number(e.target.value)];
                        if (account) void signInShared(account);
                      }}
                    >
                      {g.accounts.map((a, i) => (
                        <MenuItem key={`${a.user}:${a.org ?? ''}`} value={String(i)}>
                          {a.name}
                          <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1 }}>{a.user}</Typography>
                        </MenuItem>
                      ))}
                    </TextField>
                  ))}
                </>
              )}
              {tab === 'own' && (
                <>
                  <Box>
                    <Typography variant="h6" sx={{ fontWeight: 700 }}>{t('demo.start.ownTitle')}</Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{t('demo.start.text')}</Typography>
                  </Box>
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
                </>
              )}
            </Box>
          )}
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
