import { Body, Controller, Delete, Get, Param, Post, Put, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { sql } from 'drizzle-orm';
import type { Response } from 'express';
import { NEWS_IMAGE_TYPES } from './news.controller';
import { cleanPagePath, cleanSiteName, cleanTemplate, MAX_HERO_TEXT, MAX_PAGE_BODY, MAX_PAGE_TITLE, MAX_PAGES, siteUrl } from '@apensum/shared/website';
import { DbService, runInOrg, type Db } from './db.service';
import { DocumentsService, MAX_DOCUMENT_BYTES } from './documents.service';
import { callerUserId, can, isOrgMember } from './access';
import type { AuthenticatedRequest } from './jwt.guard';
import { VersionsService } from './versions.service';
import { OrganizationsService } from './organizations.service';
import { websiteBlocksFor } from './website';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const PAGE_COLUMNS = sql`id, path, title, body, in_menu, sort_order, hero_document_id, hero_text`;
const MAX_PAGE_IMAGES = 30;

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

interface PageRow { id: string; path: string; title: string; body: string; in_menu: boolean; sort_order: number; hero_document_id: string | null; hero_text: string }

export interface PageInput { path: string; title: string; body: string; inMenu: boolean; heroDocumentId: string | null; heroText: string }

/** A page from the editor, checked. */
export function cleanPage(raw: unknown): { ok: true; value: PageInput } | { ok: false; error: string } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const title = typeof r.title === 'string' ? r.title.trim() : '';
  if (!title) return { ok: false, error: 'name-required' };
  if (title.length > MAX_PAGE_TITLE) return { ok: false, error: 'website-title-too-long' };
  const path = cleanPagePath(r.path ?? '');
  if (path === null) return { ok: false, error: 'website-invalid-path' };
  const body = typeof r.body === 'string' ? r.body : '';
  if (body.length > MAX_PAGE_BODY) return { ok: false, error: 'website-text-too-long' };
  const heroText = typeof r.heroText === 'string' ? r.heroText.trim() : '';
  if (heroText.length > MAX_HERO_TEXT) return { ok: false, error: 'website-text-too-long' };
  const heroDocumentId = typeof r.heroDocumentId === 'string' && UUID.test(r.heroDocumentId) ? r.heroDocumentId.toLowerCase() : null;
  return { ok: true, value: { path, title, body, inMenu: r.inMenu !== false, heroDocumentId, heroText } };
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
  ) {}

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
      const [site] = (await tx.execute(sql`SELECT name, title, published, template FROM websites WHERE organization_id = ${orgId}::uuid`)).rows as { name: string; title: string; published: boolean; template: string }[];
      const pages = (await tx.execute(sql`SELECT ${PAGE_COLUMNS} FROM website_pages WHERE organization_id = ${orgId}::uuid ORDER BY sort_order, title`)).rows as unknown as PageRow[];
      const org = await this.orgs.get(tx, orgId);
      const blocks = websiteBlocksFor(await this.orgs.modules(tx, orgId)).map((b) => ({ id: b.id, names: b.names }));
      return {
        ok: true as const,
        site: site ? { ...site, template: cleanTemplate(site.template), url: siteAddress(site.name) } : null,
        domain: sitesDomain(),
        suggestedName: cleanSiteName(org?.slug ?? '') ?? '',
        orgName: org?.name ?? '',
        pages: pages.map((p) => ({ id: p.id, path: p.path, title: p.title, body: p.body, inMenu: p.in_menu, heroDocumentId: p.hero_document_id, heroText: p.hero_text })),
        blocks,
      };
    });
    return result ?? { ok: true, offline: true, site: null, pages: [], blocks: [] };
  }

  /** Sets the name (subdomain), title and whether it is published. */
  @Put()
  async save(@Param('orgId') orgId: string, @Body() body: { name?: unknown; title?: unknown; published?: unknown; template?: unknown }, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      const name = cleanSiteName(body?.name);
      if (!name || ownHostLabels().includes(name)) return { ok: false as const, error: 'website-invalid-name' };
      const title = typeof body?.title === 'string' ? body.title.trim().slice(0, MAX_PAGE_TITLE) : '';
      const published = body?.published === true;
      const template = cleanTemplate(body?.template);
      // Unique across the instance: the row of another organization is out of sight here (RLS), its unique index is not.
      try {
        await tx.execute(sql`SAVEPOINT website_name`);
        await tx.execute(sql`
          INSERT INTO websites (organization_id, name, title, published, template) VALUES (${orgId}::uuid, ${name}, ${title}, ${published}, ${template})
          ON CONFLICT (organization_id) DO UPDATE SET name = EXCLUDED.name, title = EXCLUDED.title, published = EXCLUDED.published, template = EXCLUDED.template`);
      } catch {
        await tx.execute(sql`ROLLBACK TO SAVEPOINT website_name`);
        return { ok: false as const, error: 'website-name-taken' };
      }
      return { ok: true as const, callerId, name, title, published, template };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('websites', orgId, 'update', result.callerId, { name: result.name, title: result.title, published: result.published, template: result.template }).catch(() => {});
    return { ok: true, url: siteAddress(result.name) };
  }

  /** A new page at the end. */
  @Post('pages')
  async addPage(@Param('orgId') orgId: string, @Body() body: unknown, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.editor(tx, orgId, req);
      if (!callerId) return { ok: false as const, error: 'forbidden' };
      const c = cleanPage(body);
      if (!c.ok) return c;
      const [n] = (await tx.execute(sql`SELECT count(*)::int AS n, COALESCE(max(sort_order) + 1, 0)::int AS next FROM website_pages WHERE organization_id = ${orgId}::uuid`)).rows as { n: number; next: number }[];
      if (n.n >= MAX_PAGES) return { ok: false as const, error: 'website-too-many-pages' };
      const taken = (await tx.execute(sql`SELECT 1 FROM website_pages WHERE organization_id = ${orgId}::uuid AND path = ${c.value.path}`)).rows.length > 0;
      if (taken) return { ok: false as const, error: 'website-path-taken' };
      const [row] = (await tx.execute(sql`
        INSERT INTO website_pages (organization_id, path, title, body, in_menu, sort_order, hero_text)
        VALUES (${orgId}::uuid, ${c.value.path}, ${c.value.title}, ${c.value.body}, ${c.value.inMenu}, ${n.next}, ${c.value.heroText}) RETURNING id`)).rows as { id: string }[];
      return { ok: true as const, id: row.id, callerId, v: c.value };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('website_pages', result.id, 'insert', result.callerId, { path: result.v.path, title: result.v.title }).catch(() => {});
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
      const taken = (await tx.execute(sql`SELECT 1 FROM website_pages WHERE organization_id = ${orgId}::uuid AND path = ${c.value.path} AND id <> ${row.id}::uuid`)).rows.length > 0;
      if (taken) return { ok: false as const, error: 'website-path-taken' };
      if (c.value.heroDocumentId && !(await this.pagePicture(tx, orgId, row.id, c.value.heroDocumentId))) return { ok: false as const, error: 'not-found' };
      await tx.execute(sql`UPDATE website_pages SET path = ${c.value.path}, title = ${c.value.title}, body = ${c.value.body}, in_menu = ${c.value.inMenu},
        hero_document_id = ${c.value.heroDocumentId}::uuid, hero_text = ${c.value.heroText} WHERE id = ${row.id}::uuid`);
      return { ok: true as const, callerId, v: c.value };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('website_pages', id, 'update', result.callerId, { path: result.v.path, title: result.v.title }).catch(() => {});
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
      for (const [i, pid] of ids.entries()) await tx.execute(sql`UPDATE website_pages SET sort_order = ${i} WHERE id = ${pid}::uuid`);
      return { ok: true as const };
    });
    return result ?? { ok: true, offline: true };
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
}
