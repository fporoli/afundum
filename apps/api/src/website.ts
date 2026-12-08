import { sql } from 'drizzle-orm';
import { escapeHtml, renderMarkdown, safeHref, unescapeHtml } from '@apensum/shared/markdown';
import { newsImageId } from '@apensum/shared/news';
import { isDarkColor, parseBranding } from '@apensum/shared/branding';
import { CORE_WEBSITE_BLOCKS, pageParts } from '@apensum/shared/website';
import { PRODUCT } from '@apensum/shared/product';
import type { Db } from './db.service';
import { clock } from './clock';

/** The four languages a block's name comes in (the editor's "Insert block"). */
export interface BlockNames { en: string; de: string; fr: string; it: string }

/** What a block is drawn for: the organization, the visitor's language, where the site's own links start. */
export interface WebsiteBlockContext {
  db: Db;
  orgId: string;
  /** The organization's slug (its public pages in the app: `#/join/<slug>`, `#/help/<slug>`). */
  slug: string;
  /** de, en, fr or it. */
  lang: string;
  /** The app's address (`APP_BASE_URL`), for links into it. */
  appUrl: string;
  /** Where the site's own paths start ('' behind the proxy; the API's path in development). */
  base: string;
  timeZone: string;
  /** Today in the organization's time zone (yyyy-mm-dd). */
  today: string;
}

/**
 * A block a page puts on its own line, `[[id]]`: the core's (`events`, `library`) or a module's
 * (`ApiPlugin.websiteBlocks`, e.g. the club's `club_join`). `render` gives HTML: everything from data escaped
 * (`escapeHtml`), nothing that runs; '' shows nothing.
 */
export interface WebsiteBlock {
  id: string;
  names: BlockNames;
  render: (ctx: WebsiteBlockContext) => Promise<string>;
}

const BLOCKS = new Map<string, { module: string; block: WebsiteBlock }>();

export function registerWebsiteBlocks(module: string, blocks: readonly WebsiteBlock[]): void {
  for (const block of blocks) BLOCKS.set(block.id, { module, block });
}

/** The blocks of the modules on in the organization (the core's with their module: events, library). */
export function websiteBlocksFor(modules: Record<string, boolean>): WebsiteBlock[] {
  return [...BLOCKS.values()].filter((b) => modules[b.module] === true).map((b) => b.block);
}

const t = (lang: string, texts: Record<string, string>) => texts[lang] ?? texts.en;

/** A day and time as the visitor reads them (the organization's time zone). */
function when(startsAt: string, endsAt: string | null, allDay: boolean, lang: string, timeZone: string): string {
  const locale = { de: 'de-CH', fr: 'fr-CH', it: 'it-CH' }[lang] ?? 'en-GB';
  const day = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone }).format(new Date(startsAt));
  if (allDay) return day;
  const time = (iso: string) => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone }).format(new Date(iso));
  return `${day}, ${time(startsAt)}${endsAt ? ` – ${time(endsAt)}` : ''}`;
}

/** The dates marked for the website from today, at most 12 (title, time, place, text; never who comes). */
registerWebsiteBlocks('events', [{
  id: 'events',
  names: { en: 'Upcoming dates', de: 'Nächste Termine', fr: 'Prochains rendez-vous', it: 'Prossimi appuntamenti' },
  render: async (ctx) => {
    const rows = (await ctx.db.execute(sql`
      SELECT title, description, location, to_char(starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS starts_at,
             to_char(ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS ends_at, all_day
      FROM events WHERE organization_id = ${ctx.orgId}::uuid AND on_website AND cancelled_at IS NULL
        AND COALESCE(ends_at, starts_at) >= ${clock.now().toISOString()}::timestamptz - interval '1 day'
      ORDER BY starts_at LIMIT 12`)).rows as { title: string; description: string; location: string; starts_at: string; ends_at: string | null; all_day: boolean }[];
    if (!rows.length) return `<p class="muted">${escapeHtml(t(ctx.lang, { en: 'No dates planned at the moment.', de: 'Zurzeit sind keine Termine geplant.', fr: 'Aucun rendez-vous prévu pour le moment.', it: 'Al momento non ci sono appuntamenti.' }))}</p>`;
    return `<ul class="events">${rows.map((e) => `<li><div class="when">${escapeHtml(when(e.starts_at, e.ends_at, e.all_day, ctx.lang, ctx.timeZone))}</div>`
      + `<div class="what">${escapeHtml(e.title)}</div>${e.location ? `<div class="where">${escapeHtml(e.location)}</div>` : ''}`
      + `${e.description ? `<div class="text">${escapeHtml(e.description).replace(/\n/g, '<br>')}</div>` : ''}</li>`).join('')}</ul>`;
  },
}]);

/** The library's public folders with their files (served by the site at /files/<id>). */
registerWebsiteBlocks('library', [{
  id: 'library',
  names: { en: 'Public documents', de: 'Öffentliche Dokumente', fr: 'Documents publics', it: 'Documenti pubblici' },
  render: async (ctx) => {
    const rows = (await ctx.db.execute(sql`
      SELECT l.name AS folder, f.id, f.name FROM library_files f JOIN library_folders l ON l.id = f.folder_id
      WHERE f.organization_id = ${ctx.orgId}::uuid AND l.level = 'public' ORDER BY l.sort_order, l.name, f.name`)).rows as { folder: string; id: string; name: string }[];
    if (!rows.length) return '';
    const folders = [...new Set(rows.map((r) => r.folder))];
    return `<div class="library">${folders.map((folder) => `<h3>${escapeHtml(folder)}</h3><ul>${rows.filter((r) => r.folder === folder)
      .map((r) => `<li><a href="${escapeHtml(`${ctx.base}/files/${r.id}`)}">${escapeHtml(r.name)}</a></li>`).join('')}</ul>`).join('')}</div>`;
  },
}]);

/** The core's blocks are registered above; a plugin's through plugins.ts. */
export const CORE_BLOCKS_REGISTERED = CORE_WEBSITE_BLOCKS.every((id) => BLOCKS.has(id));

/** A page's text as HTML: Markdown (escaped), pictures of its own (`doc:<id>` -> /images/<id>), safe links only. */
export function pageTextHtml(markdown: string, base: string): string {
  return renderMarkdown(markdown, {
    image: (src, alt) => {
      const id = newsImageId(unescapeHtml(src));
      return id ? `<img src="${escapeHtml(`${base}/images/${id}`)}" alt="${alt}" loading="lazy" decoding="async">` : alt;
    },
    link: (href, label) => (safeHref(unescapeHtml(href)) ? `<a href="${href}" rel="noopener">${label}</a>` : label),
  });
}

/** A page's body with its blocks drawn: unknown blocks (a module switched off) leave nothing. */
export async function pageBodyHtml(body: string, ctx: WebsiteBlockContext, blocks: readonly WebsiteBlock[]): Promise<string> {
  const out: string[] = [];
  for (const part of pageParts(body)) {
    if (part.kind === 'text') out.push(pageTextHtml(part.markdown, ctx.base));
    else {
      const block = blocks.find((b) => b.id === part.id);
      const html = block ? await block.render(ctx).catch(() => '') : '';
      if (html) out.push(`<section class="block block-${escapeHtml(part.id)}">${html}</section>`);
    }
  }
  return out.join('\n');
}

export interface SiteShell {
  lang: string;
  siteTitle: string;
  pageTitle: string;
  /** The page's path ('' = home). */
  path: string;
  menu: { path: string; title: string }[];
  base: string;
  logo: string | null;
  bodyHtml: string;
}

/** The whole page: header with logo, title and menu, the page, a small footer. No script. */
export function siteHtml(s: SiteShell): string {
  const href = (path: string) => escapeHtml(`${s.base}/${path}`);
  const title = s.path === '' ? s.siteTitle : `${s.pageTitle} – ${s.siteTitle}`;
  const menu = s.menu.length > 1
    ? `<nav><ul>${s.menu.map((m) => `<li><a href="${href(m.path)}"${m.path === s.path ? ' aria-current="page"' : ''}>${escapeHtml(m.title)}</a></li>`).join('')}</ul></nav>`
    : '';
  return `<!DOCTYPE html>
<html lang="${escapeHtml(s.lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="${href('style.css')}">
</head>
<body>
<header><div class="wrap"><a class="brand" href="${href('')}">${s.logo ? `<img src="${escapeHtml(s.logo)}" alt="">` : ''}<span>${escapeHtml(s.siteTitle)}</span></a>${menu}</div></header>
<main class="wrap">
<h1>${escapeHtml(s.pageTitle)}</h1>
${s.bodyHtml}
</main>
<footer><div class="wrap">${escapeHtml(s.siteTitle)} · ${escapeHtml(PRODUCT.name)}</div></footer>
</body>
</html>
`;
}

/** The site's stylesheet in the organization's colors (its header color, else the product's). */
export function siteCss(brandingRaw: unknown): string {
  const b = parseBranding(brandingRaw);
  const accent = b.headerColor ?? '#1a7f6e';
  const onAccent = isDarkColor(accent) ? '#ffffff' : '#111111';
  const page = b.backgroundColor ?? '#f6f7f9';
  return `*{box-sizing:border-box}
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;line-height:1.6;color:#1d232b;background:${page}}
.wrap{max-width:960px;margin:0 auto;padding:0 20px}
header{background:${accent};color:${onAccent}}
header .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding-top:14px;padding-bottom:14px}
.brand{display:flex;align-items:center;gap:12px;color:inherit;text-decoration:none;font-weight:700;font-size:1.3rem}
.brand img{height:44px;width:auto;border-radius:6px;background:#fff}
nav ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:4px}
nav a{color:inherit;text-decoration:none;padding:6px 12px;border-radius:999px;display:block}
nav a:hover,nav a[aria-current=page]{background:rgba(255,255,255,.2)}
main{background:#fff;margin-top:24px;margin-bottom:24px;padding-top:8px;padding-bottom:24px;border-radius:12px;box-shadow:0 1px 3px rgba(0,0,0,.08)}
h1{font-size:2rem;line-height:1.2;margin:24px 0 16px}
h2{margin-top:32px}
a{color:${accent}}
img{max-width:100%;height:auto;border-radius:8px}
blockquote{margin:16px 0;padding:8px 16px;border-left:4px solid ${accent};background:#f3f5f7}
.block{margin:24px 0}
.muted{color:#5b6573}
.events{list-style:none;padding:0;margin:0;display:grid;gap:12px}
.events li{border:1px solid #e3e8f0;border-radius:10px;padding:12px 16px}
.events .when{font-size:.9rem;color:#5b6573}
.events .what{font-weight:700;font-size:1.1rem}
.events .where{color:#5b6573}
.library h3{margin-bottom:4px}
.button{display:inline-block;background:${accent};color:${onAccent};padding:10px 20px;border-radius:999px;text-decoration:none;font-weight:600}
footer{color:#5b6573;font-size:.9rem;padding:8px 0 32px}
`;
}
