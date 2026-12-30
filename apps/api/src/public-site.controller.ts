import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Body, Controller, Get, Param, Post, Query, Req, Res } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import { escapeHtml } from '@apensum/shared/markdown';
import type { Request, Response } from 'express';
import { mergeFooter, cleanSiteLook, readSiteDesign, type SiteLook, SITE_LANGUAGES, sitePath, splitSitePath, cleanSitePath, orgSiteFont, siteFonts, cleanPagePath, cleanSiteBackground, embedLookSegment, isSitePhoto, readEmbedLook, type EmbedLook, type SiteBackground, cleanSiteFont, findRedirect, readRedirects, type SiteRedirect, cleanSiteLanguage, cleanTemplate, contactSpec, MAX_MEMBERS_TITLE, MEMBERS_PATHS, MEMBERS_TITLES, membersPathLanguage, firstPicture, MAX_CONTACT_ANSWER, MAX_CONTACT_MESSAGE, pageDescription, pageParts, plainHost, type ContactSpec, readFooter, siteMenu, type MenuItem, siteNameOfHost, type Tile, type SiteFont, type SiteFooter, type SiteLanguage, type SiteTemplate } from '@apensum/shared/website';
import { DbService, type Db } from './db.service';
import { DocumentsService } from './documents.service';
import { OrganizationsService } from './organizations.service';
import { Public, type AuthenticatedRequest } from './jwt.guard';
import { orgTimeZone } from './country';
import { sqlNow, todayIn } from './clock';
import { blockFormFields, blockFormValues, contactAnchor, contactToken, contactTokenAge, embedHtml, embedLookCss, membersOnlyPage, notFoundPage, pageBodyHtml, picturePageHtml, robotsTxt, siteCss, siteFontFile, siteHtml, sitemapXml, websiteBlocksFor, type SiteViewer, type WebsiteBlock } from './website';
import { sendMail, type MailOptions } from './mailer';
import { isValidEmail } from './auth.controller';
import { clientIp } from './client-ip';
import { spamReason } from './site-contact.controller';
import { cleanPage, sitesDomain } from './website.controller';
import { membersPageAddress, membersPageModules } from './members-page';
import { ownDomainsOn } from './own-domain';
import { NotificationsService } from './notifications.service';
import { isVisit } from './website-views';
import { WebsiteViewsService } from './website-views.service';
import { callerUserId, can, isOrgMember } from './access';
import { activeStamp, sessionHolds } from './session-state';
import { cookieOf, readSiteSession, readSiteTicket, SITE_COOKIE, SITE_SESSION_MS, siteCookieHeader, siteReturnPath, siteSessionValue, UsedTickets } from './site-session';
import { isWebsiteListPhoto } from './list-website';
import { parseBranding } from '@apensum/shared/branding';
import { addSignup, cancelSignup, confirmSignup, signupEvent, signupHash, signupLinkPageHtml, signupLinkTitle, signupMail, signupPageHtml, signupSecretAge, takesSignups, type SignupEvent, type SignupFormValues, type SignupSite } from './event-signups';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Nothing runs on a website page; it loads its stylesheet and pictures from itself, logos as data: URLs. */
const CSP = "default-src 'none'; style-src 'self'; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
/** A piece for other websites (`/_embed/...`): the same, but any website may show it in a frame. */
export const EMBED_CSP = CSP.replace("frame-ancestors 'none'", 'frame-ancestors *');
const HOUR = 60 * 60 * 1000;
/** A contact form: per sender (IP) and hour, per website and day; faster than this after drawing it is a bot; older than this the page was open too long. */
export const SITE_CONTACT_PER_IP = 5;
export const SITE_CONTACT_PER_SITE = 50;
export const SITE_CONTACT_MIN_MS = 3000;
export const SITE_CONTACT_MAX_MS = 24 * HOUR;
/** At most this many of the website's makers are told of a message (bell and mail). */
export const CONTACT_EDITORS = 10;

const oneLine = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\r\n\t]+/g, ' ').trim().slice(0, max) : '');

/** The mail a website's contact form sends to the organization's address (never to one from the form), the visitor as Reply-To; null when unusable. */
/**
 * The answers to a contact form's questions (`f1`, `f2`, ... as `contactFormHtml` names them), checked against the
 * questions the page asks (never what the form claims): a choice only one of its answers, several only theirs, a
 * required one given; null when one is missing or not offered.
 */
export function contactAnswers(form: Record<string, unknown>, spec: ContactSpec): { label: string; answer: string }[] | null {
  const out: { label: string; answer: string }[] = [];
  for (const [i, f] of spec.fields.entries()) {
    const raw = form[`f${i + 1}`];
    const given = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]).filter((v): v is string => typeof v === 'string').map((v) => oneLine(v, MAX_CONTACT_ANSWER)).filter(Boolean);
    let answer: string;
    if (f.type === 'text') answer = given[0] ?? '';
    else if (f.type === 'check') answer = given.length ? 'ja' : 'nein';
    else {
      if (given.some((g) => !f.options.includes(g)) || (f.type === 'choice' && given.length > 1)) return null;
      answer = f.options.filter((o) => given.includes(o)).join(', ');
    }
    if (f.required && (f.type === 'check' ? !given.length : !answer)) return null;
    out.push({ label: f.label, answer: answer || '–' });
  }
  return out;
}

export function siteContactMail(form: Record<string, unknown>, to: string, siteTitle: string, url: string, spec: ContactSpec = { title: '', when: '', fields: [] }): MailOptions | null {
  const name = oneLine(form.name, 120);
  const email = oneLine(form.email, 200);
  const message = typeof form.message === 'string' ? form.message.trim().slice(0, MAX_CONTACT_MESSAGE) : '';
  const asks = spec.fields.length > 0;
  // A form with questions has its message optional; a plain one needs it.
  if (!name || !isValidEmail(email) || (!asks && message.length < 2)) return null;
  const answers = contactAnswers(form, spec);
  if (!answers) return null;
  const what = spec.title ? oneLine(spec.title, 120) : 'Kontaktformular';
  return {
    to,
    replyTo: email,
    subject: `[${oneLine(siteTitle, 80)}] ${what}: ${name}`,
    text: [
      ...(spec.title ? [spec.title, ...(spec.when ? [spec.when] : []), ''] : []),
      `Name: ${name}`, `E-Mail: ${email}`,
      ...(answers.length ? ['', ...answers.map((a) => `${a.label}: ${a.answer}`)] : []),
      ...(message ? ['', message] : []),
      '', '-- ', `Gesendet über das Kontaktformular auf ${url}. "Antworten" geht direkt an die Absenderin/den Absender.`,
    ].join('\n'),
  };
}

interface Site {
  orgId: string; slug: string; name: string; membersOnly: boolean; ownDomain: string | null; title: string; template: SiteTemplate; language: SiteLanguage; customCss: string; customHtml: string; footer: SiteFooter; orgName: string; branding: unknown;
  /** Its typefaces (null: the design's own). */
  font: SiteFont | null; headingFont: SiteFont | null;
  /** Its own look (`websites.look`), already in `branding` (withLook); `orgBranding`: the organization's as it is. */
  look: SiteLook | null; orgBranding: unknown;
  /** Its background (null: the design's ground) and its own picture for one. */
  background: SiteBackground | null; backgroundDocumentId: string | null;
  /** The members' page in the menu, under its own title ('' : the language's). */
  membersMenu: boolean; membersTitle: string;
  /** The old site's addresses and where they lead (a 301). */
  redirects: SiteRedirect[];
}

/** The logo's types the site serves, by the name it gives them. */
const LOGO_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml' };

/** The organization's logo of its branding (a data: URL): its type's name and its bytes; null without one. */
export function siteLogo(branding: unknown): { ext: string; mime: string; bytes: Buffer; version: string } | null {
  const logo = (branding as { logo?: unknown } | null)?.logo;
  const m = typeof logo === 'string' ? /^data:([a-z+/]+);base64,([A-Za-z0-9+/]+={0,2})$/.exec(logo) : null;
  const ext = m ? Object.keys(LOGO_TYPES).find((k) => LOGO_TYPES[k] === m[1]) : undefined;
  if (!m || !ext) return null;
  const bytes = Buffer.from(m[2], 'base64');
  return { ext, mime: m[1], bytes, version: createHash('sha256').update(bytes).digest('hex').slice(0, 10) };
}

/** A stylesheet's typefaces (`url(_fonts/...)`) as data, for a page shown away from its site (the editor's preview). */
export async function inlineFonts(css: string): Promise<string> {
  const files = [...new Set([...css.matchAll(/url\(_fonts\/([a-z0-9-]+\.woff2)\)/g)].map((m) => m[1]))];
  let out = css;
  for (const file of files) {
    const found = siteFontFile(file);
    let data = '';
    try {
      if (found) data = (await readFile(join(dirname(require.resolve(`${found.pkg}/package.json`)), found.path))).toString('base64');
    } catch {
      data = '';
    }
    out = out.split(`url(_fonts/${file})`).join(data ? `url(data:font/woff2;base64,${data})` : 'url()');
  }
  return out;
}

/** A site in its own look: its color and logo in place of the organization's, for all that is drawn of it. */
export function withLook<S extends { branding: unknown; orgBranding?: unknown }>(site: S, look: SiteLook | null): S & { look: SiteLook | null; orgBranding: unknown } {
  const orgBranding = site.orgBranding ?? site.branding;
  const branding = { ...(orgBranding && typeof orgBranding === 'object' ? orgBranding : {}), ...(look?.accent ? { headerColor: look.accent } : {}), ...(look?.logo ? { logo: look.logo } : {}) };
  return { ...site, look, orgBranding, branding: look ? branding : orgBranding };
}

/** The logo's address in a page: a look's own from the site (it may be large), the organization's as data; `base` null: as data, for a page shown away from its site. */
function logoSource(site: Site, icon: { ext: string; version: string } | null, base: string | null, logo: unknown): string | null {
  if (typeof logo !== 'string' || !logo.startsWith('data:image/')) return null;
  return base !== null && site.look?.logo && icon ? `${base}/logo.${icon.ext}?v=${icon.version}` : logo;
}

interface SitePageRow { id: string; language: SiteLanguage | null; translation_of: string | null; parent_id: string | null; menu_group: string; path: string; title: string; body: string; in_menu: boolean; hero_document_id: string | null; hero_text: string; seo_title: string; seo_description: string }

/**
 * A page's subpages as tiles (`[[subpages]]`): those in the menu under it, each with its title picture (else its first
 * own picture), its title, the line over its picture (else the start of its text) and its address.
 */
export function subpageTiles(page: { id: string }, pages: readonly SitePageRow[], base: string): Tile[] {
  return pages.filter((p) => p.parent_id === page.id && p.in_menu && p.path !== '').map((p) => ({
    title: p.title,
    href: `${base}/${sitePath(p.language, p.path)}`,
    picture: p.hero_document_id ?? firstPicture(p.body),
    text: pageDescription(p.body, p.hero_text, 140),
  }));
}

/**
 * The websites (module "website", website.controller.ts): `<name>.<SITES_DOMAIN>` reaches the API through the edge
 * proxy, which rewrites every path to `public/site/...` and says so (`X-Site-Root`); in development
 * `http://<name>.localhost:8001/api/v1/public/site/`. Only a published website of an organization with the module on
 * answers; `public/site-ask` tells the proxy whether to fetch a certificate for a host.
 */
/** The photos that come with the sites (`SITE_PHOTOS`): beside `src` and `dist`, in the image too. */
const SITE_PHOTOS_DIR = join(__dirname, '..', 'site-photos');

/** A site's background for its members' page (`public/site-members`, `siteBackgroundStyle`). */
export interface MembersBackground { kind: SiteBackground; accent: string; dark: boolean; picture: string | null }

/** The site's look for its members' page: its accent (the organization's header color) and typefaces, as the site draws them. */
export interface MembersLook { accent: string; text: SiteFont | null; heading: SiteFont | null }

@Controller()
export class PublicSiteController {
  constructor(
    private readonly db: DbService,
    private readonly documents: DocumentsService,
    private readonly orgs: OrganizationsService,
    private readonly notifications: NotificationsService,
    private readonly views: WebsiteViewsService,
  ) {}

  /** The published website of a host: `<name>.<SITES_DOMAIN>`, or its own domain once verified (own-domain.ts). */
  private async site(db: Db, host: string | undefined): Promise<Site | null> {
    const name = siteNameOfHost(host, sitesDomain());
    const own = name ? null : plainHost(host);
    if (!name && !(own && ownDomainsOn())) return null;
    return this.siteWhere(db, sql`w.published AND ${name ? sql`w.name = ${name}` : sql`w.own_domain = ${own} AND w.own_domain_verified_at IS NOT NULL`}`);
  }

  /** A website by a condition on `websites w`, while its organization has the module on. */
  private async siteWhere(db: Db, where: SQL): Promise<Site | null> {
    const [row] = (await db.execute(sql`
      SELECT w.organization_id AS "orgId", o.slug, w.name, w.members_only AS "membersOnly", w.title, w.template, w.language, w.custom_css AS "customCss", w.custom_html AS "customHtml", w.footer, w.font, w.heading_font AS "headingFont", w.members_menu AS "membersMenu", w.members_title AS "membersTitle", w.redirects, w.background, w.background_document_id AS "backgroundDocumentId", w.look, o.name AS "orgName", o.settings -> 'branding' AS branding,
        CASE WHEN w.own_domain_verified_at IS NOT NULL THEN w.own_domain END AS "ownDomain"
      FROM websites w JOIN organizations o ON o.id = w.organization_id
      WHERE ${where}`)).rows as unknown as Site[];
    return row && (await this.orgs.moduleOn(db, row.orgId, 'website')) ? withLook({ ...row, ownDomain: ownDomainsOn() ? row.ownDomain : null, template: cleanTemplate(row.template), language: cleanSiteLanguage(row.language), footer: readFooter(row.footer),
      font: cleanSiteFont(row.font), headingFont: cleanSiteFont(row.headingFont), membersMenu: row.membersMenu !== false, membersTitle: (row.membersTitle ?? '').trim().slice(0, MAX_MEMBERS_TITLE), redirects: readRedirects(row.redirects), background: cleanSiteBackground(row.background), backgroundDocumentId: row.backgroundDocumentId ?? null }, cleanSiteLook(row.look)) : null;
  }

  private host(req: Request): string | undefined {
    return String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '').split(',')[0].trim() || undefined;
  }

  /** The stylesheet's version: its design, and a hash of its typefaces and own CSS when it has either. */
  private styleVersion(site: Site): string {
    const own = site.customCss.trim() || site.font || site.headingFont || site.background || site.look
      ? `${site.font ?? ''}/${site.headingFont ?? ''}/${site.background ?? ''}/${site.backgroundDocumentId ?? ''}/${site.customCss}${site.look ? JSON.stringify({ ...site.look, logo: !!site.look.logo }) : ''}` : '';
    return own ? `${site.template}-${createHash('sha256').update(own).digest('hex').slice(0, 10)}` : site.template;
  }

  /** '' behind the proxy (paths from the site's root); the API's own path in development. */
  private base(req: Request): string {
    return req.headers['x-site-root'] ? '' : '/api/v1/public/site';
  }

  /**
   * The site's own address with no slash at the end, for search engines, link previews and mails: its own domain once
   * verified, else its name below the sites' domain behind the proxy (never what a request claims), the API's path in
   * development.
   */
  private origin(req: Request, site: Site): string {
    const domain = sitesDomain();
    if (req.headers['x-site-root'] && site.ownDomain) return `https://${site.ownDomain}`;
    if (req.headers['x-site-root'] && domain) return `https://${site.name}.${domain}`;
    return `${req.protocol}://${this.host(req) ?? `${site.name}.localhost`}${this.base(req)}`;
  }

  /**
   * The site's pages in the menu's order, of every language; `drafts`: the drafts of an import instead (the site they
   * will make). Their texts only where another page may show them (a subpage's tile): a page's own is `bodyOf`.
   */
  private async pages(db: Db, orgId: string, drafts = false): Promise<SitePageRow[]> {
    return (await db.execute(sql`SELECT id, language, translation_of, parent_id, menu_group, path, title, CASE WHEN parent_id IS NULL THEN '' ELSE body END AS body, in_menu, hero_document_id, hero_text, seo_title, seo_description FROM website_pages WHERE organization_id = ${orgId}::uuid AND draft = ${drafts} ORDER BY sort_order, title`))
      .rows as unknown as SitePageRow[];
  }

  /** A page's own text. */
  private async bodyOf(db: Db, id: string): Promise<string> {
    return ((await db.execute(sql`SELECT body FROM website_pages WHERE id = ${id}::uuid`)).rows as { body: string }[])[0]?.body ?? '';
  }

  /** The language a path of the site is in and the page's own path there: another language only while it has pages. */
  private placeOf(site: Site, pages: readonly SitePageRow[], path: string): { language: SiteLanguage | null; path: string; pages: SitePageRow[] } {
    const at = splitSitePath(path);
    const language = at && at.language !== site.language && pages.some((p) => p.language === at.language) ? at.language : null;
    return { language, path: language ? at!.path : path, pages: pages.filter((p) => p.language === language) };
  }

  /** Where a page is in each of the site's languages: its translation, else that language's home; none for a site in one language. */
  private languagesOf(site: Site, pages: readonly SitePageRow[], page: SitePageRow | null, language: SiteLanguage | null): { language: SiteLanguage; path: string; current: boolean; translated: boolean }[] {
    const used = SITE_LANGUAGES.filter((l) => pages.some((p) => p.language === l && l !== site.language));
    if (!used.length || !pages.some((p) => !p.language)) return [];
    const main = page ? (page.language ? pages.find((p) => p.id === page.translation_of) : page) : undefined;
    const homeOf = (l: SiteLanguage | null) => { const own = pages.filter((p) => p.language === l); return own.find((p) => p.path === '') ?? own[0]; };
    return ([null, ...used] as (SiteLanguage | null)[]).map((l) => {
      const other = page && l === language ? page
        : l === null ? main : main && (pages.find((p) => p.language === l && p.translation_of === main.id) ?? (main === homeOf(null) ? homeOf(l) : undefined));
      const shown = other ?? null;
      return { language: l ?? site.language, path: sitePath(l, shown && shown !== homeOf(l) ? shown.path : ''), current: l === language, translated: !!shown };
    });
  }

  private readonly usedTickets = new UsedTickets();

  /**
   * Who looks at a site only for members: the site's own cookie (site-session.ts), signed for this site, its password
   * stamp still the account's and the account active, and still an active member of the organization; null otherwise.
   * A site for everyone has no viewer.
   */
  private async viewer(db: Db, site: Site, req: Request): Promise<SiteViewer | null> {
    if (!site.membersOnly) return null;
    const session = readSiteSession(cookieOf(req.headers.cookie, SITE_COOKIE), site.name, this.now());
    if (!session || !UUID.test(session.userId)) return null;
    if (!(await sessionHolds(db, { kind: 'local', sub: session.userId, pv: session.pv }))) return null;
    if (!(await isOrgMember(db, site.orgId, session.userId))) return null;
    const [row] = (await db.execute(sql`SELECT coalesce(nullif(display_name, ''), email) AS name FROM users WHERE id = ${session.userId}::uuid`)).rows as { name: string }[];
    return { userId: session.userId, name: row?.name ?? '' };
  }

  /**
   * A site only for members, nobody signed in: false and the page that says so (a way to sign in through the app,
   * which comes back to `path`), else true. Nothing of the site's pages shows on it, not even their titles.
   */
  private async admitted(db: Db, site: Site, req: Request, res: Response, path: string): Promise<SiteViewer | null | false> {
    if (!site.membersOnly) return null;
    const viewer = await this.viewer(db, site, req);
    if (viewer) return viewer;
    const appUrl = (process.env.APP_BASE_URL ?? 'http://localhost:3001').replace(/\/+$/, '');
    const login = `${appUrl}/#/site-login/${encodeURIComponent(site.name)}${path ? `?to=${encodeURIComponent(path)}` : ''}`;
    const shown = membersOnlyPage(site.language, site.title || site.orgName, login);
    const base = this.base(req);
    const icon = siteLogo(site.branding);
    const logo = (site.branding as { logo?: unknown } | null)?.logo;
    res.status(401).set({ 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' })
      .send(siteHtml({ lang: site.language, siteTitle: site.title || site.orgName, menu: [], base, logo: logoSource(site, icon, base, logo),
        template: site.template, styleVersion: this.styleVersion(site), frame: site.customHtml, footer: { text: '', links: {}, imprint: '' } as unknown as SiteFooter, paths: [],
        icon: icon ? `${base}/logo.${icon.ext}?v=${icon.version}` : null, pageTitle: shown.title, path: '', bodyHtml: shown.bodyHtml }));
    return false;
  }

  /** For the edge proxy's on-demand certificates: 200 for a published website's host, else 404. */
  @Public()
  @Get('public/site-ask')
  async ask(@Query('domain') domain: string | undefined, @Res() res: Response): Promise<void> {
    const db = this.db.getDb();
    const site = db ? await this.site(db, domain) : null;
    res.status(site ? 200 : 404).send(site ? 'ok' : 'unknown');
  }

  /**
   * The site's stylesheet; `embed` for a piece in another website's frame (`site`: as the site, else a look's segment,
   * `readEmbedLook`): no background, and the look's accent, typeface and light text.
   */
  @Public()
  @Get('public/site/style.css')
  async style(@Query('embed') embed: unknown, @Req() req: Request, @Res() res: Response): Promise<void> {
    const db = this.db.getDb();
    const site = db ? await this.site(db, this.host(req)) : null;
    if (!site) {
      res.status(404).type('text/plain').send('');
      return;
    }
    const css = typeof embed === 'string' ? this.embedCss(site, readEmbedLook(embed)) : siteCss(site.branding, site.template, site.customCss, { text: site.font, heading: site.headingFont }, this.backgroundOf(site), site.look);
    res.set({ 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' }).send(css);
  }

  /** A piece's stylesheet: the site's without its background, in the look's accent and typeface (none: the site's). */
  private embedCss(site: Site, look: EmbedLook | null): string {
    const branding = parseBranding(site.branding);
    const accent = look?.accent ?? branding.headerColor ?? '#1a7f6e';
    const fonts = look?.font ? { text: look.font, heading: look.font } : { text: site.font, heading: site.headingFont };
    return siteCss(look?.accent ? { ...branding, headerColor: look.accent } : site.branding, site.template, site.customCss, fonts, null, look?.accent && site.look ? { ...site.look, accent: look.accent } : site.look)
      + (look ? embedLookCss(look, accent) : '');
  }

  /** The site's background for its stylesheet: its own picture from the site (`images/<id>`, beside the stylesheet). */
  private backgroundOf(site: Site): { kind: SiteBackground; picture: string | null } | null {
    return site.background ? { kind: site.background, picture: site.backgroundDocumentId ? `images/${site.backgroundDocumentId}` : null } : null;
  }

  /**
   * The typefaces a site may use (`siteFontFile`: Latin, regular, bold and italic), the same for every site and
   * served by each from its own address, so its policy loads nothing from elsewhere.
   */
  @Public()
  @Get('public/site/_fonts/:file')
  async font(@Param('file') file: string, @Res() res: Response): Promise<void> {
    const found = siteFontFile(String(file ?? ''));
    let bytes: Buffer | null = null;
    try {
      if (found) bytes = await readFile(join(dirname(require.resolve(`${found.pkg}/package.json`)), found.path));
    } catch {
      bytes = null;
    }
    if (!bytes) {
      res.status(404).type('text/plain').send('');
      return;
    }
    res.set({ 'Content-Type': 'font/woff2', 'Cache-Control': 'public, max-age=604800', 'X-Content-Type-Options': 'nosniff' }).send(bytes);
  }

  /**
   * The photos that come with the sites as backgrounds (`SITE_PHOTOS`, `apps/api/site-photos`): `<id>.jpg`, and
   * `<id>-small.jpg` for the editor's choice; the same for every site and served by each from its own address.
   */
  @Public()
  @Get('public/site/_photos/:file')
  async photo(@Param('file') file: string, @Res() res: Response): Promise<void> {
    const m = /^([a-z]+)(-small)?\.jpg$/.exec(String(file ?? ''));
    let bytes: Buffer | null = null;
    try {
      if (m && isSitePhoto(m[1])) bytes = await readFile(join(SITE_PHOTOS_DIR, `${m[1]}${m[2] ?? ''}.jpg`));
    } catch {
      bytes = null;
    }
    if (!bytes) {
      res.status(404).type('text/plain').send('');
      return;
    }
    res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=604800', 'X-Content-Type-Options': 'nosniff' }).send(bytes);
  }

  /**
   * The organization's logo, the tab's icon and the link previews' picture without a page's own; `favicon.ico` for the
   * browsers that ask for it anyway. An SVG may hold a script: it is served with a policy that runs nothing.
   */
  @Public()
  @Get(['public/site/favicon.ico', 'public/site/logo.:ext'])
  async logo(@Param('ext') ext: string | undefined, @Req() req: Request, @Res() res: Response): Promise<void> {
    const db = this.db.getDb();
    const site = db ? await this.site(db, this.host(req)) : null;
    const logo = site ? siteLogo(site.branding) : null;
    if (!logo || (ext !== undefined && ext !== logo.ext)) {
      res.status(404).type('text/plain').send('');
      return;
    }
    res.set({ 'Content-Type': logo.mime, 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" }).send(logo.bytes);
  }

  /** The site's pages for search engines. */
  @Public()
  @Get('public/site/sitemap.xml')
  async sitemap(@Req() req: Request, @Res() res: Response): Promise<void> {
    const db = this.db.getDb();
    const site = db ? await this.site(db, this.host(req)) : null;
    // A site only for members has none: search engines take nothing of it.
    if (!db || !site || site.membersOnly) {
      res.status(404).type('text/plain').send('');
      return;
    }
    const pages = await this.pages(db, site.orgId);
    // Each language's home page is the one at '', else its first.
    const homes = new Set([null, ...SITE_LANGUAGES].map((l) => pages.find((p) => p.language === l && p.path === '') ?? pages.find((p) => p.language === l)));
    res.set({ 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300' })
      .send(sitemapXml(this.origin(req, site), pages.map((p) => sitePath(p.language, homes.has(p) ? '' : p.path))));
  }

  /** Search engines may read the whole site; where its sitemap is. A site only for members: nothing. */
  @Public()
  @Get('public/site/robots.txt')
  async robots(@Req() req: Request, @Res() res: Response): Promise<void> {
    const db = this.db.getDb();
    const site = db ? await this.site(db, this.host(req)) : null;
    if (!site) {
      res.status(404).type('text/plain').send('');
      return;
    }
    res.set({ 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300' }).send(site.membersOnly ? 'User-agent: *\nDisallow: /\n' : robotsTxt(this.origin(req, site)));
  }

  /** A picture of one of the site's pages. */
  @Public()
  @Get('public/site/images/:id')
  async image(@Param('id') id: string, @Req() req: Request, @Res() res: Response): Promise<void> {
    const db = this.db.getDb();
    const found = db && UUID.test(id) ? await this.site(db, this.host(req)) : null;
    // A site only for members shows its pictures to them only.
    const site = db && found && (!found.membersOnly || (await this.viewer(db, found, req))) ? found : null;
    // The pictures of its pages and albums, of its news posts shown on the website and of its lists' entries there.
    const linked = db && site
      ? (await db.execute(sql`SELECT 1 FROM documents d WHERE d.id = ${id}::uuid AND d.organization_id = ${site.orgId}::uuid AND (
            d.source_table = 'website_albums'
            OR (d.source_table = 'websites' AND EXISTS (SELECT 1 FROM websites w WHERE w.organization_id = d.organization_id AND (w.background_document_id = d.id
              OR w.footer->'logos'->'items' @> jsonb_build_array(jsonb_build_object('picture', d.id::text)))))
            OR (d.source_table = 'website_pages' AND EXISTS (SELECT 1 FROM website_pages p WHERE p.id = d.source_table_id AND NOT p.draft))
            OR (d.source_table = 'news_posts' AND EXISTS (SELECT 1 FROM news_posts n WHERE n.id = d.source_table_id
              AND n.organization_id = ${site.orgId}::uuid AND n.on_website AND n.published_at IS NOT NULL)))`)).rows.length > 0
      : false;
    // An entry's photo shown by the `lists` block (the module on).
    const listPhoto = !linked && db && site && (await this.orgs.moduleOn(db, site.orgId, 'lists')) ? await isWebsiteListPhoto(db, site.orgId, id) : false;
    const doc = db && (linked || listPhoto) ? await this.documents.get(db, id) : undefined;
    if (!doc) {
      res.status(404).type('text/plain').send('');
      return;
    }
    // A drawing (a footer's logo) opened by itself runs nothing.
    if (doc.mime_type === 'image/svg+xml') res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    await this.documents.send(res, doc, { publicCache: site?.membersOnly ? 'private, max-age=3600' : 'public, max-age=3600' });
  }

  /** A file of the library's public folders (the `library` block links here). */
  @Public()
  @Get('public/site/files/:id')
  async file(@Param('id') id: string, @Req() req: Request, @Res() res: Response): Promise<void> {
    const db = this.db.getDb();
    const found = db && UUID.test(id) ? await this.site(db, this.host(req)) : null;
    const site = db && found && (!found.membersOnly || (await this.viewer(db, found, req))) ? found : null;
    const [row] = db && site && (await this.orgs.moduleOn(db, site.orgId, 'library'))
      ? ((await db.execute(sql`SELECT f.document_id, f.name FROM library_files f JOIN library_folders l ON l.id = f.folder_id
          WHERE f.organization_id = ${site.orgId}::uuid AND f.id = ${id}::uuid AND l.level = 'public'`)).rows as { document_id: string; name: string }[])
      : [];
    const doc = db && row ? await this.documents.get(db, row.document_id) : undefined;
    if (!doc) {
      res.status(404).type('text/plain').send('');
      return;
    }
    await this.documents.send(res, { ...doc, file_name: row.name });
  }

  now: () => number = () => Date.now(); // real time: rate limits, a form's age
  /** Replaceable in tests. */
  send: (mail: MailOptions) => Promise<void> = (mail) => sendMail(mail, 10_000);
  private readonly perIp = new Map<string, number[]>();
  private readonly perSite = new Map<string, number[]>();

  private allow(ip: string, orgId: string): boolean {
    const now = this.now();
    const mine = (this.perIp.get(ip) ?? []).filter((t) => t > now - HOUR);
    const site = (this.perSite.get(orgId) ?? []).filter((t) => t > now - 24 * HOUR);
    if (mine.length >= SITE_CONTACT_PER_IP || site.length >= SITE_CONTACT_PER_SITE) return false;
    mine.push(now);
    site.push(now);
    if (this.perIp.size > 10_000) this.perIp.clear();
    this.perIp.set(ip, mine);
    this.perSite.set(orgId, site);
    return true;
  }

  /**
   * The `contact` block's form: mailed to the website's contact address, its makers told (tellEditors), then back to
   * the page (`?contact=sent`, `failed` or `expired`). Bots (the hidden field filled in, sent within seconds, links in the name, many links)
   * are told it went and nothing is sent; nothing is stored.
   */
  @Public()
  @Post('public/site/contact')
  async contact(@Body() form: Record<string, unknown>, @Req() req: Request, @Res() res: Response): Promise<void> {
    const db = this.db.getDb();
    const found = db ? await this.site(db, this.host(req)) : null;
    // On a site only for members only they send.
    const site = db && found && (!found.membersOnly || (await this.viewer(db, found, req))) ? found : null;
    const [row] = db && site ? (await db.execute(sql`SELECT contact_email FROM websites WHERE organization_id = ${site.orgId}::uuid`)).rows as { contact_email: string | null }[] : [];
    if (!db || !site || !row?.contact_email) {
      res.status(404).type('text/plain').send('Not found');
      return;
    }
    const page = cleanSitePath(form?.page) ?? '';
    const index = Math.max(0, Math.min(50, Number.parseInt(String(form?.form ?? '0'), 10) || 0));
    const back = (state: string) => res.redirect(303, `${this.base(req)}/${page}?contact=${state}${index ? `&form=${index}` : ''}#${contactAnchor(index)}`);
    if (oneLine(form?.website, 200)) return back('sent');
    const age = contactTokenAge(site.orgId, form?.t, this.now());
    if (age === null || age > SITE_CONTACT_MAX_MS) return back('expired');
    // The questions are the page's own: its contact block of that place (the home page at '', else the first).
    const pages = await this.pages(db, site.orgId);
    const place = this.placeOf(site, pages, page);
    const shown = place.path === '' ? place.pages.find((p) => p.path === '') ?? place.pages[0] : place.pages.find((p) => p.path === place.path);
    const block = shown ? pageParts(await this.bodyOf(db, shown.id)).filter((x) => x.kind === 'block' && x.id === 'contact')[index] : undefined;
    const spec = contactSpec(block?.kind === 'block' ? block.params : []);
    const texts = Object.entries(form ?? {}).filter(([k]) => /^f\d{1,2}$/.test(k)).flatMap(([, v]) => (Array.isArray(v) ? v : [v])).filter((v) => typeof v === 'string').join('\n');
    if (age < SITE_CONTACT_MIN_MS || spamReason({ name: oneLine(form?.name, 120), message: `${typeof form?.message === 'string' ? form.message : ''}\n${texts}` })) {
      // eslint-disable-next-line no-console
      console.log('website contact: message dropped as spam');
      return back('sent');
    }
    const mail = siteContactMail(form ?? {}, row.contact_email, site.title || site.orgName, `${site.name}.${sitesDomain() ?? ''}`, spec);
    if (!mail) return back('failed');
    if (!this.allow(clientIp(req), site.orgId)) return back('failed');
    try {
      await this.send({ ...mail, organizationId: site.orgId });
      back('sent');
      void this.tellEditors(db, site, mail, row.contact_email).catch(() => {});
    } catch {
      back('failed');
    }
  }

  /**
   * Who makes the website (`nav.website` edit: admin, HR, the owner) learns of a message by the bell (that one came,
   * never who wrote or what: nothing of it is stored) and gets it by mail as the contact address does (Reply-To the
   * visitor), unless that address is theirs; at most CONTACT_EDITORS people.
   */
  private async tellEditors(db: Db, site: Site, mail: MailOptions, contactEmail: string): Promise<void> {
    const candidates = (await db.execute(sql`
      SELECT DISTINCT u.id, u.email FROM organization_memberships m JOIN users u ON u.id = m.user_id
      JOIN membership_roles mr ON mr.membership_id = m.id JOIN roles r ON r.id = mr.role_id
      LEFT JOIN role_permissions rp ON rp.role_id = r.id AND rp.permission_id = 'nav.website:edit:all'
      WHERE m.organization_id = ${site.orgId}::uuid AND m.status = 'active' AND (m.exit_at IS NULL OR m.exit_at > ${sqlNow()})
        AND (r.name = 'owner' OR rp.permission_id IS NOT NULL)`)).rows as { id: string; email: string | null }[];
    const editors: typeof candidates = [];
    for (const c of candidates) {
      if (editors.length >= CONTACT_EDITORS) break;
      if (await can(db, site.orgId, c.id, 'nav.website', 'edit')) editors.push(c);
    }
    if (!editors.length) return;
    const siteTitle = site.title || site.orgName;
    await this.notifications.notifyMany({
      organizationId: site.orgId, recipientUserIds: editors.map((e) => e.id), type: 'website.contact',
      title: `A message through the contact form of ${siteTitle}`, sourceTable: 'websites', sourceTableUuid: site.orgId,
      text: { key: 'notice.website.contact', bodyKey: 'notice.website.contactBody', vars: { site: siteTitle, to: contactEmail } },
    });
    const own = contactEmail.trim().toLowerCase();
    for (const e of editors) {
      if (!e.email || e.email.trim().toLowerCase() === own) continue;
      await this.send({ ...mail, to: e.email, organizationId: site.orgId }).catch(() => {});
    }
  }

  /**
   * A block's own form (`WebsiteBlock.post`, e.g. the club's sign-up): only a block of a module on that has one; bots
   * (the hidden field filled in, sent within seconds) come back as if it went and nothing is taken; a form drawn too long
   * ago or not by this site is drawn again (`expired`). `sent` goes back to the page (`?<id>=sent#<id>`), an error code
   * draws the page again with what was sent, answered 422.
   */
  @Public()
  @Post('public/site/block/:id')
  async block(@Param('id') id: string, @Body() body: Record<string, unknown>, @Req() req: Request, @Res() res: Response): Promise<void> {
    const db = this.db.getDb();
    const found = db ? await this.site(db, this.host(req)) : null;
    const viewer = db && found ? await this.viewer(db, found, req) : null;
    const site = found && (!found.membersOnly || viewer) ? found : null;
    const block = db && site ? websiteBlocksFor(await this.orgs.modules(db, site.orgId)).find((b) => b.id === id && b.post) : undefined;
    if (!db || !site || !block?.post) {
      res.status(404).type('text/plain').send('Not found');
      return;
    }
    await this.takeBlock({ db, site, block }, viewer, body, req, res, false);
  }

  /**
   * A block's form as sent, on the site's page or in another website's frame (`embed`): `sent` back to where it was
   * (`?<id>=sent#<id>`), anything else draws it again with the state and what was sent.
   */
  private async takeBlock(t: { db: Db; site: Site; block: WebsiteBlock }, viewer: SiteViewer | null, body: Record<string, unknown>, req: Request, res: Response, embed: boolean, look = ''): Promise<void> {
    const { db, site, block } = t;
    const id = block.id;
    const page = embed ? '' : cleanSitePath(body?.page) ?? '';
    const where = embed ? `${this.embedBase(req, look)}/block/${encodeURIComponent(id)}` : `${this.base(req)}/${page}`;
    const back = () => res.redirect(303, `${where}?${encodeURIComponent(id)}=sent#${encodeURIComponent(id)}`);
    const again = (state: string, form: Record<string, string>) => (embed ? this.sendEmbedBlock(t, req, res, { state, form }, look) : this.page(page, req, res, { id, state, form }));
    if (oneLine(body?.website, 200)) return back();
    const form = blockFormValues(body);
    const age = contactTokenAge(site.orgId, body?.t, this.now());
    if (age === null || age > SITE_CONTACT_MAX_MS) return again('expired', form);
    if (age < SITE_CONTACT_MIN_MS) {
      // eslint-disable-next-line no-console
      console.log(`website block ${id}: form dropped as a bot's`);
      return back();
    }
    const ctx = { ...(await this.blockContext(db, site, req, page, viewer, embed)), ...(embed ? { base: this.embedBase(req, look) } : {}), form, ip: clientIp(req) };
    const state = await block.post!(ctx, form).catch(() => 'failed');
    if (state === 'sent') return back();
    return again(state, form);
  }

  /** What a page's blocks are drawn with. */
  private async blockContext(db: Db, site: Site, req: Request, path: string, viewer: SiteViewer | null = null, embed = false, lang: string = site.language) {
    const query = Object.fromEntries(Object.entries(req.query ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string').map(([k, v]) => [k, v.slice(0, 40)]));
    const timeZone = await orgTimeZone(db, site.orgId);
    return {
      db, orgId: site.orgId, orgName: site.orgName, slug: site.slug, lang, appUrl: (process.env.APP_BASE_URL ?? 'http://localhost:3001').replace(/\/+$/, ''),
      base: this.base(req), timeZone, today: todayIn(timeZone), path, query, form: null as Record<string, string> | null,
      formFields: blockFormFields(site.orgId, path, this.now()),
      viewer,
      membersUrl: (await this.hasMembersPage(db, site)) ? membersPageAddress(site) : null,
      embed,
    };
  }

  /** Whether a module on in the site's organization has a members' page (members-page.ts). */
  private async hasMembersPage(db: Db, site: Site): Promise<boolean> {
    return membersPageModules(await this.orgs.modules(db, site.orgId)).length > 0;
  }

  /**
   * For the members' page (the app's public.html at `<site>/mitglieder`, publicMain.tsx): the organization of a site's
   * host (`host`, as the browser shows it) or of its name (`name`, in development), its language and the modules on
   * that have a members' page, and the site's background, drawn behind the page as on the site (its picture at the
   * site's own `/images/<id>`); `{ ok: false }` for none. Only what the site itself shows.
   */
  @Public()
  @Get('public/site-members')
  async siteMembers(@Query('host') host: unknown, @Query('name') name: unknown): Promise<{ ok: boolean; slug?: string; lang?: string; modules?: string[]; background?: MembersBackground | null; look?: MembersLook }> {
    const db = this.db.getDb();
    const domain = sitesDomain();
    const asked = typeof name === 'string' && name ? (domain ? `${name.slice(0, 63)}.${domain}` : '') : typeof host === 'string' ? host.slice(0, 253) : '';
    const site = db && asked ? await this.site(db, asked) : null;
    if (!db || !site) return { ok: false };
    const modules = membersPageModules(await this.orgs.modules(db, site.orgId));
    if (!modules.length) return { ok: false };
    const branding = parseBranding(site.branding);
    const accent = branding.headerColor ?? '#1a7f6e';
    const background = site.background ? {
      kind: site.background, accent, dark: site.template === 'dark',
      picture: site.backgroundDocumentId ? `/images/${site.backgroundDocumentId}` : null,
    } : null;
    // The page in the site's color and typefaces (theirs, else the organization's, else the design's), as its pages.
    const look = { accent, ...siteFonts(site.template, site.font, site.headingFont, orgSiteFont(branding.font)) };
    return { ok: true, slug: site.slug, lang: site.language, modules, background, look };
  }

  /**
   * The app sends a member here with a ticket (`POST website-login`): taken once, it becomes the site's cookie and the
   * browser goes on to the page it came for. A ticket that is not good leads to the page asking to sign in.
   */
  @Public()
  @Get('public/site/_login')
  async login(@Query('ticket') ticket: unknown, @Query('to') to: unknown, @Req() req: Request, @Res() res: Response): Promise<void> {
    const db = this.db.getDb();
    const site = db ? await this.site(db, this.host(req)) : null;
    const base = this.base(req);
    const path = siteReturnPath(to);
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    const t = db && site?.membersOnly ? readSiteTicket(ticket, site.name, this.now()) : null;
    const pv = db && site && t && this.usedTickets.take(t, this.now()) && (await isOrgMember(db, site.orgId, t.userId)) ? await activeStamp(db, t.userId) : null;
    if (site && t && pv !== null) {
      res.set('Set-Cookie', siteCookieHeader(siteSessionValue(t.userId, site.name, pv, this.now()), { path: base || '/', secure: !!req.headers['x-site-root'], maxAgeSec: SITE_SESSION_MS / 1000 }));
    }
    res.redirect(303, `${base}/${path}`);
  }

  /** Signs out of the site: the cookie goes, the page asking to sign in comes. */
  @Public()
  @Get('public/site/_logout')
  logout(@Req() req: Request, @Res() res: Response): void {
    const base = this.base(req);
    res.set({ 'Cache-Control': 'no-store', 'Set-Cookie': siteCookieHeader('', { path: base || '/', secure: !!req.headers['x-site-root'], maxAgeSec: 0 }) });
    res.redirect(303, `${base}/`);
  }

  /** What every page of the site is drawn in: its menu (of these pages), logo, design, frame and footer. */
  private shellOf(site: Site, req: Request, pages: readonly SitePageRow[], viewer: SiteViewer | null, members = false, language: SiteLanguage | null = null, page: SitePageRow | null = null, preview = false) {
    const base = this.base(req);
    const all = pages;
    pages = all.filter((p) => p.language === language);
    const lang = language ?? site.language;
    const home = pages.find((p) => p.path === '') ?? pages[0];
    const logo = (site.branding as { logo?: unknown } | null)?.logo;
    const icon = siteLogo(site.branding);
    const menu: (MenuItem & { away?: boolean })[] = siteMenu(pages.map((p) => ({ id: p.id, path: p.path, title: p.title, inMenu: p.in_menu, parentId: p.parent_id, group: p.menu_group })), home?.id ?? null)
      .map((m) => ({ ...m, path: sitePath(language, m.path), children: m.children.map((k) => ({ ...k, path: sitePath(language, k.path) })) }));
    // The members' page (members-page.ts) last, while a module on has one and the site shows its pages.
    // The site may leave it out of the menu (the page stays) or give it a title of its own.
    if (members && pages.length && site.membersMenu) menu.push({ id: 'members', path: MEMBERS_PATHS[lang], title: (!language && site.membersTitle) || MEMBERS_TITLES[lang], children: [], away: true });
    // The legal notice in the page's language, when it is translated.
    const imprint = site.footer.imprint ? all.find((p) => !p.language && p.path === site.footer.imprint) : undefined;
    const own = imprint && language ? pages.find((p) => p.translation_of === imprint.id) : undefined;
    return {
      lang: lang as string, siteTitle: site.title || site.orgName, base, homePath: sitePath(language, ''), languages: this.languagesOf(site, all, page, language),
      menu,
      logo: logoSource(site, icon, preview ? null : base, logo),
      template: site.template, styleVersion: this.styleVersion(site), frame: site.customHtml, footer: own ? { ...site.footer, imprint: sitePath(language, own.path) } : site.footer,
      paths: all.map((p) => sitePath(p.language, p.path)),
      icon: icon ? `${base}/logo.${icon.ext}?v=${icon.version}` : null, viewer,
    };
  }

  /**
   * A page of the site that is no page of its own (a date's sign-up, a sign-up's link): in the site's frame, never
   * kept by anyone (it carries a form's signed time or a link's secret). On a site only for members someone not
   * signed in (who follows a mailed link) sees it without the menu.
   */
  private async ownPage(db: Db, site: Site, req: Request, res: Response, viewer: SiteViewer | null, page: { title: string; bodyHtml: string; status?: number }): Promise<void> {
    const pages = site.membersOnly && !viewer ? [] : await this.pages(db, site.orgId);
    const shell = this.shellOf(site, req, pages, viewer, await this.hasMembersPage(db, site));
    res.status(page.status ?? 200).set({ 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' })
      .send(siteHtml({ ...shell, ...(pages.length ? {} : { footer: { text: '', links: {}, imprint: '' } as unknown as SiteFooter }), pageTitle: page.title, path: '', bodyHtml: page.bodyHtml }));
  }

  /** The site as sign-up mails speak for it: its own address, language, name and contact address. */
  private async signupSite(db: Db, site: Site, req: Request): Promise<SignupSite> {
    const [row] = (await db.execute(sql`SELECT contact_email FROM websites WHERE organization_id = ${site.orgId}::uuid`)).rows as { contact_email: string | null }[];
    return { address: this.origin(req, site), lang: site.language, title: site.title || site.orgName, replyTo: row?.contact_email || null };
  }

  /** The site of the host and the date on it (marked for the website) with its sign-up; null when either is not there. */
  private async signupTarget(id: string, req: Request): Promise<{ db: Db; site: Site; e: SignupEvent } | null> {
    const db = this.db.getDb();
    const site = db ? await this.site(db, this.host(req)) : null;
    if (!db || !site || !(await this.orgs.moduleOn(db, site.orgId, 'events'))) return null;
    const e = await signupEvent(db, site.orgId, String(id ?? ''));
    return e && e.onWebsite ? { db, site, e } : null;
  }

  /**
   * A picture of an album, big, on a page of the site (`picturePageHtml`; the `gallery` block links here, `from` the
   * gallery's page to go back to); on a site only for members only for them.
   */
  @Public()
  @Get('public/site/_picture/:id')
  async picturePage(@Param('id') id: string, @Query('from') fromQ: unknown, @Req() req: Request, @Res() res: Response): Promise<void> {
    const db = this.db.getDb();
    const site = db && UUID.test(String(id ?? '')) ? await this.site(db, this.host(req)) : null;
    const [album] = db && site ? (await db.execute(sql`
      SELECT a.title, to_char(a.day, 'YYYY-MM-DD') AS day, a.captions,
             (SELECT json_agg(p.id ORDER BY p.created_at, p.id) FROM documents p
              WHERE p.organization_id = a.organization_id AND p.source_table = 'website_albums' AND p.source_table_id = a.id) AS pictures
      FROM documents d JOIN website_albums a ON a.id = d.source_table_id AND a.organization_id = d.organization_id
      WHERE d.id = ${id}::uuid AND d.organization_id = ${site.orgId}::uuid AND d.source_table = 'website_albums'`)).rows as { title: string; day: string; captions: Record<string, string> | null; pictures: string[] }[] : [];
    if (!db || !site || !album) return this.notFound(res);
    const from = cleanSitePath(fromQ) ?? '';
    const viewer = await this.admitted(db, site, req, res, siteReturnPath(`_picture/${id}`));
    if (viewer === false) return;
    const index = album.pictures.indexOf(String(id).toLowerCase());
    const caption = typeof album.captions?.[album.pictures[index]] === 'string' ? album.captions[album.pictures[index]] : '';
    const bodyHtml = picturePageHtml({ lang: site.language, base: this.base(req), album, id: album.pictures[index], caption, index, count: album.pictures.length,
      prev: album.pictures[index - 1] ?? null, next: album.pictures[index + 1] ?? null, back: `${this.base(req)}/${from}`, from });
    await this.ownPage(db, site, req, res, viewer, { title: album.title, bodyHtml });
  }

  /** A date's page with its sign-up form (`?state=sent` after sending); on a site only for members only for them. */
  @Public()
  @Get('public/site/signup/:id')
  async signupForm(@Param('id') id: string, @Query('state') state: unknown, @Req() req: Request, @Res() res: Response): Promise<void> {
    const t = await this.signupTarget(id, req);
    if (!t) {
      res.status(404).type('text/plain').send('Not found');
      return;
    }
    const viewer = await this.admitted(t.db, t.site, req, res, siteReturnPath(`signup/${t.e.id}`));
    if (viewer === false) return;
    await this.signupFormPage(t, req, res, viewer, state === 'sent' ? 'sent' : '');
  }

  private async signupFormPage(t: { db: Db; site: Site; e: SignupEvent }, req: Request, res: Response, viewer: SiteViewer | null, state: string, form?: SignupFormValues, embed = false, look = ''): Promise<void> {
    const timeZone = await orgTimeZone(t.db, t.site.orgId);
    const base = embed ? this.embedBase(req, look) : this.base(req);
    const bodyHtml = signupPageHtml(t.e, { lang: t.site.language, base, timeZone, token: contactToken(t.site.orgId, this.now()), takes: takesSignups(t.e), state, form });
    const status = state === 'failed' || state === 'expired' ? 422 : 200;
    if (embed) return this.sendEmbed(t.site, req, res, { title: t.e.title, bodyHtml: `<h1>${escapeHtml(t.e.title)}</h1>\n${bodyHtml}`, status, cache: 'no-store' }, look);
    await this.ownPage(t.db, t.site, req, res, viewer, { title: t.e.title, bodyHtml, status });
  }

  /**
   * A sign-up sent: checked as the contact form is (the hidden field, the signed time, spam, the limits per sender and
   * site; the questions the date's own), stored unconfirmed and its link mailed; then the page says to look in the
   * mailbox. Bots are told it went and nothing is stored.
   */
  @Public()
  @Post('public/site/signup/:id')
  async signup(@Param('id') id: string, @Body() form: Record<string, unknown>, @Req() req: Request, @Res() res: Response): Promise<void> {
    const t = await this.signupTarget(id, req);
    const viewer = t ? await this.viewer(t.db, t.site, req) : null;
    if (!t || (t.site.membersOnly && !viewer)) {
      res.status(404).type('text/plain').send('Not found');
      return;
    }
    await this.takeSignup(t, form, req, res, viewer, false);
  }

  /**
   * A sign-up sent: checked as the contact form is (the hidden field, the signed time, spam, the limits per sender and
   * site; the questions the date's own), stored unconfirmed and its link mailed; then the page says to look in the
   * mailbox. Bots are told it went and nothing is stored. `embed`: sent from the piece in another website.
   */
  private async takeSignup(t: { db: Db; site: Site; e: SignupEvent }, form: Record<string, unknown>, req: Request, res: Response, viewer: SiteViewer | null, embed: boolean, look = ''): Promise<void> {
    const sent = () => res.redirect(303, `${embed ? this.embedBase(req, look) : this.base(req)}/signup/${t.e.id}?state=sent`);
    const values: SignupFormValues = { name: oneLine(form?.name, 120), email: oneLine(form?.email, 200), phone: oneLine(form?.phone, 40), message: typeof form?.message === 'string' ? form.message.trim().slice(0, MAX_CONTACT_MESSAGE) : '' };
    if (!takesSignups(t.e)) return this.signupFormPage(t, req, res, viewer, '', undefined, embed, look);
    if (oneLine(form?.website, 200)) return sent();
    const age = contactTokenAge(t.site.orgId, form?.t, this.now());
    if (age === null || age > SITE_CONTACT_MAX_MS) return this.signupFormPage(t, req, res, viewer, 'expired', values, embed, look);
    const texts = Object.entries(form ?? {}).filter(([k]) => /^f\d{1,2}$/.test(k)).flatMap(([, v]) => (Array.isArray(v) ? v : [v])).filter((v) => typeof v === 'string').join('\n');
    if (age < SITE_CONTACT_MIN_MS || spamReason({ name: values.name!, message: `${values.message}\n${texts}` })) {
      // eslint-disable-next-line no-console
      console.log('website sign-up: dropped as spam');
      return sent();
    }
    const answers = contactAnswers(form ?? {}, { title: '', when: '', fields: t.e.fields });
    if (!values.name || !isValidEmail(values.email!) || !answers || !this.allow(clientIp(req), t.site.orgId)) return this.signupFormPage(t, req, res, viewer, 'failed', values, embed, look);
    const secret = await addSignup(t.db, t.e, { name: values.name, email: values.email!, phone: values.phone!, answers, message: values.message! }, this.now());
    try {
      await this.send({ ...signupMail('confirm', await this.signupSite(t.db, t.site, req), t.e, { name: values.name, email: values.email! }, secret, await orgTimeZone(t.db, t.site.orgId)), organizationId: t.site.orgId });
    } catch {
      // Without its mail nobody can confirm it: it goes again.
      await t.db.execute(sql`DELETE FROM event_signups WHERE token_hash = ${signupHash(secret)}`);
      return this.signupFormPage(t, req, res, viewer, 'failed', values, embed, look);
    }
    sent();
  }

  // -------------------------------------------------------------------------------------------------------------
  // Pieces for other websites (WordPress, Wix, ...; docs/dev/FEATURES.md "Website", "Embedding"): the dates and a
  // date's sign-up without the site's frame, which any website may show in an iframe. Only these may be framed; a site
  // only for members has none (a browser keeps no cookie in another site's frame).

  /** The site of the host when it is for everyone, and the dates on. */
  private async embedSite(req: Request): Promise<{ db: Db; site: Site } | null> {
    const db = this.db.getDb();
    const site = db ? await this.site(db, this.host(req)) : null;
    return db && site && !site.membersOnly && (await this.orgs.moduleOn(db, site.orgId, 'events')) ? { db, site } : null;
  }

  /** Where a piece's links and forms go: `/_embed`, with the look's segment when it has one (`embedLookSegment`). */
  private embedBase(req: Request, look: string): string {
    return `${this.base(req)}/_embed${look ? `/${look}` : ''}`;
  }

  /** A piece as HTML: the site's stylesheet (in the look) and the piece, framable by any website, never indexed. */
  private sendEmbed(site: Site, req: Request, res: Response, page: { title: string; bodyHtml: string; status?: number; cache: string }, look = ''): void {
    res.status(page.status ?? 200).set({ 'Content-Security-Policy': EMBED_CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': page.cache, 'X-Robots-Tag': 'noindex' })
      .send(embedHtml({ lang: site.language, title: page.title, siteTitle: site.title || site.orgName, base: this.base(req), styleVersion: this.styleVersion(site), bodyHtml: page.bodyHtml, look }));
  }

  /** A look's segment from an address (`readEmbedLook`, written as `embedLookSegment` writes it), else null: not a piece. */
  private lookOf(segment: string): string | null {
    const look = readEmbedLook(segment);
    return look && embedLookSegment(look) === segment ? segment : null;
  }

  private notFound(res: Response): void {
    res.status(404).type('text/plain').send('Not found');
  }

  /** The dates marked for the website, as the `events` block shows them; their sign-up stays in the frame. */
  @Public()
  @Get('public/site/_embed/events')
  async embedEvents(@Req() req: Request, @Res() res: Response): Promise<void> {
    await this.sendEmbedEvents(req, res, '');
  }

  private async sendEmbedEvents(req: Request, res: Response, look: string): Promise<void> {
    const t = await this.embedSite(req);
    const block = t ? websiteBlocksFor(await this.orgs.modules(t.db, t.site.orgId)).find((b) => b.id === 'events') : undefined;
    if (!t || !block) return this.notFound(res);
    const ctx = { ...(await this.blockContext(t.db, t.site, req, '')), base: this.embedBase(req, look) };
    this.sendEmbed(t.site, req, res, { title: t.site.title || t.site.orgName, bodyHtml: await block.render(ctx), cache: 'public, max-age=60' }, look);
  }

  /** The site of the host when it is for everyone, and its block `id` when other websites may frame it (`WebsiteBlock.embed`). */
  private async embedBlockTarget(id: string, req: Request): Promise<{ db: Db; site: Site; block: WebsiteBlock } | null> {
    const db = this.db.getDb();
    const site = db ? await this.site(db, this.host(req)) : null;
    if (!db || !site || site.membersOnly) return null;
    const block = websiteBlocksFor(await this.orgs.modules(db, site.orgId)).find((b) => b.id === id && b.embed);
    return block ? { db, site, block } : null;
  }

  /** A block alone, for another website's frame; `posted`: its form drawn again with the state and what was sent (422). */
  private async sendEmbedBlock(t: { db: Db; site: Site; block: WebsiteBlock }, req: Request, res: Response, posted?: { state: string; form: Record<string, string> }, look = ''): Promise<void> {
    const ctx = { ...(await this.blockContext(t.db, t.site, req, '', null, true)), base: this.embedBase(req, look) };
    if (posted) {
      ctx.query = { [t.block.id]: posted.state.slice(0, 40) };
      ctx.form = posted.form;
    }
    const plain = !posted && !Object.keys(ctx.query).length;
    this.sendEmbed(t.site, req, res, { title: t.site.title || t.site.orgName, bodyHtml: await t.block.render(ctx), status: posted ? 422 : 200, cache: plain ? 'public, max-age=60' : 'no-store' }, look);
  }

  /** A module's block for another website (e.g. the club's helpers); its form comes back into the frame. */
  @Public()
  @Get('public/site/_embed/block/:id')
  async embedBlock(@Param('id') id: string, @Req() req: Request, @Res() res: Response): Promise<void> {
    const t = await this.embedBlockTarget(String(id ?? ''), req);
    if (!t) return this.notFound(res);
    await this.sendEmbedBlock(t, req, res);
  }

  @Public()
  @Post('public/site/_embed/block/:id')
  async embedBlockPost(@Param('id') id: string, @Body() body: Record<string, unknown>, @Req() req: Request, @Res() res: Response): Promise<void> {
    const t = await this.embedBlockTarget(String(id ?? ''), req);
    if (!t?.block.post) return this.notFound(res);
    await this.takeBlock(t, null, body, req, res, true);
  }

  /** A date's sign-up form for another website (`?state=sent` after sending). */
  @Public()
  @Get('public/site/_embed/signup/:id')
  async embedSignupForm(@Param('id') id: string, @Query('state') state: unknown, @Req() req: Request, @Res() res: Response): Promise<void> {
    const t = (await this.embedSite(req)) ? await this.signupTarget(id, req) : null;
    if (!t) return this.notFound(res);
    await this.signupFormPage(t, req, res, null, state === 'sent' ? 'sent' : '', undefined, true);
  }

  @Public()
  @Post('public/site/_embed/signup/:id')
  async embedSignup(@Param('id') id: string, @Body() form: Record<string, unknown>, @Req() req: Request, @Res() res: Response): Promise<void> {
    const t = (await this.embedSite(req)) ? await this.signupTarget(id, req) : null;
    if (!t) return this.notFound(res);
    await this.takeSignup(t, form, req, res, null, true);
  }

  // The same pieces in a look of their own (`/_embed/<look>/...`, `embedLookSegment`): declared after the ones above,
  // so `/_embed/block/<id>` and `/_embed/signup/<id>` stay theirs; a segment that is not a look is not found.

  @Public()
  @Get('public/site/_embed/:look/events')
  async embedEventsLook(@Param('look') lookParam: string, @Req() req: Request, @Res() res: Response): Promise<void> {
    const look = this.lookOf(String(lookParam ?? ''));
    if (!look) return this.notFound(res);
    await this.sendEmbedEvents(req, res, look);
  }

  @Public()
  @Get('public/site/_embed/:look/block/:id')
  async embedBlockLook(@Param('look') lookParam: string, @Param('id') id: string, @Req() req: Request, @Res() res: Response): Promise<void> {
    const look = this.lookOf(String(lookParam ?? ''));
    const t = look ? await this.embedBlockTarget(String(id ?? ''), req) : null;
    if (!look || !t) return this.notFound(res);
    await this.sendEmbedBlock(t, req, res, undefined, look);
  }

  @Public()
  @Post('public/site/_embed/:look/block/:id')
  async embedBlockPostLook(@Param('look') lookParam: string, @Param('id') id: string, @Body() body: Record<string, unknown>, @Req() req: Request, @Res() res: Response): Promise<void> {
    const look = this.lookOf(String(lookParam ?? ''));
    const t = look ? await this.embedBlockTarget(String(id ?? ''), req) : null;
    if (!look || !t?.block.post) return this.notFound(res);
    await this.takeBlock(t, null, body, req, res, true, look);
  }

  @Public()
  @Get('public/site/_embed/:look/signup/:id')
  async embedSignupFormLook(@Param('look') lookParam: string, @Param('id') id: string, @Query('state') state: unknown, @Req() req: Request, @Res() res: Response): Promise<void> {
    const look = this.lookOf(String(lookParam ?? ''));
    const t = look && (await this.embedSite(req)) ? await this.signupTarget(id, req) : null;
    if (!look || !t) return this.notFound(res);
    await this.signupFormPage(t, req, res, null, state === 'sent' ? 'sent' : '', undefined, true, look);
  }

  @Public()
  @Post('public/site/_embed/:look/signup/:id')
  async embedSignupLook(@Param('look') lookParam: string, @Param('id') id: string, @Body() form: Record<string, unknown>, @Req() req: Request, @Res() res: Response): Promise<void> {
    const look = this.lookOf(String(lookParam ?? ''));
    const t = look && (await this.embedSite(req)) ? await this.signupTarget(id, req) : null;
    if (!look || !t) return this.notFound(res);
    await this.takeSignup(t, form, req, res, null, true, look);
  }

  /** A sign-up's link (`confirm` or `cancel`, the secret in `s`): a page with the button that does it. */
  @Public()
  @Get('public/site/signup/:id/:kind')
  async signupLinkPage(@Param('id') id: string, @Param('kind') kind: string, @Query('s') secret: unknown, @Req() req: Request, @Res() res: Response): Promise<void> {
    const t = kind === 'confirm' || kind === 'cancel' ? await this.signupTarget(id, req) : null;
    if (!t) {
      res.status(404).type('text/plain').send('Not found');
      return;
    }
    const s = typeof secret === 'string' ? secret.slice(0, 80) : '';
    const viewer = await this.viewer(t.db, t.site, req);
    const o = { lang: t.site.language, base: this.base(req), timeZone: await orgTimeZone(t.db, t.site.orgId), secret: s };
    await this.ownPage(t.db, t.site, req, res, viewer, {
      title: signupLinkTitle(kind as 'confirm' | 'cancel', t.site.language),
      bodyHtml: signupLinkPageHtml(kind as 'confirm' | 'cancel', t.e, signupSecretAge(s, this.now()) === null ? { ...o, done: 'invalid' } : o),
    });
  }

  /**
   * The button of a sign-up's link: confirms it (a seat or the waiting list, and a mail saying which, once) or cancels
   * it (whoever waits first gets the seat and a mail with their own new link).
   */
  @Public()
  @Post('public/site/signup/:id/:kind')
  async signupLinkDo(@Param('id') id: string, @Param('kind') kind: string, @Body() body: Record<string, unknown>, @Req() req: Request, @Res() res: Response): Promise<void> {
    const t = kind === 'confirm' || kind === 'cancel' ? await this.signupTarget(id, req) : null;
    if (!t) {
      res.status(404).type('text/plain').send('Not found');
      return;
    }
    const secret = typeof body?.s === 'string' ? body.s.slice(0, 80) : '';
    const viewer = await this.viewer(t.db, t.site, req);
    const timeZone = await orgTimeZone(t.db, t.site.orgId);
    const o = { lang: t.site.language, base: this.base(req), timeZone, secret };
    const title = signupLinkTitle(kind as 'confirm' | 'cancel', t.site.language);
    if (kind === 'confirm') {
      const r = await confirmSignup(t.db, t.e, secret, this.now());
      if (r.fresh && r.row && (r.state === 'confirmed' || r.state === 'waiting')) {
        const mail = signupMail(r.state, await this.signupSite(t.db, t.site, req), t.e, r.row, secret, timeZone);
        void this.send({ ...mail, organizationId: t.site.orgId }).catch(() => {});
      }
      return this.ownPage(t.db, t.site, req, res, viewer, { title, bodyHtml: signupLinkPageHtml('confirm', t.e, { ...o, done: r.state, place: r.place }) });
    }
    const r = await cancelSignup(t.db, t.e, secret, this.now());
    if (r.movedUp.length) {
      const where = await this.signupSite(t.db, t.site, req);
      for (const m of r.movedUp) void this.send({ ...signupMail('moved', where, t.e, m, m.secret, timeZone), organizationId: t.site.orgId }).catch(() => {});
    }
    await this.ownPage(t.db, t.site, req, res, viewer, { title, bodyHtml: signupLinkPageHtml('cancel', t.e, { ...o, done: r.state }) });
  }

  @Public()
  @Get('public/site')
  home(@Req() req: Request, @Res() res: Response): Promise<void> {
    return this.page('', req, res);
  }

  @Public()
  @Get('public/site/:path')
  async other(@Param('path') path: string, @Req() req: Request, @Res() res: Response): Promise<void> {
    return this.page(path, req, res);
  }

  /**
   * The editor's preview of a page not saved yet, drawn as the site would draw it (its menu, design, typefaces, blocks
   * and footer), published or not, for whoever may edit the website: the page's HTML (its links from the site's root,
   * its pictures at `/images/<id>`, which the editor loads itself) and the stylesheet, the typefaces in it as data.
   */
  @Post('organizations/:orgId/website/preview')
  async preview(@Param('orgId') orgId: string, @Body() body: unknown, @Req() req: AuthenticatedRequest): Promise<{ ok: boolean; offline?: boolean; error?: string; html?: string; css?: string }> {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    if (!UUID.test(orgId)) return { ok: false, error: 'forbidden' };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await isOrgMember(db, orgId, callerId)) || !(await can(db, orgId, callerId, 'nav.website', 'edit'))) return { ok: false, error: 'forbidden' };
    const c = cleanPage(body);
    if (!c.ok) return c;
    let site = await this.siteWhere(db, sql`w.organization_id = ${orgId}::uuid`);
    if (!site) return { ok: false, error: 'not-found' };
    // The draft in place of its page (a new one at the end), the menu as it would be.
    const id = typeof (body as { id?: unknown })?.id === 'string' && UUID.test((body as { id: string }).id) ? (body as { id: string }).id : 'draft';
    // A draft of an import is shown among the other drafts: the site they will make.
    const isDraft = id !== 'draft' && (await db.execute(sql`SELECT 1 FROM website_pages WHERE organization_id = ${orgId}::uuid AND id = ${id}::uuid AND draft`)).rows.length > 0;
    // ... in the design the import found, which goes live with them.
    const found = isDraft ? (await db.execute(sql`SELECT design, footer FROM website_imports WHERE organization_id = ${orgId}::uuid`)).rows[0] as { design?: unknown; footer?: unknown } | undefined : undefined;
    const design = readSiteDesign(found?.design);
    if (found?.footer) site = { ...site, footer: mergeFooter(site.footer, readFooter(found.footer)) };
    if (design) site = withLook({ ...site, template: design.template, font: design.font, headingFont: design.headingFont, customCss: '', customHtml: '', background: null, backgroundDocumentId: null }, design.look);
    const stored = await this.pages(db, orgId, isDraft);
    const language = c.value.language === site.language ? null : c.value.language;
    const draft: SitePageRow = { id, language, menu_group: c.value.menuGroup ?? stored.find((p) => p.id === id)?.menu_group ?? '', translation_of: language ? c.value.translationOf : null, parent_id: c.value.parentId, path: c.value.path, title: c.value.title, body: c.value.body, in_menu: c.value.inMenu,
      hero_document_id: c.value.heroDocumentId, hero_text: c.value.heroText, seo_title: c.value.seoTitle, seo_description: c.value.seoDescription };
    const pages = stored.some((p) => p.id === id) ? stored.map((p) => (p.id === id ? draft : p)) : [...stored, draft];
    // Drawn from the site's root ('' like behind the proxy), with whoever edits as the viewer of a site for members.
    const asSite = { headers: { 'x-site-root': '/' }, query: {}, protocol: 'https' } as unknown as Request;
    const [me] = (await db.execute(sql`SELECT coalesce(nullif(display_name, ''), email) AS name FROM users WHERE id = ${callerId}::uuid`)).rows as { name: string }[];
    const viewer = site.membersOnly ? { userId: callerId, name: me?.name ?? '' } : null;
    const own = pages.filter((p) => p.language === language);
    const home = own.find((p) => p.path === '') ?? own[0];
    const here = sitePath(language, draft === home ? '' : draft.path);
    const ctx = await this.blockContext(db, site, asSite, here, viewer, false, language ?? site.language);
    const bodyHtml = await pageBodyHtml(draft.body, ctx, websiteBlocksFor(await this.orgs.modules(db, orgId)), { subpages: subpageTiles(draft, pages, '') });
    const shell = this.shellOf(site, asSite, pages, viewer, await this.hasMembersPage(db, site), language, draft, true);
    const html = siteHtml({ ...shell, pageTitle: draft.title, headTitle: draft.seo_title || undefined, path: here, bodyHtml,
      hero: draft.hero_document_id ? { src: `/images/${draft.hero_document_id}`, text: draft.hero_text } : null });
    return { ok: true, html, css: await inlineFonts(siteCss(site.branding, site.template, site.customCss, { text: site.font, heading: site.headingFont }, this.backgroundOf(site), site.look)) };
  }

  /**
   * An address of several parts (`/verein/vorstand.html`): no page has one, but an old site's address may lead to one
   * (its redirect). Declared last, so every other route of the site goes first.
   */
  @Public()
  @Get('public/site/*rest')
  async deeper(@Param('rest') rest: string[] | string, @Req() req: Request, @Res() res: Response): Promise<void> {
    return this.page((Array.isArray(rest) ? rest : [rest]).join('/'), req, res);
  }

  /**
   * A page as HTML: the menu, its text with its blocks; 404 for a page that is not there. `posted`: a block's form that
   * was not taken, drawn again with its state and what was sent (422).
   */
  private async page(path: string, req: Request, res: Response, posted?: { id: string; state: string; form: Record<string, string> }): Promise<void> {
    const db = this.db.getDb();
    const site = db ? await this.site(db, this.host(req)) : null;
    res.set({ 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
    if (!db || !site) {
      res.status(404).type('text/plain').send('Not found');
      return;
    }
    // A site with its own domain is there: its old address leads to it (behind the proxy; in development the own
    // domain is not reachable).
    if (site.ownDomain && req.headers['x-site-root'] && plainHost(this.host(req)) !== site.ownDomain) {
      const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
      res.redirect(301, `https://${site.ownDomain}/${String(path ?? '')}${query}`);
      return;
    }
    // The members' page: the proxy serves it at the site's address; without the proxy (development) the app's stands in.
    if (!req.headers['x-site-root'] && membersPathLanguage(String(path ?? '')) && (await this.hasMembersPage(db, site))) {
      res.redirect(302, membersPageAddress(site));
      return;
    }
    const viewer = await this.admitted(db, site, req, res, siteReturnPath(String(path ?? '').toLowerCase()));
    if (viewer === false) return;
    const pages = await this.pages(db, site.orgId);
    const wanted = String(path ?? '').toLowerCase().replace(/\/+$/, '');
    // The language the address names (`/fr/...`), and its page there; the home page is the one at '', else the first.
    const place = this.placeOf(site, pages, wanted);
    const { language } = place;
    const home = place.pages.find((p) => p.path === '') ?? place.pages[0];
    const page = place.path === '' ? home : place.pages.find((p) => p.path === place.path);
    const lang = language ?? site.language;
    const base = this.base(req);
    // A site with pages only in other languages opens in the first of them.
    if (!page && wanted === '' && pages.length) {
      res.set('Cache-Control', site.membersOnly ? 'private, no-store' : 'public, max-age=60').redirect(302, `${base}/${pages[0].language}`);
      return;
    }
    if (page) page.body = await this.bodyOf(db, page.id);
    const icon = siteLogo(site.branding);
    const origin = this.origin(req, site);
    const shell = this.shellOf(site, req, pages, viewer, await this.hasMembersPage(db, site), language, page ?? null);
    // A site only for members: nobody else keeps a copy, search engines take nothing.
    const cache = (seconds: number) => (site.membersOnly ? 'private, no-store' : `public, max-age=${seconds}`);
    if (site.membersOnly) res.set('X-Robots-Tag', 'noindex, nofollow');
    if (!page) {
      // An old site's address: on to where it leads now, for good (search engines move what they knew).
      const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?') + 1) : '';
      const to = findRedirect(site.redirects, String(path ?? ''), query);
      if (to) {
        res.set('Cache-Control', cache(3600)).redirect(301, /^https?:/i.test(to) ? to : `${base}${to}`);
        return;
      }
      // The site around it (menu, footer), a line and a way home; search engines take nothing of it.
      const missing = notFoundPage(lang, base, sitePath(language, ''));
      res.status(404).set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': cache(60) })
        .send(siteHtml({ ...shell, pageTitle: missing.title, path: wanted, bodyHtml: missing.bodyHtml }));
      return;
    }
    const blocks = websiteBlocksFor(await this.orgs.modules(db, site.orgId));
    const here = sitePath(language, page === home ? '' : page.path);
    const ctx = await this.blockContext(db, site, req, here, viewer, false, lang);
    if (posted) {
      ctx.query = { [posted.id]: posted.state.slice(0, 40) };
      ctx.form = posted.form;
    }
    const bodyHtml = await pageBodyHtml(page.body, ctx, blocks, { subpages: subpageTiles(page, pages, base) });
    // A link preview's picture: the page's title picture, else its first own picture, else the logo (not an SVG: previews skip those).
    const picture = page.hero_document_id ?? firstPicture(page.body);
    const image = picture ? `${origin}/images/${picture}` : icon && icon.ext !== 'svg' ? `${origin}/logo.${icon.ext}?v=${icon.version}` : null;
    const meta = { description: page.seo_description.trim() || pageDescription(page.body, page.hero_text), url: `${origin}/${here}`, image, wide: !!picture };
    res.status(posted ? 422 : 200).set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': posted ? 'no-store' : cache(60) })
      .send(siteHtml({ ...shell, pageTitle: page.title, headTitle: page.seo_title.trim() || undefined, path: here, bodyHtml, meta,
        alternates: shell.languages.filter((l) => l.translated).map((l) => ({ language: l.language, url: `${origin}/${l.path}` })),
        hero: page.hero_document_id ? { src: `${base}/images/${page.hero_document_id}`, text: page.hero_text } : null }));
    // A visitor's view of the page (by its path; nothing of the visitor is kept), after it is sent.
    if (!posted && isVisit(req.method, req.headers)) void this.views.count(db, site.orgId, here).catch(() => {});
  }
}
