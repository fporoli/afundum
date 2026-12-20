import React, { Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { Box, Container, CssBaseline, Paper, ThemeProvider, Typography } from '@mui/material';
import '@fontsource/lato/latin-400.css';
import '@fontsource/lato/latin-700.css';
import { membersPathLanguage, SITE_FONT_STACKS, siteBackgroundRules, siteBackgroundStyle, siteFontFaces, type SiteBackground, type SiteFont } from '@apensum/shared/website';
import { ErrorBoundary } from './ErrorBoundary';
import { I18nProvider, useI18n } from './i18n';
import { createAppTheme } from './theme';
import { DatePickerLocalization } from './ConfigField';
import { PLUGIN_PUBLIC_ROUTES, PLUGIN_SITE_HOMES } from './plugins';
import type { Locale } from './dictionaries';

/**
 * A website's members' page (docs/dev/FEATURES.md "Website", "Members' page"): the edge proxy serves public.html at
 * the site's own address (`www.fc-beispiel.ch/mitglieder`, also `/membres`, `/soci`, `/members`). Only the plugins'
 * public routes run here, never the app. The API names the site's organization and the modules with such a page
 * (`public/site-members`); an address without a route of that organization opens the first one's home
 * (PluginPublicRoute.siteHome). The path gives the language, else the site's. In development, without the proxy:
 * `/public.html?site=<name>` (the site's name) and `&lang=`.
 */
const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';
const LOCALES: readonly string[] = ['de', 'fr', 'it', 'en'];

interface SiteMembers {
  ok: boolean; slug?: string; lang?: string; modules?: string[];
  /** The site's background (`MembersBackground`), drawn behind the page as on the site. */
  background?: { kind: SiteBackground; accent: string; dark: boolean; picture: string | null } | null;
  /** The site's color (the organization's header color) and typefaces, as its pages draw them. */
  look?: { accent: string; text: SiteFont | null; heading: SiteFont | null };
}

/**
 * The site's typefaces on the members' page: their files from the site itself (`/_fonts/`, the same address, which the
 * page's CSP allows), in development from the API; then the page's theme uses their stacks (createAppTheme's `look`).
 */
function loadFonts(look: NonNullable<SiteMembers['look']>, viaApi: boolean): void {
  const faces = siteFontFaces([look.text, look.heading], viaApi ? `${API}/public/site/_fonts/` : '/_fonts/');
  if (!faces.length) return;
  const el = document.createElement('style');
  el.textContent = faces.join('\n');
  document.head.appendChild(el);
}

/**
 * The site's background behind the members' page, as its own pages draw it (`siteBackgroundStyle`, the API's
 * `backgroundCss`, `siteBackgroundRules`): over the whole window, a photo gliding up slower than the page.
 */
function showBackground(bg: NonNullable<SiteMembers['background']>): void {
  // The photos that come with the sites from the API, whatever address the page has (in development none of a site).
  const style = siteBackgroundStyle(bg.kind, bg.accent, { dark: bg.dark, picture: bg.picture, photoUrl: (p) => `${API}/public/site/_photos/${p}.jpg` });
  const el = document.createElement('style');
  // `html body`: above the app's own `body` (CssBaseline), whatever comes later.
  el.textContent = siteBackgroundRules(style, 'html body');
  document.head.appendChild(el);
}

const routeOf = (hash: string) => PLUGIN_PUBLIC_ROUTES.map((r) => ({ route: r, match: r.match(hash) })).find((r) => r.match);

function NotFound() {
  const { t } = useI18n();
  return (
    <Box sx={{ p: 4, textAlign: 'center' }}>
      <Typography color="text.secondary">{t('errors.not-found')}</Typography>
    </Box>
  );
}

async function start() {
  const params = new URLSearchParams(window.location.search);
  const name = params.get('site');
  const query = name ? `name=${encodeURIComponent(name)}` : `host=${encodeURIComponent(window.location.host)}`;
  const site: SiteMembers = await fetch(`${API}/public/site-members?${query}`).then((r) => r.json()).catch(() => ({ ok: false }));
  const asked = params.get('lang');
  const lang = (membersPathLanguage(window.location.pathname) ?? (asked && LOCALES.includes(asked) ? asked : null) ?? (site.lang && LOCALES.includes(site.lang) ? site.lang : null)) as Locale | null;
  if (lang) document.documentElement.lang = lang;

  // Only this site's organization: a route for another one's slug leads to this one's page.
  let found = routeOf(window.location.hash);
  const slugOf = (m: unknown) => (m && typeof m === 'object' && typeof (m as { slug?: unknown }).slug === 'string' ? (m as { slug: string }).slug : null);
  if (site.ok && site.slug && (!found || (slugOf(found.match) !== null && slugOf(found.match) !== site.slug))) {
    const home = PLUGIN_SITE_HOMES.find((h) => site.modules?.includes(h.module));
    if (home) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${home.siteHome(site.slug)}`);
      found = routeOf(window.location.hash);
    } else found = undefined;
  }
  if (!site.ok) found = undefined;
  const bg = site.ok && site.background ? site.background : null;
  if (bg) showBackground(bg);
  const look = site.ok && site.look ? site.look : null;
  if (look) loadFonts(look, !!name);
  const theme = createAppTheme('light', {}, look ? {
    accent: look.accent,
    fontFamily: look.text ? SITE_FONT_STACKS[look.text] : undefined,
    headingFamily: look.heading ? SITE_FONT_STACKS[look.heading] : look.text ? SITE_FONT_STACKS[look.text] : undefined,
  } : {});
  const page = found ? <Suspense fallback={null}>{found.route.render(found.match)}</Suspense> : <NotFound />;

  createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <I18nProvider initial={lang}>
          <DatePickerLocalization>
            <ErrorBoundary whole>
              {/* With a background the page stands on a card, as on the site, so its text stays readable. */}
              {bg ? (
                <Container maxWidth="md" disableGutters sx={{ py: { xs: 0, sm: 3 } }}>
                  <Paper elevation={3} sx={{ borderRadius: { xs: 0, sm: 3 }, overflow: 'hidden', minHeight: { xs: '100vh', sm: 0 } }}>{page}</Paper>
                </Container>
              ) : page}
            </ErrorBoundary>
          </DatePickerLocalization>
        </I18nProvider>
      </ThemeProvider>
    </React.StrictMode>,
  );
}

void start();
