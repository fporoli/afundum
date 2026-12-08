import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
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
  useMediaQuery,
  useTheme,
} from '@mui/material';
import { escapeHtml, renderMarkdown, safeHref, unescapeHtml } from '@apensum/shared/markdown';
import { newsImageId } from '@apensum/shared/news';
import { MAX_PAGE_BODY, MAX_PAGE_TITLE, cleanPagePath, cleanSiteName, pageParts, pathFromTitle } from '@apensum/shared/website';
import { Button } from './Button';
import { useI18n } from './i18n';
import { PageHeader } from './components';
import { AddIcon, DeleteIcon, EditIcon, PublicIcon } from './icons';
import { useApi } from './useApi';
import { apiRequest } from './apiRequest';
import { ApiErrorAlert } from './ApiErrorAlert';
import { errorText } from './errorText';
import { MarkdownHelp } from './MarkdownView';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface SitePage { id: string; path: string; title: string; body: string; inMenu: boolean }
interface BlockInfo { id: string; names: Record<string, string> }
interface WebsiteData {
  ok: true;
  site: { name: string; title: string; published: boolean; url: string | null } | null;
  domain: string | null;
  suggestedName: string;
  orgName: string;
  pages: SitePage[];
  blocks: BlockInfo[];
}

/**
 * The organization's website (module "website", docs/dev/FEATURES.md "Website"): its address (a subdomain), title and
 * whether it is online; its pages in order, each Markdown with pictures and blocks (`[[events]]`: dates marked for
 * the website, public documents, a module's such as the club's sign-up button). The site is served by the API
 * (public-site.controller.ts) at <name>.<domain>.
 */
export default function Website({ orgId, authHeaders }: { orgId: string; authHeaders: () => Promise<Record<string, string>> }) {
  const { t } = useI18n();
  const base = `${API}/organizations/${orgId}/website`;
  const { data, error, errorRef, loading, reload, clearError } = useApi<WebsiteData>(base, authHeaders);
  const [settings, setSettings] = useState<{ name: string; title: string; published: boolean } | null>(null);
  const [editing, setEditing] = useState<SitePage | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  // The form starts from what is stored (or a proposal from the organization's slug and name).
  useEffect(() => {
    if (!data) return;
    setSettings(data.site ? { name: data.site.name, title: data.site.title, published: data.site.published } : { name: data.suggestedName, title: data.orgName, published: false });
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
    if (await send(base, 'PUT', settings)) {
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    }
  }

  async function move(index: number, by: -1 | 1) {
    const pages = [...(data?.pages ?? [])];
    const to = index + by;
    if (to < 0 || to >= pages.length) return;
    [pages[index], pages[to]] = [pages[to], pages[index]];
    await send(`${base}/pages-order`, 'PUT', { ids: pages.map((p) => p.id) });
  }

  async function removePage(p: SitePage) {
    if (!window.confirm(t('website.page.confirmDelete', { title: p.title }))) return;
    await send(`${base}/pages/${p.id}`, 'DELETE');
  }

  const nameOk = settings ? cleanSiteName(settings.name) !== null : false;
  const pages = data?.pages ?? [];

  return (
    <Stack spacing={2}>
      <PageHeader title={t('website.title')} subtitle={t('website.subtitle')} />
      <ApiErrorAlert error={error} errorRef={errorRef} onRetry={() => void reload()} onClose={clearError} />
      {failure && <Alert severity="error" onClose={() => setFailure(null)}>{failure}</Alert>}
      {loading && !data && <LinearProgress />}

      {data && settings && (
        <Paper sx={{ p: 2 }}>
          <Stack spacing={2}>
            <Typography variant="h6">{t('website.settings')}</Typography>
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
            </Stack>
            <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap>
              <FormControlLabel control={<Switch checked={settings.published} onChange={(e) => setSettings({ ...settings, published: e.target.checked })} />}
                label={settings.published ? t('website.published') : t('website.unpublished')} />
              <Box sx={{ flex: 1 }} />
              {data.site?.published && data.site.url && (
                <Button startIcon={<PublicIcon />} href={data.site.url} target="_blank" rel="noopener">{t('website.open')}</Button>
              )}
              <Button variant="contained" disabled={busy || !nameOk} onClick={() => void saveSettings()}>{saved ? t('website.saved') : t('website.save')}</Button>
            </Stack>
            {data.site?.url && <Typography variant="body2" color="text.secondary" sx={{ wordBreak: 'break-all' }}>{data.site.url}</Typography>}
          </Stack>
        </Paper>
      )}

      {data && (
        <Paper sx={{ p: 2 }}>
          <Stack direction="row" alignItems="center" sx={{ mb: 1 }}>
            <Typography variant="h6" sx={{ flex: 1 }}>{t('website.pages')}</Typography>
            <Button startIcon={<AddIcon />} variant="contained" disabled={busy}
              onClick={() => setEditing({ id: '', path: '', title: pages.length ? '' : t('website.page.homeTitle'), body: '', inMenu: true })}>
              {t('website.page.new')}
            </Button>
          </Stack>
          {busy && <LinearProgress />}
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
                  {pages.map((p, i) => (
                    <TableRow key={p.id} hover>
                      <TableCell>
                        {p.title}
                        {p.path === '' && <Chip size="small" label={t('website.page.home')} sx={{ ml: 1 }} />}
                        {!p.inMenu && p.path !== '' && <Chip size="small" variant="outlined" label={t('website.page.hidden')} sx={{ ml: 1 }} />}
                      </TableCell>
                      <TableCell sx={{ fontFamily: 'monospace' }}>/{p.path}</TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                        <Tooltip title={t('website.page.up')}><span><IconButton size="small" aria-label={t('website.page.up')} disabled={busy || i === 0} onClick={() => void move(i, -1)}>↑</IconButton></span></Tooltip>
                        <Tooltip title={t('website.page.down')}><span><IconButton size="small" aria-label={t('website.page.down')} disabled={busy || i === pages.length - 1} onClick={() => void move(i, 1)}>↓</IconButton></span></Tooltip>
                        <Tooltip title={t('website.page.edit')}><IconButton size="small" aria-label={t('website.page.edit')} onClick={() => setEditing(p)}><EditIcon fontSize="small" /></IconButton></Tooltip>
                        <Tooltip title={t('website.page.delete')}><IconButton size="small" aria-label={t('website.page.delete')} disabled={busy} onClick={() => void removePage(p)}><DeleteIcon fontSize="small" /></IconButton></Tooltip>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Paper>
      )}

      {editing && data && (
        <PageDialog
          page={editing}
          blocks={data.blocks}
          base={base}
          authHeaders={authHeaders}
          isFirst={pages.length === 0}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); void reload(); }}
        />
      )}
    </Stack>
  );
}

/** The editor's preview of a page's text: Markdown as the site shows it, pictures loaded with the caller's credentials. */
function previewHtml(body: string, blockName: (id: string) => string): string {
  return pageParts(body).map((part) => part.kind === 'block'
    ? `<div class="block">▦ ${escapeHtml(blockName(part.id))}</div>`
    : renderMarkdown(part.markdown, {
      image: (src, alt) => {
        const id = newsImageId(unescapeHtml(src));
        return id ? `<img data-site-image="${id}" alt="${alt}">` : alt;
      },
      link: (href, label) => (safeHref(unescapeHtml(href)) ? `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>` : label),
    })).join('');
}

function PageDialog({ page, blocks, base, authHeaders, isFirst, onClose, onSaved }: {
  page: SitePage; blocks: BlockInfo[]; base: string; authHeaders: () => Promise<Record<string, string>>; isFirst: boolean;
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
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const lang = locale.slice(0, 2);
  const blockName = (id: string) => blocks.find((b) => b.id === id)?.names[lang] ?? blocks.find((b) => b.id === id)?.names.en ?? id;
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

  function insert(snippet: string) {
    const at = bodyRef.current?.selectionStart ?? draft.body.length;
    setDraft((d) => ({ ...d, body: `${d.body.slice(0, at)}${snippet}${d.body.slice(at)}`.replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '') }));
  }

  /** Saves; returns the page's id (a new page has one only after). */
  async function save(close: boolean): Promise<string | null> {
    setBusy(true);
    setError(null);
    try {
      const body = { title: draft.title, path: draft.path, body: draft.body, inMenu: draft.inMenu };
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

  /** A picture: the page is saved first (pictures belong to it), then the picture goes in at the cursor. */
  async function addImage(file: File) {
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
      const alt = file.name.replace(/\.[a-z0-9]+$/i, '').replace(/[[\]]/g, '');
      insert(`\n\n![${alt}](doc:${answer.documentId})\n\n`);
    } catch {
      setError(t('common.cannotReachApi'));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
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
            slotProps={{ input: { startAdornment: <InputAdornment position="start">/</InputAdornment> } }} sx={{ flex: 1 }} />
        </Stack>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <FormControlLabel control={<Switch checked={draft.inMenu || home} disabled={home} onChange={(e) => setDraft({ ...draft, inMenu: e.target.checked })} />} label={t('website.page.inMenu')} />
          <Box sx={{ flex: 1 }} />
          <Button size="small" disabled={busy || blocks.length === 0} onClick={(e) => setBlockMenu(e.currentTarget)}>{t('website.block.add')}</Button>
          <Menu anchorEl={blockMenu} open={!!blockMenu} onClose={() => setBlockMenu(null)}>
            {blocks.map((b) => <MenuItem key={b.id} onClick={() => { setBlockMenu(null); insert(`\n\n[[${b.id}]]\n\n`); }}>{blockName(b.id)}</MenuItem>)}
          </Menu>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void addImage(f); }} />
          <Button size="small" disabled={busy || !draft.title.trim()} onClick={() => fileRef.current?.click()}>{t('website.image.add')}</Button>
        </Stack>
        <Tabs value={tab} onChange={(_, v) => setTab(v)}>
          <Tab value="write" label={t('website.page.write')} icon={<EditIcon fontSize="small" />} iconPosition="start" />
          <Tab value="preview" label={t('website.page.preview')} icon={<PublicIcon fontSize="small" />} iconPosition="start" />
        </Tabs>
        {tab === 'write' ? (
          <TextField inputRef={bodyRef} multiline minRows={14} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })}
            placeholder={t('website.page.bodyHint')} slotProps={{ htmlInput: { maxLength: MAX_PAGE_BODY, style: { fontFamily: 'monospace', fontSize: 14 } } }} />
        ) : (
          <Box ref={previewRef} sx={{
            border: 1, borderColor: 'divider', borderRadius: 1, p: 2, minHeight: 300,
            '& img': { maxWidth: '100%', height: 'auto', borderRadius: 1 },
            '& .block': { border: 1, borderStyle: 'dashed', borderColor: 'primary.main', borderRadius: 1, p: 1.5, my: 2, color: 'primary.main' },
            '& blockquote': { m: 0, my: 1.5, pl: 2, borderLeft: 3, borderColor: 'primary.main' },
          }}>
            <Typography variant="h4" component="div" sx={{ mb: 2 }}>{draft.title}</Typography>
            <div dangerouslySetInnerHTML={{ __html: html }} />
          </Box>
        )}
        <MarkdownHelp />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
        <Button variant="contained" disabled={busy || !draft.title.trim() || !pathOk} onClick={() => void save(true)}>{t('common.save')}</Button>
      </DialogActions>
    </Dialog>
  );
}
