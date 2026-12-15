import { createHmac, timingSafeEqual } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { escapeHtml, renderMarkdown, safeHref, unescapeHtml } from '@apensum/shared/markdown';
import { newsImageId, newsTextFor, type NewsTexts } from '@apensum/shared/news';
import { isDarkColor, parseBranding } from '@apensum/shared/branding';
import { CORE_WEBSITE_BLOCKS, DEFAULT_FRAME, LAYOUT_BLOCKS, MAX_CONTACT_MESSAGE, SOCIAL_NAMES, SOCIAL_NETWORKS, fillFrame, frameProblem, pageParts, type SiteFooter, type SiteTemplate } from '@apensum/shared/website';
import { PRODUCT } from '@apensum/shared/product';
import type { Db } from './db.service';
import { clock } from './clock';
import { purposeKey } from './jwt';
import { listsBlockHtml } from './list-website';

/** The four languages a block's name comes in (the editor's "Insert block"). */
export interface BlockNames { en: string; de: string; fr: string; it: string }

/** What a block is drawn for: the organization, the visitor's language, where the site's own links start. */
export interface WebsiteBlockContext {
  db: Db;
  orgId: string;
  /** The organization's name. */
  orgName: string;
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
  /** The page's path ('' = home), e.g. for a form to come back to. */
  path: string;
  /** The address's query (`?contact=sent` after the contact form, `?<block id>=sent` after a block's form). */
  query: Record<string, string>;
  /**
   * What a block's own form sent when the page is drawn again because it was not taken (`post` answered an error code,
   * which is in `query[<block id>]`), to fill the fields in again; null otherwise.
   */
  form: Record<string, string> | null;
  /** The hidden fields a block's form puts first (when it was drawn, signed; the page; a field only bots fill in). */
  formFields: string;
}

/** What a block's form is taken with: the page's context and the visitor's address (for limits). */
export interface WebsitePostContext extends WebsiteBlockContext {
  ip: string;
}

/**
 * A block a page puts on its own line, `[[id]]`: the core's (`events`, `library`) or a module's
 * (`ApiPlugin.websiteBlocks`, e.g. the club's `club_join`). `render` gives HTML: everything from data escaped
 * (`escapeHtml`), nothing that runs; '' shows nothing.
 * A block may have a form of its own (`<form method="post" action="<base>/block/<id>">`, `ctx.formFields` first): the
 * core checks it is a person's (the hidden field, the signed time) and calls `post` with the fields sent; it answers
 * `sent` (the visitor comes back to the page with `?<id>=sent#<id>`) or an error code (the page is drawn again with
 * `query[<id>]` the code and `form` what was sent).
 */
export interface WebsiteBlock {
  id: string;
  names: BlockNames;
  render: (ctx: WebsiteBlockContext) => Promise<string>;
  post?: (ctx: WebsitePostContext, form: Record<string, string>) => Promise<string>;
}

/** The hidden fields a block's form starts with: when it was drawn (signed), the page to come back to, the bots' field. */
export function blockFormFields(orgId: string, path: string, now = Date.now()): string { // real time: a form's age against bots
  return `<input type="hidden" name="t" value="${escapeHtml(contactToken(orgId, now))}"><input type="hidden" name="page" value="${escapeHtml(path)}">
<p class="hp" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></p>`;
}

/** A block's form as sent: only text fields, each at most this long; the core's own fields left out. */
export const MAX_BLOCK_FIELD = 2000;
export function blockFormValues(body: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries((body ?? {}) as Record<string, unknown>)) {
    if (typeof v !== 'string' || k === 't' || k === 'page' || k === 'website' || !/^[A-Za-z0-9_-]{1,40}$/.test(k)) continue;
    out[k] = v.slice(0, MAX_BLOCK_FIELD);
  }
  return out;
}

const BLOCKS = new Map<string, { module: string; block: WebsiteBlock }>();

export function registerWebsiteBlocks(module: string, blocks: readonly WebsiteBlock[]): void {
  for (const block of blocks) {
    if (LAYOUT_BLOCKS.includes(block.id)) throw new Error(`website block ${block.id}: a layout line's id`);
    BLOCKS.set(block.id, { module, block });
  }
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

/** A day as the visitor reads it. */
function dayText(iso: string, lang: string, timeZone = 'UTC'): string {
  const locale = { de: 'de-CH', fr: 'fr-CH', it: 'it-CH' }[lang] ?? 'en-GB';
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone }).format(new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso));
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

/** The news posts marked for the website, the latest five: title, day, text with its pictures, in the visitor's language. */
registerWebsiteBlocks('news', [{
  id: 'news',
  names: { en: 'News', de: 'News', fr: 'Actualités', it: 'Notizie' },
  render: async (ctx) => {
    const rows = (await ctx.db.execute(sql`
      SELECT texts, to_char(published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS published_at FROM news_posts
      WHERE organization_id = ${ctx.orgId}::uuid AND on_website AND published_at IS NOT NULL ORDER BY published_at DESC LIMIT 5`)).rows as { texts: NewsTexts; published_at: string }[];
    const posts = rows.map((r) => ({ text: newsTextFor(r.texts, ctx.lang), at: r.published_at })).filter((p) => p.text);
    if (!posts.length) return '';
    return `<div class="news">${posts.map((p) => `<article><div class="when">${escapeHtml(dayText(p.at, ctx.lang, ctx.timeZone || 'UTC'))}</div>`
      + `<h3>${escapeHtml(p.text!.title)}</h3>${pageTextHtml(p.text!.body, ctx.base)}</article>`).join('')}</div>`;
  },
}]);

/** The albums, the latest twelve with pictures: title, day, the pictures linking to themselves. */
registerWebsiteBlocks('website', [{
  id: 'gallery',
  names: { en: 'Picture gallery', de: 'Bildergalerie', fr: 'Galerie de photos', it: 'Galleria fotografica' },
  render: async (ctx) => {
    const rows = (await ctx.db.execute(sql`
      SELECT a.title, to_char(a.day, 'YYYY-MM-DD') AS day,
             (SELECT COALESCE(json_agg(d.id ORDER BY d.created_at, d.id), '[]'::json) FROM documents d
              WHERE d.organization_id = a.organization_id AND d.source_table = 'website_albums' AND d.source_table_id = a.id) AS pictures
      FROM website_albums a WHERE a.organization_id = ${ctx.orgId}::uuid ORDER BY a.day DESC, a.title LIMIT 12`)).rows as { title: string; day: string; pictures: string[] }[];
    const albums = rows.filter((a) => a.pictures.length);
    if (!albums.length) return '';
    return `<div class="gallery">${albums.map((a) => `<section><h3>${escapeHtml(a.title)}</h3><div class="when">${escapeHtml(dayText(a.day, ctx.lang))}</div>`
      + `<div class="pictures">${a.pictures.map((id) => `<a href="${escapeHtml(`${ctx.base}/images/${id}`)}"><img src="${escapeHtml(`${ctx.base}/images/${id}`)}" alt="" loading="lazy" decoding="async"></a>`).join('')}</div></section>`).join('')}</div>`;
  },
}, {
  id: 'contact',
  names: { en: 'Contact form', de: 'Kontaktformular', fr: 'Formulaire de contact', it: 'Modulo di contatto' },
  render: async (ctx) => {
    const [site] = (await ctx.db.execute(sql`SELECT contact_email FROM websites WHERE organization_id = ${ctx.orgId}::uuid`)).rows as { contact_email: string | null }[];
    if (!site?.contact_email) return '';
    return contactFormHtml(ctx.lang, ctx.base, ctx.path, ctx.query.contact ?? '', contactToken(ctx.orgId));
  },
}]);

/** The shared lists marked for the website (list-website.ts). */
registerWebsiteBlocks('lists', [{
  id: 'lists',
  names: { en: 'Lists', de: 'Listen', fr: 'Listes', it: 'Liste' },
  render: (ctx) => listsBlockHtml(ctx.db, ctx.orgId, ctx.lang, ctx.base),
}]);

const CONTACT_TEXTS: Record<string, Record<string, string>> = {
  de: { name: 'Name', email: 'E-Mail', message: 'Nachricht', send: 'Senden', sent: 'Danke! Ihre Nachricht ist angekommen.', failed: 'Die Nachricht konnte nicht gesendet werden. Bitte versuchen Sie es später noch einmal.', expired: 'Die Seite war zu lange offen. Bitte senden Sie die Nachricht noch einmal.' },
  fr: { name: 'Nom', email: 'E-mail', message: 'Message', send: 'Envoyer', sent: 'Merci ! Votre message est bien arrivé.', failed: 'Le message n’a pas pu être envoyé. Veuillez réessayer plus tard.', expired: 'La page est restée ouverte trop longtemps. Veuillez renvoyer le message.' },
  it: { name: 'Nome', email: 'E-mail', message: 'Messaggio', send: 'Invia', sent: 'Grazie! Il suo messaggio è arrivato.', failed: 'Non è stato possibile inviare il messaggio. Riprovi più tardi.', expired: 'La pagina è rimasta aperta troppo a lungo. Invii di nuovo il messaggio.' },
  en: { name: 'Name', email: 'E-mail', message: 'Message', send: 'Send', sent: 'Thank you! Your message has arrived.', failed: 'The message could not be sent. Please try again later.', expired: 'The page was open too long. Please send the message again.' },
};

/** The contact form (no script): a hidden field only bots fill in, a signed time to tell a bot's speed; after sending a line saying how it went. */
export function contactFormHtml(lang: string, base: string, path: string, state: string, token: string): string {
  const x = CONTACT_TEXTS[lang] ?? CONTACT_TEXTS.en;
  if (state === 'sent') return `<p class="notice" id="contact" role="status">${escapeHtml(x.sent)}</p>`;
  const notice = state === 'failed' || state === 'expired' ? `<p class="notice error" role="alert">${escapeHtml(x[state])}</p>` : '';
  return `<form class="contact" id="contact" method="post" action="${escapeHtml(`${base}/contact`)}">${notice}
<input type="hidden" name="t" value="${escapeHtml(token)}"><input type="hidden" name="page" value="${escapeHtml(path)}">
<p class="hp" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></p>
<label>${escapeHtml(x.name)}<input name="name" required maxlength="120" autocomplete="name"></label>
<label>${escapeHtml(x.email)}<input type="email" name="email" required maxlength="200" autocomplete="email"></label>
<label>${escapeHtml(x.message)}<textarea name="message" required rows="6" maxlength="${MAX_CONTACT_MESSAGE}"></textarea></label>
<button class="button" type="submit">${escapeHtml(x.send)}</button></form>`;
}

const contactMac = (orgId: string, at: number) => createHmac('sha256', purposeKey('website-contact')).update(`${orgId}:${at}`).digest('base64url').slice(0, 22);

/** When the form was drawn, signed for this organization: `<ms>.<mac>`. */
export function contactToken(orgId: string, now = Date.now()): string { // real time: a form's age against bots
  return `${now}.${contactMac(orgId, now)}`;
}

/** How long ago (ms) a token of this organization was made; null when it is not one. */
export function contactTokenAge(orgId: string, token: unknown, now = Date.now()): number | null { // real time: a form's age against bots
  const m = typeof token === 'string' ? /^(\d{10,16})\.([A-Za-z0-9_-]{22})$/.exec(token) : null;
  if (!m) return null;
  const at = Number(m[1]);
  const want = Buffer.from(contactMac(orgId, at));
  const got = Buffer.from(m[2]);
  return want.length === got.length && timingSafeEqual(want, got) && at <= now ? now - at : null;
}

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
  // Two columns: [[columns]] opens them, [[next]] the second, [[end]] (or the page's end) closes them.
  let columns = 0;
  for (const part of pageParts(body)) {
    if (part.kind === 'text') out.push(pageTextHtml(part.markdown, ctx.base));
    else if (part.id === 'columns') {
      if (columns) out.push('</div></div>');
      out.push('<div class="columns"><div class="column">');
      columns = 1;
    } else if (part.id === 'next') {
      if (columns === 1) { out.push('</div><div class="column">'); columns = 2; }
    } else if (part.id === 'end') {
      if (columns) out.push('</div></div>');
      columns = 0;
    } else {
      const block = blocks.find((b) => b.id === part.id);
      const html = block ? await block.render(ctx).catch(() => '') : '';
      if (html) out.push(`<section class="block block-${escapeHtml(part.id)}">${html}</section>`);
    }
  }
  if (columns) out.push('</div></div>');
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
  /** The design (it only names the stylesheet). */
  template?: SiteTemplate;
  /** Changes with the stylesheet (design and own CSS), so a browser fetches the new one at once. */
  styleVersion?: string;
  /** The page's title picture (its address) and the line over it. */
  hero?: { src: string; text: string } | null;
  /** The organization's own frame (DEFAULT_FRAME's placeholders); empty or unusable: the design's. */
  frame?: string;
  /** For search engines and link previews: the page's description, its own address and a picture (absolute addresses). */
  meta?: { description: string; url: string; image: string | null; wide?: boolean } | null;
  /** The browser tab's icon (the organization's logo, served by the site). */
  icon?: string | null;
  /** The footer's text, social links and legal notice page (`footerHtml`); without it the site's title and the product. */
  footer?: SiteFooter | null;
  /** The paths of the site's pages (the footer links its legal notice only when that page is there). */
  paths?: readonly string[];
}

/** The footer's words in the site's language. */
const FOOTER_TEXTS: Record<string, { imprint: string; social: string }> = {
  de: { imprint: 'Impressum', social: 'Soziale Netzwerke' },
  fr: { imprint: 'Mentions légales', social: 'Réseaux sociaux' },
  it: { imprint: 'Note legali', social: 'Social network' },
  en: { imprint: 'Legal notice', social: 'Social networks' },
};

/**
 * The footer ({{footer}}): its text (Markdown, links only, no pictures), its social links, then the site's title, the
 * legal notice (when that page is there) and the product.
 */
export function footerHtml(footer: SiteFooter | null | undefined, siteTitle: string, base: string, lang: string, paths: readonly string[] = []): string {
  const words = FOOTER_TEXTS[lang] ?? FOOTER_TEXTS.en;
  const out: string[] = [];
  if (footer?.text.trim()) {
    out.push(`<div class="footer-text">${renderMarkdown(footer.text, {
      image: (_src, alt) => alt,
      link: (href, label) => (safeHref(unescapeHtml(href)) ? `<a href="${href}" rel="noopener">${label}</a>` : label),
    })}</div>`);
  }
  const links = SOCIAL_NETWORKS.filter((n) => footer?.links[n]);
  if (links.length) {
    out.push(`<ul class="social" aria-label="${escapeHtml(words.social)}">${links
      .map((n) => `<li><a href="${escapeHtml(footer!.links[n]!)}" rel="noopener me">${escapeHtml(SOCIAL_NAMES[n])}</a></li>`).join('')}</ul>`);
  }
  const imprint = footer?.imprint && paths.includes(footer.imprint)
    ? ` · <a href="${escapeHtml(`${base}/${footer.imprint}`)}">${escapeHtml(words.imprint)}</a>` : '';
  out.push(`<div class="footer-meta">${escapeHtml(siteTitle)}${imprint} · ${escapeHtml(PRODUCT.name)}</div>`);
  return out.join('\n');
}

/** The page shown for an address that is no page, in the site's language. */
const NOT_FOUND: Record<string, { title: string; text: string; home: string }> = {
  de: { title: 'Seite nicht gefunden', text: 'Diese Seite gibt es nicht (mehr).', home: 'Zur Startseite' },
  fr: { title: 'Page introuvable', text: 'Cette page n’existe pas (ou plus).', home: 'Vers la page d’accueil' },
  it: { title: 'Pagina non trovata', text: 'Questa pagina non esiste (più).', home: 'Alla pagina iniziale' },
  en: { title: 'Page not found', text: 'This page does not exist (anymore).', home: 'To the home page' },
};

/** The not-found page's title and text with a way back home. */
export function notFoundPage(lang: string, base: string): { title: string; bodyHtml: string } {
  const w = NOT_FOUND[lang] ?? NOT_FOUND.en;
  return { title: w.title, bodyHtml: `<p>${escapeHtml(w.text)}</p>\n<p><a class="button" href="${escapeHtml(`${base}/`)}">${escapeHtml(w.home)}</a></p>` };
}

/** The site's pages for search engines: every page at its address (the home page at the root). */
export function sitemapXml(origin: string, paths: readonly string[]): string {
  const urls = [...new Set(paths)].map((p) => `  <url><loc>${escapeHtml(`${origin}/${p}`)}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/** Search engines may read everything; the sitemap says where the pages are. */
export function robotsTxt(origin: string): string {
  return `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`;
}

/** The locale a link preview names (Open Graph), for the site's language. */
const OG_LOCALE: Record<string, string> = { de: 'de_CH', fr: 'fr_CH', it: 'it_CH', en: 'en_GB' };

/** The head's lines for search engines, link previews (Open Graph) and the tab's icon. */
function headMeta(s: SiteShell): string {
  const lines: string[] = [];
  const m = s.meta;
  if (m) {
    const attr = (v: string) => escapeHtml(v);
    if (m.description) lines.push(`<meta name="description" content="${attr(m.description)}">`);
    lines.push(`<link rel="canonical" href="${attr(m.url)}">`);
    lines.push('<meta property="og:type" content="website">');
    lines.push(`<meta property="og:site_name" content="${attr(s.siteTitle)}">`);
    lines.push(`<meta property="og:title" content="${attr(s.path === '' ? s.siteTitle : s.pageTitle)}">`);
    if (m.description) lines.push(`<meta property="og:description" content="${attr(m.description)}">`);
    lines.push(`<meta property="og:url" content="${attr(m.url)}">`);
    lines.push(`<meta property="og:locale" content="${OG_LOCALE[s.lang] ?? 'en_GB'}">`);
    if (m.image) lines.push(`<meta property="og:image" content="${attr(m.image)}">`);
    lines.push(`<meta name="twitter:card" content="${m.image && m.wide !== false ? 'summary_large_image' : 'summary'}">`);
  }
  if (s.icon) lines.push(`<link rel="icon" href="${escapeHtml(s.icon)}">`);
  return lines.length ? `${lines.join('\n')}\n` : '';
}

/** The whole page: the site's head (its stylesheet, no script), then the frame (header, title picture, page, footer) filled in. */
export function siteHtml(s: SiteShell): string {
  const href = (path: string) => escapeHtml(`${s.base}/${path}`);
  const title = s.path === '' ? s.siteTitle : `${s.pageTitle} – ${s.siteTitle}`;
  const menu = s.menu.length > 1
    ? `<nav><ul>${s.menu.map((m) => `<li><a href="${href(m.path)}"${m.path === s.path ? ' aria-current="page"' : ''}>${escapeHtml(m.title)}</a></li>`).join('')}</ul></nav>`
    : '';
  const hero = s.hero
    ? `<section class="hero"><img src="${escapeHtml(s.hero.src)}" alt=""><div class="hero-text"><div class="wrap"><h1>${escapeHtml(s.pageTitle)}</h1>${s.hero.text ? `<p>${escapeHtml(s.hero.text)}</p>` : ''}</div></div></section>\n`
    : '';
  const frame = s.frame && s.frame.trim() && frameProblem(s.frame) === null ? s.frame : DEFAULT_FRAME;
  const body = fillFrame(frame, {
    home: href(''),
    logo: s.logo ? `<img src="${escapeHtml(s.logo)}" alt="">` : '',
    siteTitle: escapeHtml(s.siteTitle),
    pageTitle: escapeHtml(s.pageTitle),
    menu,
    hero,
    heading: s.hero ? '' : `<h1>${escapeHtml(s.pageTitle)}</h1>\n`,
    content: s.bodyHtml,
    footer: footerHtml(s.footer, s.siteTitle, s.base, s.lang, s.paths),
    product: escapeHtml(PRODUCT.name),
  });
  return `<!DOCTYPE html>
<html lang="${escapeHtml(s.lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
${headMeta(s)}<link rel="stylesheet" href="${href(`style.css?v=${s.styleVersion ?? s.template ?? 'classic'}`)}">
</head>
<body>
${body}
</body>
</html>
`;
}

/** A color mixed with white (`amount` 0 = the color, 1 = white), as #rrggbb. */
export function tint(hex: string, amount: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const mix = (c: number) => Math.round(c + (255 - c) * amount).toString(16).padStart(2, '0');
  return `#${mix((n >> 16) & 255)}${mix((n >> 8) & 255)}${mix(n & 255)}`;
}

/** A color mixed with black (`amount` 0 = the color, 1 = black), as #rrggbb. */
export function shade(hex: string, amount: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '#000000';
  const n = parseInt(m[1], 16);
  const mix = (c: number) => Math.round(c * (1 - amount)).toString(16).padStart(2, '0');
  return `#${mix((n >> 16) & 255)}${mix((n >> 8) & 255)}${mix(n & 255)}`;
}

/** What every design shares: the text, pictures, blocks and the title picture's frame. */
function baseCss(accent: string, onAccent: string): string {
  return `*{box-sizing:border-box}
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;line-height:1.6;color:#1d232b}
.wrap{max-width:960px;margin:0 auto;padding:0 20px}
.brand{display:flex;align-items:center;gap:12px;color:inherit;text-decoration:none;font-weight:700;font-size:1.3rem}
.brand img{height:44px;width:auto;border-radius:6px;background:#fff}
nav ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:4px}
nav a{color:inherit;text-decoration:none;padding:6px 12px;display:block}
h1{font-size:2rem;line-height:1.2;margin:24px 0 16px}
h2{margin-top:32px}
a{color:${isDarkColor(accent) ? accent : shade(accent, 0.45)}}
img{max-width:100%;height:auto;border-radius:8px}
blockquote{margin:16px 0;padding:8px 16px;border-left:4px solid ${accent};background:#f3f5f7}
.block{margin:24px 0}
main>:first-child{margin-top:0}
.muted{color:#5b6573}
.events{list-style:none;padding:0;margin:0;display:grid;gap:12px}
.events li{border:1px solid #e3e8f0;border-radius:10px;padding:12px 16px;background:#fff}
.events .when{font-size:.9rem;color:#5b6573}
.events .what{font-weight:700;font-size:1.1rem}
.events .where{color:#5b6573}
.events .shifts{list-style:none;padding:0;margin:8px 0 0;display:grid;gap:4px}
.events .shifts li{border:none;border-radius:0;box-shadow:none;background:none;padding:0}
.shifts .free{color:#15803d;font-size:.9rem}
.shifts .full{color:#5b6573;font-size:.9rem}
.library h3{margin-bottom:4px}
.columns{display:grid;grid-template-columns:1fr 1fr;gap:32px;align-items:start}
.column>:first-child{margin-top:0}
@media (max-width:720px){.columns{grid-template-columns:1fr;gap:0}}
.news article{padding:4px 0 16px;border-bottom:1px solid #e3e8f0}
.news article:last-child{border-bottom:none}
.news h3{margin:2px 0 8px;font-size:1.3rem}
.news .when,.gallery .when{font-size:.9rem;color:#5b6573}
.gallery h3{margin:24px 0 0}
.gallery .pictures{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;margin-top:10px}
.gallery .pictures img{width:100%;aspect-ratio:4/3;object-fit:cover;display:block}
.contact{display:grid;gap:14px;max-width:560px}
.contact label{display:grid;gap:4px;font-weight:600}
.contact input,.contact textarea,.contact select{font:inherit;font-weight:400;padding:10px 12px;border:1px solid #c9d1da;border-radius:8px;background:#fff;color:inherit}
.contact input:focus,.contact textarea:focus,.contact select:focus{outline:2px solid ${accent};outline-offset:1px;border-color:transparent}
.contact button{justify-self:start;border:none;cursor:pointer;font:inherit;font-weight:600}
.contact .row{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:14px}
.contact fieldset{border:none;padding:0;margin:0;display:grid;gap:8px}
.contact legend{font-weight:600;padding:0;margin-bottom:6px}
.contact label.check{display:flex;gap:10px;align-items:flex-start;font-weight:400}
.contact label.check input{padding:0;margin-top:4px}
.contact .hint{font-size:.9rem;color:#5b6573;margin:0}
.contact details summary{cursor:pointer;font-weight:600}
.contact details[open] summary{margin-bottom:10px}
.contact details .row+.row{margin-top:10px}
.contact .text{white-space:pre-line;padding:12px 16px;border-radius:8px;background:#f3f5f8}
.board{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;margin:0}
.board div{padding:12px 16px;border:1px solid #e3e8f0;border-radius:10px;background:#fff}
.board dt{font-size:.9rem;color:#5b6573}
.board dd{margin:2px 0 0;font-weight:600}
.site-list+.site-list{margin-top:40px}
.site-list h3{margin:24px 0 8px}
.list-table{overflow-x:auto}
.list-table table{width:100%;border-collapse:collapse;background:#fff}
.list-table th,.list-table td{text-align:left;padding:8px 12px;border-bottom:1px solid #e3e8f0;vertical-align:top}
.list-table th{font-size:.85rem;color:#5b6573;font-weight:600}
.list-table .num{text-align:right;white-space:nowrap}
.list-table tr.group th{padding:20px 12px 6px;font-size:1.05rem;color:inherit;font-weight:700;border-bottom:2px solid #e3e8f0}
.list-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:16px}
.list-card{border:1px solid #e3e8f0;border-radius:10px;background:#fff;overflow:hidden}
.list-card img{width:100%;aspect-ratio:4/3;object-fit:cover;display:block}
.list-card-body{padding:12px 16px}
.list-card h4{margin:0 0 6px;font-size:1.05rem}
.list-card dl{display:grid;grid-template-columns:auto 1fr;gap:2px 10px;margin:0 0 6px;font-size:.92rem}
.list-card dt{color:#5b6573}
.list-card dd{margin:0}
.list-card .text{font-size:.95rem}
.list-card .text>:first-child{margin-top:0}
.list-card .text>:last-child{margin-bottom:0}
.hp{position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden}
.notice{padding:12px 16px;border-radius:8px;background:#e8f5ee;color:#14532d}
.notice.error{background:#fdecec;color:#7f1d1d}
.button{display:inline-block;background:${accent};color:${onAccent};padding:10px 20px;border-radius:999px;text-decoration:none;font-weight:600}
.hero{position:relative;height:clamp(220px,42vw,440px);overflow:hidden;background:#2b3138}
.hero img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:0}
.hero-text{position:absolute;inset:0;display:flex;align-items:flex-end;color:#fff;background:linear-gradient(to top,rgba(0,0,0,.62),rgba(0,0,0,0) 65%)}
.hero-text .wrap{width:100%;padding-bottom:28px}
.hero h1{margin:0 0 6px;color:#fff;font-size:clamp(1.8rem,4.5vw,3rem);text-shadow:0 1px 4px rgba(0,0,0,.45)}
.hero p{margin:0;font-size:1.15rem;max-width:40em;text-shadow:0 1px 3px rgba(0,0,0,.45)}
footer{color:#5b6573;font-size:.9rem;padding:8px 0 32px}
.footer-text>:first-child{margin-top:0}
.footer-text p{margin:0 0 6px}
footer .social{list-style:none;padding:0;margin:8px 0;display:flex;flex-wrap:wrap;gap:4px 16px}
.footer-meta{margin-top:8px}
`;
}

const DESIGNS: Record<SiteTemplate, (accent: string, onAccent: string, page: string | null) => string> = {
  /** A bar in the organization's color, the page on a white card. */
  classic: (accent, onAccent, page) => `body{background:${page ?? '#f6f7f9'}}
header{background:${accent};color:${onAccent}}
header .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding-top:14px;padding-bottom:14px}
nav a{border-radius:999px}
nav a:hover,nav a[aria-current=page]{background:rgba(255,255,255,.2)}
main.wrap{background:#fff;margin-top:24px;margin-bottom:24px;padding-top:24px;padding-bottom:24px;border-radius:12px;box-shadow:0 1px 3px rgba(0,0,0,.08)}
`,
  /** White and wide, large type, the color in the details. */
  modern: (accent, onAccent) => `body{background:#fff}
.wrap{max-width:1100px}
header{background:#fff;color:#111;border-bottom:1px solid #e6e8eb;position:sticky;top:0;z-index:2}
header .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding-top:16px;padding-bottom:16px}
.brand{font-size:1.2rem;letter-spacing:-.01em}
nav a{color:#3b4350;font-weight:500;border-bottom:2px solid transparent;padding:6px 2px;margin:0 10px}
nav a:hover{color:#111}
nav a[aria-current=page]{color:#111;border-bottom-color:${accent}}
main.wrap{padding-top:40px;padding-bottom:48px}
h1{font-size:clamp(2.2rem,5vw,3.2rem);font-weight:800;letter-spacing:-.02em;margin-top:32px}
h2{font-size:1.6rem;letter-spacing:-.01em}
.hero{height:clamp(260px,50vw,560px)}
.events{grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px}
.events li{border:none;border-top:4px solid ${accent};border-radius:0;box-shadow:0 2px 12px rgba(0,0,0,.07);padding:16px 18px}
.button{border-radius:6px;padding:12px 24px}
.button:hover{filter:brightness(1.08)}
footer{border-top:1px solid #e6e8eb;padding-top:20px}
`,
  /** Soft colors, rounded shapes, titles in a serif. */
  friendly: (accent, onAccent, page) => `body{background:${page ?? tint(accent, 0.92)}}
header{background:${accent};color:${onAccent};border-radius:0 0 28px 28px}
header .wrap{display:flex;flex-direction:column;align-items:center;gap:10px;padding-top:22px;padding-bottom:18px;text-align:center}
.brand{flex-direction:column;gap:8px;font-family:Georgia,"Times New Roman",serif;font-size:1.6rem;font-weight:700}
.brand img{height:64px;border-radius:50%}
nav ul{justify-content:center}
nav a{border-radius:999px;background:rgba(255,255,255,.16)}
nav a:hover,nav a[aria-current=page]{background:rgba(255,255,255,.34)}
h1,h2,h3{font-family:Georgia,"Times New Roman",serif}
main.wrap{background:#fff;margin-top:24px;margin-bottom:24px;padding-top:28px;padding-bottom:28px;border-radius:24px;box-shadow:0 6px 24px rgba(0,0,0,.06)}
.hero{max-width:920px;margin:24px auto 0;border-radius:24px;height:clamp(220px,38vw,400px)}
.hero-text{align-items:center;justify-content:center;text-align:center;background:rgba(0,0,0,.34)}
.hero-text .wrap{padding-bottom:0}
.hero p{margin:0 auto}
.events li{border:none;border-left:6px solid ${accent};border-radius:16px;background:${tint(accent, 0.94)}}
blockquote{border-radius:0 12px 12px 0;background:${tint(accent, 0.92)}}
footer{text-align:center}
footer .social{justify-content:center}
`,
  /** A dark bar with a stripe in the color, bold capitals, slanted accents. */
  sporty: (accent, onAccent) => `body{background:#f2f3f5}
header{background:#15181d;color:#fff;border-bottom:6px solid ${accent}}
header .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding-top:14px;padding-bottom:14px}
.brand{text-transform:uppercase;letter-spacing:.04em;font-weight:900;font-style:italic}
.brand img{border-radius:4px}
nav a{text-transform:uppercase;font-weight:700;font-size:.85rem;letter-spacing:.08em;padding:8px 14px;transform:skewX(-12deg)}
nav a:hover,nav a[aria-current=page]{background:${accent};color:${onAccent}}
h1,h2{text-transform:uppercase;font-weight:900;font-style:italic;letter-spacing:.01em}
h1{font-size:clamp(2rem,5vw,3rem)}
h1::after{content:"";display:block;width:72px;height:6px;margin-top:12px;background:${accent};transform:skewX(-24deg)}
.hero{clip-path:polygon(0 0,100% 0,100% 86%,0 100%)}
.hero h1::after{background:#fff}
.hero-text .wrap{padding-bottom:56px}
main.wrap{padding-top:16px;padding-bottom:40px}
.events li{border:none;border-left:8px solid ${accent};border-radius:0;box-shadow:0 2px 10px rgba(0,0,0,.08)}
.events .what{text-transform:uppercase;font-style:italic;font-weight:900}
.button{border-radius:2px;text-transform:uppercase;letter-spacing:.06em;font-style:italic;transform:skewX(-10deg)}
footer{background:#15181d;color:#aab2bd;padding:24px 0 36px}
footer a{color:#fff}
`,
  /** A newspaper: a serif column, rules instead of cards, the color in the details. */
  journal: (accent) => `body{background:#fbfaf6;font-family:Georgia,"Times New Roman",serif;color:#222}
.wrap{max-width:780px}
header{color:#111;text-align:center;border-bottom:1px solid #d9d4c7}
header .wrap{display:flex;flex-direction:column;align-items:center;gap:10px;padding-top:28px;padding-bottom:0}
.brand{flex-direction:column;font-size:2.4rem;font-weight:700;letter-spacing:-.01em;padding-bottom:14px;border-bottom:4px double #222;width:100%;justify-content:center}
.brand img{height:56px;background:none}
nav ul{justify-content:center;padding:6px 0}
nav a{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-transform:uppercase;font-size:.78rem;letter-spacing:.14em;color:#444;padding:6px 14px}
nav a:hover,nav a[aria-current=page]{color:${accent}}
h1{font-size:clamp(2rem,4.5vw,2.8rem);font-weight:700;text-align:center;margin-top:36px}
h2{font-size:1.5rem;border-top:1px solid #d9d4c7;padding-top:20px}
main.wrap{padding-top:8px;padding-bottom:40px;font-size:1.08rem}
main.wrap>p:first-of-type::first-letter{float:left;font-size:3.4em;line-height:.9;padding:4px 8px 0 0;color:${accent}}
.hero{max-width:780px;margin:24px auto 0;height:clamp(200px,36vw,380px)}
.hero img{filter:saturate(.85)}
.hero-text{text-align:center}
.hero p{margin:0 auto}
blockquote{border-left:none;background:none;font-style:italic;font-size:1.2rem;text-align:center;border-top:1px solid #d9d4c7;border-bottom:1px solid #d9d4c7;padding:16px 24px}
.events{gap:0}
.events li{border:none;border-bottom:1px solid #d9d4c7;border-radius:0;background:none;padding:14px 0}
.events .when,.news .when,.gallery .when{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-transform:uppercase;font-size:.75rem;letter-spacing:.1em;color:${accent}}
.board div,.list-card{border-radius:0;background:none;border-color:#d9d4c7}
.button{border-radius:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-transform:uppercase;letter-spacing:.1em;font-size:.85rem}
footer{border-top:4px double #222;text-align:center;padding-top:20px}
footer .social{justify-content:center}
`,
  /** A dark page, the color as a glow; pictures stand out. */
  dark: (accent, onAccent) => `body{background:#101317;color:#e4e7eb}
a{color:${isDarkColor(accent) ? tint(accent, 0.45) : accent}}
header{background:rgba(16,19,23,.92);border-bottom:1px solid #242a32;position:sticky;top:0;z-index:2}
header .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding-top:14px;padding-bottom:14px}
.brand{color:#fff}
.brand img{background:none}
nav a{color:#b9c0c9;border-radius:999px}
nav a:hover{color:#fff}
nav a[aria-current=page]{color:#fff;background:${accent}33;box-shadow:inset 0 0 0 1px ${accent}88}
h1,h2,h3{color:#fff}
h1{font-size:clamp(2.1rem,5vw,3.2rem);font-weight:800;letter-spacing:-.02em}
main.wrap{padding-top:32px;padding-bottom:48px}
.hero{background:#000}
.hero-text{background:linear-gradient(to top,rgba(16,19,23,1),rgba(16,19,23,0) 70%)}
blockquote{background:#181c22}
.muted,.events .when,.events .where,.news .when,.gallery .when,.board dt,.list-card dt,.list-table th{color:#8e98a4}
.events li,.board div,.list-card,.list-table table{background:#181c22;border-color:#262c35}
.events li{border-radius:14px;box-shadow:0 0 0 1px #262c35,0 0 24px ${accent}14}
.list-table th,.list-table td,.news article{border-color:#262c35}
.contact input,.contact textarea,.contact select{background:#181c22;border-color:#2e3540;color:#e4e7eb}
.contact .text{background:#181c22}
.contact .hint{color:#8e98a4}
.shifts .free{color:#86efac}
.shifts .full{color:#8e98a4}
.notice{background:#12301f;color:#b7f0cd}
.notice.error{background:#3a1616;color:#fbc4c4}
.button{box-shadow:0 0 24px ${accent}66;color:${onAccent}}
img{border-radius:12px}
footer{border-top:1px solid #242a32;color:#8e98a4;padding-top:20px}
`,
  /** Logo and menu in a column on the left; on a narrow screen they go on top. */
  sidebar: (accent, onAccent, page) => `body{background:${page ?? '#f5f6f8'}}
header{background:${accent};color:${onAccent}}
header .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding-top:14px;padding-bottom:14px}
nav a{border-radius:8px}
nav a:hover,nav a[aria-current=page]{background:rgba(255,255,255,.2)}
main.wrap{background:#fff;margin-top:24px;margin-bottom:24px;padding-top:24px;padding-bottom:24px;border-radius:12px}
@media (min-width:900px){
body{padding-left:260px}
header{position:fixed;left:0;top:0;bottom:0;width:260px;overflow-y:auto}
header .wrap{flex-direction:column;align-items:stretch;justify-content:flex-start;gap:28px;padding:32px 20px}
.brand{flex-direction:column;align-items:flex-start;font-size:1.35rem;line-height:1.25}
.brand img{height:72px}
nav ul{flex-direction:column;gap:2px}
nav a{padding:9px 14px}
nav a[aria-current=page]{font-weight:700}
.hero{margin:24px 24px 0;border-radius:16px}
main.wrap{margin:24px;max-width:960px}
footer .wrap{margin:0 24px;max-width:960px}
}
`,
  /** A dotted color, white rounded cards, a tilted title picture. */
  playful: (accent, onAccent) => `body{background-color:${tint(accent, 0.86)};background-image:radial-gradient(${tint(accent, 0.7)} 2px,transparent 2px);background-size:22px 22px;font-family:ui-rounded,"Trebuchet MS","Segoe UI",system-ui,sans-serif}
header .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;background:#fff;border-radius:999px;margin-top:18px;padding:10px 14px 10px 22px;box-shadow:0 6px 0 ${tint(accent, 0.6)}}
.brand{color:${shade(accent, 0.35)};font-weight:800}
.brand img{border-radius:50%}
nav a{border-radius:999px;font-weight:700;color:${shade(accent, 0.35)}}
nav a:hover{background:${tint(accent, 0.85)}}
nav a[aria-current=page]{background:${accent};color:${onAccent}}
h1,h2{color:${shade(accent, 0.4)};font-weight:800}
.hero{max-width:900px;margin:32px auto 0;border-radius:28px;border:8px solid #fff;transform:rotate(-1.2deg);box-shadow:0 10px 0 ${tint(accent, 0.6)}}
.hero-text{background:linear-gradient(to top,rgba(0,0,0,.5),rgba(0,0,0,0) 60%)}
main.wrap{background:#fff;margin-top:32px;margin-bottom:28px;padding-top:28px;padding-bottom:32px;border-radius:32px;box-shadow:0 8px 0 ${tint(accent, 0.6)}}
.events li{border:3px solid ${tint(accent, 0.7)};border-radius:20px;background:${tint(accent, 0.94)}}
.events li:nth-child(even){transform:rotate(.4deg)}
.events li:nth-child(odd){transform:rotate(-.4deg)}
.board div,.list-card{border-radius:20px;border-width:3px}
img{border-radius:18px}
.button{padding:12px 26px;font-weight:800;box-shadow:0 5px 0 ${shade(accent, 0.3)}}
footer{text-align:center}
footer .social{justify-content:center}
`,
};

/** The site's stylesheet: the design, in the organization's colors (its header color, else the product's), then its own CSS. */
export function siteCss(brandingRaw: unknown, template: SiteTemplate = 'classic', customCss = ''): string {
  const b = parseBranding(brandingRaw);
  const accent = b.headerColor ?? '#1a7f6e';
  const onAccent = isDarkColor(accent) ? '#ffffff' : '#111111';
  const own = customCss.trim() ? `\n/* The organization's own CSS */\n${customCss}\n` : '';
  return baseCss(accent, onAccent) + (DESIGNS[template] ?? DESIGNS.classic)(accent, onAccent, b.backgroundColor ?? null) + own;
}
