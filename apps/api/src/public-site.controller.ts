import { Controller, Get, Param, Query, Req, Res } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Request, Response } from 'express';
import { cleanTemplate, siteNameOfHost, type SiteTemplate } from '@apensum/shared/website';
import { DbService, type Db } from './db.service';
import { DocumentsService } from './documents.service';
import { OrganizationsService } from './organizations.service';
import { Public } from './jwt.guard';
import { orgTimeZone } from './country';
import { todayIn } from './clock';
import { pageBodyHtml, siteCss, siteHtml, websiteBlocksFor } from './website';
import { sitesDomain } from './website.controller';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const LANGS = ['de', 'fr', 'it', 'en'];
/** Nothing runs on a website page; it loads its stylesheet and pictures from itself, logos as data: URLs. */
const CSP = "default-src 'none'; style-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** The visitor's language: the first of theirs the site speaks, else German. */
export function visitorLang(acceptLanguage: string | undefined): string {
  for (const part of String(acceptLanguage ?? '').split(',')) {
    const lang = part.trim().slice(0, 2).toLowerCase();
    if (LANGS.includes(lang)) return lang;
  }
  return 'de';
}

interface Site { orgId: string; slug: string; name: string; title: string; template: SiteTemplate; orgName: string; branding: unknown }

/**
 * The websites (module "website", website.controller.ts): `<name>.<SITES_DOMAIN>` reaches the API through the edge
 * proxy, which rewrites every path to `public/site/...` and says so (`X-Site-Root`); in development
 * `http://<name>.localhost:8001/api/v1/public/site/`. Only a published website of an organization with the module on
 * answers; `public/site-ask` tells the proxy whether to fetch a certificate for a host.
 */
@Controller('public')
export class PublicSiteController {
  constructor(
    private readonly db: DbService,
    private readonly documents: DocumentsService,
    private readonly orgs: OrganizationsService,
  ) {}

  /** The published website of a host. */
  private async site(db: Db, host: string | undefined): Promise<Site | null> {
    const name = siteNameOfHost(host, sitesDomain());
    if (!name) return null;
    const [row] = (await db.execute(sql`
      SELECT w.organization_id AS "orgId", o.slug, w.name, w.title, w.template, o.name AS "orgName", o.settings -> 'branding' AS branding
      FROM websites w JOIN organizations o ON o.id = w.organization_id
      WHERE w.name = ${name} AND w.published`)).rows as unknown as Site[];
    return row && (await this.orgs.moduleOn(db, row.orgId, 'website')) ? { ...row, template: cleanTemplate(row.template) } : null;
  }

  private host(req: Request): string | undefined {
    return String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '').split(',')[0].trim() || undefined;
  }

  /** '' behind the proxy (paths from the site's root); the API's own path in development. */
  private base(req: Request): string {
    return req.headers['x-site-root'] ? '' : '/api/v1/public/site';
  }

  /** For the edge proxy's on-demand certificates: 200 for a published website's host, else 404. */
  @Public()
  @Get('site-ask')
  async ask(@Query('domain') domain: string | undefined, @Res() res: Response): Promise<void> {
    const db = this.db.getDb();
    const site = db ? await this.site(db, domain) : null;
    res.status(site ? 200 : 404).send(site ? 'ok' : 'unknown');
  }

  @Public()
  @Get('site/style.css')
  async style(@Req() req: Request, @Res() res: Response): Promise<void> {
    const db = this.db.getDb();
    const site = db ? await this.site(db, this.host(req)) : null;
    if (!site) {
      res.status(404).type('text/plain').send('');
      return;
    }
    res.set({ 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' }).send(siteCss(site.branding, site.template));
  }

  /** A picture of one of the site's pages. */
  @Public()
  @Get('site/images/:id')
  async image(@Param('id') id: string, @Req() req: Request, @Res() res: Response): Promise<void> {
    const db = this.db.getDb();
    const site = db && UUID.test(id) ? await this.site(db, this.host(req)) : null;
    const linked = db && site
      ? (await db.execute(sql`SELECT 1 FROM documents d JOIN website_pages p ON d.source_table = 'website_pages' AND d.source_table_id = p.id
          WHERE d.id = ${id}::uuid AND p.organization_id = ${site.orgId}::uuid`)).rows.length > 0
      : false;
    const doc = db && linked ? await this.documents.get(db, id) : undefined;
    if (!doc) {
      res.status(404).type('text/plain').send('');
      return;
    }
    await this.documents.send(res, doc, { publicCache: 'public, max-age=3600' });
  }

  /** A file of the library's public folders (the `library` block links here). */
  @Public()
  @Get('site/files/:id')
  async file(@Param('id') id: string, @Req() req: Request, @Res() res: Response): Promise<void> {
    const db = this.db.getDb();
    const site = db && UUID.test(id) ? await this.site(db, this.host(req)) : null;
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

  @Public()
  @Get('site')
  home(@Req() req: Request, @Res() res: Response): Promise<void> {
    return this.page('', req, res);
  }

  @Public()
  @Get('site/:path')
  async other(@Param('path') path: string, @Req() req: Request, @Res() res: Response): Promise<void> {
    return this.page(path, req, res);
  }

  /** A page as HTML: the menu, its text with its blocks; 404 for a page that is not there. */
  private async page(path: string, req: Request, res: Response): Promise<void> {
    const db = this.db.getDb();
    const site = db ? await this.site(db, this.host(req)) : null;
    res.set({ 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
    if (!db || !site) {
      res.status(404).type('text/plain').send('Not found');
      return;
    }
    const pages = (await db.execute(sql`SELECT path, title, body, in_menu, hero_document_id, hero_text FROM website_pages WHERE organization_id = ${site.orgId}::uuid ORDER BY sort_order, title`))
      .rows as { path: string; title: string; body: string; in_menu: boolean; hero_document_id: string | null; hero_text: string }[];
    const wanted = String(path ?? '').toLowerCase();
    // The home page is the one at '', else the first.
    const page = wanted === '' ? pages.find((p) => p.path === '') ?? pages[0] : pages.find((p) => p.path === wanted);
    const lang = visitorLang(req.headers['accept-language']);
    const base = this.base(req);
    const siteTitle = site.title || site.orgName;
    if (!page) {
      res.status(404).type('text/html').send(siteHtml({ lang, siteTitle, pageTitle: '404', path: wanted, menu: [], base, logo: null, bodyHtml: '', template: site.template }));
      return;
    }
    const blocks = websiteBlocksFor(await this.orgs.modules(db, site.orgId));
    const ctx = { db, orgId: site.orgId, slug: site.slug, lang, appUrl: (process.env.APP_BASE_URL ?? 'http://localhost:3001').replace(/\/+$/, ''), base, timeZone: '', today: '' };
    ctx.timeZone = await orgTimeZone(db, site.orgId);
    ctx.today = todayIn(ctx.timeZone);
    const bodyHtml = await pageBodyHtml(page.body, ctx, blocks);
    const logo = (site.branding as { logo?: unknown } | null)?.logo;
    const home = pages.find((p) => p.path === '') ?? pages[0];
    const menu = pages.filter((p) => p.in_menu || p === home).map((p) => ({ path: p === home ? '' : p.path, title: p.title }));
    res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=60' })
      .send(siteHtml({ lang, siteTitle, pageTitle: page.title, path: page === home ? '' : page.path, menu, base, logo: typeof logo === 'string' && logo.startsWith('data:image/') ? logo : null, bodyHtml,
        template: site.template, hero: page.hero_document_id ? { src: `${base}/images/${page.hero_document_id}`, text: page.hero_text } : null }));
  }
}
