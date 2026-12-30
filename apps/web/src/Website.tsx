import { type ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Autocomplete,
  Box,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  InputAdornment,
  LinearProgress,
  Menu,
  MenuItem,
  Paper,
  Stack,
  Switch,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Tooltip,
  Typography,
  alpha,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import { escapeHtml, renderMarkdown, safeHref, unescapeHtml } from '@apensum/shared/markdown';
import { newsImageId } from '@apensum/shared/news';
import { MAX_FOOTER_LOGO_NAME, MAX_FOOTER_LOGOS, MAX_MENU_GROUP, type FooterLogo, type FooterLogos, SITE_LOOK_COLORS, type SiteDesign, type SiteLook, DEFAULT_FRAME, FRAME_PLACEHOLDERS, MAX_FOOTER_TEXT, MAX_SOCIAL_LINK, SOCIAL_NAMES, SOCIAL_NETWORKS, cleanSocialLink, MAX_PAGES, sitePath, type SiteFooter, MAX_CUSTOM_CSS, MAX_CUSTOM_HTML, frameProblem, MAX_ALBUM_PICTURES, MAX_PICTURE_CAPTION, MAX_HERO_TEXT, MAX_PAGE_BODY, MAX_PAGE_TITLE, SITE_LANGUAGES, SITE_TEMPLATES, MAX_CONTACT_LABEL, blockLine, cleanPagePath, contactParams, contactSpec, type ContactSpec, cleanSiteName, embedLookSegment, type EmbedLook, MEMBERS_PATHS, MEMBERS_TITLES, MAX_MEMBERS_TITLE, SITE_FONTS, SITE_FONT_NAMES, MAX_SEO_DESCRIPTION, MAX_SEO_TITLE, SEO_DESCRIPTION_SHOWN, BAND_COLORS, MAX_BUTTON_TEXT, bandOptions, buttonHref, buttonOf, pageDescription, type BandColor, type BlockParams, deadLinks, parseRedirects, redirectsText, type SiteRedirect, pageParts, pageTree, parentProblem, pathFromTitle, splitTiles, type PageNode, type SiteBackground, type SiteFont, type SiteLanguage, type SiteTemplate } from '@apensum/shared/website';
import { Button } from './Button';
import { EmbedCode } from './EmbedCode';
import { OwnDomainPanel, type OwnDomainInfo } from './OwnDomainPanel';
import { ContactQuestions, questionsIncomplete, questionsOf, typedAnswers } from './ContactQuestions';
import { useI18n } from './i18n';
import { PageHeader } from './components';
import { TranslateIcon, AddIcon, ArticleIcon, BarChartIcon, CodeIcon, PaletteIcon, SettingsIcon, ContentCopyIcon, DeleteIcon, DesktopWindowsIcon, DownloadIcon, EditIcon, ExpandMoreIcon, FormatBoldIcon, FormatItalicIcon, FormatListBulletedIcon, FormatListNumberedIcon, FormatQuoteIcon, ImageIcon, LinkIcon, PublicIcon, SearchIcon, SmartphoneIcon, SwapHorizIcon, TitleIcon, WidgetsIcon } from './icons';
import { insertBlock, insertLink, lineAt, toggleLines, toggleMark, type Edit } from './markdownEdit';
import { useApi } from './useApi';
import { WebsiteViews } from './WebsiteViews';
import { BackgroundPicker } from './WebsiteBackground';
import { apiRequest } from './apiRequest';
import { ApiErrorAlert } from './ApiErrorAlert';
import { errorText } from './errorText';
import { MarkdownHelp } from './MarkdownView';
import { DateInput } from './ConfigField';
import { formatLocaleDate, orgTimeZone } from './localeFormat';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface SitePage { id: string; path: string; title: string; body: string; inMenu: boolean; heroDocumentId: string | null; heroText: string; parentId: string | null; menuGroup?: string; seoTitle: string; seoDescription: string; draft?: boolean; importedFrom?: string | null; /** null: the site's main language. */ language?: SiteLanguage | null; /** The page of the main language it translates. */ translationOf?: string | null }
interface BlockInfo { id: string; names: Record<string, string> }
interface Album { id: string; title: string; day: string; eventId: string | null; pictures: string[]; /** A text per picture (by its id), optional. */ captions?: Record<string, string> }
interface EventInfo { id: string; title: string; startsAt: string }
interface WebsiteData {
  ok: true;
  site: { name: string; title: string; published: boolean; membersOnly: boolean; template: SiteTemplate; language: SiteLanguage; contactEmail: string; customCss: string; customHtml: string; footer: SiteFooter; font: SiteFont | null; headingFont: SiteFont | null; membersMenu: boolean; membersTitle: string; redirects?: SiteRedirect[]; url: string | null; background?: SiteBackground | null; backgroundDocumentId?: string | null; look?: SiteLook | null; hasDesignBefore?: boolean } | null;
  /** The organization's color, which the drawn backgrounds take. */
  accent?: string;
  domain: string | null;
  ownDomainsOn?: boolean;
  ownDomainAllowed?: boolean;
  ownDomain?: OwnDomainInfo | null;
  suggestedName: string;
  orgName: string;
  /** The organization's typeface (Organization settings), the text's where the site picks none. */
  orgFont?: SiteFont | null;
  pages: SitePage[];
  blocks: BlockInfo[];
  /** The blocks other websites may frame (`<site>/_embed/block/<id>`). */
  embeds?: BlockInfo[];
  /** The members' page at the site's address (`<site>/mitglieder`) while a module on has one. */
  membersUrl?: string | null;
  albums: Album[];
  events: EventInfo[];
  /** Bringing the old site along: the last import; whether the AI tidies the pages. */
  import?: ImportState | null;
  importTidies?: boolean;
  /** How many pages a language holds on this installation. */
  maxPages?: number;
}
interface ImportState {
  /** What the old site looks like, once read. */
  design?: SiteDesign | null;
  address: string; status: 'running' | 'done' | 'failed'; step: 'read' | 'pictures' | 'tidy' | 'done';
  pagesFound: number; pagesDone: number; pictures: number; tidied: boolean; error: string | null;
  problems: { address: string; error: string }[]; startedAt: string; finishedAt: string | null;
}

/**
 * "On your own website": what a club with a website of its own shows there, the dates and the blocks other websites
 * may frame (EmbedCode), in a look of their own (accent, typeface, light text: `embedLookSegment`, in the codes'
 * addresses), and the link to the members' page (docs/dev/FEATURES.md "Website", "Embedding").
 */
function OnOtherWebsite({ site, url, embeds, events, membersUrl, accent }: { site: { language: SiteLanguage }; url: string; embeds: BlockInfo[]; events: boolean; membersUrl: string | null; accent: string }) {
  const { t, locale } = useI18n();
  const [copied, setCopied] = useState(false);
  const [look, setLook] = useState<EmbedLook>({ accent: null, font: null, light: false });
  const segment = embedLookSegment(look);
  const piece = (path: string) => `${url}_embed/${segment ? `${segment}/` : ''}${path}`;
  const nameOf = (b: BlockInfo) => b.names[locale] ?? b.names.en ?? b.id;
  return (
    <Accordion disableGutters variant="outlined">
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <Stack direction="row" spacing={1} alignItems="center"><CodeIcon fontSize="small" /><Typography>{t('website.embed.title')}</Typography></Stack>
      </AccordionSummary>
      <AccordionDetails>
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">{t('website.embed.intro')}</Typography>
          {membersUrl && (
            <Box sx={{ display: 'grid', gap: 0.5 }}>
              <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
                <TextField label={t('website.embed.members')} value={membersUrl} size="small" fullWidth
                  slotProps={{ htmlInput: { readOnly: true, spellCheck: false, style: { fontFamily: 'monospace', fontSize: 12 } } }} onFocus={(e) => e.target.select()} />
                <Tooltip title={copied ? t('website.embed.copied') : t('website.embed.copyLink')}>
                  <IconButton aria-label={t('website.embed.copyLink')} onClick={() => void navigator.clipboard.writeText(membersUrl).then(() => setCopied(true), () => setCopied(false))}>
                    <ContentCopyIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              </Box>
              <Typography variant="caption" color="text.secondary">{t('website.embed.membersHint', { title: MEMBERS_TITLES[site.language] })}</Typography>
            </Box>
          )}
          {(events || embeds.length > 0) && (
            <Box sx={{ display: 'grid', gap: 1 }}>
              <Typography variant="subtitle2">{t('website.embed.look')}</Typography>
              <Typography variant="body2" color="text.secondary">{t('website.embed.lookHint')}</Typography>
              <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap>
                <FormControlLabel control={<Switch checked={look.accent !== null} onChange={(e) => setLook({ ...look, accent: e.target.checked ? accent : null })} />} label={t('website.embed.ownColor')} />
                {look.accent !== null && (
                  <TextField type="color" size="small" label={t('website.embed.color')} value={look.accent} onChange={(e) => setLook({ ...look, accent: e.target.value.toLowerCase() })} sx={{ width: 110 }} />
                )}
                <TextField select size="small" label={t('website.embed.font')} value={look.font ?? ''} onChange={(e) => setLook({ ...look, font: (e.target.value || null) as SiteFont | null })} sx={{ minWidth: 200 }}>
                  <MenuItem value="">{t('website.embed.fontSite')}</MenuItem>
                  {SITE_FONTS.map((f) => <MenuItem key={f} value={f}>{SITE_FONT_NAMES[f]}</MenuItem>)}
                </TextField>
                <FormControlLabel control={<Switch checked={look.light} onChange={(e) => setLook({ ...look, light: e.target.checked })} />} label={t('website.embed.light')} />
              </Stack>
            </Box>
          )}
          {events && <EmbedCode label={t('website.embed.events')} hint={t('website.embed.eventsHint')} src={piece('events')} title={t('website.embed.eventsTitle')} height={700} />}
          {embeds.map((b) => (
            <EmbedCode key={b.id} label={t('website.embed.block', { name: nameOf(b) })} hint={t('website.embed.blockHint')} src={piece(`block/${b.id}`)} title={nameOf(b)} height={900} />
          ))}
        </Stack>
      </AccordionDetails>
    </Accordion>
  );
}

/**
 * The organization's website (module "website", docs/dev/FEATURES.md "Website"): its address (a subdomain), title and
 * whether it is online; its pages in order, each Markdown with pictures and blocks (`[[events]]`: dates marked for
 * the website, public documents, a module's such as the club's sign-up button). The site is served by the API
 * (public-site.controller.ts) at <name>.<domain>.
 */
/** The editor's tabs: what the site says, how it looks, where and to whom it is shown, who came. */
const WEBSITE_TABS = [
  { id: 'content', icon: <ArticleIcon fontSize="small" /> },
  { id: 'design', icon: <PaletteIcon fontSize="small" /> },
  { id: 'settings', icon: <SettingsIcon fontSize="small" /> },
  { id: 'visits', icon: <BarChartIcon fontSize="small" /> },
] as const;
type WebsiteTab = (typeof WEBSITE_TABS)[number]['id'];

function websiteTabFromHash(): WebsiteTab {
  const wanted = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.hash.split('?')[1] ?? '').get('tab');
  return WEBSITE_TABS.find((x) => x.id === wanted)?.id ?? 'content';
}

export default function Website({ orgId, authHeaders }: { orgId: string; authHeaders: () => Promise<Record<string, string>> }) {
  const [tab, setTab] = useState<WebsiteTab>(websiteTabFromHash);
  useEffect(() => {
    const onHash = () => setTab(websiteTabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  function openTab(next: WebsiteTab) {
    setTab(next);
    // The tab in the address, so a reload or a shared link opens it again.
    const [path] = window.location.hash.split('?');
    window.history.replaceState(null, '', next === 'content' ? path : `${path}?tab=${next}`);
  }
  const { t, locale } = useI18n();
  const base = `${API}/organizations/${orgId}/website`;
  const { data, error, errorRef, loading, reload, clearError } = useApi<WebsiteData>(base, authHeaders, { live: ['website_imports'] });
  const [settings, setSettings] = useState<{ name: string; title: string; published: boolean; membersOnly: boolean; template: SiteTemplate; language: SiteLanguage; contactEmail: string; customCss: string; customHtml: string; footer: SiteFooter; font: SiteFont | null; headingFont: SiteFont | null; membersMenu: boolean; membersTitle: string; background: SiteBackground | null; look: SiteLook | null } | null>(null);
  // The own background picture: uploaded at once, kept here so the unsaved settings stay.
  const [backgroundPicture, setBackgroundPicture] = useState<string | null>(null);
  const [album, setAlbum] = useState<Album | null>(null);
  const [editing, setEditing] = useState<SitePage | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  // The form starts from what is stored (or a proposal from the organization's slug and name).
  useEffect(() => {
    if (!data) return;
    setSettings(data.site ? { name: data.site.name, title: data.site.title, published: data.site.published, membersOnly: data.site.membersOnly ?? false, template: data.site.template, language: data.site.language, contactEmail: data.site.contactEmail, customCss: data.site.customCss, customHtml: data.site.customHtml, footer: data.site.footer, font: data.site.font ?? null, headingFont: data.site.headingFont ?? null, membersMenu: data.site.membersMenu ?? true, membersTitle: data.site.membersTitle ?? '', background: data.site.background ?? null, look: data.site.look ?? null }
      : { name: data.suggestedName, title: data.orgName, published: false, membersOnly: false, template: 'classic', language: (SITE_LANGUAGES as readonly string[]).includes(locale.slice(0, 2)) ? locale.slice(0, 2) as SiteLanguage : 'de', contactEmail: '', customCss: '', customHtml: '', footer: { text: '', links: {}, imprint: null }, font: null, headingFont: null, membersMenu: true, membersTitle: '', background: null, look: null });
    setBackgroundPicture(data.site?.backgroundDocumentId ?? null);
  }, [data]);

  async function send(url: string, method: 'POST' | 'PUT' | 'DELETE', body?: unknown): Promise<boolean> {
    setBusy(true);
    setFailure(null);
    try {
      const res = await apiRequest<{ ok: true }>(url, { method, headers: await authHeaders(), body });
      if (!res.ok) {
        const key = `website.error.${res.error}`;
        setFailure(t(key) === key ? errorText(t, res) : t(key));
        return false;
      }
      await reload();
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function saveSettings() {
    if (!settings) return;
    if (await send(base, 'PUT', { ...settings, footer: { ...settings.footer, logos: settings.footer.logos ?? null } })) {
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    }
  }

  /** Moves a page before or after its neighbour of the same level (subpages stay under their page), in its language. */
  async function move(page: SitePage, by: -1 | 1) {
    // Each language's pages together (the drafts apart), as the site draws them; the order sent holds every page.
    const groups = new Map<string, SitePage[]>();
    for (const p of data?.pages ?? []) {
      const key = `${p.draft ? 'draft' : 'live'}/${p.language ?? ''}`;
      groups.set(key, [...(groups.get(key) ?? []), p]);
    }
    const ids = [...groups.values()].flatMap((g) => treeOrder(g).map((o) => o.page.id));
    const order = treeOrder([...groups.values()].find((g) => g.some((p) => p.id === page.id)) ?? []);
    const siblings = order.filter((p) => p.level === levelOf(page, order) && (p.page.parentId ?? null) === (levelOf(page, order) ? page.parentId : null)).map((p) => p.page);
    const at = siblings.findIndex((p) => p.id === page.id);
    const other = siblings[at + by];
    if (!other) return;
    // Swap the two (each with its subpages) in the tree's order.
    const block = (p: SitePage) => order.filter((o) => o.page.id === p.id || o.page.parentId === p.id).map((o) => o.page.id);
    const a = block(by < 0 ? other : page);
    const b = block(by < 0 ? page : other);
    ids.splice(ids.indexOf(a[0]), a.length + b.length, ...b, ...a);
    await send(`${base}/pages-order`, 'PUT', { ids });
  }

  async function removePage(p: SitePage) {
    if (!window.confirm(t('website.page.confirmDelete', { title: p.title }))) return;
    await send(`${base}/pages/${p.id}`, 'DELETE');
  }

  const nameOk = settings ? cleanSiteName(settings.name) !== null : false;
  const linksOk = settings ? SOCIAL_NETWORKS.every((n) => cleanSocialLink(settings.footer.links[n] ?? '') !== null) : true;
  const setFooter = (footer: Partial<SiteFooter>) => settings && setSettings({ ...settings, footer: { ...settings.footer, ...footer } });
  const all = data?.pages ?? [];
  // The site's pages; the drafts of an import are shown apart until they are published.
  const pages = useMemo(() => all.filter((p) => !p.draft), [all]);
  const drafts = useMemo(() => all.filter((p) => p.draft), [all]);
  const titlesByPath = useMemo(() => new Map(pages.map((p) => [sitePath(p.language, p.path), p.title])), [pages]);
  const mainLanguage = data?.site?.language ?? 'de';
  // The languages the site has pages in, its main one first; the list shows one of them.
  const languages = useMemo(() => languagesOf(pages), [pages]);
  const [shownLanguage, setShownLanguage] = useState<SiteLanguage | null>(null);
  const language = languages.includes(shownLanguage) ? shownLanguage : null;
  const [find, setFind] = useState('');
  const [allRows, setAllRows] = useState(false);
  const inLanguage = useMemo(() => pages.filter((p) => (p.language ?? null) === language), [pages, language]);
  const tree = useMemo(() => treeOrder(inLanguage), [inLanguage]);
  const wanted = find.trim().toLowerCase();
  const matches = wanted ? tree.filter(({ page: p }) => p.title.toLowerCase().includes(wanted) || p.path.includes(wanted)) : tree;
  const rows = allRows ? matches : matches.slice(0, ROWS_AT_FIRST);
  // Links of the pages that lead to no page and no redirect.
  const dead = useMemo(() => {
    const byPage = new Map<string, string[]>();
    for (const d of deadLinks(pages.map((p) => ({ id: p.id, path: sitePath(p.language, p.path), body: p.body })), data?.site?.redirects ?? [])) byPage.set(d.pageId, [...(byPage.get(d.pageId) ?? []), d.link]);
    return byPage;
  }, [pages, data?.site?.redirects]);

  return (
    <Stack spacing={2}>
      <PageHeader title={t('website.title')} subtitle={t('website.subtitle')} />
      {/* Below the title, on every tab: the published site in a new tab. */}
      {data?.site?.published && data.site.url && (
        <Box>
          <Button startIcon={<PublicIcon />} href={data.site.url} target="_blank" rel="noopener">{t('website.open')}</Button>
        </Box>
      )}
      <ApiErrorAlert error={error} errorRef={errorRef} onRetry={() => void reload()} onClose={clearError} />
      {failure && <Alert severity="error" onClose={() => setFailure(null)}>{failure}</Alert>}
      {loading && !data && <LinearProgress />}

      {data && (
        <Tabs value={tab} onChange={(_, v) => openTab(v)} variant="scrollable" allowScrollButtonsMobile sx={{ borderBottom: 1, borderColor: 'divider' }}>
          {WEBSITE_TABS.filter((x) => x.id !== 'visits' || data.site).map((x) => (
            <Tab key={x.id} value={x.id} icon={x.icon} iconPosition="start" label={t(`website.tab.${x.id}`)} sx={{ minHeight: 48 }} />
          ))}
        </Tabs>
      )}

      {tab === 'settings' && data && settings && (
        <Paper sx={{ p: 2 }}>
          <Stack spacing={2}>
            {!data.domain && <Alert severity="info">{t('website.noDomain')}</Alert>}
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                label={t('website.name')}
                value={settings.name}
                onChange={(e) => setSettings({ ...settings, name: e.target.value.toLowerCase() })}
                error={!!settings.name && !nameOk}
                helperText={settings.name && !nameOk ? t('website.nameHint') : ' '}
                slotProps={{ input: { endAdornment: data.domain ? <InputAdornment position="end">.{data.domain === 'localhost' ? 'localhost' : data.domain}</InputAdornment> : undefined } }}
                sx={{ flex: 1 }}
              />
              <TextField label={t('website.siteTitle')} value={settings.title} onChange={(e) => setSettings({ ...settings, title: e.target.value })}
                slotProps={{ htmlInput: { maxLength: MAX_PAGE_TITLE } }} helperText=" " sx={{ flex: 1 }} />
              <TextField select label={t('website.language')} value={settings.language} onChange={(e) => setSettings({ ...settings, language: e.target.value as SiteLanguage })}
                helperText={t('website.languageHint')} sx={{ minWidth: 160 }}>
                {SITE_LANGUAGES.map((l) => <MenuItem key={l} value={l}>{new Intl.DisplayNames([l], { type: 'language' }).of(l)}</MenuItem>)}
              </TextField>
            </Stack>
            {data.blocks.some((b) => b.id === 'contact') && (
              <TextField label={t('website.contactEmail')} type="email" value={settings.contactEmail} onChange={(e) => setSettings({ ...settings, contactEmail: e.target.value })}
                helperText={t('website.contactEmailHint')} slotProps={{ htmlInput: { maxLength: 254 } }} />
            )}
            {data.membersUrl && (
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ sm: 'flex-start' }}>
                <FormControlLabel sx={{ pt: { sm: 1 } }} control={<Switch checked={settings.membersMenu} onChange={(e) => setSettings({ ...settings, membersMenu: e.target.checked })} />}
                  label={t('website.membersMenu')} />
                <TextField label={t('website.membersTitle')} value={settings.membersTitle} disabled={!settings.membersMenu} sx={{ flex: 1 }}
                  placeholder={MEMBERS_TITLES[settings.language]} onChange={(e) => setSettings({ ...settings, membersTitle: e.target.value })}
                  helperText={t('website.membersMenuHint', { path: `/${MEMBERS_PATHS[settings.language]}` })}
                  slotProps={{ htmlInput: { maxLength: MAX_MEMBERS_TITLE } }} />
              </Stack>
            )}
            <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap>
              <FormControlLabel control={<Switch checked={settings.published} onChange={(e) => setSettings({ ...settings, published: e.target.checked })} />}
                label={settings.published ? t('website.published') : t('website.unpublished')} />
              <FormControlLabel control={<Switch checked={settings.membersOnly} onChange={(e) => setSettings({ ...settings, membersOnly: e.target.checked })} />}
                label={t('website.membersOnly')} />
              <Box sx={{ flex: 1 }} />
              <Button variant="contained" disabled={busy || !nameOk || !linksOk || frameProblem(settings.customHtml) !== null} onClick={() => void saveSettings()}>{saved ? t('website.saved') : t('website.save')}</Button>
            </Stack>
            <Typography variant="body2" color="text.secondary">{settings.membersOnly ? t('website.membersOnlyHint') : t('website.publicHint')}</Typography>
            {data.site?.url && <Typography variant="body2" color="text.secondary" sx={{ wordBreak: 'break-all' }}>{data.site.url}</Typography>}
            {data.site?.url && data.site.published && (data.membersUrl || !data.site.membersOnly) && (
              <OnOtherWebsite site={data.site} url={data.site.url} embeds={data.site.membersOnly ? [] : data.embeds ?? []}
                events={!data.site.membersOnly && data.blocks.some((b) => b.id === 'events')} membersUrl={data.membersUrl ?? null} accent={data.accent ?? '#1a7f6e'} />
            )}
            {data.site && data.ownDomainsOn && <OwnDomainPanel base={base} authHeaders={authHeaders} info={data.ownDomain ?? null} allowed={data.ownDomainAllowed !== false} onChanged={reload} />}
            {data.site && <RedirectsPanel redirects={data.site.redirects ?? []} busy={busy} onSave={(text) => send(`${base}/redirects`, 'PUT', { text })} />}
          </Stack>
        </Paper>
      )}

      {tab === 'design' && data && settings && (
        <Paper sx={{ p: 2 }}>
          <Stack spacing={2}>
            <Typography variant="subtitle2">{t('website.template')}</Typography>
            <Box role="radiogroup" aria-label={t('website.template')} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 2 }}>
              {SITE_TEMPLATES.map((tpl) => (
                <TemplateCard key={tpl} template={tpl} selected={settings.template === tpl} onSelect={() => setSettings({ ...settings, template: tpl })} />
              ))}
            </Box>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              {(['font', 'headingFont'] as const).map((which) => (
                <TextField key={which} select label={t(which === 'font' ? 'website.font.text' : 'website.font.heading')} value={settings[which] ?? ''} sx={{ flex: 1 }}
                  onChange={(e) => setSettings({ ...settings, [which]: (e.target.value || null) as SiteFont | null })}
                  helperText={which === 'font' ? t('website.font.hint') : ' '} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
                  <MenuItem value="">{which === 'font' && data.orgFont ? t('website.font.org', { font: SITE_FONT_NAMES[data.orgFont] }) : t('website.font.design')}</MenuItem>
                  {SITE_FONTS.map((f) => <MenuItem key={f} value={f}>{SITE_FONT_NAMES[f]}</MenuItem>)}
                </TextField>
              ))}
            </Stack>
            {(settings.look || data.site?.hasDesignBefore) && (
              <LookPanel look={settings.look} onChange={(look) => setSettings({ ...settings, look })} busy={busy}
                onRestore={data.site?.hasDesignBefore ? () => { if (window.confirm(t('website.look.confirmRestore'))) void send(`${base}/design/restore`, 'POST', {}); } : null} />
            )}
            <BackgroundPicker value={settings.background} onChange={(background) => setSettings({ ...settings, background })}
              accent={settings.look?.accent ?? data.accent ?? '#1a7f6e'} dark={settings.template === 'dark'} picture={backgroundPicture} onPicture={setBackgroundPicture}
              base={data.site ? base : null} authHeaders={authHeaders} disabled={busy} />
            <Accordion variant="outlined" disableGutters>
              <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                <Stack direction="row" spacing={1} alignItems="center"><ArticleIcon fontSize="small" /><Typography>{t('website.footer')}</Typography></Stack>
              </AccordionSummary>
              <AccordionDetails>
                <Stack spacing={2}>
                  <Typography variant="body2" color="text.secondary">{t('website.footer.hint')}</Typography>
                  <TextField label={t('website.footer.text')} multiline minRows={3} maxRows={10} value={settings.footer.text}
                    onChange={(e) => setFooter({ text: e.target.value })} helperText={t('website.footer.textHint')}
                    slotProps={{ htmlInput: { maxLength: MAX_FOOTER_TEXT } }} />
                  <FooterLogosPanel value={settings.footer.logos ?? null} base={data.site ? base : null} authHeaders={authHeaders}
                    onChange={(logos) => setFooter({ logos: logos ?? undefined })} />
                  <Typography variant="subtitle2">{t('website.footer.links')}</Typography>
                  <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, columnGap: 2, rowGap: 0.5 }}>
                    {SOCIAL_NETWORKS.map((n) => {
                      const value = settings.footer.links[n] ?? '';
                      const bad = cleanSocialLink(value) === null;
                      return (
                        <TextField key={n} label={SOCIAL_NAMES[n]} value={value} placeholder={`https://${n}.com/…`}
                          onChange={(e) => setFooter({ links: { ...settings.footer.links, [n]: e.target.value } })}
                          error={bad} helperText={bad ? t('website.footer.linkHint') : ' '}
                          slotProps={{ htmlInput: { maxLength: MAX_SOCIAL_LINK, inputMode: 'url', spellCheck: false } }} />
                      );
                    })}
                  </Box>
                  <TextField select label={t('website.footer.imprint')} value={settings.footer.imprint ?? ''}
                    onChange={(e) => setFooter({ imprint: e.target.value || null })} helperText={t('website.footer.imprintHint')}>
                    <MenuItem value="">{t('website.footer.imprintNone')}</MenuItem>
                    {pages.filter((p) => p.path !== '' && !p.language).map((p) => <MenuItem key={p.id} value={p.path}>{p.title} (/{p.path})</MenuItem>)}
                  </TextField>
                </Stack>
              </AccordionDetails>
            </Accordion>
            <Accordion variant="outlined" disableGutters defaultExpanded={!!(settings.customCss || settings.customHtml)}>
              <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                <Stack direction="row" spacing={1} alignItems="center"><CodeIcon fontSize="small" /><Typography>{t('website.own')}</Typography></Stack>
              </AccordionSummary>
              <AccordionDetails>
                <Stack spacing={2}>
                  <Typography variant="body2" color="text.secondary">{t('website.own.hint')}</Typography>
                  <TextField label={t('website.own.css')} multiline minRows={6} maxRows={24} value={settings.customCss}
                    onChange={(e) => setSettings({ ...settings, customCss: e.target.value })} helperText={t('website.own.cssHint')}
                    slotProps={{ htmlInput: { maxLength: MAX_CUSTOM_CSS, spellCheck: false, style: { fontFamily: 'monospace', fontSize: 13 } } }} />
                  <Stack direction="row" alignItems="center" spacing={1}>
                    <Typography variant="subtitle2" sx={{ flex: 1 }}>{t('website.own.html')}</Typography>
                    <Button size="small" disabled={!!settings.customHtml.trim()} onClick={() => setSettings({ ...settings, customHtml: DEFAULT_FRAME })}>{t('website.own.start')}</Button>
                    <Button size="small" disabled={!settings.customHtml.trim()} onClick={() => setSettings({ ...settings, customHtml: '' })}>{t('website.own.reset')}</Button>
                  </Stack>
                  <TextField multiline minRows={6} maxRows={24} value={settings.customHtml} placeholder={t('website.own.htmlEmpty')}
                    onChange={(e) => setSettings({ ...settings, customHtml: e.target.value })}
                    error={frameProblem(settings.customHtml) !== null}
                    helperText={frameProblem(settings.customHtml) ? t(`website.error.${frameProblem(settings.customHtml)}`) : t('website.own.htmlHint', { placeholders: FRAME_PLACEHOLDERS.map((p) => `{{${p}}}`).join(' ') })}
                    slotProps={{ htmlInput: { maxLength: MAX_CUSTOM_HTML, spellCheck: false, style: { fontFamily: 'monospace', fontSize: 13 } } }} />
                </Stack>
              </AccordionDetails>
            </Accordion>
            <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap>
              <Box sx={{ flex: 1 }} />
              <Button variant="contained" disabled={busy || !nameOk || !linksOk || frameProblem(settings.customHtml) !== null} onClick={() => void saveSettings()}>{saved ? t('website.saved') : t('website.save')}</Button>
            </Stack>
          </Stack>
        </Paper>
      )}

      {tab === 'visits' && (
        data?.site && <WebsiteViews base={base} authHeaders={authHeaders} titles={titlesByPath} />
      )}

      {tab === 'content' && (
        <>
      {data && (
        <Paper sx={{ p: 2 }}>
          <Stack direction="row" alignItems="center" sx={{ mb: 1 }}>
            <Typography variant="h6" sx={{ flex: 1 }}>{t('website.pages')}</Typography>
            <Button startIcon={<AddIcon />} variant="contained" disabled={busy}
              onClick={() => setEditing({ id: '', language, translationOf: null, path: '', title: inLanguage.length ? '' : t('website.page.homeTitle'), body: '', inMenu: true, heroDocumentId: null, heroText: '', parentId: null, seoTitle: '', seoDescription: '' })}>
              {t('website.page.new')}
            </Button>
          </Stack>
          {busy && <LinearProgress />}
          {languages.length > 1 && (
            <Tabs value={language ?? ''} onChange={(_, v: string) => { setShownLanguage(v ? v as SiteLanguage : null); setAllRows(false); }} variant="scrollable" allowScrollButtonsMobile sx={{ mb: 1 }}>
              {languages.map((l) => (
                <Tab key={l ?? ''} value={l ?? ''} icon={<TranslateIcon fontSize="small" />} iconPosition="start" sx={{ minHeight: 40 }}
                  label={`${languageName(l ?? mainLanguage, locale)} (${pages.filter((p) => (p.language ?? null) === l).length})`} />
              ))}
            </Tabs>
          )}
          {inLanguage.length > ROWS_AT_FIRST / 2 && (
            <TextField size="small" fullWidth label={t('website.pages.find')} value={find} onChange={(e) => setFind(e.target.value)} sx={{ mb: 1 }} />
          )}
          {pages.length === 0 ? (
            <Typography color="text.secondary">{t('website.page.none')}</Typography>
          ) : (
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>{t('website.page.title')}</TableCell>
                    <TableCell>{t('website.page.path')}</TableCell>
                    <TableCell />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {rows.map(({ page: p, level, first, last }) => (
                    <TableRow key={p.id} hover>
                      <TableCell sx={{ pl: level ? 5 : undefined }}>
                        {level ? '↳ ' : ''}{p.title}
                        {p.path === '' && <Chip size="small" label={t('website.page.home')} sx={{ ml: 1 }} />}
                        {!p.inMenu && p.path !== '' && <Chip size="small" variant="outlined" label={t('website.page.hidden')} sx={{ ml: 1 }} />}
                        {language && !p.translationOf && <Chip size="small" variant="outlined" label={t('website.page.untranslated')} sx={{ ml: 1 }} />}
                        {dead.has(p.id) && (
                          <Tooltip title={t('website.deadLinksHint', { links: dead.get(p.id)!.join(', ') })}>
                            <Chip size="small" color="warning" variant="outlined" label={t('website.deadLinks')} sx={{ ml: 1 }} />
                          </Tooltip>
                        )}
                      </TableCell>
                      <TableCell sx={{ fontFamily: 'monospace' }}>/{sitePath(p.language, p.path)}</TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                        <Tooltip title={t('website.page.up')}><span><IconButton size="small" aria-label={t('website.page.up')} disabled={busy || first} onClick={() => void move(p, -1)}>↑</IconButton></span></Tooltip>
                        <Tooltip title={t('website.page.down')}><span><IconButton size="small" aria-label={t('website.page.down')} disabled={busy || last} onClick={() => void move(p, 1)}>↓</IconButton></span></Tooltip>
                        <Tooltip title={t('website.page.edit')}><IconButton size="small" aria-label={t('website.page.edit')} onClick={() => setEditing(p)}><EditIcon fontSize="small" /></IconButton></Tooltip>
                        <Tooltip title={t('website.page.delete')}><IconButton size="small" aria-label={t('website.page.delete')} disabled={busy} onClick={() => void removePage(p)}><DeleteIcon fontSize="small" /></IconButton></Tooltip>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
          {matches.length > rows.length && (
            <Button size="small" sx={{ mt: 1 }} onClick={() => setAllRows(true)}>{t('website.pages.showAll', { n: String(matches.length) })}</Button>
          )}
        </Paper>
      )}

      {data && (
        <Paper sx={{ p: 2 }}>
          <Stack direction="row" alignItems="center" sx={{ mb: 1 }}>
            <Box sx={{ flex: 1 }}>
              <Typography variant="h6">{t('website.albums')}</Typography>
              <Typography variant="body2" color="text.secondary">{t('website.albums.hint')}</Typography>
            </Box>
            <Button startIcon={<AddIcon />} disabled={busy}
              onClick={() => setAlbum({ id: '', title: '', day: new Intl.DateTimeFormat('sv-SE', { timeZone: orgTimeZone() }).format(new Date()), eventId: null, pictures: [] })}>
              {t('website.album.new')}
            </Button>
          </Stack>
          {data.albums.length === 0 ? (
            <Typography color="text.secondary">{t('website.album.none')}</Typography>
          ) : (
            <TableContainer>
              <Table size="small">
                <TableBody>
                  {data.albums.map((a) => (
                    <TableRow key={a.id} hover sx={{ cursor: 'pointer' }} onClick={() => setAlbum(a)}>
                      <TableCell>{a.title}</TableCell>
                      <TableCell>{formatLocaleDate(a.day, locale)}</TableCell>
                      <TableCell>{t('website.album.pictures', { n: String(a.pictures.length) })}</TableCell>
                      <TableCell align="right"><IconButton size="small" aria-label={t('website.album.edit')}><EditIcon fontSize="small" /></IconButton></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Paper>
      )}

      {data?.site && (
        <ImportPanel state={data.import ?? null} drafts={drafts} livePages={pages.length} tidies={!!data.importTidies} busy={busy}
          mainLanguage={mainLanguage} maxPages={data.maxPages ?? MAX_PAGES}
          onStart={(address, options) => send(`${base}/import`, 'POST', { address, ...options })}
          onPublish={(replace) => send(`${base}/import/publish`, 'POST', { replace })}
          onDiscard={() => send(`${base}/import`, 'DELETE')}
          onEdit={setEditing} onRemove={(p) => void removePage(p)} />
      )}
        </>
      )}

      {album && data && (
        <AlbumDialog album={album} events={data.events} base={base} authHeaders={authHeaders} onClose={() => { setAlbum(null); void reload(); }} />
      )}

      {editing && data && (
        <PageDialog
          page={editing}
          pages={editing.draft ? drafts : pages}
          blocks={data.blocks}
          base={base}
          authHeaders={authHeaders}
          mainLanguage={mainLanguage}
          isFirst={pages.length === 0}
          address={data.site?.url ?? null}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); void reload(); }}
        />
      )}
    </Stack>
  );
}

/** The rows a list of pages shows at first (an imported site may have hundreds). */
const ROWS_AT_FIRST = 60;

/** The languages of some pages, the site's main one (null) first. */
function languagesOf(pages: readonly SitePage[]): (SiteLanguage | null)[] {
  return [null, ...SITE_LANGUAGES.filter((l) => pages.some((p) => p.language === l))];
}

/** A language's name as the app's language writes it. */
function languageName(language: SiteLanguage, locale: string): string {
  return new Intl.DisplayNames([locale], { type: 'language' }).of(language) ?? language;
}

/** Where a page stands: under another (1) or on its own (0), as the site's menu takes it (`siteMenu`). */
function levelOf(page: SitePage, order: { page: SitePage; level: number }[]): number {
  return order.find((o) => o.page.id === page.id)?.level ?? 0;
}

/**
 * The pages as the editor lists them: each page on its own in its order, the pages under it right after it (one
 * level; a page whose parent is gone or itself under one stands on its own); first and last among its level's.
 */
function treeOrder(pages: SitePage[]): { page: SitePage; level: number; first: boolean; last: boolean }[] {
  const isTop = (p: SitePage) => !p.parentId || !pages.some((q) => q.id === p.parentId && !q.parentId && q.path !== '') || p.path === '';
  const tops = pages.filter(isTop);
  const out: { page: SitePage; level: number; first: boolean; last: boolean }[] = [];
  tops.forEach((top, i) => {
    out.push({ page: top, level: 0, first: i === 0, last: i === tops.length - 1 });
    const kids = pages.filter((p) => !isTop(p) && p.parentId === top.id);
    kids.forEach((k, j) => out.push({ page: k, level: 1, first: j === 0, last: j === kids.length - 1 }));
  });
  return out;
}

/**
 * Bringing the old site along (website-import.service.ts): its address, the import as it goes, the drafts it made
 * (each opens like a page), what could not be brought along, publishing them (in place of the pages or beside them)
 * or discarding them.
 */
function ImportPanel({ state, drafts, livePages, tidies, busy, mainLanguage, maxPages, onStart, onPublish, onDiscard, onEdit, onRemove }: {
  state: ImportState | null; drafts: SitePage[]; livePages: number; tidies: boolean; busy: boolean; mainLanguage: SiteLanguage; maxPages: number;
  onStart: (address: string, options: { languages: boolean; tidy: boolean; design: boolean }) => Promise<boolean>; onPublish: (replace: boolean) => Promise<boolean>; onDiscard: () => Promise<boolean>;
  onEdit: (p: SitePage) => void; onRemove: (p: SitePage) => void;
}) {
  const { t, locale } = useI18n();
  const [withLanguages, setWithLanguages] = useState(true);
  const [tidy, setTidy] = useState(true);
  const [design, setDesign] = useState(true);
  const [allRows, setAllRows] = useState(false);
  const [address, setAddress] = useState(state?.address ?? '');
  const [publishing, setPublishing] = useState(false);
  const [replace, setReplace] = useState(true);
  const running = state?.status === 'running';
  // Each language's drafts together, the main one's first.
  const tree = useMemo(() => languagesOf(drafts).flatMap((l) => treeOrder(drafts.filter((p) => (p.language ?? null) === l))), [drafts]);
  const rows = allRows ? tree : tree.slice(0, ROWS_AT_FIRST);
  const progress = !state || !running ? null
    : state.step === 'read' ? { text: t('website.import.reading', { done: state.pagesDone, found: Math.max(state.pagesFound, state.pagesDone) }), value: null }
    : state.step === 'pictures' ? { text: t('website.import.pictures', { n: state.pictures }), value: null }
    : { text: t('website.import.tidying', { done: state.pagesDone, total: drafts.length }), value: drafts.length ? (100 * state.pagesDone) / drafts.length : 0 };
  const problemText = (code: string) => {
    const key = `website.error.${code}`;
    return t(key) === key ? errorText(t, { error: code }) : t(key, { max: String(maxPages) });
  };
  return (
    <Paper sx={{ p: 2 }}>
      <Stack spacing={2}>
        <Box>
          <Typography variant="h6">{t('website.import.title')}</Typography>
          <Typography variant="body2" color="text.secondary">{t('website.import.hint', { max: String(maxPages) })} {tidies ? t('website.import.ai') : t('website.import.noAi')}</Typography>
        </Box>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'flex-start' }}>
          <TextField size="small" fullWidth label={t('website.import.address')} placeholder="www.mein-verein.ch" value={address} disabled={running}
            onChange={(e) => setAddress(e.target.value)} slotProps={{ htmlInput: { inputMode: 'url', spellCheck: false, maxLength: 2000 } }}
            helperText={drafts.length && !running ? t('website.import.again') : ' '} />
          <Button variant={drafts.length ? 'outlined' : 'contained'} startIcon={<DownloadIcon />} disabled={busy || running || !address.trim()}
            onClick={() => void onStart(address.trim(), { languages: withLanguages, tidy, design })} sx={{ flexShrink: 0, mt: { sm: '4px' } }}>{t('website.import.start')}</Button>
        </Stack>
        <Stack direction="row" flexWrap="wrap" useFlexGap sx={{ mt: '0 !important' }}>
          <FormControlLabel control={<Switch checked={withLanguages} disabled={running} onChange={(e) => setWithLanguages(e.target.checked)} />} label={t('website.import.languages')} />
          <FormControlLabel control={<Switch checked={design} disabled={running} onChange={(e) => setDesign(e.target.checked)} />} label={t('website.import.design')} />
          {tidies && <FormControlLabel control={<Switch checked={tidy} disabled={running} onChange={(e) => setTidy(e.target.checked)} />} label={t('website.import.tidy')} />}
        </Stack>
        {progress && (
          <Box>
            <Typography variant="body2" sx={{ mb: 0.5 }}>{progress.text}</Typography>
            <LinearProgress variant={progress.value === null ? 'indeterminate' : 'determinate'} value={progress.value ?? 0} />
          </Box>
        )}
        {state?.status === 'failed' && <Alert severity="error">{problemText(state.error ?? 'website-import-failed')}</Alert>}
        {state?.status === 'done' && !drafts.length && <Alert severity="info">{t('website.import.nothing')}</Alert>}
        {!running && drafts.length > 0 && (
          <>
            <Alert severity="success">
              {t('website.import.done', { pages: drafts.length, pictures: state?.pictures ?? 0 })} {state && !state.tidied && tidies ? t('website.import.notTidied') : ''}
              {languagesOf(drafts).length > 1 ? ` ${t('website.import.inLanguages', { languages: languagesOf(drafts).map((l) => `${languageName(l ?? mainLanguage, locale)} ${drafts.filter((p) => (p.language ?? null) === l).length}`).join(', ') })}` : ''}
            </Alert>
            {state?.design && <DesignFound design={state.design} />}
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>{t('website.page.title')}</TableCell>
                    <TableCell>{t('website.page.path')}</TableCell>
                    <TableCell>{t('website.import.from')}</TableCell>
                    <TableCell />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {rows.map(({ page: p, level }) => (
                    <TableRow key={p.id} hover>
                      <TableCell sx={{ pl: level ? 5 : undefined }}>
                        {level ? '↳ ' : ''}{p.title}
                        {p.path === '' && <Chip size="small" label={t('website.page.home')} sx={{ ml: 1 }} />}
                        {!p.inMenu && p.path !== '' && <Chip size="small" variant="outlined" label={t('website.page.hidden')} sx={{ ml: 1 }} />}
                      </TableCell>
                      <TableCell sx={{ fontFamily: 'monospace' }}>/{sitePath(p.language, p.path)}</TableCell>
                      <TableCell sx={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'text.secondary' }} title={p.importedFrom ?? ''}>
                        {p.importedFrom?.replace(/^https?:\/\/(www\.)?/, '')}
                      </TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                        <Tooltip title={t('website.page.edit')}><IconButton size="small" aria-label={t('website.page.edit')} onClick={() => onEdit(p)}><EditIcon fontSize="small" /></IconButton></Tooltip>
                        <Tooltip title={t('website.page.delete')}><IconButton size="small" aria-label={t('website.page.delete')} disabled={busy} onClick={() => onRemove(p)}><DeleteIcon fontSize="small" /></IconButton></Tooltip>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            {tree.length > rows.length && <Button size="small" onClick={() => setAllRows(true)}>{t('website.pages.showAll', { n: String(tree.length) })}</Button>}
            <Stack direction="row" spacing={1} justifyContent="flex-end" flexWrap="wrap" useFlexGap>
              <Button color="error" startIcon={<DeleteIcon />} disabled={busy}
                onClick={() => { if (window.confirm(t('website.import.confirmDiscard', { n: drafts.length }))) void onDiscard(); }}>{t('website.import.discard')}</Button>
              <Button variant="contained" startIcon={<PublicIcon />} disabled={busy} onClick={() => setPublishing(true)}>{t('website.import.publish')}</Button>
            </Stack>
          </>
        )}
        {state && state.problems.length > 0 && !running && (
          <Accordion disableGutters variant="outlined">
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Typography variant="body2">{t('website.import.problems', { n: state.problems.length })}</Typography>
            </AccordionSummary>
            <AccordionDetails>
              <Stack spacing={0.5}>
                {state.problems.map((p, i) => (
                  <Typography key={i} variant="body2" sx={{ wordBreak: 'break-all' }}>
                    <Box component="span" sx={{ fontFamily: 'monospace' }}>{p.address}</Box>: {problemText(p.error)}
                  </Typography>
                ))}
              </Stack>
            </AccordionDetails>
          </Accordion>
        )}
      </Stack>
      {publishing && (
        <Dialog open onClose={() => setPublishing(false)} maxWidth="sm" fullWidth>
          <DialogTitle>{t('website.import.publish')}</DialogTitle>
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            <Typography variant="body2">{t('website.import.publishHint', { n: drafts.length })}</Typography>
            {livePages > 0 && (
              <FormControlLabel control={<Switch checked={replace} onChange={(e) => setReplace(e.target.checked)} />}
                label={t('website.import.replace', { n: livePages })} />
            )}
            {livePages > 0 && <Typography variant="body2" color="text.secondary">{replace ? t('website.import.replaceHint') : t('website.import.besideHint')}</Typography>}
            {state?.design && <Typography variant="body2" color="text.secondary">{t('website.import.designHint')}</Typography>}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setPublishing(false)}>{t('common.cancel')}</Button>
            <Button variant="contained" disabled={busy} onClick={() => void onPublish(replace && livePages > 0).then((ok) => { if (ok) setPublishing(false); })}>{t('website.import.publishNow')}</Button>
          </DialogActions>
        </Dialog>
      )}
    </Paper>
  );
}

/** The old site's addresses and where they lead now: a line each, checked as it is typed (`parseRedirects`). */
function LookSwatch({ color, label }: { color: string; label: string }) {
  return (
    <Stack direction="row" spacing={0.75} alignItems="center">
      <Box sx={{ width: 20, height: 20, borderRadius: '50%', bgcolor: color, border: 1, borderColor: 'divider' }} aria-hidden />
      <Typography variant="body2">{label}</Typography>
    </Stack>
  );
}

/** A look's logo on the bar it stands on. */
function LookLogo({ look }: { look: SiteLook }) {
  if (!look.logo) return null;
  return (
    <Box sx={{ bgcolor: look.bar ?? '#ffffff', border: 1, borderColor: 'divider', borderRadius: 1, px: 1.5, py: 0.75, lineHeight: 0 }}>
      <Box component="img" src={look.logo} alt="Logo" sx={{ height: 36, maxWidth: 160, objectFit: 'contain' }} />
    </Box>
  );
}

/** What an import read of the old site's look; the drafts' preview shows it on the pages. */
function DesignFound({ design }: { design: SiteDesign }) {
  const { t } = useI18n();
  const fonts = [design.font, design.headingFont].filter((f): f is SiteFont => !!f).map((f) => SITE_FONT_NAMES[f]);
  return (
    <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap>
      <Typography variant="body2" color="text.secondary">{t('website.import.designFound')}</Typography>
      {design.look && <LookLogo look={design.look} />}
      {SITE_LOOK_COLORS.map((k) => design.look?.[k] && <LookSwatch key={k} color={design.look[k]!} label={t(k === 'title' ? 'website.look.title.color' : `website.look.${k}`)} />)}
      {fonts.length > 0 && <Typography variant="body2">{fonts.join(', ')}</Typography>}
    </Stack>
  );
}

/** The website's own look, taken from the old site: its colors to change, back to the organization's, or the design before the import. */
function LookPanel({ look, onChange, onRestore, busy }: { look: SiteLook | null; onChange: (look: SiteLook | null) => void; onRestore: (() => void) | null; busy: boolean }) {
  const { t } = useI18n();
  return (
    <Box>
      <Typography variant="subtitle2">{t('website.look.title')}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{look ? t('website.look.hint') : t('website.look.none')}</Typography>
      {look && (
        <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap>
          <LookLogo look={look} />
          {SITE_LOOK_COLORS.filter((k) => look[k]).map((k) => (
            <Stack key={k} component="label" direction="row" spacing={0.75} alignItems="center" sx={{ cursor: 'pointer' }}>
              <Box component="input" type="color" value={look[k]} onChange={(e: ChangeEvent<HTMLInputElement>) => onChange({ ...look, [k]: e.target.value })} sx={{ width: 36, height: 28, p: 0, border: 0, bgcolor: 'transparent', cursor: 'pointer' }} />
              <Typography variant="body2">{t(k === 'title' ? 'website.look.title.color' : `website.look.${k}`)}</Typography>
            </Stack>
          ))}
        </Stack>
      )}
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mt: 1 }}>
        {look && <Button size="small" disabled={busy} onClick={() => onChange(null)}>{t('website.look.reset')}</Button>}
        {onRestore && <Button size="small" disabled={busy} onClick={onRestore}>{t('website.look.restore')}</Button>}
      </Stack>
    </Box>
  );
}

function RedirectsPanel({ redirects, busy, onSave }: { redirects: SiteRedirect[]; busy: boolean; onSave: (text: string) => Promise<boolean> }) {
  const { t } = useI18n();
  const stored = useMemo(() => redirectsText(redirects), [redirects]);
  const [text, setText] = useState(stored);
  // Open from the start when there are some; it stays as the person leaves it.
  const [openAtFirst] = useState(redirects.length > 0);
  useEffect(() => setText(stored), [stored]);
  const { redirects: read, problems } = parseRedirects(text);
  const first = problems[0];
  return (
    <Accordion variant="outlined" disableGutters defaultExpanded={openAtFirst}>
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <Stack direction="row" spacing={1} alignItems="center"><SwapHorizIcon fontSize="small" /><Typography>{t('website.redirects')}</Typography></Stack>
      </AccordionSummary>
      <AccordionDetails>
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">{t('website.redirects.hint')}</Typography>
          <TextField multiline minRows={4} maxRows={20} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('website.redirects.example')}
            error={!!first}
            helperText={first ? `${t('website.redirects.line', { line: String(first.line) })} ${t(`website.error.${first.error}`)}` : t('website.redirects.count', { n: String(read.length) })}
            slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: 'monospace', fontSize: 13 } } }} />
          <Stack direction="row" justifyContent="flex-end">
            <Button variant="contained" disabled={busy || !!first || text === stored} onClick={() => void onSave(text)}>{t('website.redirects.save')}</Button>
          </Stack>
        </Stack>
      </AccordionDetails>
    </Accordion>
  );
}

/** A design to choose: a small sketch of its header, title picture and page, its name and what it is like. */
interface Sketch {
  bg: string;
  dots?: string;
  header: object;
  hero: object;
  card: object;
  serif?: boolean;
  title?: string;
  line?: string;
  side?: boolean;
}

function TemplateCard({ template, selected, onSelect }: { template: SiteTemplate; selected: boolean; onSelect: () => void }) {
  const { t } = useI18n();
  const theme = useTheme();
  const accent = theme.palette.primary.main;
  // A small drawing of each design: its bar, title picture and a card with a title and two lines.
  const sketches: Record<SiteTemplate, Sketch> = {
    classic: { bg: '#f1f3f6', header: { bgcolor: accent, height: 14 }, hero: { height: 26, mx: 0, borderRadius: 0 }, card: { bgcolor: '#fff', borderRadius: '4px', mx: 1 } },
    modern: { bg: '#fff', header: { bgcolor: '#fff', height: 14, borderBottom: '1px solid #e3e6ea' }, hero: { height: 34, mx: 0, borderRadius: 0 }, card: { bgcolor: '#fff', mx: 0.5 } },
    friendly: { bg: `${accent}1a`, header: { bgcolor: accent, height: 18, borderRadius: '0 0 10px 10px' }, hero: { height: 26, mx: 1.5, mt: 0.75, borderRadius: '8px' }, card: { bgcolor: '#fff', borderRadius: '8px', mx: 1 }, serif: true },
    sporty: { bg: '#f2f3f5', header: { bgcolor: '#15181d', height: 12, borderBottom: `3px solid ${accent}` }, hero: { height: 28, clipPath: 'polygon(0 0,100% 0,100% 78%,0 100%)' }, card: { bgcolor: '#fff', borderLeft: `3px solid ${accent}`, mx: 1 } },
    journal: { bg: '#fbfaf6', header: { height: 14, mx: 2, borderBottom: '3px double #222' }, hero: { height: 24, mx: 2.5, mt: 0.75 }, card: { mx: 2.5, borderBottom: '1px solid #d9d4c7' }, serif: true },
    dark: { bg: '#101317', header: { height: 14, borderBottom: '1px solid #2a3038' }, hero: { height: 30, bgcolor: '#46515c' }, card: { bgcolor: '#1b1f25', borderRadius: '6px', mx: 1, boxShadow: `0 0 8px ${accent}55` }, title: '#e4e7eb', line: '#3a414b' },
    sidebar: { bg: '#f5f6f8', header: {}, hero: { height: 30, mx: 0.75, mt: 0.75, borderRadius: '4px' }, card: { bgcolor: '#fff', borderRadius: '4px', mx: 0.75 }, side: true },
    bold: { bg: '#f4f6fa', header: { bgcolor: '#1c2a4a', height: 14 }, hero: { height: 34, mx: 0, borderRadius: 0, bgcolor: '#3d5a80' }, card: { bgcolor: '#fff', borderLeft: `3px solid ${accent}`, mx: 1, boxShadow: '0 2px 6px rgba(0,0,0,.12)' } },
    landing: { bg: '#fff', header: { bgcolor: '#55616d', height: 10 }, hero: { height: 40, mx: 0, borderRadius: 0, bgcolor: '#7d8a96' }, card: { bgcolor: '#fff', borderRadius: '8px', mx: 1.5, boxShadow: '0 2px 8px rgba(0,0,0,.14)' } },
    elegant: { bg: '#faf8f5', header: { height: 16, mx: 3, borderBottom: '1px solid #ddd6ca' }, hero: { height: 26, mx: 2, mt: 0.75 }, card: { mx: 2.5, borderTop: '1px solid #ddd6ca' }, serif: true, line: '#d8d2c8' },
    playful: { bg: `${accent}22`, dots: `radial-gradient(${accent}44 1px, transparent 1px)`, header: { bgcolor: '#fff', height: 12, borderRadius: '999px', mx: 1, mt: 0.75 }, hero: { height: 26, mx: 1.5, mt: 0.75, borderRadius: '8px', border: '2px solid #fff', transform: 'rotate(-2deg)' }, card: { bgcolor: '#fff', borderRadius: '10px', mx: 1 } },
  };
  const sketch = sketches[template];
  const page = (
    <>
      <Box sx={{ bgcolor: '#7d8a96', ...sketch.hero }} />
      <Box sx={{ ...sketch.card, mt: 0.75, p: 0.75 }}>
        <Box sx={{ height: 6, width: '55%', bgcolor: sketch.title ?? '#2b3138', borderRadius: sketch.serif ? 2 : 0.5, mb: 0.5 }} />
        <Box sx={{ height: 4, width: '90%', bgcolor: sketch.line ?? '#c5ccd3', borderRadius: 0.5, mb: 0.4 }} />
        <Box sx={{ height: 4, width: '75%', bgcolor: sketch.line ?? '#c5ccd3', borderRadius: 0.5 }} />
      </Box>
    </>
  );
  return (
    <Paper variant="outlined" role="radio" aria-checked={selected} tabIndex={0} onClick={onSelect}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(); } }}
      sx={{ p: 1, cursor: 'pointer', borderWidth: 2, borderColor: selected ? 'primary.main' : 'divider', '&:focus-visible': { outline: `2px solid ${accent}` } }}>
      <Box sx={{ bgcolor: sketch.bg, backgroundImage: sketch.dots, backgroundSize: '8px 8px', borderRadius: 1, overflow: 'hidden', height: 112, pb: 1, display: sketch.side ? 'flex' : 'block' }} aria-hidden>
        {sketch.side ? (
          <>
            <Box sx={{ width: '28%', bgcolor: accent, p: 0.75, display: 'flex', flexDirection: 'column', gap: 0.5, mb: -1 }}>
              <Box sx={{ height: 5, width: '80%', bgcolor: 'rgba(255,255,255,.85)', borderRadius: 0.5, mb: 0.5 }} />
              {[0, 1, 2].map((n) => <Box key={n} sx={{ height: 3, width: '60%', bgcolor: 'rgba(255,255,255,.55)', borderRadius: 0.5 }} />)}
            </Box>
            <Box sx={{ flex: 1 }}>{page}</Box>
          </>
        ) : (
          <>
            <Box sx={sketch.header} />
            {page}
          </>
        )}
      </Box>
      <Typography variant="subtitle2" sx={{ mt: 1 }}>{t(`website.template.${template}`)}</Typography>
      <Typography variant="caption" color="text.secondary">{t(`website.template.${template}Hint`)}</Typography>
    </Paper>
  );
}

/** A page's picture loaded with the caller's credentials (the site's own addresses answer only once it is online). */
function PagePicture({ url, authHeaders, alt, sx }: { url: string; authHeaders: () => Promise<Record<string, string>>; alt: string; sx?: object }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    let made: string | null = null;
    void (async () => {
      try {
        const res = await fetch(url, { headers: await authHeaders() });
        if (!res.ok || cancelled) return;
        made = URL.createObjectURL(await res.blob());
        setSrc(made);
      } catch {
        /* nothing shown */
      }
    })();
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [url, authHeaders]);
  return src ? <Box component="img" src={src} alt={alt} sx={sx} /> : <Box sx={{ ...sx, bgcolor: 'action.hover' }} />;
}

/**
 * The editor's preview of a page's text: Markdown, columns, tiles, bands, boxes and buttons as the site lays them out
 * (`pageTree`), blocks as placeholders, pictures loaded with the caller's credentials.
 */
function previewHtml(body: string, blockName: (id: string) => string): string {
  const text = (markdown: string) => renderMarkdown(markdown, {
    image: (src, alt) => {
      const id = newsImageId(unescapeHtml(src));
      return id ? `<img data-site-image="${id}" alt="${alt}">` : alt;
    },
    link: (href, label) => (safeHref(unescapeHtml(href)) ? `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>` : label),
  });
  const draw = (nodes: readonly PageNode[]): string => nodes.map((n) => {
    if (n.kind === 'text') return text(n.markdown);
    if (n.kind === 'tiles') {
      const { intro, tiles } = splitTiles(n.markdown);
      return (intro ? text(intro) : '') + `<div class="tiles${n.upright ? ' upright' : ''}">${tiles.map((x) => `<div class="tile">${x.picture ? `<img data-site-image="${x.picture}" alt="">` : ''}`
        + `<div class="tile-body"><strong>${escapeHtml(x.title)}</strong>${x.href ? ` <small>→ ${escapeHtml(x.href)}</small>` : ''}${x.text ? text(x.text) : ''}</div></div>`).join('')}</div>`;
    }
    if (n.kind === 'subpages') return `<div class="block">▦ ${escapeHtml(blockName('subpages'))}</div>`;
    if (n.kind === 'columns') return `<div class="columns">${n.columns.map((c) => `<div>${draw(c)}</div>`).join('')}</div>`;
    if (n.kind === 'band') {
      const kind = `band band-${n.options.color}${n.options.center ? ' center' : ''}${n.picture ? ' picture' : ''}`;
      return `<div class="${kind}">${n.picture ? `<img class="band-picture" data-site-image="${n.picture}" alt="">` : ''}<div class="band-inner">${draw(n.children)}</div></div>`;
    }
    if (n.kind === 'box') return `<div class="box">${draw(n.children)}</div>`;
    if (n.kind === 'buttons') {
      // A button whose link leads nowhere the site allows is struck through (the site leaves it out).
      return `<p class="buttons">${n.buttons.map((b) => `<span class="button${b.outline ? ' outline' : ''}${buttonHref(b.link, '') ? '' : ' bad'}" title="→ ${escapeHtml(b.link)}">${escapeHtml(b.text)}</span>`).join('')}</p>`;
    }
    if (n.id === 'contact' && n.params.length) {
      const spec = contactSpec(n.params);
      return `<div class="block">▦ ${escapeHtml(blockName(n.id))}${spec.title ? `: ${escapeHtml(spec.title)}` : ''}${spec.fields.length ? ` (${spec.fields.map((f) => escapeHtml(f.label)).join(', ')})` : ''}</div>`;
    }
    return `<div class="block">▦ ${escapeHtml(blockName(n.id))}</div>`;
  }).join('');
  return draw(pageTree(body));
}

function PageDialog({ page, pages: every, mainLanguage, blocks, base, authHeaders, isFirst, address, onClose, onSaved }: {
  page: SitePage; /** The site's pages (or an import's drafts) in every language. */ pages: SitePage[]; mainLanguage: SiteLanguage; blocks: BlockInfo[]; base: string; authHeaders: () => Promise<Record<string, string>>; isFirst: boolean;
  /** The site's address (the search result's line under the title). */
  address: string | null;
  onClose: () => void; onSaved: () => void;
}) {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const narrow = useMediaQuery(theme.breakpoints.down('sm'));
  const [draft, setDraft] = useState(page);
  const [pathTouched, setPathTouched] = useState(!!page.id);
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blockMenu, setBlockMenu] = useState<HTMLElement | null>(null);
  // The contact form being set up: its questions and, when the cursor stood on one, the line it replaces.
  const [contact, setContact] = useState<{ spec: ContactSpec; range: [number, number] | null } | null>(null);
  // A band or button being set up: its line's parameters and, when the cursor stood on one, the line it replaces.
  const [section, setSection] = useState<{ kind: 'band' | 'button'; params: BlockParams; range: [number, number] | null } | null>(null);
  // A link being set up for the selection.
  const [linkAsk, setLinkAsk] = useState<{ start: number; end: number; label: string } | null>(null);
  const [full, setFull] = useState(false);
  // Where the cursor stands in the text (the line a block may be edited on).
  const [caret, setCaret] = useState(0);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const heroRef = useRef<HTMLInputElement>(null);
  const bandRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const lang = locale.slice(0, 2);
  const blockName = (id: string) => (id === 'subpages' ? t('website.block.subpages') : blocks.find((b) => b.id === id)?.names[lang] ?? blocks.find((b) => b.id === id)?.names.en ?? id);
  // The other pages of its language, and the main language's it may be the translation of.
  const pages = every.filter((p) => (p.language ?? null) === (draft.language ?? null));
  const translates = every.filter((p) => !p.language && !every.some((q) => q.id !== draft.id && q.translationOf === p.id && q.language === draft.language));
  // Where a new button leads to begin with: the first other page.
  const other = pages.find((p) => p.path && p.id !== draft.id);
  const firstTarget = `/${other ? sitePath(other.language, other.path) : ''}`;
  // The pages it may stand under: on their own, not the home page, not itself; none when pages stand under it.
  const tree = pages.map((p) => ({ id: p.id, path: p.path, parentId: p.parentId }));
  const parents = pages.filter((p) => p.id !== draft.id && parentProblem({ id: draft.id || null, path: draft.path }, p.id, tree) === null);
  // The groups its siblings stand in, to choose from.
  const groups = [...new Set(pages.filter((p) => p.parentId && p.parentId === draft.parentId && p.id !== draft.id).map((p) => p.menuGroup ?? '').filter(Boolean))];
  const hasSubpages = !!draft.id && pages.some((p) => p.parentId === draft.id);
  const html = useMemo(() => previewHtml(draft.body, blockName), [draft.body, blocks, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const home = draft.path === '';
  const pathOk = cleanPagePath(draft.path) !== null;

  // Pictures in the preview: fetched with the caller's credentials, shown from blob URLs.
  useEffect(() => {
    const root = previewRef.current;
    if (tab !== 'preview' || !root || !draft.id) return;
    const urls: string[] = [];
    let cancelled = false;
    void (async () => {
      const headers = await authHeaders();
      for (const img of Array.from(root.querySelectorAll<HTMLImageElement>('img[data-site-image]'))) {
        try {
          const res = await fetch(`${base}/pages/${draft.id}/images/${img.dataset.siteImage}`, { headers });
          if (!res.ok || cancelled) continue;
          const url = URL.createObjectURL(await res.blob());
          urls.push(url);
          img.src = url;
        } catch {
          /* the alt text stays */
        }
      }
    })();
    return () => {
      cancelled = true;
      for (const u of urls) URL.revokeObjectURL(u);
    };
  }, [tab, html, base, draft.id, authHeaders]);

  function setTitle(title: string) {
    // The path follows the title until someone types one; the home page (the first, or the one at '') keeps ''.
    const keepsHome = (!page.id && isFirst) || (!!page.id && page.path === '');
    setDraft((d) => ({ ...d, title, path: pathTouched || keepsHome ? d.path : pathFromTitle(title) }));
  }

  /** Opens the contact form's dialog: the form on the cursor's line, else a new one. */
  /** A toolbar's change: the new text, the selection after it, the focus back in the text. */
  function applyEdit(edit: Edit) {
    setDraft((d) => ({ ...d, body: edit.text }));
    setCaret(edit.start);
    requestAnimationFrame(() => {
      const el = bodyRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(edit.start, edit.end);
    });
  }

  function selection(): [number, number] {
    const el = bodyRef.current;
    const n = draft.body.length;
    return [Math.min(el?.selectionStart ?? n, n), Math.min(el?.selectionEnd ?? n, n)];
  }

  /** The block on the cursor's line, when it is one set up in a form (band, button, contact form). */
  const caretBlock = useMemo(() => {
    const at = lineAt(draft.body, caret);
    const part = pageParts(at.line)[0];
    return part?.kind === 'block' && ['band', 'button', 'contact'].includes(part.id) ? { id: part.id, params: part.params, range: [at.start, at.end] as [number, number] } : null;
  }, [draft.body, caret]);

  function editCaretBlock() {
    if (!caretBlock) return;
    if (caretBlock.id === 'contact') openContact();
    else setSection({ kind: caretBlock.id as 'band' | 'button', params: caretBlock.params, range: caretBlock.range });
  }

  /** A band's or button's line from its form: in place of the line it came from, else at the cursor (a band with a heading and a line in it). */
  function placeSection(kind: 'band' | 'button', params: BlockParams) {
    const range = section?.range;
    setSection(null);
    const line = blockLine(kind, params);
    if (range) {
      applyEdit({ text: `${draft.body.slice(0, range[0])}${line}${draft.body.slice(range[1])}`, start: range[0], end: range[0] + line.length });
      return;
    }
    const snippet = kind === 'band' ? `${line}\n\n## ${t('website.band.title')}\n\n${t('website.band.text')}\n\n[[end]]` : line;
    applyEdit(insertBlock(draft.body, selection()[0], snippet));
  }

  function openLink() {
    const [start, end] = selection();
    setLinkAsk({ start, end, label: draft.body.slice(start, end) });
  }

  /** Pictures dropped or pasted into the text: each saved with the page and put in at the cursor. */
  function takePictures(files: FileList | null | undefined): boolean {
    const pictures = Array.from(files ?? []).filter((f) => ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(f.type));
    if (!pictures.length || !draft.title.trim()) return false;
    void (async () => {
      for (const f of pictures) await addImage(f);
    })();
    return true;
  }

  function openContact() {
    const body = draft.body;
    const at = Math.min(bodyRef.current?.selectionStart ?? body.length, body.length);
    const start = body.lastIndexOf('\n', at - 1) + 1;
    const nl = body.indexOf('\n', at);
    const end = nl < 0 ? body.length : nl;
    const part = pageParts(body.slice(start, end))[0];
    setContact(part?.kind === 'block' && part.id === 'contact'
      ? { spec: contactSpec(part.params), range: [start, end] }
      : { spec: { title: '', when: '', fields: [] }, range: null });
  }

  function placeContact(spec: ContactSpec) {
    const line = blockLine('contact', contactParams(spec));
    const range = contact?.range;
    setContact(null);
    if (range) setDraft((d) => ({ ...d, body: `${d.body.slice(0, range[0])}${line}${d.body.slice(range[1])}` }));
    else insert(`\n\n${line}\n\n`);
  }

  function insert(snippet: string) {
    const at = Math.min(bodyRef.current?.selectionStart ?? draft.body.length, draft.body.length);
    setDraft((d) => ({ ...d, body: insertBlock(d.body, Math.min(at, d.body.length), snippet).text }));
  }

  /** Saves; returns the page's id (a new page has one only after). */
  async function save(close: boolean): Promise<string | null> {
    setBusy(true);
    setError(null);
    try {
      const body = { language: draft.language ?? null, translationOf: draft.translationOf ?? null, title: draft.title, path: draft.path, body: draft.body, inMenu: draft.inMenu, heroDocumentId: draft.heroDocumentId, heroText: draft.heroText, parentId: draft.parentId, menuGroup: draft.menuGroup ?? '', seoTitle: draft.seoTitle, seoDescription: draft.seoDescription };
      const res = await apiRequest<{ ok: true; id?: string }>(draft.id ? `${base}/pages/${draft.id}` : `${base}/pages`, { method: draft.id ? 'PUT' : 'POST', headers: await authHeaders(), body });
      if (!res.ok) {
        const key = `website.error.${res.error}`;
        setError(t(key) === key ? errorText(t, res) : t(key));
        return null;
      }
      const id = draft.id || res.data.id || '';
      setDraft((d) => ({ ...d, id }));
      setPathTouched(true);
      if (close) onSaved();
      return id;
    } finally {
      setBusy(false);
    }
  }

  /** A picture: the page is saved first (pictures belong to it), then it goes in at the cursor or becomes the title picture. */
  /** A section's lines: a band (with a picture behind it: `picture`), a box or a button to another page. */
  function sectionLines(kind: 'band' | 'box' | 'button', picture?: string): string {
    const button = blockLine('button', [['text', t('website.button.text')], ['link', firstTarget]]);
    if (kind === 'button') return `\n\n${button}\n\n`;
    if (kind === 'box') return `\n\n[[box]]\n\n${t('website.box.text')}\n\n[[end]]\n\n`;
    return `\n\n${picture ? '[[band align="center"]]' : '[[band]]'}\n\n${picture ? `${picture}\n\n` : ''}## ${t('website.band.title')}\n\n${t('website.band.text')}\n\n${button}\n\n[[end]]\n\n`;
  }

  async function addImage(file: File, mode: 'text' | 'hero' | 'band' = 'text') {
    const asHero = mode === 'hero';
    const id = draft.id || (await save(false));
    if (!id) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', file, file.name);
      const res = await fetch(`${base}/pages/${id}/images`, { method: 'POST', headers: await authHeaders(), body: form });
      const answer = await res.json().catch(() => ({ ok: false, error: `http-${res.status}` }));
      if (!answer?.ok) {
        setError(errorText(t, { error: answer?.error ?? 'unknown' }));
        return;
      }
      if (asHero) {
        setDraft((d) => ({ ...d, id, heroDocumentId: answer.documentId }));
        return;
      }
      const alt = file.name.replace(/\.[a-z0-9]+$/i, '').replace(/[[\]]/g, '');
      if (mode === 'band') insert(sectionLines('band', `![${alt}](doc:${answer.documentId})`));
      else insert(`\n\n![${alt}](doc:${answer.documentId})\n\n`);
    } catch {
      setError(t('common.cannotReachApi'));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
      if (heroRef.current) heroRef.current.value = '';
      if (bandRef.current) bandRef.current.value = '';
    }
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="md" fullWidth fullScreen={narrow}>
      <DialogTitle>{page.id ? t('website.page.edit') : t('website.page.new')}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
        {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField autoFocus required label={t('website.page.title')} value={draft.title} onChange={(e) => setTitle(e.target.value)}
            slotProps={{ htmlInput: { maxLength: MAX_PAGE_TITLE } }} sx={{ flex: 2 }} />
          <TextField label={t('website.page.path')} value={draft.path} disabled={home && !!page.id && page.path === ''}
            onChange={(e) => { setPathTouched(true); setDraft({ ...draft, path: e.target.value.toLowerCase() }); }}
            error={!pathOk} helperText={home ? t('website.page.homeHint') : !pathOk ? t('website.page.pathHint') : ' '}
            slotProps={{ input: { startAdornment: <InputAdornment position="start">/{draft.language ? `${draft.language}/` : ''}</InputAdornment> } }} sx={{ flex: 1 }} />
        </Stack>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField select size="small" label={t('website.language')} value={draft.language ?? ''} sx={{ flex: 1 }} helperText={t('website.page.languageHint')}
            onChange={(e) => setDraft({ ...draft, language: (e.target.value || null) as SiteLanguage | null, parentId: null, translationOf: null })}>
            {[null, ...SITE_LANGUAGES.filter((l) => l !== mainLanguage)].map((l) => <MenuItem key={l ?? ''} value={l ?? ''}>{languageName(l ?? mainLanguage, locale)}</MenuItem>)}
          </TextField>
          {draft.language && (
            <Autocomplete size="small" sx={{ flex: 2 }} options={translates} value={every.find((p) => p.id === draft.translationOf) ?? null}
              getOptionLabel={(p) => `${p.title} (/${p.path})`} isOptionEqualToValue={(a, b) => a.id === b.id} getOptionKey={(p) => p.id}
              onChange={(_, p) => setDraft({ ...draft, translationOf: p?.id ?? null })}
              renderInput={(params) => <TextField {...params} label={t('website.page.translationOf')} helperText={t('website.page.translationHint')} />} />
          )}
        </Stack>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ sm: 'center' }}>
          {draft.heroDocumentId && draft.id ? (
            <PagePicture url={`${base}/pages/${draft.id}/images/${draft.heroDocumentId}`} authHeaders={authHeaders} alt={t('website.hero')}
              sx={{ width: 160, height: 90, objectFit: 'cover', borderRadius: 1, flexShrink: 0 }} />
          ) : (
            <Box sx={{ width: 160, height: 90, borderRadius: 1, border: 1, borderStyle: 'dashed', borderColor: 'divider', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Typography variant="caption" color="text.secondary">{t('website.hero.none')}</Typography>
            </Box>
          )}
          <Stack spacing={1} sx={{ flex: 1 }}>
            <Stack direction="row" spacing={1}>
              <input ref={heroRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void addImage(f, 'hero'); }} />
              <Button size="small" disabled={busy || !draft.title.trim()} onClick={() => heroRef.current?.click()}>{draft.heroDocumentId ? t('website.hero.change') : t('website.hero.add')}</Button>
              {draft.heroDocumentId && <Button size="small" disabled={busy} onClick={() => setDraft({ ...draft, heroDocumentId: null })}>{t('website.hero.remove')}</Button>}
            </Stack>
            <TextField size="small" label={t('website.hero.text')} value={draft.heroText} onChange={(e) => setDraft({ ...draft, heroText: e.target.value })}
              disabled={!draft.heroDocumentId} helperText={t('website.hero.hint')} slotProps={{ htmlInput: { maxLength: MAX_HERO_TEXT } }} />
          </Stack>
        </Stack>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <FormControlLabel control={<Switch checked={draft.inMenu || home} disabled={home} onChange={(e) => setDraft({ ...draft, inMenu: e.target.checked })} />} label={t('website.page.inMenu')} />
          {!home && (
            <>
            <TextField select size="small" label={t('website.page.parent')} value={draft.parentId ?? ''} sx={{ minWidth: 220 }}
              disabled={hasSubpages} helperText={hasSubpages ? t('website.page.parentHasSubpages') : t('website.page.parentHint')}
              onChange={(e) => setDraft({ ...draft, parentId: e.target.value || null })}>
              <MenuItem value="">{t('website.page.parentNone')}</MenuItem>
              {parents.map((p) => <MenuItem key={p.id} value={p.id}>{p.title}</MenuItem>)}
              {draft.parentId && !parents.some((p) => p.id === draft.parentId) && <MenuItem value={draft.parentId}>{pages.find((p) => p.id === draft.parentId)?.title ?? '—'}</MenuItem>}
            </TextField>
            {draft.parentId && (
              <Autocomplete freeSolo size="small" options={groups} inputValue={draft.menuGroup ?? ''} onInputChange={(_, menuGroup) => setDraft((d) => ({ ...d, menuGroup }))} sx={{ minWidth: 220 }}
                renderInput={(params) => <TextField {...params} label={t('website.page.group')} helperText={t('website.page.groupHint')} inputProps={{ ...params.inputProps, maxLength: MAX_MENU_GROUP }} />} />
            )}
            </>
          )}
          <Menu anchorEl={blockMenu} open={!!blockMenu} onClose={() => setBlockMenu(null)}>
            {blocks.map((b) => <MenuItem key={b.id} onClick={() => { setBlockMenu(null); if (b.id === 'contact') openContact(); else insert(`\n\n[[${b.id}]]\n\n`); }}>{blockName(b.id)}</MenuItem>)}
            <MenuItem divider={false} onClick={() => { setBlockMenu(null); insert(`\n\n[[columns]]\n\n${t('website.columns.first')}\n\n[[next]]\n\n${t('website.columns.second')}\n\n[[end]]\n\n`); }}>{t('website.block.columns')}</MenuItem>
            <MenuItem onClick={() => { setBlockMenu(null); insert(`\n\n[[tiles]]\n\n${[1, 2, 3].map((n) => `### ${t('website.tiles.title', { n: String(n) })}\n\n${t('website.tiles.text')}`).join('\n\n')}\n\n[[end]]\n\n`); }}>{t('website.block.tiles')}</MenuItem>
            <MenuItem onClick={() => { setBlockMenu(null); insert('\n\n[[subpages]]\n\n'); }}>{t('website.block.subpages')}</MenuItem>
            <MenuItem divider={false} onClick={() => { setBlockMenu(null); setSection({ kind: 'band', params: [], range: null }); }}>{t('website.block.band')}</MenuItem>
            <MenuItem disabled={!draft.title.trim()} onClick={() => { setBlockMenu(null); bandRef.current?.click(); }}>{t('website.block.pictureBand')}</MenuItem>
            <MenuItem onClick={() => { setBlockMenu(null); insert(sectionLines('box')); }}>{t('website.block.box')}</MenuItem>
            <MenuItem onClick={() => { setBlockMenu(null); setSection({ kind: 'button', params: [['link', firstTarget]], range: null }); }}>{t('website.block.button')}</MenuItem>
          </Menu>
          <input ref={bandRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void addImage(f, 'band'); }} />
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void addImage(f); }} />
        </Stack>
        <Accordion variant="outlined" disableGutters defaultExpanded={!!(page.seoTitle || page.seoDescription)} sx={{ flexShrink: 0 }}>
          <AccordionSummary expandIcon={<ExpandMoreIcon />}>
            <Stack direction="row" spacing={1} alignItems="center"><SearchIcon fontSize="small" /><Typography>{t('website.seo')}</Typography></Stack>
          </AccordionSummary>
          <AccordionDetails>
            <Stack spacing={2}>
              <TextField size="small" label={t('website.seo.title')} value={draft.seoTitle} placeholder={draft.title}
                onChange={(e) => setDraft({ ...draft, seoTitle: e.target.value })} helperText={`${t('website.seo.hint')} ${draft.seoTitle.length}/${MAX_SEO_TITLE}`}
                slotProps={{ htmlInput: { maxLength: MAX_SEO_TITLE } }} />
              <TextField size="small" multiline minRows={2} label={t('website.seo.description')} value={draft.seoDescription}
                onChange={(e) => setDraft({ ...draft, seoDescription: e.target.value })}
                helperText={draft.seoDescription.length > SEO_DESCRIPTION_SHOWN ? t('website.seo.long', { n: String(SEO_DESCRIPTION_SHOWN) }) : `${draft.seoDescription.length}/${SEO_DESCRIPTION_SHOWN}`}
                slotProps={{ htmlInput: { maxLength: MAX_SEO_DESCRIPTION } }} />
              {/* As a search engine lists it: the title, the address, the description (its first 160 characters). */}
              <Box sx={{ p: 1.5, border: 1, borderColor: 'divider', borderRadius: 1, fontFamily: 'Arial, sans-serif' }} aria-hidden>
                <Typography sx={{ color: '#1a0dab', fontSize: 18, lineHeight: 1.3, fontFamily: 'inherit' }}>{draft.seoTitle.trim() || draft.title}</Typography>
                <Typography sx={{ color: '#006621', fontSize: 13, fontFamily: 'inherit' }}>{(address ?? '').replace(/\/+$/, '')}/{sitePath(draft.language, draft.path)}</Typography>
                <Typography sx={{ color: '#4d5156', fontSize: 14, fontFamily: 'inherit' }}>
                  {(() => {
                    const d = draft.seoDescription.trim() || pageDescription(draft.body, draft.heroText);
                    return d.length > SEO_DESCRIPTION_SHOWN ? `${d.slice(0, SEO_DESCRIPTION_SHOWN - 1)}…` : d;
                  })()}
                </Typography>
              </Box>
            </Stack>
          </AccordionDetails>
        </Accordion>
        <Stack direction="row" alignItems="center" flexWrap="wrap" useFlexGap sx={{ flexShrink: 0 }}>
          <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ flex: 1 }}>
            <Tab value="write" label={t('website.page.write')} icon={<EditIcon fontSize="small" />} iconPosition="start" />
            <Tab value="preview" label={t('website.page.preview')} icon={<PublicIcon fontSize="small" />} iconPosition="start" />
          </Tabs>
          <Button size="small" startIcon={<DesktopWindowsIcon />} disabled={!draft.title.trim() || !pathOk} onClick={() => setFull(true)}>{t('website.page.full')}</Button>
        </Stack>
        {tab === 'write' ? (
          <Box sx={{ flexShrink: 0 }}>
            <Stack direction="row" alignItems="center" flexWrap="wrap" useFlexGap spacing={0.25} role="toolbar" aria-label={t('website.page.write')}
              sx={{ border: 1, borderBottom: 0, borderColor: 'divider', borderRadius: '4px 4px 0 0', px: 0.5, py: 0.25, bgcolor: 'action.hover' }}>
              {([
                ['h2', <TitleIcon fontSize="small" />, () => applyEdit(toggleLines(draft.body, ...selection(), '## '))],
                ['h3', <TitleIcon sx={{ fontSize: 15 }} />, () => applyEdit(toggleLines(draft.body, ...selection(), '### '))],
                ['bold', <FormatBoldIcon fontSize="small" />, () => applyEdit(toggleMark(draft.body, ...selection(), '**', t('website.toolbar.boldText')))],
                ['italic', <FormatItalicIcon fontSize="small" />, () => applyEdit(toggleMark(draft.body, ...selection(), '*', t('website.toolbar.italicText')))],
                ['bullets', <FormatListBulletedIcon fontSize="small" />, () => applyEdit(toggleLines(draft.body, ...selection(), '- '))],
                ['numbers', <FormatListNumberedIcon fontSize="small" />, () => applyEdit(toggleLines(draft.body, ...selection(), '1. '))],
                ['quote', <FormatQuoteIcon fontSize="small" />, () => applyEdit(toggleLines(draft.body, ...selection(), '> '))],
                ['link', <LinkIcon fontSize="small" />, openLink],
              ] as const).map(([key, icon, act]) => (
                <Tooltip key={key} title={t(`website.toolbar.${key}`)}>
                  <IconButton size="small" aria-label={t(`website.toolbar.${key}`)} onMouseDown={(e) => e.preventDefault()} onClick={act}>{icon}</IconButton>
                </Tooltip>
              ))}
              <Tooltip title={t('website.image.add')}>
                <span><IconButton size="small" aria-label={t('website.image.add')} disabled={busy || !draft.title.trim()} onClick={() => fileRef.current?.click()}><ImageIcon fontSize="small" /></IconButton></span>
              </Tooltip>
              <Box sx={{ flex: 1 }} />
              {caretBlock && <Button size="small" startIcon={<EditIcon />} onClick={editCaretBlock}>{t('website.toolbar.editBlock')}</Button>}
              <Button size="small" startIcon={<WidgetsIcon />} disabled={busy} onClick={(e) => setBlockMenu(e.currentTarget)}>{t('website.block.add')}</Button>
            </Stack>
            <TextField inputRef={bodyRef} multiline minRows={14} fullWidth value={draft.body} onChange={(e) => { setDraft({ ...draft, body: e.target.value }); setCaret(e.target.selectionStart ?? 0); }}
              onSelect={(e) => setCaret((e.target as HTMLTextAreaElement).selectionStart ?? 0)}
              onDrop={(e) => { if (takePictures(e.dataTransfer?.files)) e.preventDefault(); }}
              onPaste={(e) => { if (takePictures(e.clipboardData?.files)) e.preventDefault(); }}
              placeholder={t('website.page.bodyHint')} helperText={t('website.page.dropHint')}
              sx={{ '& .MuiOutlinedInput-root': { borderTopLeftRadius: 0, borderTopRightRadius: 0 } }}
              slotProps={{ htmlInput: { maxLength: MAX_PAGE_BODY, style: { fontFamily: 'monospace', fontSize: 14 } } }} />
          </Box>
        ) : (
          <Box ref={previewRef} sx={{
            border: 1, borderColor: 'divider', borderRadius: 1, p: 2, minHeight: 300,
            '& img': { maxWidth: '100%', height: 'auto', borderRadius: 1 },
            '& .columns': { display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 3, alignItems: 'start' },
            '& .tiles': { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 2, my: 2 },
            '& .tile': { border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden' },
            '& .tile img': { display: 'block', width: '100%', aspectRatio: '16 / 10', objectFit: 'cover', borderRadius: 0 },
            '& .upright .tile img': { aspectRatio: '4 / 5' },
            '& .tile-body': { p: 1.5 },
            '& .block': { border: 1, borderStyle: 'dashed', borderColor: 'primary.main', borderRadius: 1, p: 1.5, my: 2, color: 'primary.main' },
            '& blockquote': { m: 0, my: 1.5, pl: 2, borderLeft: 3, borderColor: 'primary.main' },
            '& .band': { position: 'relative', mx: -2, my: 3, px: 2, py: 3, bgcolor: 'primary.main', color: 'primary.contrastText', overflow: 'hidden' },
            '& .band a': { color: 'inherit' },
            '& .band-light': { bgcolor: alpha(theme.palette.primary.main, 0.1), color: 'text.primary' },
            '& .band-dark': { bgcolor: 'primary.dark', color: '#fff' },
            '& .band.center': { textAlign: 'center' },
            '& .band.center .buttons': { justifyContent: 'center' },
            '& .band.picture': { color: '#fff', minHeight: 180, display: 'flex', alignItems: 'center', bgcolor: '#2b3138' },
            '& .band.picture::before': { content: '""', position: 'absolute', inset: 0, zIndex: 1, background: 'rgba(0,0,0,.46)' },
            '& .band-picture': { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', borderRadius: 0 },
            '& .band-inner': { position: 'relative', zIndex: 2, width: '100%' },
            '& .band-inner > :first-of-type': { mt: 0 },
            '& .band-inner > :last-child': { mb: 0 },
            '& .box': { my: 2, px: 2, py: 1.5, borderRadius: 1, borderLeft: 4, borderColor: 'primary.main', bgcolor: alpha(theme.palette.primary.main, 0.08), color: 'text.primary' },
            '& .buttons': { display: 'flex', flexWrap: 'wrap', gap: 1.5, my: 2 },
            '& .button': { display: 'inline-block', px: 2.5, py: 1, borderRadius: 999, fontWeight: 600, bgcolor: 'primary.main', color: 'primary.contrastText' },
            '& .button.outline': { bgcolor: 'transparent', color: 'primary.main', boxShadow: 'inset 0 0 0 2px currentColor' },
            '& .band-accent .button:not(.outline)': { bgcolor: 'primary.contrastText', color: 'primary.main' },
            '& .band .button.outline': { color: 'inherit' },
            '& .button.bad': { textDecoration: 'line-through', opacity: 0.6 },
          }}>
            {draft.heroDocumentId && draft.id ? (
              <Box sx={{ position: 'relative', mx: -2, mt: -2, mb: 2, height: 220, overflow: 'hidden', borderRadius: '4px 4px 0 0' }}>
                <PagePicture url={`${base}/pages/${draft.id}/images/${draft.heroDocumentId}`} authHeaders={authHeaders} alt=""
                  sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', borderRadius: 0 }} />
                <Box sx={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', p: 2, color: '#fff',
                  background: 'linear-gradient(to top, rgba(0,0,0,.62), rgba(0,0,0,0) 65%)' }}>
                  <Typography variant="h4" component="div">{draft.title}</Typography>
                  {draft.heroText && <Typography>{draft.heroText}</Typography>}
                </Box>
              </Box>
            ) : (
              <Typography variant="h4" component="div" sx={{ mb: 2 }}>{draft.title}</Typography>
            )}
            <div dangerouslySetInnerHTML={{ __html: html }} />
          </Box>
        )}
        <MarkdownHelp />
        {contact && <ContactDialog spec={contact.spec} editing={!!contact.range} onClose={() => setContact(null)} onDone={placeContact} />}
        {section && <SectionDialog kind={section.kind} params={section.params} editing={!!section.range} pages={pages} onClose={() => setSection(null)} onDone={(params) => placeSection(section.kind, params)} />}
        {linkAsk && (
          <LinkDialog label={linkAsk.label} pages={pages} onClose={() => setLinkAsk(null)}
            onDone={(label, href) => { const ask = linkAsk; setLinkAsk(null); applyEdit(insertLink(draft.body, ask.start, ask.end, label, href)); }} />
        )}
        {full && <FullPreview draft={draft} base={base} authHeaders={authHeaders} onClose={() => setFull(false)} />}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
        <Button variant="contained" disabled={busy || !draft.title.trim() || !pathOk} onClick={() => void save(true)}>{t('common.save')}</Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * The contact form's questions (`[[contact ...]]`): a title, a line under it, then each question with its kind (a line,
 * one of several answers, several of them, a tick), whether it is required and its answers; name, e-mail and a field
 * for remarks are always there. Writes the block's line (`blockLine`), never asking anyone to know its spelling.
 */
/** Where a link or button leads: a page of the site, or another address typed in. */
function TargetField({ value, pages, onChange }: { value: string; pages: SitePage[]; onChange: (href: string) => void }) {
  const { t } = useI18n();
  const paths = pages.map((p) => `/${sitePath(p.language, p.path)}`);
  const [other, setOther] = useState(!!value && !paths.includes(value));
  return (
    <Stack spacing={2}>
      <TextField select label={t('website.link.target')} value={other ? '\u0000' : value}
        onChange={(e) => { if (e.target.value === '\u0000') { setOther(true); onChange(''); } else { setOther(false); onChange(e.target.value); } }}>
        {pages.map((p) => <MenuItem key={p.id} value={`/${sitePath(p.language, p.path)}`}>{p.title} (/{sitePath(p.language, p.path)})</MenuItem>)}
        <MenuItem value={'\u0000'}>{t('website.link.other')}</MenuItem>
      </TextField>
      {other && (
        <TextField autoFocus label={t('website.link.address')} value={value} onChange={(e) => onChange(e.target.value)}
          error={!!value && buttonHref(value, '') === null} helperText={t('website.link.addressHint')}
          slotProps={{ htmlInput: { inputMode: 'url', spellCheck: false } }} />
      )}
    </Stack>
  );
}

/** A link for the selection: its text and where it leads. */
function LinkDialog({ label, pages, onClose, onDone }: { label: string; pages: SitePage[]; onClose: () => void; onDone: (label: string, href: string) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState(label);
  const [href, setHref] = useState(() => { const p = pages.find((x) => x.path); return p ? `/${sitePath(p.language, p.path)}` : '/'; });
  const ok = !!href.trim() && buttonHref(href, '') !== null;
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{t('website.link.title')}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
        <TextField autoFocus label={t('website.link.text')} value={text} onChange={(e) => setText(e.target.value)} />
        <TargetField value={href} pages={pages} onChange={setHref} />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="contained" disabled={!ok} onClick={() => onDone(text.trim(), href.trim())}>{t('website.link.insert')}</Button>
      </DialogActions>
    </Dialog>
  );
}

/** A band's color and alignment, or a button's text, target and look, set in a form instead of typed into its line. */
function SectionDialog({ kind, params, editing, pages, onClose, onDone }: {
  kind: 'band' | 'button'; params: BlockParams; editing: boolean; pages: SitePage[]; onClose: () => void; onDone: (params: [string, string][]) => void;
}) {
  const { t } = useI18n();
  const band = bandOptions(params);
  const button = buttonOf(params);
  const [color, setColor] = useState<BandColor>(band.color);
  const [center, setCenter] = useState(band.center);
  const [text, setText] = useState(button?.text ?? params.find(([k]) => k === 'text')?.[1] ?? t('website.button.text'));
  const [link, setLink] = useState(button?.link ?? params.find(([k]) => k === 'link')?.[1] ?? '/');
  const [outline, setOutline] = useState(button?.outline ?? false);
  const ok = kind === 'band' || (!!text.trim() && buttonHref(link, '') !== null);
  const done = () => onDone(kind === 'band'
    ? [['color', color === 'accent' ? '' : color], ['align', center ? 'center' : '']]
    : [['text', text.trim()], ['link', link.trim()], ['style', outline ? 'outline' : '']]);
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{t(kind === 'band' ? 'website.block.band' : 'website.block.button')}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
        {kind === 'band' ? (
          <>
            <TextField select label={t('website.band.color')} value={color} onChange={(e) => setColor(e.target.value as BandColor)}>
              {BAND_COLORS.map((c) => <MenuItem key={c} value={c}>{t(`website.band.${c}`)}</MenuItem>)}
            </TextField>
            <FormControlLabel control={<Switch checked={center} onChange={(e) => setCenter(e.target.checked)} />} label={t('website.band.center')} />
          </>
        ) : (
          <>
            <TextField autoFocus label={t('website.button.label')} value={text} onChange={(e) => setText(e.target.value)} slotProps={{ htmlInput: { maxLength: MAX_BUTTON_TEXT } }} />
            <TargetField value={link} pages={pages} onChange={setLink} />
            <FormControlLabel control={<Switch checked={outline} onChange={(e) => setOutline(e.target.checked)} />} label={t('website.button.outline')} />
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="contained" disabled={!ok} onClick={done}>{editing ? t('website.contact.apply') : t('website.link.insert')}</Button>
      </DialogActions>
    </Dialog>
  );
}

/** The footer's row of partners' logos: a title, each with its name and link; a new one is uploaded and shown once the page is saved. */
function FooterLogosPanel({ value, base, authHeaders, onChange }: { value: FooterLogos | null; base: string | null; authHeaders: () => Promise<Record<string, string>>; onChange: (v: FooterLogos | null) => void }) {
  const { t } = useI18n();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const items = value?.items ?? [];
  const put = (next: FooterLogo[], more: Partial<FooterLogos> = {}) => onChange(next.length ? { title: value?.title ?? '', gray: value?.gray ?? false, ...more, items: next } : null);
  const edit = (at: number, change: Partial<FooterLogo>) => put(items.map((x, i) => (i === at ? { ...x, ...change } : x)));
  async function add(f: File) {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', f, f.name);
      const res = await fetch(`${base}/footer/logos`, { method: 'POST', headers: await authHeaders(), body: form });
      const answer = await res.json().catch(() => ({ ok: false, error: `http-${res.status}` }));
      if (answer?.ok && answer.documentId) put([...items, { name: f.name.replace(/\.[a-z0-9]+$/i, '').slice(0, MAX_FOOTER_LOGO_NAME), link: null, picture: answer.documentId }]);
      else setError(errorText(t, { error: answer?.error ?? 'unknown' }));
    } catch {
      setError(t('common.cannotReachApi'));
    } finally {
      setBusy(false);
      if (file.current) file.current.value = '';
    }
  }
  return (
    <Stack spacing={1.5}>
      <Typography variant="subtitle2">{t('website.footer.logos')}</Typography>
      {items.length > 0 && (
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ sm: 'center' }}>
          <TextField size="small" label={t('website.footer.logosTitle')} value={value?.title ?? ''} onChange={(e) => put(items, { title: e.target.value })}
            slotProps={{ htmlInput: { maxLength: MAX_FOOTER_LOGO_NAME } }} sx={{ flex: 1 }} />
          <FormControlLabel control={<Switch checked={value?.gray ?? false} onChange={(e) => put(items, { gray: e.target.checked })} />} label={t('website.footer.logosGray')} />
        </Stack>
      )}
      {items.map((x, i) => (
        <Stack key={x.picture ?? `${i}`} direction="row" spacing={1} alignItems="center">
          <TextField size="small" label={t('website.footer.logoName')} value={x.name} onChange={(e) => edit(i, { name: e.target.value })} slotProps={{ htmlInput: { maxLength: MAX_FOOTER_LOGO_NAME } }} sx={{ flex: 1 }} />
          <TextField size="small" label={t('website.footer.logoLink')} value={x.link ?? ''} placeholder="https://…" onChange={(e) => edit(i, { link: e.target.value || null })}
            error={!!x.link && !/^https?:\/\/[^\s"'<>\\]+$/i.test(x.link.trim())} slotProps={{ htmlInput: { maxLength: MAX_SOCIAL_LINK, inputMode: 'url', spellCheck: false } }} sx={{ flex: 1.5 }} />
          <IconButton size="small" aria-label={t('website.footer.logoRemove', { name: x.name })} onClick={() => put(items.filter((_, k) => k !== i))}><DeleteIcon fontSize="small" /></IconButton>
        </Stack>
      ))}
      {error && <Alert severity="error">{error}</Alert>}
      <Box>
        <input ref={file} type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" onChange={(e) => { const f = e.target.files?.[0]; if (f) void add(f); }} />
        <Button size="small" startIcon={<AddIcon />} disabled={!base || busy || items.length >= MAX_FOOTER_LOGOS} onClick={() => file.current?.click()}>{t('website.footer.logoAdd')}</Button>
      </Box>
    </Stack>
  );
}

/**
 * The page not saved yet as the site draws it (`POST website/preview`: its menu, design, typefaces, blocks, footer),
 * in a frame that runs nothing; links and forms do nothing; its pictures loaded with the caller's credentials.
 * On a computer's width or a phone's.
 */
function FullPreview({ draft, base, authHeaders, onClose }: { draft: SitePage; base: string; authHeaders: () => Promise<Record<string, string>>; onClose: () => void }) {
  const { t } = useI18n();
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [phone, setPhone] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const pictures = useRef<string[]>([]);
  useEffect(() => {
    let made: string | null = null;
    let cancelled = false;
    void (async () => {
      const res = await apiRequest<{ ok: true; html: string; css: string }>(`${base}/preview`, { method: 'POST', headers: await authHeaders(), body: draft });
      if (cancelled) return;
      if (!res.ok) {
        setFailed(errorText(t, res));
        return;
      }
      // The stylesheet in the page (no request), nothing that answers a click, pictures loaded once the frame is there;
      // the site's own background picture loaded first, with the caller's credentials.
      let css = res.data.css.replace(/<\/style/gi, '<\\/style');
      // The photos that come with the sites, from the API (the frame has no address of the site's).
      css = css.replace(/url\("_photos\/([a-z]+\.jpg)"\)/g, (_, file: string) => `url("${API}/public/site/_photos/${file}")`);
      for (const id of new Set([...css.matchAll(/url\("images\/([0-9a-f-]{36})"\)/g)].map((m) => m[1]))) {
        try {
          const picture = await fetch(`${base}/images/${id}`, { headers: await authHeaders() });
          if (!picture.ok || cancelled) continue;
          const url = URL.createObjectURL(await picture.blob());
          pictures.current.push(url);
          css = css.split(`url("images/${id}")`).join(`url("${url}")`);
        } catch {
          /* the ground stays */
        }
      }
      if (cancelled) return;
      const html = res.data.html
        .replace(/<link rel="icon"[^>]*>\n?/, '')
        .replace(/<link rel="stylesheet"[^>]*>/, `<style>${css}</style><style>a,button,input,select,textarea,label,summary{pointer-events:none}</style>`)
        .replace(/src="\/images\/([0-9a-f-]{36})"/g, 'data-site-image="$1"');
      made = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
      setSrc(made);
    })();
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
      for (const u of pictures.current) URL.revokeObjectURL(u);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function loadPictures() {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    const headers = await authHeaders();
    for (const img of Array.from(doc.querySelectorAll<HTMLImageElement>('img[data-site-image]'))) {
      try {
        const res = await fetch(`${base}/images/${img.dataset.siteImage}`, { headers });
        if (!res.ok) continue;
        const url = URL.createObjectURL(await res.blob());
        pictures.current.push(url);
        img.src = url;
      } catch {
        /* the picture stays out */
      }
    }
  }

  return (
    <Dialog open onClose={onClose} fullScreen>
      <Stack direction="row" alignItems="center" spacing={1} sx={{ px: 2, py: 1, borderBottom: 1, borderColor: 'divider' }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="subtitle1" noWrap>{t('website.full.title', { title: draft.title })}</Typography>
          <Typography variant="caption" color="text.secondary">{t('website.full.hint')}</Typography>
        </Box>
        <Button size="small" variant={phone ? 'text' : 'contained'} startIcon={<DesktopWindowsIcon />} onClick={() => setPhone(false)}>{t('website.full.computer')}</Button>
        <Button size="small" variant={phone ? 'contained' : 'text'} startIcon={<SmartphoneIcon />} onClick={() => setPhone(true)}>{t('website.full.phone')}</Button>
        <Button onClick={onClose}>{t('common.close')}</Button>
      </Stack>
      <Box sx={{ flex: 1, display: 'flex', justifyContent: 'center', bgcolor: 'action.hover', overflow: 'hidden' }}>
        {failed && <Alert severity="error" sx={{ m: 2, alignSelf: 'flex-start' }}>{failed}</Alert>}
        {!src && !failed && <LinearProgress sx={{ width: '100%', alignSelf: 'flex-start' }} />}
        {src && (
          <Box component="iframe" ref={frame} src={src} title={draft.title} sandbox="allow-same-origin" onLoad={() => void loadPictures()}
            sx={{ border: 0, bgcolor: '#fff', height: '100%', width: phone ? 390 : '100%', boxShadow: phone ? 3 : 0, transition: 'width .2s' }} />
        )}
      </Box>
    </Dialog>
  );
}

function ContactDialog({ spec, editing, onClose, onDone }: { spec: ContactSpec; editing: boolean; onClose: () => void; onDone: (spec: ContactSpec) => void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<ContactSpec>(spec);
  const [answers, setAnswers] = useState<string[]>(typedAnswers(spec.fields));
  const done = () => onDone({ ...draft, fields: questionsOf(draft.fields, answers) });
  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{t('website.contact.title')}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
        <Typography variant="body2" color="text.secondary">{t('website.contact.hint')}</Typography>
        <TextField label={t('website.contact.formTitle')} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} slotProps={{ htmlInput: { maxLength: MAX_CONTACT_LABEL } }} />
        <TextField label={t('website.contact.when')} value={draft.when} onChange={(e) => setDraft({ ...draft, when: e.target.value })} slotProps={{ htmlInput: { maxLength: MAX_CONTACT_LABEL } }} />
        <ContactQuestions fields={draft.fields} answers={answers} onChange={(fields, next) => { setDraft((d) => ({ ...d, fields })); setAnswers(next); }} />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="contained" disabled={questionsIncomplete(draft.fields, answers)} onClick={done}>{editing ? t('website.contact.apply') : t('website.contact.insert')}</Button>
      </DialogActions>
    </Dialog>
  );
}

/** An album of the gallery: its title, day and maybe the date (event) it is of; its pictures, added and removed at once. */
function AlbumDialog({ album, events, base, authHeaders, onClose }: {
  album: Album; events: EventInfo[]; base: string; authHeaders: () => Promise<Record<string, string>>; onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const narrow = useMediaQuery(theme.breakpoints.down('sm'));
  const [draft, setDraft] = useState(album);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const eventDay = (iso: string) => new Intl.DateTimeFormat('sv-SE', { timeZone: orgTimeZone() }).format(new Date(iso));

  function fail(res: { error?: string }) {
    const key = `website.error.${res.error}`;
    setError(t(key) === key ? errorText(t, res) : t(key));
  }

  /** Saves the title, day and date; returns the album's id (a new album has one only after). */
  async function save(): Promise<string | null> {
    setBusy(true);
    setError(null);
    try {
      const body = { title: draft.title, day: draft.day, eventId: draft.eventId, captions: draft.captions ?? {} };
      const res = await apiRequest<{ ok: true; id?: string }>(draft.id ? `${base}/albums/${draft.id}` : `${base}/albums`, { method: draft.id ? 'PUT' : 'POST', headers: await authHeaders(), body });
      if (!res.ok) { fail(res); return null; }
      const id = draft.id || res.data.id || '';
      setDraft((d) => ({ ...d, id }));
      return id;
    } finally {
      setBusy(false);
    }
  }

  async function addPictures(files: File[]) {
    const id = draft.id || (await save());
    if (!id) return;
    setBusy(true);
    try {
      for (const file of files) {
        const form = new FormData();
        form.append('file', file, file.name);
        const res = await fetch(`${base}/albums/${id}/pictures`, { method: 'POST', headers: await authHeaders(), body: form });
        const answer = await res.json().catch(() => ({ ok: false, error: `http-${res.status}` }));
        if (!answer?.ok) { fail(answer ?? {}); break; }
        setDraft((d) => ({ ...d, pictures: [...d.pictures, answer.documentId] }));
      }
    } catch {
      setError(t('common.cannotReachApi'));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function removePicture(documentId: string) {
    setBusy(true);
    try {
      const res = await apiRequest(`${base}/albums/${draft.id}/pictures/${documentId}`, { method: 'DELETE', headers: await authHeaders() });
      if (!res.ok) fail(res);
      else setDraft((d) => ({ ...d, pictures: d.pictures.filter((p) => p !== documentId) }));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm(t('website.album.confirmDelete', { title: draft.title }))) return;
    setBusy(true);
    try {
      const res = await apiRequest(`${base}/albums/${draft.id}`, { method: 'DELETE', headers: await authHeaders() });
      if (!res.ok) fail(res);
      else onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="md" fullWidth fullScreen={narrow}>
      <DialogTitle>{album.id ? t('website.album.edit') : t('website.album.new')}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
        {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
        {events.length > 0 && (
          <TextField select label={t('website.album.event')} value={draft.eventId ?? ''}
            onChange={(e) => {
              const ev = events.find((x) => x.id === e.target.value);
              setDraft((d) => ({ ...d, eventId: ev?.id ?? null, title: ev && !d.title.trim() ? ev.title : d.title, day: ev ? eventDay(ev.startsAt) : d.day }));
            }}>
            <MenuItem value="">{t('website.album.noEvent')}</MenuItem>
            {events.map((ev) => <MenuItem key={ev.id} value={ev.id}>{formatLocaleDate(eventDay(ev.startsAt), locale)} · {ev.title}</MenuItem>)}
          </TextField>
        )}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField autoFocus required label={t('website.album.title')} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            slotProps={{ htmlInput: { maxLength: MAX_PAGE_TITLE } }} sx={{ flex: 2 }} />
          <DateInput label={t('website.album.day')} value={draft.day} onChange={(day) => setDraft({ ...draft, day })} required clearable={false} sx={{ flex: 1 }} />
        </Stack>
        <Stack direction="row" alignItems="center" spacing={1}>
          <Typography variant="subtitle2" sx={{ flex: 1 }}>{t('website.album.pictures', { n: String(draft.pictures.length) })}</Typography>
          <input ref={fileRef} type="file" multiple accept="image/png,image/jpeg,image/gif,image/webp" hidden
            onChange={(e) => { const files = Array.from(e.target.files ?? []); if (files.length) void addPictures(files); }} />
          <Button startIcon={<AddIcon />} disabled={busy || !draft.title.trim() || !draft.day || draft.pictures.length >= MAX_ALBUM_PICTURES} onClick={() => fileRef.current?.click()}>
            {t('website.album.addPictures')}
          </Button>
        </Stack>
        {busy && <LinearProgress />}
        {draft.id && draft.pictures.length > 0 && (
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 1 }}>
            {draft.pictures.map((p) => (
              <Box key={p} sx={{ position: 'relative' }}>
                <PagePicture url={`${base}/albums/${draft.id}/pictures/${p}`} authHeaders={authHeaders} alt={draft.captions?.[p] ?? ''}
                  sx={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', borderRadius: 1, display: 'block' }} />
                <TextField size="small" fullWidth multiline maxRows={3} placeholder={t('website.album.caption')} aria-label={t('website.album.caption')}
                  value={draft.captions?.[p] ?? ''} onChange={(e) => setDraft((d) => ({ ...d, captions: { ...(d.captions ?? {}), [p]: e.target.value.replace(/\n/g, ' ') } }))}
                  slotProps={{ htmlInput: { maxLength: MAX_PICTURE_CAPTION } }} sx={{ mt: 0.5, '& textarea': { fontSize: 13 } }} />
                <Tooltip title={t('website.album.removePicture')}>
                  <IconButton size="small" aria-label={t('website.album.removePicture')} disabled={busy} onClick={() => void removePicture(p)}
                    sx={{ position: 'absolute', top: 4, right: 4, bgcolor: 'background.paper', '&:hover': { bgcolor: 'background.paper' } }}>
                    <DeleteIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              </Box>
            ))}
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        {draft.id && <Button color="error" startIcon={<DeleteIcon />} disabled={busy} onClick={() => void remove()} sx={{ mr: 'auto' }}>{t('website.album.delete')}</Button>}
        <Button onClick={onClose} disabled={busy}>{t('common.close')}</Button>
        <Button variant="contained" disabled={busy || !draft.title.trim() || !draft.day} onClick={() => void save().then((id) => { if (id) onClose(); })}>{t('common.save')}</Button>
      </DialogActions>
    </Dialog>
  );
}
