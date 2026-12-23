import React, { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CssBaseline, ThemeProvider } from '@mui/material';
// The typefaces an organization may pick (Admin settings -> Branding, theme.ts FONT_STACKS), served from the app's
// origin (CSP font-src 'self'); the browser loads a file only when the chosen font needs it. Latin covers de/fr/it/en.
import '@fontsource/lato/latin-400.css';
import '@fontsource/lato/latin-700.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/source-sans-3/latin-400.css';
import '@fontsource/source-sans-3/latin-600.css';
import '@fontsource/source-sans-3/latin-700.css';
import App from './App';
import DemoResetNotice from './DemoResetNotice';
import UpdateNotice from './UpdateNotice';
import ConnectionNotice from './ConnectionNotice';
import { ErrorBoundary } from './ErrorBoundary';
import { I18nProvider } from './i18n';
import { BrandingContext, createAppTheme, DEFAULT_BRANDING_COLORS, ThemeModeContext, type ThemeMode } from './theme';
import type { OrgBranding } from '@apensum/shared/branding';
import { DatePickerLocalization } from './ConfigField';
import { parseEmailChangeHash, parseResetHash, parseVerifyHash } from './resetHash';
import { PLUGIN_PUBLIC_ROUTES } from './plugins';
import { parseLibraryHash } from './libraryHash';
import { parseSiteLoginHash, rememberSiteLogin } from './siteLoginHash';
import { parseMcpConnectHash, rememberMcpConnect } from './mcpConnectHash';

// A plugin's page opened without signing in (e.g. the expenses plugin's phone upload for a QR code).
const publicRoute = PLUGIN_PUBLIC_ROUTES.map((r) => ({ route: r, match: r.match(window.location.hash) })).find((r) => r.match);
const ResetPassword = lazy(() => import('./ResetPassword'));
// The link in a password-reset e-mail opens the page that sets the new password, without signing in.
const passwordReset = parseResetHash(window.location.hash);
// The link in a registration e-mail proves the address and signs in.
const emailVerify = parseVerifyHash(window.location.hash);
const VerifyEmail = lazy(() => import('./VerifyEmail'));
// The link that confirms a new address an organization set for its person.
const emailChange = parseEmailChangeHash(window.location.hash);
const EmailChange = lazy(() => import('./EmailChange'));
// An organization's public library folders (`#/library/<slug>`), without signing in.
const publicLibrary = parseLibraryHash(window.location.hash);
const PublicLibrary = lazy(() => import('./PublicLibrary'));
// A website only for members sent someone to sign in (#/site-login/<name>): kept for after the sign-in (App.tsx),
// and the address goes back to the app's start.
const siteLogin = parseSiteLoginHash(window.location.hash);
if (siteLogin) {
  try { rememberSiteLogin(siteLogin, window.sessionStorage); } catch { /* private browsing */ }
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
}

// An AI client (MCP) sent someone to connect it (#/mcp-connect/<id>): kept for after the sign-in (App.tsx asks which
// organization), and the address goes back to the app's start.
const mcpConnect = parseMcpConnectHash(window.location.hash);
if (mcpConnect) {
  try { rememberMcpConnect(mcpConnect, window.sessionStorage); } catch { /* private browsing */ }
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
}

const THEME_STORAGE_KEY = 'worktime.themeMode';

function loadThemeMode(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch { /* private-browsing etc. */ }
  return 'light';
}

function Root() {
  const [mode, setMode] = useState<ThemeMode>(loadThemeMode);
  const [branding, setBranding] = useState<OrgBranding>({});
  const theme = useMemo(() => createAppTheme(mode, branding), [mode, branding]);
  const brandingCtx = useMemo(() => ({ branding, setBranding }), [branding]);
  // The phone's status bar (installed app, mobile browsers) takes the organization's header color.
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', branding.headerColor ?? DEFAULT_BRANDING_COLORS.headerColor);
  }, [branding.headerColor]);
  const ctx = useMemo(
    () => ({
      mode,
      toggleMode: () => {
        setMode((prev) => {
          const next: ThemeMode = prev === 'light' ? 'dark' : 'light';
          try {
            localStorage.setItem(THEME_STORAGE_KEY, next);
          } catch { /* ignore */ }
          return next;
        });
      },
    }),
    [mode],
  );

  return (
    <ThemeModeContext.Provider value={ctx}>
      <BrandingContext.Provider value={brandingCtx}>
        <ThemeProvider theme={theme}>
          <CssBaseline />
          <I18nProvider>
            <DatePickerLocalization>
              <ErrorBoundary whole>
              {publicRoute ? (
                <Suspense fallback={null}>{publicRoute.route.render(publicRoute.match)}</Suspense>
              ) : publicLibrary ? (
                <Suspense fallback={null}>
                  <PublicLibrary slug={publicLibrary.slug} />
                </Suspense>
              ) : emailVerify ? (
                <Suspense fallback={null}>
                  <VerifyEmail token={emailVerify.token} lang={emailVerify.lang} />
                </Suspense>
              ) : emailChange ? (
                <Suspense fallback={null}>
                  <EmailChange token={emailChange.token} lang={emailChange.lang} />
                </Suspense>
              ) : passwordReset ? (
                <Suspense fallback={null}>
                  <ResetPassword token={passwordReset.token} lang={passwordReset.lang} />
                </Suspense>
              ) : (
                <>
                  <App />
                  <DemoResetNotice />
                  <UpdateNotice />
                  <ConnectionNotice />
                </>
              )}
              </ErrorBoundary>
            </DatePickerLocalization>
          </I18nProvider>
        </ThemeProvider>
      </BrandingContext.Provider>
    </ThemeModeContext.Provider>
  );
}

// Installable app (PWA): public/sw.js caches the app itself for a quick start, never API answers.
// Not in development, where Vite serves changing modules that a cache would only get in the way of.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('Service worker not registered:', err));
  });
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
