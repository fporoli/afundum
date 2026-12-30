import { Body, Controller, Delete, Get, Param, Post, Put, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { sql } from 'drizzle-orm';
import type { Response } from 'express';
import { NEWS_IMAGE_TYPES } from './news.controller';
import { MAX_MENU_GROUP, mergeFooter, cleanSiteLook, readSiteDesign, type SiteDesign, siteNameOfHost, siteLanguageOf, sitePath, type SiteLanguage, cleanFooter, cleanPagePath, cleanSiteBackground, cleanSiteFont, MAX_REDIRECTS, oldAddress, MAX_SEO_DESCRIPTION, MAX_SEO_TITLE, parseRedirects, readRedirects, cleanSiteLanguage, MAX_MEMBERS_TITLE, cleanSiteName, cleanTemplate, frameProblem, readFooter, MAX_CUSTOM_CSS, MAX_ALBUM_PICTURES, MAX_PICTURE_CAPTION, MAX_HERO_TEXT, MAX_PAGE_BODY, MAX_PAGE_TITLE, parentProblem, RESERVED_PAGE_PATHS, siteUrl, cleanOwnDomain, ownDomainRecord, orgSiteFont } from '@apensum/shared/website';
import { parseBranding } from '@apensum/shared/branding';
import { isValidEmail } from './auth.controller';
import { DbService, runInOrg, type Db } from './db.service';
import { DocumentsService, MAX_DOCUMENT_BYTES } from './documents.service';
import { callerUserId, can, isOrgMember } from './access';
import type { AuthenticatedRequest } from './jwt.guard';
import { VersionsService } from './versions.service';
import { AuditService } from './audit.service';
import { OrganizationsService } from './organizations.service';
import { embeddableBlocks, websiteBlocksFor } from './website';
import { membersPageAddress, membersPageModules } from './members-page';
import { clock } from './clock';
import { siteReturnPath, siteTicket } from './site-session';
import { checkOwnDomain, instanceDomain, newOwnDomainToken, ownDomainAllowed, ownDomainsOn, websiteAddress } from './own-domain';
import { azureOpenAiAvailable } from './ai-budget.service';
import { fetchableUrl } from './safe-fetch';
import { logoType } from './website-import';
import { MAX_FOOTER_LOGO_BYTES, WebsiteImportService } from './website-import.service';
import { maxWebsitePages } from './website-limits';
import { viewsRange } from './website-views';
import { WebsiteViewsService } from './website-views.service';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const PAGE_COLUMNS = sql`id, path, title, body, in_menu, sort_order, hero_document_id, hero_text, parent_id, menu_group, seo_title, seo_description, draft, imported_from, language, translation_of`;
const MAX_PAGE_IMAGES = 30;

/**
 * Where a website's address leads in development, where no proxy maps it (`http://<name>.localhost:8001/kontakt`): the
 * API's own path of the site; null for the API's addresses and wherever the sites have a domain of their own.
 */
export function devSiteAddress(host: string | undefined, url: string, domain: string | null = sitesDomain()): string | null {
  if (domain !== 'localhost' || !siteNameOfHost(host, domain) || /^\/(api|ws|\.well-known)(\/|$|\?)/.test(url)) return null;
  return `/api/v1/public/site${url === '/' ? '/' : url.startsWith('/') ? url : `/${url}`}`;
}

/** The domain the websites live under (`SITES_DOMAIN`, e.g. apensum.ch); in development `localhost` (`<name>.localhost`). */
export function sitesDomain(env: NodeJS.ProcessEnv = process.env): string | null {
  const d = (env.SITES_DOMAIN ?? '').trim().toLowerCase();
  if (d) return d;
  return env.NODE_ENV === 'production' ? null : 'localhost';
}

/** A website's address on this instance (development: plain http on the API's port). */
export function siteAddress(name: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const domain = sitesDomain(env);
  if (!domain) return null;
  if (domain === 'localhost') return `http://${name}.localhost:${env.API_PORT ?? env.PORT ?? '8001'}/api/v1/public/site/`;
  return siteUrl(name, domain);
}

/** The first labels of this instance's own hosts (the app's, the API's), which no website may take. */
export function ownHostLabels(env: NodeJS.ProcessEnv = process.env): string[] {
  const out: string[] = [];
  for (const url of [env.APP_BASE_URL, env.PUBLIC_API_URL]) {
    try {
      if (url) out.push(new URL(url).hostname.split('.')[0].toLowerCase());
    } catch {
      /* not a URL: nothing to keep free */
    }
  }
  return out;
}

interface PageRow { id: string; path: string; title: string; body: string; in_menu: boolean; sort_order: number; hero_document_id: string | null; hero_text: string; parent_id: string | null; menu_group: string; seo_title: string; seo_description: string; draft: boolean; imported_from: string | null; language: SiteLanguage | null; translation_of: string | null }

export interface PageInput { path: string; title: string; body: string; inMenu: boolean; heroDocumentId: string | null; heroText: string; parentId: string | null; /** Undefined: sent by a page opened before groups came, the stored one stays. */ menuGroup?: string; seoTitle: string; seoDescription: string; language: SiteLanguage | null; translationOf: string | null }

/** A website's design as its row holds it. */
function designOf(site: { template: string; font: string | null; heading_font: string | null; custom_css: string; custom_html: string; background: string | null; look: unknown }): SiteDesign {
  return { template: cleanTemplate(site.template), font: cleanSiteFont(site.font), headingFont: cleanSiteFont(site.heading_font), customCss: site.custom_css, customHtml: site.custom_html, background: cleanSiteBackground(site.background), look: cleanSiteLook(site.look) };
}

/** A page from the editor, checked. */
export function cleanPage(raw: unknown): { ok: true; value: PageInput } | { ok: false; error: string } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const title = typeof r.title === 'string' ? r.title.trim() : '';
  if (!title) return { ok: false, error: 'name-required' };
  if (title.length > MAX_PAGE_TITLE) return { ok: false, error: 'website-title-too-long' };
  const path = cleanPagePath(r.path ?? '');
  if (path === null) return { ok: false, error: 'website-invalid-path' };
  if (RESERVED_PAGE_PATHS.includes(path)) return { ok: false, error: 'website-path-reserved' };
  const body = typeof r.body === 'string' ? r.body : '';
  if (body.length > MAX_PAGE_BODY) return { ok: false, error: 'website-text-too-long' };
  const heroText = typeof r.heroText === 'string' ? r.heroText.trim() : '';
  if (heroText.length > MAX_HERO_TEXT) return { ok: false, error: 'website-text-too-long' };
  const heroDocumentId = typeof r.heroDocumentId === 'string' && UUID.test(r.heroDocumentId) ? r.heroDocumentId.toLowerCase() : null;
  if (r.parentId !== undefined && r.parentId !== null && r.parentId !== '' && !(typeof r.parentId === 'string' && UUID.test(r.parentId))) return { ok: false, error: 'website-parent-invalid' };
  const parentId = typeof r.parentId === 'string' && r.parentId ? r.parentId.toLowerCase() : null;
  // For search engines: one line each (empty: the page's title, the start of its text).
  const line = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
  const seoTitle = line(r.seoTitle);
  const seoDescription = line(r.seoDescription);
  if (seoTitle.length > MAX_SEO_TITLE || seoDescription.length > MAX_SEO_DESCRIPTION) return { ok: false, error: 'website-text-too-long' };
  // Its language (none: the site's main one) and the page of the main language it translates.
  const language = siteLanguageOf(r.language);
  const translationOf = language && typeof r.translationOf === 'string' && UUID.test(r.translationOf) ? r.translationOf.toLowerCase() : null;
  // The group it stands in only means something under a page.
  const menuGroup = typeof r.menuGroup !== 'string' ? undefined : parentId ? line(r.menuGroup) : '';
  if (menuGroup && menuGroup.length > MAX_MENU_GROUP) return { ok: false, error: 'website-title-too-long' };
  return { ok: true, value: { path, title, body, inMenu: r.inMenu !== false, heroDocumentId, heroText, parentId, ...(menuGroup === undefined ? {} : { menuGroup }), seoTitle, seoDescription, language, translationOf } };
}

/** An album from the editor, checked: a title, a day, maybe a date (event) of the organization's. */
export function cleanAlbum(raw: unknown): { ok: true; value: { title: string; day: string; eventId: string | null } } | { ok: false; error: string } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const title = typeof r.title === 'string' ? r.title.trim() : '';
  if (!title) return { ok: false, error: 'name-required' };
  if (title.length > MAX_PAGE_TITLE) return { ok: false, error: 'website-title-too-long' };
  const day = typeof r.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.day) && !Number.isNaN(Date.parse(`${r.day}T00:00:00Z`)) ? r.day : null;
  if (!day) return { ok: false, error: 'invalid-date' };
  const eventId = typeof r.eventId === 'string' && UUID.test(r.eventId) ? r.eventId.toLowerCase() : null;
  return { ok: true, value: { title, day, eventId } };
}

/**
 * An album's picture texts from the editor (`captions`: picture id to text): one line each, at most
 * `MAX_PICTURE_CAPTION`, only for the album's own pictures (`pictures`), the empty ones left out; null when too long.
 */
export function cleanCaptions(raw: unknown, pictures: readonly string[]): Record<string, string> | null {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const id of pictures) {
    const v = r[id];
    const text = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
    if (text.length > MAX_PICTURE_CAPTION) return null;
    if (text) out[id] = text;
  }
  return out;
}

/** The contact address: empty for none, else a valid e-mail; undefined when it is not one. */
export function cleanContactEmail(v: unknown): string | null | undefined {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) return null;
  return s.length <= 254 && isValidEmail(s) ? s : undefined;
}

/**
 * The website (module "website", changesets 183/184, docs/dev/FEATURES.md "Website"): its name (the subdomain), title,
 * whether it is published, and its pages. Everything here needs `nav.website` edit (admin, HR, owner); the module off
 * takes it away. The site itself is public-site.controller.ts.
 */
@Controller('organizations/:orgId/website')
export class WebsiteController {
  constructor(
    private readonly db: DbService,
    private readonly documents: DocumentsService,
    private readonly versions: VersionsService,
    private readonly orgs: OrganizationsService,
    private readonly audit: AuditService,
    private readonly imports: WebsiteImportService,
    private readonly views: WebsiteViewsService,
  ) {}

  /** The audit log's line: that something happened to the website, never what it says. */
  private log(orgId: string, callerId: string, action: string, targetType: string, targetId: string): void {
    void this.audit.record(orgId, callerId, action, targetType, targetId).catch(() => {});
  }

  /** The caller when they may edit the website; null otherwise. */
  private async editor(db: Db, orgId: string, req: AuthenticatedRequest): Promise<string | null> {
    if (!UUID.test(orgId)) return null;
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await isOrgMember(db, orgId, callerId))) return null;
    return (await can(db, orgId, callerId, 'nav.website', 'edit')) ? callerId : null;
  }

  /** Whether a document is one of the page's pictures (a title picture must be). */
  private async pagePicture(db: Db, orgId: string, pageId: string, documentId: string): Promise<boolean> {
    return (await db.execute(sql`SELECT 1 FROM documents WHERE organization_id = ${orgId}::uuid AND source_table = 'website_pages' AND source_table_id = ${pageId} AND id = ${documentId}::uuid`)).rows.length > 0;
  }

  /** The organization's live pages of a language, or its drafts, with where each stands (for `parentProblem`). */
  private async tree(db: Db, orgId: string, language: SiteLanguage | null, drafts = false): Promise<{ id: string; path: string; parentId: string | null }[]> {
    return ((await db.execute(sql`SELECT id, path, parent_id FROM website_pages WHERE organization_id = ${orgId}::uuid AND draft = ${drafts} AND language IS NOT DISTINCT FROM ${language}`)).rows as { id: string; path: string; parent_id: string | null }[])
      .map((p) => ({ id: p.id, path: p.path, parentId: p.parent_id }));
  }

  /**
   * What stands against a page's language, path and translation as sent (`draft`: among the drafts): its path taken in
   * that language, a path that is another language's code, a translation of no page of the main language or of one that
   * has another in this language. The language is the main one (null) when the site is in it.
   */
  private async placeProblem(db: Db, orgId: string, id: string | null, v: PageInput, draft: boolean, wasPath: string | null): Promise<string | null> {
    const [site] = (await db.execute(sql`SELECT language FROM websites WHERE organization_id = ${orgId}::uuid`)).rows as { language: string }[];
    if (v.language === cleanSiteLanguage(site?.language)) v.language = null;
    if (!v.language) v.translationOf = null;
    if (siteLanguageOf(v.path) === v.path && v.path !== wasPath) return 'website-path-reserved';
    const others = (await db.execute(sql`SELECT id, path, language, translation_of FROM website_pages WHERE organization_id = ${orgId}::uuid AND draft = ${draft} AND id IS DISTINCT FROM ${id}::uuid
      AND (path = ${v.path} OR id = ${v.translationOf}::uuid OR translation_of = ${v.translationOf}::uuid)`)).rows as { id: string; path: string; language: string | null; translation_of: string | null }[];
    if (others.some((p) => p.path === v.path && p.language === v.language)) return 'website-path-taken';
    if (!v.translationOf) return null;
    if (!others.some((p) => p.id === v.translationOf && !p.language)) return 'website-translation-invalid';
    return others.some((p) => p.translation_of === v.translationOf && p.language === v.language) ? 'website-translation-taken' : null;
  }

  private async page(db: Db, orgId: string, id: string): Promise<PageRow | null> {
    if (!UUID.test(id)) return null;
    const [row] = (await db.execute(sql`SELECT ${PAGE_COLUMNS} FROM website_pages WHERE organization_id = ${orgId}::uuid AND id = ${id}::uuid`)).rows as unknown as PageRow[];
    return row ?? null;
  }

  /** The website, its pages and the blocks the organization's modules offer. */
  @Get()
  async get(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      const [site] = (await tx.execute(sql`SELECT name, title, published, members_only, template, language, contact_email, custom_css, custom_html, footer, font, heading_font, members_menu, members_title, redirects, own_domain, own_domain_token, own_domain_verified_at, background, background_document_id, look, look_before FROM websites WHERE organization_id = ${orgId}::uuid`)).rows as { look: unknown; look_before: unknown; background: string | null; background_document_id: string | null; name: string; title: string; published: boolean; members_only: boolean; template: string; language: string; contact_email: string | null; custom_css: string; custom_html: string; footer: unknown; font: string | null; heading_font: string | null; members_menu: boolean; members_title: string | null; redirects: unknown; own_domain: string | null; own_domain_token: string | null; own_domain_verified_at: string | null }[];
      const pages = (await tx.execute(sql`SELECT ${PAGE_COLUMNS} FROM website_pages WHERE organization_id = ${orgId}::uuid ORDER BY sort_order, title`)).rows as unknown as PageRow[];
      const org = await this.orgs.get(tx, orgId);
      const modules = await this.orgs.modules(tx, orgId);
      const blocks = websiteBlocksFor(modules).map((b) => ({ id: b.id, names: b.names }));
      const albums = (await tx.execute(sql`
        SELECT a.id, a.title, to_char(a.day, 'YYYY-MM-DD') AS day, a.event_id AS "eventId", a.captions,
               (SELECT COALESCE(json_agg(d.id ORDER BY d.created_at, d.id), '[]'::json) FROM documents d
                WHERE d.organization_id = a.organization_id AND d.source_table = 'website_albums' AND d.source_table_id = a.id) AS pictures
        FROM website_albums a WHERE a.organization_id = ${orgId}::uuid ORDER BY a.day DESC, a.title`)).rows;
      // The dates of the last year and the next month an album may be of (with the events module on).
      const events = modules.events === true ? (await tx.execute(sql`
        SELECT id, title, to_char(starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "startsAt" FROM events
        WHERE organization_id = ${orgId}::uuid AND cancelled_at IS NULL
          AND starts_at BETWEEN ${clock.now().toISOString()}::timestamptz - interval '1 year' AND ${clock.now().toISOString()}::timestamptz + interval '1 month'
        ORDER BY starts_at DESC LIMIT 300`)).rows : [];
      return {
        ok: true as const,
        site: site ? { name: site.name, title: site.title, published: site.published, membersOnly: site.members_only, template: cleanTemplate(site.template), language: cleanSiteLanguage(site.language), contactEmail: site.contact_email ?? '', customCss: site.custom_css, customHtml: site.custom_html, footer: readFooter(site.footer),
          font: cleanSiteFont(site.font), headingFont: cleanSiteFont(site.heading_font), membersMenu: site.members_menu, membersTitle: site.members_title ?? '', redirects: readRedirects(site.redirects), background: cleanSiteBackground(site.background), backgroundDocumentId: site.background_document_id, look: cleanSiteLook(site.look), hasDesignBefore: readSiteDesign(site.look_before) !== null, url: websiteAddress(site.name, site.own_domain_verified_at ? site.own_domain : null) } : null,
        domain: sitesDomain(),
        // The site's own domain (own-domain.ts): what DNS must say for it, whether it is verified.
        ownDomainsOn: ownDomainsOn(),
        // Whether the organization may give it a new own domain (a module's plan, ApiPlugin.ownDomain).
        ownDomainAllowed: await ownDomainAllowed(tx, orgId),
        ownDomain: site?.own_domain && site.own_domain_token ? {
          domain: site.own_domain, verified: !!site.own_domain_verified_at,
          cname: { name: site.own_domain, value: `${site.name}.${sitesDomain() ?? ''}` }, txt: ownDomainRecord(site.own_domain, site.own_domain_token),
        } : null,
        suggestedName: cleanSiteName(org?.slug ?? '') ?? '',
        orgName: org?.name ?? '',
        // The organization's color, which the drawn backgrounds take, and its typeface, the text's where the site picks none (website.ts siteCss).
        ...(await (async () => {
          const branding = parseBranding(((await tx.execute(sql`SELECT settings -> 'branding' AS branding FROM organizations WHERE id = ${orgId}::uuid`)).rows[0] as { branding?: unknown } | undefined)?.branding);
          return { accent: cleanSiteLook(site?.look)?.accent ?? branding.headerColor ?? '#1a7f6e', orgFont: orgSiteFont(branding.font) };
        })()),
        pages: pages.map((p) => ({ id: p.id, path: p.path, title: p.title, body: p.body, inMenu: p.in_menu, heroDocumentId: p.hero_document_id, heroText: p.hero_text, parentId: p.parent_id, menuGroup: p.menu_group, seoTitle: p.seo_title, seoDescription: p.seo_description, draft: p.draft, importedFrom: p.imported_from, language: p.language, translationOf: p.translation_of })),
        // How many pages a language holds here (website-limits.ts).
        maxPages: maxWebsitePages(),
        // Bringing the old site along: the last import, whether the AI tidies the pages.
        import: await this.importState(tx, orgId),
        importTidies: azureOpenAiAvailable(),
        blocks,
        // For other websites (Website.tsx "On your own website"): the blocks they may frame, the members' page.
        embeds: embeddableBlocks(modules),
        membersUrl: site && membersPageModules(modules).length ? membersPageAddress({ name: site.name, ownDomain: site.own_domain_verified_at ? site.own_domain : null, language: site.language }) : null,
        albums,
        events,
      };
    });
    return result ?? { ok: true, offline: true, site: null, pages: [], blocks: [], albums: [], events: [] };
  }

  /** Sets the name (subdomain), title and whether it is published. */
  @Put()
  async save(@Param('orgId') orgId: string, @Body() body: { name?: unknown; title?: unknown; published?: unknown; membersOnly?: unknown; template?: unknown; language?: unknown; contactEmail?: unknown; customCss?: unknown; customHtml?: unknown; footer?: unknown; font?: unknown; headingFont?: unknown; membersMenu?: unknown; membersTitle?: unknown; background?: unknown; look?: unknown }, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      const name = cleanSiteName(body?.name);
      if (!name || ownHostLabels().includes(name)) return { ok: false as const, error: 'website-invalid-name' };
      const title = typeof body?.title === 'string' ? body.title.trim().slice(0, MAX_PAGE_TITLE) : '';
      const published = body?.published === true;
      // A page opened before the switch came sends none: the stored value stays.
      const keepMembers = body?.membersOnly === undefined;
      const membersOnly = body?.membersOnly === true;
      const template = cleanTemplate(body?.template);
      const language = cleanSiteLanguage(body?.language);
      const contactEmail = cleanContactEmail(body?.contactEmail);
      if (contactEmail === undefined) return { ok: false as const, error: 'invalid-email' };
      const customCss = typeof body?.customCss === 'string' ? body.customCss : '';
      if (customCss.length > MAX_CUSTOM_CSS) return { ok: false as const, error: 'website-text-too-long' };
      const customHtml = typeof body?.customHtml === 'string' ? body.customHtml : '';
      const problem = frameProblem(customHtml);
      if (problem) return { ok: false as const, error: problem };
      // A page opened before the footer came sends none: the stored one stays.
      const keepFooter = body?.footer === undefined;
      const footer = cleanFooter(body?.footer);
      if (!footer) return { ok: false as const, error: 'website-invalid-footer' };
      // A page opened before the logos came sends none (undefined; null takes them away): the stored ones stay.
      if (!keepFooter && (body.footer as { logos?: unknown } | null)?.logos === undefined) {
        const [stored] = (await tx.execute(sql`SELECT footer FROM websites WHERE organization_id = ${orgId}::uuid`)).rows as { footer: unknown }[];
        const { logos } = readFooter(stored?.footer);
        if (logos) footer.logos = logos;
      }
      // The typefaces and the members' entry: a page opened before they came sends none, and the stored ones stay.
      const keepFonts = body?.font === undefined && body?.headingFont === undefined;
      const font = cleanSiteFont(body?.font);
      const headingFont = cleanSiteFont(body?.headingFont);
      const keepMembersEntry = body?.membersMenu === undefined;
      // The background: a page opened before it came sends none, and the stored one stays.
      const keepBackground = body?.background === undefined;
      const background = cleanSiteBackground(body?.background);
      // The website's own look (null: the organization's color and logo); sent whole, with its logo.
      const keepLook = body?.look === undefined;
      const look = cleanSiteLook(body?.look);
      const membersMenu = body?.membersMenu !== false;
      const membersTitle = typeof body?.membersTitle === 'string' ? body.membersTitle.replace(/\s+/g, ' ').trim().slice(0, MAX_MEMBERS_TITLE) : '';
      // The main language's pages have none of their own: no other pages may be in it.
      if ((await tx.execute(sql`SELECT 1 FROM website_pages WHERE organization_id = ${orgId}::uuid AND language = ${language} LIMIT 1`)).rows.length) return { ok: false as const, error: 'website-language-has-pages' };
      const [before] = (await tx.execute(sql`SELECT published, members_only, custom_css, custom_html FROM websites WHERE organization_id = ${orgId}::uuid`)).rows as { published: boolean; members_only: boolean; custom_css: string; custom_html: string }[];
      // Unique across the instance: the row of another organization is out of sight here (RLS), its unique index is not.
      try {
        await tx.execute(sql`SAVEPOINT website_name`);
        await tx.execute(sql`
          INSERT INTO websites (organization_id, name, title, published, members_only, template, language, contact_email, custom_css, custom_html, footer, font, heading_font, members_menu, members_title, background, look)
          VALUES (${orgId}::uuid, ${name}, ${title}, ${published}, ${membersOnly}, ${template}, ${language}, ${contactEmail}, ${customCss}, ${customHtml.trim() ? customHtml : ''}, ${JSON.stringify(footer)}::jsonb,
            ${font}, ${headingFont}, ${membersMenu}, ${membersTitle || null}, ${background}, ${look ? JSON.stringify(look) : null}::jsonb)
          ON CONFLICT (organization_id) DO UPDATE SET name = EXCLUDED.name, title = EXCLUDED.title, published = EXCLUDED.published,
            members_only = CASE WHEN ${keepMembers} THEN websites.members_only ELSE EXCLUDED.members_only END, template = EXCLUDED.template, language = EXCLUDED.language,
            contact_email = EXCLUDED.contact_email, custom_css = EXCLUDED.custom_css, custom_html = EXCLUDED.custom_html, footer = CASE WHEN ${keepFooter} THEN websites.footer ELSE EXCLUDED.footer END,
            font = CASE WHEN ${keepFonts} THEN websites.font ELSE EXCLUDED.font END, heading_font = CASE WHEN ${keepFonts} THEN websites.heading_font ELSE EXCLUDED.heading_font END,
            members_menu = CASE WHEN ${keepMembersEntry} THEN websites.members_menu ELSE EXCLUDED.members_menu END,
            members_title = CASE WHEN ${keepMembersEntry} THEN websites.members_title ELSE EXCLUDED.members_title END,
            background = CASE WHEN ${keepBackground} THEN websites.background ELSE EXCLUDED.background END,
            look = CASE WHEN ${keepLook} THEN websites.look ELSE EXCLUDED.look END`);
      } catch {
        await tx.execute(sql`ROLLBACK TO SAVEPOINT website_name`);
        return { ok: false as const, error: 'website-name-taken' };
      }
      await this.imports.dropUnused(tx, orgId);
      const storedHtml = customHtml.trim() ? customHtml : '';
      return {
        ok: true as const, callerId, name, title, published, membersOnly: keepMembers ? (before?.members_only ?? false) : membersOnly, template, language,
        membersChanged: !keepMembers && (before?.members_only ?? false) !== membersOnly, own: customCss.trim() !== '' || customHtml.trim() !== '',
        publishedChanged: (before?.published ?? false) !== published,
        designChanged: (before?.custom_css ?? '') !== customCss || (before?.custom_html ?? '') !== storedHtml,
      };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('websites', orgId, 'update', result.callerId, { name: result.name, title: result.title, published: result.published, membersOnly: result.membersOnly, template: result.template, language: result.language, ownDesign: result.own }).catch(() => {});
    this.log(orgId, result.callerId, 'website.update', 'website', orgId);
    // Who opened the site to everyone, or closed it to members, apart.
    if (result.membersChanged) this.log(orgId, result.callerId, result.membersOnly ? 'website.members-only' : 'website.public', 'website', orgId);
    if (result.publishedChanged) this.log(orgId, result.callerId, result.published ? 'website.publish' : 'website.unpublish', 'website', orgId);
    // Own CSS and HTML go out on the public site as they are: who changed them, apart.
    if (result.designChanged) this.log(orgId, result.callerId, 'website.design', 'website', orgId);
    return { ok: true, url: await this.addressOf(orgId, result.name) };
  }

  /** The site's address: its own domain once verified. */
  private async addressOf(orgId: string, name: string): Promise<string | null> {
    const db = this.db.getDb();
    const [w] = db ? (await db.execute(sql`SELECT own_domain, own_domain_verified_at FROM websites WHERE organization_id = ${orgId}::uuid`)).rows as { own_domain: string | null; own_domain_verified_at: string | null }[] : [];
    return websiteAddress(name, w?.own_domain_verified_at ? w.own_domain : null);
  }

  /**
   * Sets the site's own domain (`www.` only, never one of this instance's) or takes it away (''): a new one gets a
   * new token and is not verified; the same one keeps both. A new one only where a module's plan allows it (ownDomainAllowed).
   */
  @Put('domain')
  async setDomain(@Param('orgId') orgId: string, @Body() body: { domain?: unknown }, @Req() req: AuthenticatedRequest) {
    if (!ownDomainsOn()) return { ok: false as const, error: 'website-own-domains-off' };
    const domain = cleanOwnDomain(body?.domain);
    if (domain === null || (domain && instanceDomain(domain))) return { ok: false as const, error: 'website-invalid-domain' };
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      const [w] = (await tx.execute(sql`SELECT own_domain FROM websites WHERE organization_id = ${orgId}::uuid`)).rows as { own_domain: string | null }[];
      if (!w) return { ok: false as const, error: 'website-not-found' };
      if ((w.own_domain ?? '') === domain) return { ok: true as const, callerId, changed: false };
      // A new domain only where the organization's plan allows one (taking it away always).
      if (domain && !(await ownDomainAllowed(tx, orgId))) return { ok: false as const, error: 'website-own-domain-plan' };
      await tx.execute(sql`UPDATE websites SET own_domain = ${domain || null}, own_domain_token = ${domain ? newOwnDomainToken() : null}, own_domain_verified_at = NULL
        WHERE organization_id = ${orgId}::uuid`);
      return { ok: true as const, callerId, changed: true };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    if (result.changed) this.log(orgId, result.callerId, 'website.domain', 'website', orgId);
    return { ok: true };
  }

  /**
   * Looks the own domain up in DNS (own-domain.ts): with its TXT record and pointing to the site it is verified, and
   * the site answers there. A domain another organization has verified stays theirs; one verified stays so when a later
   * look fails (DNS that hiccups must not take a site down).
   */
  @Post('domain/check')
  async checkDomain(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    if (!ownDomainsOn()) return { ok: false as const, error: 'website-own-domains-off' };
    const read = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      const [w] = (await tx.execute(sql`SELECT name, own_domain, own_domain_token, own_domain_verified_at FROM websites WHERE organization_id = ${orgId}::uuid`)).rows as { name: string; own_domain: string | null; own_domain_token: string | null; own_domain_verified_at: string | null }[];
      if (!w?.own_domain || !w.own_domain_token) return { ok: false as const, error: 'website-not-found' };
      // One not verified yet is verified only where the plan allows an own domain (a verified one stays).
      if (!w.own_domain_verified_at && !(await ownDomainAllowed(tx, orgId))) return { ok: false as const, error: 'website-own-domain-plan' };
      return { ok: true as const, callerId, name: w.name, domain: w.own_domain, token: w.own_domain_token, verified: !!w.own_domain_verified_at };
    });
    if (!read) return { ok: true, offline: true };
    if (!read.ok) return read;
    // DNS is asked outside the transaction (it may take seconds).
    const found = await checkOwnDomain(read.domain, read.token, `${read.name}.${sitesDomain() ?? ''}`);
    if (read.verified || !found.txt || !found.points || !found.secure) return { ok: true, ...found, verified: read.verified };
    const stored = await runInOrg(this.db, orgId, async (tx) => {
      try {
        await tx.execute(sql`SAVEPOINT own_domain`);
        // Still the domain and token that were looked up (not changed meanwhile).
        const done = (await tx.execute(sql`UPDATE websites SET own_domain_verified_at = ${clock.now().toISOString()}::timestamptz
          WHERE organization_id = ${orgId}::uuid AND own_domain = ${read.domain} AND own_domain_token = ${read.token} RETURNING 1`)).rows.length > 0;
        return done ? 'ok' : 'changed';
      } catch {
        await tx.execute(sql`ROLLBACK TO SAVEPOINT own_domain`);
        return 'taken';
      }
    });
    if (stored === 'taken') return { ok: false as const, error: 'website-domain-taken' };
    if (stored !== 'ok') return { ok: true, ...found, verified: false };
    this.log(orgId, read.callerId, 'website.domain-verified', 'website', orgId);
    return { ok: true, ...found, verified: true };
  }

  /**
   * The old site's addresses and where each leads now (`parseRedirects`: a line each); refused with the first
   * unusable line. The website must be there.
   */
  @Put('redirects')
  async saveRedirects(@Param('orgId') orgId: string, @Body() body: { text?: unknown }, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      const { redirects, problems } = parseRedirects(typeof body?.text === 'string' ? body.text.slice(0, 900_000) : '');
      if (problems.length) return { ok: false as const, error: problems[0].error, line: problems[0].line };
      const done = await tx.execute(sql`UPDATE websites SET redirects = ${JSON.stringify(redirects)}::jsonb WHERE organization_id = ${orgId}::uuid RETURNING 1`);
      if (!done.rows.length) return { ok: false as const, error: 'not-found' };
      return { ok: true as const, callerId, count: redirects.length };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('websites', orgId, 'update', result.callerId, { redirects: result.count }).catch(() => {});
    this.log(orgId, result.callerId, 'website.redirects', 'website', orgId);
    return { ok: true, count: result.count };
  }

  /** A new page at the end. */
  @Post('pages')
  async addPage(@Param('orgId') orgId: string, @Body() body: unknown, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      const c = cleanPage(body);
      if (!c.ok) return c;
      const problem = await this.placeProblem(tx, orgId, null, c.value, false, null);
      if (problem) return { ok: false as const, error: problem };
      const [n] = (await tx.execute(sql`SELECT count(*) FILTER (WHERE NOT draft AND language IS NOT DISTINCT FROM ${c.value.language})::int AS n, COALESCE(max(sort_order) + 1, 0)::int AS next FROM website_pages WHERE organization_id = ${orgId}::uuid`)).rows as { n: number; next: number }[];
      if (n.n >= maxWebsitePages()) return { ok: false as const, error: 'website-too-many-pages' };
      const parent = parentProblem({ id: null, path: c.value.path }, c.value.parentId, await this.tree(tx, orgId, c.value.language));
      if (parent) return { ok: false as const, error: parent };
      const [row] = (await tx.execute(sql`
        INSERT INTO website_pages (organization_id, path, title, body, in_menu, sort_order, hero_text, parent_id, menu_group, seo_title, seo_description, language, translation_of)
        VALUES (${orgId}::uuid, ${c.value.path}, ${c.value.title}, ${c.value.body}, ${c.value.inMenu}, ${n.next}, ${c.value.heroText}, ${c.value.parentId}::uuid, ${c.value.menuGroup ?? ''}, ${c.value.seoTitle}, ${c.value.seoDescription}, ${c.value.language}, ${c.value.translationOf}::uuid) RETURNING id`)).rows as { id: string }[];
      return { ok: true as const, id: row.id, callerId, v: c.value };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('website_pages', result.id, 'insert', result.callerId, { path: result.v.path, title: result.v.title }).catch(() => {});
    this.log(orgId, result.callerId, 'website.page.create', 'website_page', result.id);
    return { ok: true, id: result.id };
  }

  /** Changes a page. */
  @Put('pages/:id')
  async updatePage(@Param('orgId') orgId: string, @Param('id') id: string, @Body() body: unknown, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      const row = await this.page(tx, orgId, id);
      if (!row) return { ok: false as const, error: 'not-found' };
      const c = cleanPage(body);
      if (!c.ok) return c;
      // An editor opened before the languages came sends none: the page keeps its own.
      if ((body as { language?: unknown } | null)?.language === undefined) {
        c.value.language = siteLanguageOf(row.language);
        c.value.translationOf = row.translation_of;
      }
      const problem = await this.placeProblem(tx, orgId, row.id, c.value, row.draft, row.path);
      if (problem) return { ok: false as const, error: problem };
      if (c.value.heroDocumentId && !(await this.pagePicture(tx, orgId, row.id, c.value.heroDocumentId))) return { ok: false as const, error: 'not-found' };
      const parent = parentProblem({ id: row.id, path: c.value.path }, c.value.parentId, await this.tree(tx, orgId, c.value.language, row.draft));
      if (parent) return { ok: false as const, error: parent };
      await tx.execute(sql`UPDATE website_pages SET path = ${c.value.path}, title = ${c.value.title}, body = ${c.value.body}, in_menu = ${c.value.inMenu},
        hero_document_id = ${c.value.heroDocumentId}::uuid, hero_text = ${c.value.heroText}, parent_id = ${c.value.parentId}::uuid, menu_group = ${c.value.menuGroup ?? sql`menu_group`},
        seo_title = ${c.value.seoTitle}, seo_description = ${c.value.seoDescription},
        language = ${c.value.language}, translation_of = ${c.value.translationOf}::uuid WHERE id = ${row.id}::uuid`);
      // Only a page of the main language has translations.
      if (c.value.language && !row.language) await tx.execute(sql`UPDATE website_pages SET translation_of = NULL WHERE organization_id = ${orgId}::uuid AND translation_of = ${row.id}::uuid`);
      return { ok: true as const, callerId, v: c.value };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('website_pages', id, 'update', result.callerId, { path: result.v.path, title: result.v.title }).catch(() => {});
    this.log(orgId, result.callerId, 'website.page.update', 'website_page', id);
    return { ok: true };
  }

  /** Puts the pages in this order (`ids`: every page once). */
  @Put('pages-order')
  async order(@Param('orgId') orgId: string, @Body() body: { ids?: unknown }, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      const ids = Array.isArray(body?.ids) ? body.ids.filter((x): x is string => typeof x === 'string' && UUID.test(x)) : [];
      const have = ((await tx.execute(sql`SELECT id FROM website_pages WHERE organization_id = ${orgId}::uuid`)).rows as { id: string }[]).map((r) => r.id);
      if (ids.length !== have.length || new Set(ids).size !== ids.length || ids.some((x) => !have.includes(x))) return { ok: false as const, error: 'invalid-order' };
      await tx.execute(sql`UPDATE website_pages p SET sort_order = o.at FROM jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb) WITH ORDINALITY AS o(id, at)
        WHERE p.id = o.id::uuid AND p.organization_id = ${orgId}::uuid`);
      return { ok: true as const, callerId };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    this.log(orgId, result.callerId, 'website.page.order', 'website', orgId);
    return { ok: true };
  }

  /** Removes a page and its pictures. */
  @Delete('pages/:id')
  async removePage(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      const row = await this.page(tx, orgId, id);
      if (!row) return { ok: false as const, error: 'not-found' };
      const pictures = ((await tx.execute(sql`SELECT id FROM documents WHERE organization_id = ${orgId}::uuid AND source_table = 'website_pages' AND source_table_id = ${row.id}`)).rows as { id: string }[]);
      await tx.execute(sql`DELETE FROM website_pages WHERE id = ${row.id}::uuid`);
      for (const p of pictures) await this.documents.remove(tx, p.id);
      return { ok: true as const, callerId, row };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('website_pages', id, 'delete', result.callerId, { path: result.row.path, title: result.row.title }).catch(() => {});
    this.log(orgId, result.callerId, 'website.page.delete', 'website_page', id);
    return { ok: true };
  }

  /**
   * The site's visitor counts (website-views.service.ts): the last 30 days by day (`range=30d`) or the last 12 months
   * by month (`12m`), the total and the one of the range before, the most viewed pages; for who may edit the website.
   */
  @Get('views')
  async viewCounts(@Param('orgId') orgId: string, @Query('range') range: unknown, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      return { ok: true as const, ...(await this.views.report(tx, orgId, viewsRange(range))) };
    });
    return result ?? { ok: true, offline: true, range: viewsRange(range), buckets: [], total: 0, before: 0, pages: [] };
  }

  /** The organization's last import of its old website, for the Website page; null without one. */
  private async importState(db: Db, orgId: string) {
    const [row] = (await db.execute(sql`SELECT address, status, step, pages_found, pages_done, pictures, tidied, error, problems, design,
        to_char(started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS started_at, to_char(finished_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS finished_at,
        heartbeat_at < now() - interval '5 minutes' AS stale -- real time: a process's sign of life
      FROM website_imports WHERE organization_id = ${orgId}::uuid`)).rows as { address: string; status: string; step: string; pages_found: number; pages_done: number; pictures: number; tidied: boolean; error: string | null; problems: unknown; design: unknown; started_at: string; finished_at: string | null; stale: boolean }[];
    if (!row) return null;
    const problems = Array.isArray(row.problems) ? (row.problems as { address?: unknown; error?: unknown }[])
      .filter((p) => typeof p?.address === 'string' && typeof p?.error === 'string').map((p) => ({ address: p.address as string, error: p.error as string })) : [];
    return {
      address: row.address, status: row.status === 'running' && row.stale ? 'failed' : row.status, step: row.step,
      pagesFound: row.pages_found, pagesDone: row.pages_done, pictures: row.pictures, tidied: row.tidied,
      error: row.status === 'running' && row.stale ? 'website-import-interrupted' : row.error, problems, design: readSiteDesign(row.design), startedAt: row.started_at, finishedAt: row.finished_at,
    };
  }

  /**
   * Brings the old website along (website-import.service.ts): reads the site at `address` into drafts, which replace
   * earlier ones; the live site stays as it is until they are published.
   */
  @Post('import')
  async startImport(@Param('orgId') orgId: string, @Body() body: { address?: unknown; languages?: unknown; tidy?: unknown; design?: unknown }, @Req() req: AuthenticatedRequest) {
    const raw = typeof body?.address === 'string' ? body.address.trim().slice(0, 2000) : '';
    const url = raw ? fetchableUrl(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`) : null;
    if (!url) return { ok: false, error: 'website-import-address' };
    const ready = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      const [site] = (await tx.execute(sql`SELECT language FROM websites WHERE organization_id = ${orgId}::uuid`)).rows as { language: string }[];
      if (!site) return { ok: false as const, error: 'not-found' };
      return { ok: true as const, callerId, language: cleanSiteLanguage(site.language) };
    });
    if (!ready) return { ok: true, offline: true };
    if (!ready.ok) return ready;
    // Given without http(s): https first, http when the site has no https.
    const started = await this.imports.start(orgId, ready.callerId, url, { language: ready.language, fallbackHttp: !/^https?:\/\//i.test(raw), languages: body?.languages !== false, tidy: body?.tidy !== false, design: body?.design !== false });
    if (!started.ok) return started;
    this.log(orgId, ready.callerId, 'website.import', 'website', orgId);
    return { ok: true };
  }

  /**
   * Publishes the drafts: they become the site's pages (`replace`: in place of the pages it had, which go with their
   * pictures; else beside them, `website-import-paths-taken` with the paths both have), and their old addresses
   * lead to them (redirects, those set by hand win).
   */
  @Post('import/publish')
  async publishImport(@Param('orgId') orgId: string, @Body() body: { replace?: unknown }, @Req() req: AuthenticatedRequest) {
    const replace = body?.replace === true;
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      if (await this.imports.running(tx, orgId)) return { ok: false as const, error: 'website-import-running' };
      const all = (await tx.execute(sql`SELECT id, path, title, draft, imported_from, sort_order, language FROM website_pages WHERE organization_id = ${orgId}::uuid ORDER BY sort_order, title`)).rows as { id: string; path: string; title: string; draft: boolean; imported_from: string | null; sort_order: number; language: SiteLanguage | null }[];
      const drafts = all.filter((p) => p.draft);
      const live = all.filter((p) => !p.draft);
      if (!drafts.length) return { ok: false as const, error: 'website-import-no-drafts' };
      const gone: { id: string; path: string; title: string }[] = [];
      if (replace) {
        for (const p of live) {
          const pictures = (await tx.execute(sql`SELECT id FROM documents WHERE organization_id = ${orgId}::uuid AND source_table = 'website_pages' AND source_table_id = ${p.id}`)).rows as { id: string }[];
          for (const d of pictures) await this.documents.remove(tx, d.id);
          gone.push(p);
        }
        await tx.execute(sql`DELETE FROM website_pages WHERE organization_id = ${orgId}::uuid AND NOT draft`);
      } else {
        const taken = drafts.filter((d) => live.some((p) => p.path === d.path && p.language === d.language)).map((d) => sitePath(d.language, d.path));
        if (taken.length) return { ok: false as const, error: 'website-import-paths-taken', paths: taken };
        const full = [...new Set(drafts.map((d) => d.language))].some((l) => all.filter((p) => p.language === l).length > maxWebsitePages());
        if (full) return { ok: false as const, error: 'website-too-many-pages' };
        const after = live.reduce((m, p) => Math.max(m, p.sort_order + 1), 0);
        await tx.execute(sql`UPDATE website_pages SET sort_order = sort_order + ${after} WHERE organization_id = ${orgId}::uuid AND draft`);
      }
      await tx.execute(sql`UPDATE website_pages SET draft = false WHERE organization_id = ${orgId}::uuid AND draft`);
      // The old addresses lead to the pages they became; a redirect already there (set by hand) stays.
      const [site] = (await tx.execute(sql`SELECT w.redirects, w.footer, i.footer AS old_footer, i.design, w.template, w.font, w.heading_font, w.custom_css, w.custom_html, w.background, w.look FROM websites w LEFT JOIN website_imports i ON i.organization_id = w.organization_id
        WHERE w.organization_id = ${orgId}::uuid`)).rows as { redirects: unknown; footer: unknown; old_footer: unknown; design: unknown; template: string; font: string | null; heading_font: string | null; custom_css: string; custom_html: string; background: string | null; look: unknown }[];
      const redirects = readRedirects(site?.redirects);
      const known = new Set(redirects.map((r) => r.from));
      for (const d of drafts) {
        const from = d.imported_from ? oldAddress(d.imported_from) : null;
        const to = `/${sitePath(d.language, d.path)}`;
        if (!from || from === to || known.has(from) || redirects.length >= MAX_REDIRECTS) continue;
        known.add(from);
        redirects.push({ from, to });
      }
      // The old footer's text, links and legal notice, where the site's own has none.
      if (site?.old_footer) {
        const footer = mergeFooter(readFooter(site.footer), readFooter(site.old_footer));
        await tx.execute(sql`UPDATE websites SET footer = ${JSON.stringify(footer)}::jsonb WHERE organization_id = ${orgId}::uuid`);
      }
      await tx.execute(sql`UPDATE websites SET redirects = ${JSON.stringify(redirects)}::jsonb WHERE organization_id = ${orgId}::uuid`);
      // The old site's look in place of the website's design, which is kept to take back (`design/restore`).
      const design = site ? readSiteDesign(site.design) : null;
      if (site && design) await this.putDesign(tx, orgId, design, designOf(site));
      await tx.execute(sql`DELETE FROM website_imports WHERE organization_id = ${orgId}::uuid`);
      await this.imports.dropUnused(tx, orgId);
      return { ok: true as const, callerId, drafts, gone, redirects: redirects.length };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    // One after the other: an import may be of hundreds of pages.
    void (async () => {
      for (const p of result.gone) await this.versions.record('website_pages', p.id, 'delete', result.callerId, { path: p.path, title: p.title });
      for (const p of result.drafts) await this.versions.record('website_pages', p.id, 'insert', result.callerId, { path: p.path, title: p.title });
    })().catch(() => {});
    this.log(orgId, result.callerId, 'website.import.publish', 'website', orgId);
    return { ok: true, pages: result.drafts.length, replaced: result.gone.length, redirects: result.redirects };
  }

  /** Sets the website's design and keeps the one before (`websites.look_before`). */
  private async putDesign(tx: Db, orgId: string, d: SiteDesign, before: SiteDesign): Promise<void> {
    await tx.execute(sql`UPDATE websites SET template = ${d.template}, font = ${d.font}, heading_font = ${d.headingFont}, custom_css = ${d.customCss ?? ''}, custom_html = ${d.customHtml ?? ''},
      background = ${d.background ?? null}, look = ${d.look ? JSON.stringify(d.look) : null}::jsonb, look_before = ${JSON.stringify(before)}::jsonb WHERE organization_id = ${orgId}::uuid`);
  }

  /** Takes back the design an import replaced; the one now is kept in its place, so it can be taken back too. */
  @Post('design/restore')
  async restoreDesign(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      const [site] = (await tx.execute(sql`SELECT template, font, heading_font, custom_css, custom_html, background, look, look_before FROM websites WHERE organization_id = ${orgId}::uuid`)).rows as (Parameters<typeof designOf>[0] & { look_before: unknown })[];
      const before = readSiteDesign(site?.look_before);
      if (!site || !before) return { ok: false as const, error: 'not-found' };
      await this.putDesign(tx, orgId, before, designOf(site));
      return { ok: true as const, callerId };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    this.log(orgId, result.callerId, 'website.design', 'website', orgId);
    return { ok: true };
  }

  /** Discards the drafts of an import, with their pictures. */
  @Delete('import')
  async discardImport(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      if (await this.imports.running(tx, orgId)) return { ok: false as const, error: 'website-import-running' };
      const dropped = await this.imports.dropDrafts(tx, orgId);
      await tx.execute(sql`DELETE FROM website_imports WHERE organization_id = ${orgId}::uuid`);
      await this.imports.dropUnused(tx, orgId);
      return { ok: true as const, callerId, dropped };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    this.log(orgId, result.callerId, 'website.import.discard', 'website', orgId);
    return { ok: true, pages: result.dropped };
  }

  /**
   * The site's own picture as its background (`websites.background_document_id`, a document of the website): in place
   * of the one before, which goes; the background becomes `picture`.
   */
  @Post('background')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1 } }))
  async uploadBackground(@Param('orgId') orgId: string, @UploadedFile() file: Express.Multer.File | undefined, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      const [site] = (await tx.execute(sql`SELECT background_document_id FROM websites WHERE organization_id = ${orgId}::uuid`)).rows as { background_document_id: string | null }[];
      if (!site) return { ok: false as const, error: 'not-found' };
      if (!file?.buffer?.length) return { ok: false as const, error: 'file-required' };
      if (!NEWS_IMAGE_TYPES.includes(file.mimetype)) return { ok: false as const, error: 'news-image-type' };
      const documentId = await this.documents.upload(tx, orgId, callerId, file, { table: 'websites', id: orgId });
      await tx.execute(sql`UPDATE websites SET background = 'picture', background_document_id = ${documentId}::uuid WHERE organization_id = ${orgId}::uuid`);
      if (site.background_document_id) await this.documents.remove(tx, site.background_document_id);
      return { ok: true as const, callerId, documentId };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    this.log(orgId, result.callerId, 'website.design', 'website', orgId);
    return { ok: true, documentId: result.documentId };
  }

  /** A partner's logo for the footer: the document, which the footer names once it is saved (else it goes with the next saving). */
  @Post('footer/logos')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FOOTER_LOGO_BYTES, files: 1 } }))
  async uploadFooterLogo(@Param('orgId') orgId: string, @UploadedFile() file: Express.Multer.File | undefined, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      if (!(await tx.execute(sql`SELECT 1 FROM websites WHERE organization_id = ${orgId}::uuid`)).rows.length) return { ok: false as const, error: 'not-found' };
      if (!file?.buffer?.length) return { ok: false as const, error: 'file-required' };
      const mimeType = logoType(file.buffer);
      if (!mimeType) return { ok: false as const, error: 'news-image-type' };
      return { ok: true as const, documentId: await this.documents.store(tx, orgId, callerId, { name: file.originalname, mimeType, buffer: file.buffer }, { table: 'websites', id: orgId }) };
    });
    return result ?? { ok: true, offline: true };
  }

  /** Removes the site's own background picture (the background then is none). */
  @Delete('background')
  async removeBackground(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      const [site] = (await tx.execute(sql`SELECT background, background_document_id FROM websites WHERE organization_id = ${orgId}::uuid`)).rows as { background: string | null; background_document_id: string | null }[];
      if (!site) return { ok: false as const, error: 'not-found' };
      await tx.execute(sql`UPDATE websites SET background_document_id = null, background = CASE WHEN background = 'picture' THEN null ELSE background END WHERE organization_id = ${orgId}::uuid`);
      if (site.background_document_id) await this.documents.remove(tx, site.background_document_id);
      return { ok: true as const, callerId };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    this.log(orgId, result.callerId, 'website.design', 'website', orgId);
    return { ok: true };
  }

  /** A picture for a page's text, which then shows it as `![alt](doc:<id>)`. */
  @Post('pages/:id/images')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1 } }))
  async upload(@Param('orgId') orgId: string, @Param('id') id: string, @UploadedFile() file: Express.Multer.File | undefined, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      const row = await this.page(tx, orgId, id);
      if (!row) return { ok: false as const, error: 'not-found' };
      if (!file?.buffer?.length) return { ok: false as const, error: 'file-required' };
      if (!NEWS_IMAGE_TYPES.includes(file.mimetype)) return { ok: false as const, error: 'news-image-type' };
      const [n] = (await tx.execute(sql`SELECT count(*)::int AS n FROM documents WHERE organization_id = ${orgId}::uuid AND source_table = 'website_pages' AND source_table_id = ${row.id}`)).rows as { n: number }[];
      if (n.n >= MAX_PAGE_IMAGES) return { ok: false as const, error: 'news-too-many-images' };
      const documentId = await this.documents.upload(tx, orgId, callerId, file, { table: 'website_pages', id: row.id });
      return { ok: true as const, documentId };
    });
    return result ?? { ok: true, offline: true };
  }

  /** A page's picture for the editor's preview. */
  @Get('pages/:id/images/:documentId')
  async image(@Param('orgId') orgId: string, @Param('id') id: string, @Param('documentId') documentId: string, @Req() req: AuthenticatedRequest, @Res() res: Response): Promise<void> {
    const doc = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId || !UUID.test(id) || !UUID.test(documentId)) return undefined;
      return (await this.pagePicture(tx, orgId, id, documentId)) ? this.documents.get(tx, documentId) : undefined;
    });
    if (!doc) {
      res.status(404).json({ ok: false, error: 'not-found' });
      return;
    }
    await this.documents.send(res, doc);
  }

  /** Any picture of the website's pages and albums, for the preview of a whole page (subpages' tiles show theirs). */
  @Get('images/:documentId')
  async sitePicture(@Param('orgId') orgId: string, @Param('documentId') documentId: string, @Req() req: AuthenticatedRequest, @Res() res: Response): Promise<void> {
    const doc = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId || !UUID.test(documentId)) return undefined;
      const ours = (await tx.execute(sql`SELECT 1 FROM documents WHERE organization_id = ${orgId}::uuid AND source_table IN ('website_pages', 'website_albums', 'websites') AND id = ${documentId}::uuid`)).rows.length > 0;
      return ours ? this.documents.get(tx, documentId) : undefined;
    });
    if (!doc) {
      res.status(404).json({ ok: false, error: 'not-found' });
      return;
    }
    await this.documents.send(res, doc);
  }

  private async album(db: Db, orgId: string, id: string): Promise<{ id: string; title: string } | null> {
    if (!UUID.test(id)) return null;
    const [row] = (await db.execute(sql`SELECT id, title FROM website_albums WHERE organization_id = ${orgId}::uuid AND id = ${id}::uuid`)).rows as { id: string; title: string }[];
    return row ?? null;
  }

  private async eventOk(db: Db, orgId: string, eventId: string | null): Promise<boolean> {
    return !eventId || (await db.execute(sql`SELECT 1 FROM events WHERE organization_id = ${orgId}::uuid AND id = ${eventId}::uuid`)).rows.length > 0;
  }

  /** A new album for the `gallery` block. */
  @Post('albums')
  async addAlbum(@Param('orgId') orgId: string, @Body() body: unknown, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      const c = cleanAlbum(body);
      if (!c.ok) return c;
      if (!(await this.eventOk(tx, orgId, c.value.eventId))) return { ok: false as const, error: 'not-found' };
      const [row] = (await tx.execute(sql`INSERT INTO website_albums (organization_id, title, day, event_id)
        VALUES (${orgId}::uuid, ${c.value.title}, ${c.value.day}::date, ${c.value.eventId}::uuid) RETURNING id`)).rows as { id: string }[];
      return { ok: true as const, id: row.id, callerId, v: c.value };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('website_albums', result.id, 'insert', result.callerId, result.v).catch(() => {});
    this.log(orgId, result.callerId, 'website.album.create', 'website_album', result.id);
    return { ok: true, id: result.id };
  }

  /** Changes an album's title, day or date. */
  @Put('albums/:id')
  async updateAlbum(@Param('orgId') orgId: string, @Param('id') id: string, @Body() body: unknown, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      const row = await this.album(tx, orgId, id);
      if (!row) return { ok: false as const, error: 'not-found' };
      const c = cleanAlbum(body);
      if (!c.ok) return c;
      if (!(await this.eventOk(tx, orgId, c.value.eventId))) return { ok: false as const, error: 'not-found' };
      await tx.execute(sql`UPDATE website_albums SET title = ${c.value.title}, day = ${c.value.day}::date, event_id = ${c.value.eventId}::uuid WHERE id = ${row.id}::uuid`);
      // The pictures' texts when sent (kept when not), for the album's own pictures only.
      const raw = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
      if (raw.captions !== undefined) {
        const pictures = ((await tx.execute(sql`SELECT id FROM documents WHERE organization_id = ${orgId}::uuid AND source_table = 'website_albums' AND source_table_id = ${row.id}`)).rows as { id: string }[]).map((d) => d.id);
        const captions = cleanCaptions(raw.captions, pictures);
        if (!captions) return { ok: false as const, error: 'website-text-too-long' };
        await tx.execute(sql`UPDATE website_albums SET captions = ${JSON.stringify(captions)}::jsonb WHERE id = ${row.id}::uuid`);
        return { ok: true as const, callerId, v: { ...c.value, captions } };
      }
      return { ok: true as const, callerId, v: c.value };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('website_albums', id, 'update', result.callerId, result.v).catch(() => {});
    this.log(orgId, result.callerId, 'website.album.update', 'website_album', id);
    return { ok: true };
  }

  /** Removes an album with its pictures. */
  @Delete('albums/:id')
  async removeAlbum(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      const row = await this.album(tx, orgId, id);
      if (!row) return { ok: false as const, error: 'not-found' };
      const pictures = (await tx.execute(sql`SELECT id FROM documents WHERE organization_id = ${orgId}::uuid AND source_table = 'website_albums' AND source_table_id = ${row.id}`)).rows as { id: string }[];
      await tx.execute(sql`DELETE FROM website_albums WHERE id = ${row.id}::uuid`);
      for (const p of pictures) await this.documents.remove(tx, p.id);
      return { ok: true as const, callerId, row };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('website_albums', id, 'delete', result.callerId, { title: result.row.title }).catch(() => {});
    this.log(orgId, result.callerId, 'website.album.delete', 'website_album', id);
    return { ok: true };
  }

  /** A picture for an album. */
  @Post('albums/:id/pictures')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1 } }))
  async addPicture(@Param('orgId') orgId: string, @Param('id') id: string, @UploadedFile() file: Express.Multer.File | undefined, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      const row = await this.album(tx, orgId, id);
      if (!row) return { ok: false as const, error: 'not-found' };
      if (!file?.buffer?.length) return { ok: false as const, error: 'file-required' };
      if (!NEWS_IMAGE_TYPES.includes(file.mimetype)) return { ok: false as const, error: 'news-image-type' };
      const [n] = (await tx.execute(sql`SELECT count(*)::int AS n FROM documents WHERE organization_id = ${orgId}::uuid AND source_table = 'website_albums' AND source_table_id = ${row.id}`)).rows as { n: number }[];
      if (n.n >= MAX_ALBUM_PICTURES) return { ok: false as const, error: 'news-too-many-images' };
      const documentId = await this.documents.upload(tx, orgId, callerId, file, { table: 'website_albums', id: row.id });
      return { ok: true as const, documentId, callerId };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    this.log(orgId, result.callerId, 'website.picture.add', 'website_album', id);
    return { ok: true, documentId: result.documentId };
  }

  private async albumPicture(db: Db, orgId: string, albumId: string, documentId: string): Promise<boolean> {
    return UUID.test(albumId) && UUID.test(documentId)
      && (await db.execute(sql`SELECT 1 FROM documents WHERE organization_id = ${orgId}::uuid AND source_table = 'website_albums' AND source_table_id = ${albumId} AND id = ${documentId}::uuid`)).rows.length > 0;
  }

  /** Removes a picture from an album. */
  @Delete('albums/:id/pictures/:documentId')
  async removePicture(@Param('orgId') orgId: string, @Param('id') id: string, @Param('documentId') documentId: string, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      if (!(await this.albumPicture(tx, orgId, id, documentId))) return { ok: false as const, error: 'not-found' };
      await this.documents.remove(tx, documentId);
      await tx.execute(sql`UPDATE website_albums SET captions = captions - ${documentId.toLowerCase()} WHERE id = ${id}::uuid`);
      return { ok: true as const, callerId };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    this.log(orgId, result.callerId, 'website.picture.remove', 'website_album', id);
    return { ok: true };
  }

  /** An album's picture for the editor. */
  @Get('albums/:id/pictures/:documentId')
  async picture(@Param('orgId') orgId: string, @Param('id') id: string, @Param('documentId') documentId: string, @Req() req: AuthenticatedRequest, @Res() res: Response): Promise<void> {
    const doc = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      return callerId && (await this.albumPicture(tx, orgId, id, documentId)) ? this.documents.get(tx, documentId) : undefined;
    });
    if (!doc) {
      res.status(404).json({ ok: false, error: 'not-found' });
      return;
    }
    await this.documents.send(res, doc);
  }
}

/**
 * Signing in on a website only for members (site-session.ts): the app asks for a ticket to the site it was sent from
 * (`#/site-login/<name>`); only an active member of the site's organization gets one, for a published site of an
 * organization with the module on. The answer is the site's address that takes the ticket.
 */
@Controller('website-login')
export class WebsiteLoginController {
  constructor(private readonly db: DbService, private readonly orgs: OrganizationsService) {}

  @Post()
  async ticket(@Body() body: { site?: unknown; to?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: false as const, error: 'offline' };
    const userId = req.user ? await callerUserId(db, req.user) : null;
    const name = cleanSiteName(body?.site);
    if (!userId || !name) return { ok: false as const, error: 'website-not-member' };
    // The site's row is another organization's than the session's: read without its RLS, by the name only.
    const [site] = (await db.execute(sql`SELECT organization_id AS "orgId", CASE WHEN own_domain_verified_at IS NOT NULL THEN own_domain END AS "ownDomain" FROM websites WHERE name = ${name} AND published AND members_only`)).rows as { orgId: string; ownDomain: string | null }[];
    // Its own domain once verified: the site's cookie is the host's that takes the ticket.
    const address = site ? websiteAddress(name, site.ownDomain) : null;
    if (!site || !address || !(await this.orgs.moduleOn(db, site.orgId, 'website')) || !(await isOrgMember(db, site.orgId, userId))) {
      return { ok: false as const, error: 'website-not-member' };
    }
    const to = siteReturnPath(body?.to);
    return { ok: true as const, url: `${address}_login?ticket=${encodeURIComponent(siteTicket(userId, name))}${to ? `&to=${encodeURIComponent(to)}` : ''}` };
  }
}
