import { useEffect, useState } from 'react';
import { Alert, Box, Container, Divider, IconButton, MenuItem, Paper, Tab, Tabs, TextField, Tooltip, Typography } from '@mui/material';
import { Button } from './Button';
import { completeSsoLogin, isSsoCallback, ssoConfig, startSsoLogin, takeSsoLinkTicket } from './auth';
import { LOCALES, useI18n } from './i18n';
import { DarkModeIcon, LightModeIcon, LoginIcon, PersonAddIcon, MailIcon, KeyIcon } from './icons';
import { infoUrl } from './infoUrl';
import { ProductMark } from './ProductMark';
import { useThemeMode } from './theme';
import { demoLabel, loadDemoAccounts } from './demoAccounts';
import { takeSessionEnded } from './sessionWatch';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';
const SHOW_DEMO_ACCOUNTS = import.meta.env.VITE_SHOW_DEMO_ACCOUNTS !== 'false';

export interface Membership {
  organizationId: string;
  slug: string;
  name: string;
  role: string;
  /** Every role this membership holds — `role` collapses this to a single display role, which hides e.g. a `billing_admin`-only membership. */
  roles: string[];
  status: string;
  /** The organization's country (ISO) and time zone: numbers and dates as it writes them, its days (localeFormat.ts). */
  country?: string;
  timeZone?: string;
  /** The person's row in this organization: another than the session's is reached through `auth/switch` (App.tsx). */
  userId?: string;
}

export interface Session {
  userId: string;
  email: string;
  displayName: string;
  /** Local API token; sent as `Authorization: Bearer` on API calls. */
  token?: string;
  /** Signed in by single sign-on (shown in About; the token is a local one all the same). */
  sso?: boolean;
  /** An organization requires two-step login and it is not set up: the token reaches only its setup. */
  twoFactorSetupRequired?: true;
  memberships: Membership[];
  /** The user's preferred UI language (e.g. 'en', 'de'); fetched from the API after login, defaults to 'en'. */
  locale?: string;
  /** Free-form per-user preferences; fetched from the API after login. */
  settings?: {
    /**
     * When true, project time entries are strict start/end ranges that may not overlap.
     * When false/unset, only the daily duration matters and every entry is recorded
     * starting at 08:00, so overlap doesn't apply.
     */
    useProjectTimeMinutesRanges?: boolean;
    homeByOrg?: Record<string, { hidden: string[]; order: string[] }>;
  };
}

const SESSION_KEY = 'worktime.session';

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session: unknown = JSON.parse(raw);
    const memberships = (session as { memberships?: unknown } | null)?.memberships;
    // Sessions saved before memberships carried `roles` and their row (`userId`) are stale; force a fresh login.
    if (!Array.isArray(memberships) || memberships.some((m) => !Array.isArray(m?.roles) || typeof m?.userId !== 'string')) {
      clearSession();
      return null;
    }
    return session as Session;
  } catch {
    return null;
  }
}

export function saveSession(session: Session) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearSession() {
  localStorage.removeItem(SESSION_KEY);
}

/** A demo account of the login screen: the demo instance's people (roles, department), else global static data (`login` / `demo_accounts`). */
interface DemoAccount {
  user: string;
  password: string;
  /** The name, or the static list's role label. */
  primary: string;
  /** Roles and department, or the address. */
  secondary: string;
}
const DEMO_INVITE_TOKEN = 'dev-invite-0001';

/** API error codes with their own message; the text is `login.error.<code>` in the dictionaries. */
const KNOWN_ERRORS = new Set(['email-unconfirmed', 
  'invalid-credentials',
  'two-factor-invalid',
  'two-factor-expired',
  'too-many-attempts',
  'account-inactive',
  'invalid-email',
  'display-name-required',
  'password-too-short',
  'email-taken',
  'token-required',
  'invalid-token',
  'invitation-not-pending',
  'invitation-expired',
  'invitation-password-mismatch',
  'invitation-account-exists',
  'invitation-needs-owner',
]);

type Mode = 'login' | 'register' | 'reset' | 'invite';

async function post(path: string, body: unknown) {
  const res = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error('request-failed');
  return res.json();
}


/**
 * The provider's answer, handled once per page load: its code can be used only once, and React's development mode
 * runs an effect twice (the first run's result would be dropped, the second would find the code used up).
 */
let ssoCallback: Promise<{ kind: 'link-lost' } | { kind: 'exchange'; data: Record<string, unknown> & { ok?: boolean; error?: string; token?: unknown } }> | null = null;
function ssoCallbackOnce() {
  ssoCallback ??= (async () => {
    // A link (Security) whose session ended meanwhile: never a login of the account it was meant for.
    if (takeSsoLinkTicket()) {
      await completeSsoLogin().catch(() => {});
      return { kind: 'link-lost' as const };
    }
    const idToken = await completeSsoLogin();
    const res = await fetch(`${API}/auth/sso/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    });
    return { kind: 'exchange' as const, data: await res.json() };
  })();
  return ssoCallback;
}

export default function Login({ onLoggedIn }: { onLoggedIn: (s: Session) => void }) {
  const { t, locale, setLocale } = useI18n();
  const { mode: themeMode, toggleMode } = useThemeMode();
  const [mode, setMode] = useState<Mode>(() => {
    try {
      return new URLSearchParams(window.location.search).get('invite') ? 'invite' : 'login';
    } catch {
      return 'login';
    }
  });
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  /** Login step 2 (two-step login): the token step 1 gave, and the code. */
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [token, setToken] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('invite') ?? DEMO_INVITE_TOKEN;
    } catch {
      return DEMO_INVITE_TOKEN;
    }
  });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // An account whose address is not proven yet: the page offers to send its link again.
  const [unverified, setUnverified] = useState<string | null>(null);
  // Signed out because the session ended (sessionWatch.ts): say so once.
  useEffect(() => { if (takeSessionEnded()) setNotice(t('login.sessionEnded')); }, [t]);
  const [busy, setBusy] = useState(false);
  const [ssoChecking, setSsoChecking] = useState(() => isSsoCallback());
  const [ssoOffered, setSsoOffered] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);

  // Demo accounts come from the API (seeded databases only); none configured -> no section.
  useEffect(() => {
    if (!SHOW_DEMO_ACCOUNTS) return;
    let cancelled = false;
    void loadDemoAccounts().then(({ accounts, people }) => {
      if (cancelled) return;
      // The demo organization's people first, then the listed accounts of other organizations (e.g. the club's),
      // told apart by the address's domain.
      const domain = (user: string) => user.toLowerCase().split('@')[1] ?? '';
      const covered = new Set(people.map((p) => domain(p.user)));
      setDemoAccounts([
        ...people.map((p) => ({ user: p.user, password: p.password, primary: p.name, secondary: demoLabel(p, t) })),
        ...accounts
          .filter((a) => !covered.has(domain(a.user)))
          .map((a) => ({ user: a.user, password: a.password, primary: a.name, secondary: a.user })),
      ]);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // SSO only when the instance has an identity provider; after its redirect back, the ID token becomes a session.
  useEffect(() => {
    let cancelled = false;
    void ssoConfig().then((config) => { if (!cancelled) setSsoOffered(!!config); });
    if (!isSsoCallback()) return () => { cancelled = true; };
    void (async () => {
      try {
        const outcome = await ssoCallbackOnce();
        if (cancelled) return;
        if (outcome.kind === 'link-lost') {
          setError(t('security.logins.signInAgain'));
          return;
        }
        const data = outcome.data;
        if (data.ok && typeof data.token === 'string') {
          const session = { ...(data as unknown as Session), sso: true };
          saveSession(session);
          onLoggedIn(session);
          return;
        }
        setError(t(data.error === 'email-not-verified' ? 'login.error.email-not-verified' : data.error === 'linked-logins-off' ? 'errors.linked-logins-off' : 'login.error.sso-failed'));
      } catch {
        if (!cancelled) setError(t('login.error.sso-failed'));
      } finally {
        if (!cancelled) setSsoChecking(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function run(fn: () => Promise<void>) {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error && KNOWN_ERRORS.has(e.message) ? t(`login.error.${e.message}`) : t('login.error.generic'));
    } finally {
      setBusy(false);
    }
  }

  function fail(code: string): never {
    throw new Error(code);
  }

  async function submitLogin(loginEmail: string, loginPassword: string) {
    await run(async () => {
      const data = await post('/auth/login', { email: loginEmail, password: loginPassword });
      // Two-step login on: the code next.
      if (!data.ok && data.error === 'two-factor-code' && typeof data.challenge === 'string') {
        setChallenge(data.challenge);
        setCode('');
        return;
      }
      if (!data.ok && data.error === 'email-unconfirmed') setUnverified(loginEmail);
      if (!data.ok) fail(data.error ?? 'invalid-credentials');
      const session = data as Session;
      saveSession(session);
      onLoggedIn(session);
    });
  }

  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: (th) =>
          th.palette.mode === 'dark'
            ? 'linear-gradient(180deg, #0f172a 0%, #0b1120 320px)'
            : 'linear-gradient(180deg, #eef2fb 0%, #f5f6fa 320px)',
        py: 6,
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 3 }}>
        <ProductMark size={40} sx={{ boxShadow: '0 6px 16px rgba(26,86,219,0.3)', borderRadius: '10px' }} />
        <Typography variant="h5" sx={{ fontWeight: 700 }}>{t('appbar.title')}</Typography>
      </Box>
      {/* Wider than "xs" (444px): the four tabs with icons need room in every language. */}
      <Container maxWidth={false} disableGutters sx={{ maxWidth: 540 }}>
      <Paper elevation={2} sx={{ p: 4, borderRadius: 3 }}>
        <Tabs
          value={mode}
          onChange={(_, v) => {
            setMode(v);
            setError(null);
            setNotice(null);
          }}
          variant="fullWidth"
          sx={{ mb: 3 }}
        >
          <Tab value="login" icon={<LoginIcon />} label={t('login.tab.login')} />
          <Tab value="register" icon={<PersonAddIcon />} label={t('login.tab.register')} />
          <Tab value="invite" icon={<MailIcon />} label={t('login.tab.invite')} />
          <Tab value="reset" icon={<KeyIcon />} label={t('login.tab.reset')} />
        </Tabs>
        {error && <Alert severity="error" sx={{ mb: 2 }} action={unverified ? (
          <Button color="inherit" size="small" disabled={busy} onClick={() => void run(async () => {
            await post('/auth/verify/resend', { email: unverified });
            setUnverified(null);
            setNotice(t('login.verifySent', { email: unverified }));
          })}>{t('login.verifyResend')}</Button>
        ) : undefined}>{error}</Alert>}
        {notice && <Alert severity="success" sx={{ mb: 2 }}>{notice}</Alert>}

        {mode === 'login' && challenge && (
          <Box
            component="form"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                const data = await post('/auth/login/two-factor', { challenge, code });
                if (!data.ok) {
                  if (data.error === 'two-factor-expired') setChallenge(null);
                  fail(data.error ?? 'two-factor-invalid');
                }
                setChallenge(null);
                const session = { ...(data as Session), sso: true };
                saveSession(session);
                onLoggedIn(session);
              });
            }}
            sx={{ display: 'grid', gap: 2 }}
          >
            <Typography variant="body2" color="text.secondary">{t('login.twoFactorHint')}</Typography>
            <TextField
              label={t('twoFactor.codeOrRecovery')}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              size="small"
              autoFocus
              autoComplete="one-time-code"
              inputProps={{ inputMode: /^[0-9 ]*$/.test(code) ? 'numeric' : 'text' }}
            />
            <Button type="submit" variant="contained" disabled={busy || !code.trim()}>{t('login.twoFactorSubmit')}</Button>
            <Button size="small" onClick={() => { setChallenge(null); setError(null); }}>{t('login.twoFactorBack')}</Button>
          </Box>
        )}

        {mode === 'login' && !challenge && (
          <Box
            component="form"
            onSubmit={(e) => {
              e.preventDefault();
              void submitLogin(email, password);
            }}
            sx={{ display: 'grid', gap: 2 }}
          >
            {(ssoOffered || ssoChecking) && (
              <>
                <Button
                  variant="outlined"
                  disabled={busy || ssoChecking}
                  onClick={() => void startSsoLogin().catch(() => setError(t('login.error.sso-failed')))}
                >
                  {ssoChecking ? t('login.ssoChecking') : t('login.ssoButton')}
                </Button>
                <Divider sx={{ '&::before, &::after': { borderColor: 'divider' } }}>
                  <Typography variant="caption" color="text.secondary">{t('login.orLocal')}</Typography>
                </Divider>
              </>
            )}
            <TextField label={t('common.email')} value={email} onChange={(e) => setEmail(e.target.value)} size="small" autoComplete="email" />
            <TextField label={t('login.password')} type="password" value={password} onChange={(e) => setPassword(e.target.value)} size="small" autoComplete="current-password" />
            <Button type="submit" variant="contained" disabled={busy}>{t('login.submit')}</Button>
            {SHOW_DEMO_ACCOUNTS && demoAccounts.length > 0 && (
              <>
                <Divider />
                {/* Picking an account signs in right away. */}
                <TextField
                  select
                  size="small"
                  label={t('login.demoAccounts')}
                  value=""
                  disabled={busy}
                  onChange={(e) => {
                    const account = demoAccounts.find((a) => a.user === e.target.value);
                    if (account) void submitLogin(account.user, account.password);
                  }}
                >
                  {demoAccounts.map((a) => (
                    <MenuItem key={a.user} value={a.user}>
                      {a.primary}
                      <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1 }}>{a.secondary}</Typography>
                    </MenuItem>
                  ))}
                </TextField>
              </>
            )}
          </Box>
        )}

        {mode === 'register' && (
          <Box
            component="form"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                const data = await post('/auth/register', { email, displayName, password });
                if (!data.ok) fail(data.error ?? 'request-failed');
                // The address is proven by the link mailed to it, which signs in.
                if (data.verify) {
                  setMode('login');
                  setNotice(t('login.verifySent', { email }));
                  return;
                }
                const session = { ...(data as Session), sso: true };
                saveSession(session);
                onLoggedIn(session);
              });
            }}
            sx={{ display: 'grid', gap: 2 }}
          >
            <Typography variant="body2" color="text.secondary">
              {t('login.registerHint')}
            </Typography>
            <TextField label={t('login.displayName')} value={displayName} onChange={(e) => setDisplayName(e.target.value)} size="small" autoComplete="name" />
            <TextField label={t('common.email')} value={email} onChange={(e) => setEmail(e.target.value)} size="small" autoComplete="email" />
            <TextField label={t('login.newPasswordMin')} type="password" value={password} onChange={(e) => setPassword(e.target.value)} size="small" autoComplete="new-password" />
            <Button type="submit" variant="contained" disabled={busy}>
              {t('login.registerSubmit')}
            </Button>
          </Box>
        )}

        {mode === 'invite' && (
          <Box
            component="form"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                const data = await post('/auth/invitations/accept', { token, displayName, password });
                if (!data.ok) fail(data.error ?? 'request-failed');
                // A new account: its address is proven by the link mailed to it, which signs in.
                if (data.verify) {
                  setMode('login');
                  setNotice(t('login.verifySent', { email: String(data.email ?? '') }));
                  return;
                }
                // Accepted with an account that has two-step login: it signs in with its code.
                if (data.signInRequired) {
                  setMode('login');
                  setNotice(t('login.inviteSignIn'));
                  return;
                }
                const session = { ...(data as Session), sso: true };
                saveSession(session);
                onLoggedIn(session);
              });
            }}
            sx={{ display: 'grid', gap: 2 }}
          >
            <Typography variant="body2" color="text.secondary">
              {t('login.inviteHint')}
              {SHOW_DEMO_ACCOUNTS && <> {t('login.inviteDemo', { token: DEMO_INVITE_TOKEN, email: 'invited@acme.com' })}</>}
            </Typography>
            <TextField label={t('login.inviteToken')} value={token} onChange={(e) => setToken(e.target.value)} size="small" />
            <TextField label={t('login.displayName')} value={displayName} onChange={(e) => setDisplayName(e.target.value)} size="small" autoComplete="name" />
            <TextField label={t('login.newPasswordMin')} type="password" value={password} onChange={(e) => setPassword(e.target.value)} size="small" autoComplete="new-password" />
            <Button type="submit" variant="contained" disabled={busy}>
              {t('login.inviteSubmit')}
            </Button>
          </Box>
        )}

        {mode === 'reset' && (
          <Box
            component="form"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await post('/auth/reset', { email });
                setNotice(t('login.resetSent'));
              });
            }}
            sx={{ display: 'grid', gap: 2 }}
          >
            <TextField label={t('common.email')} value={email} onChange={(e) => setEmail(e.target.value)} size="small" autoComplete="email" />
            <Button type="submit" variant="contained" disabled={busy}>
              {t('login.resetSubmit')}
            </Button>
          </Box>
        )}
      </Paper>
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 1, mt: 2 }}>
        {LOCALES.map((l) => (
          <Button key={l.code} size="small" disabled={l.code === locale} onClick={() => setLocale(l.code)} sx={{ textTransform: 'none' }}>
            {l.label}
          </Button>
        ))}
        <Tooltip title={themeMode === 'dark' ? t('usermenu.themeLight') : t('usermenu.themeDark')}>
          <IconButton size="small" onClick={toggleMode} aria-label={themeMode === 'dark' ? t('usermenu.themeLight') : t('usermenu.themeDark')}>
            {themeMode === 'dark' ? <LightModeIcon fontSize="small" /> : <DarkModeIcon fontSize="small" />}
          </IconButton>
        </Tooltip>
      </Box>
      <Box sx={{ textAlign: 'center', mt: 1 }}>
        <Button component="a" href={infoUrl(locale)} size="small" sx={{ textTransform: 'none' }}>
          {t('app.moreInfo')}
        </Button>
      </Box>
      </Container>
    </Box>
  );
}
