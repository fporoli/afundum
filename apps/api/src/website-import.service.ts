import { Injectable, Logger, Optional, type OnModuleInit } from '@nestjs/common';
import { MAX_SEO_DESCRIPTION, SITE_LANGUAGES, siteLanguageOf, sitePath, type FooterLogos, type SiteDesign, type SiteFooter, type SiteLanguage } from '@apensum/shared/website';
import { sql } from 'drizzle-orm';
import { AiBudgetService, azureOpenAiAvailable, chatParams, targetChf, targetClient, targetEstimateChf } from './ai-budget.service';
import { chatErrorCode, retryStaleConnection } from './ai-client';
import { clock } from './clock';
import { runInOrg, DbService, type Db } from './db.service';
import { DocumentsService, MAX_DOCUMENT_BYTES } from './documents.service';
import { JobsService } from './jobs.service';
import { NotificationsService } from './notifications.service';
import { FetchRefused, safeGet } from './safe-fetch';
import {
  MAX_IMPORT_PAGE_BYTES, MAX_IMPORT_PROBLEMS, MAX_TIDY_PAGES,
  checkTidied, clipBody, holdBlocks, importLimits, importPath, pageCharset, pageKey, pageLayout, pictureType, pictureSize, putBack, readPage, rewriteBody, uprightTiles, sameKey, withoutQuery, tidyMaxTokens, tidyMessages, logoType, type MenuEntry, type ReadPage,
} from './website-import';
import { maxWebsitePages } from './website-limits';
import { MAX_MENU_SCRIPT_BYTES, MAX_SUBMENU, menuScripts, submenusFrom } from './website-menu';
import { MAX_LOOK_CSS_BYTES, MAX_STYLESHEETS, readDesign, stylesheetsOf, withLogo, type FoundLogo } from './website-look';

/** The pictures one page brings along. */
const MAX_PAGE_PICTURES = 60;
/** The largest logo a website's own look takes (MAX_SITE_LOGO as a data: URL). */
const MAX_LOGO_BYTES = 180_000;
/** The largest logo of a partner in the footer. */
export const MAX_FOOTER_LOGO_BYTES = 1024 * 1024;
/** An import whose heartbeat is older than this was broken off (the API restarted): it is marked failed. */
const STALE_MINUTES = 5;
/** How many of the old site's pictures are asked for at once, and pages given to the AI. */
const AT_ONCE = 4;
/** Its pages, each made by its server when asked for, fewer at once. */
const PAGES_AT_ONCE = 2;
/** An old site that says it has enough (429, 502 to 504) is asked again after these pauses. */
const PAUSES_MS = [5_000, 15_000, 30_000];
const BUSY = new Set([429, 502, 503, 504]);

/** What an import is asked for: the site's main language, the old site's other languages too, the AI's tidying, its look. */
export interface ImportOptions { language: SiteLanguage; fallbackHttp?: boolean; languages?: boolean; tidy?: boolean; design?: boolean }

export interface ImportProblem { address: string; error: string }

interface Found {
  url: string; read: ReadPage;
  /** Its language on the new site (null: the main one), and whether it is that language's start page. */
  language: SiteLanguage | null; home: boolean;
}

/** A page as its draft: where it goes and what it shows. */
interface Draft { id: string; path: string; language: SiteLanguage | null; layout: ReturnType<typeof pageLayout>; page: Found }

/** The pages read, and which of them an address (one that led there too) belongs to. */
interface Old {
  pages: Found[]; at: Map<string, number>; host: string;
  /** Pages whose query changes nothing (`ReadPage.plain`): any query leads to the same page. */
  plain: Set<string>;
  /** The start page as it came, for the site's look. */
  start?: { url: string; html: string };
}

/** The page an address of the old site belongs to; undefined for one not read. */
function oldPage(old: Old, key: string): number | undefined {
  const bare = sameKey(withoutQuery(key));
  return old.at.get(sameKey(key)) ?? (old.plain.has(bare) ? old.at.get(bare) : undefined);
}

/** Runs `work` for each item, `n` at a time, in their order. */
async function inParallel<T>(items: readonly T[], n: number, work: (item: T, i: number) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      await work(items[i], i);
    }
  }));
}

/**
 * Brings an old website along (docs/dev/FEATURES.md "Website", "Bringing the old site along"): reads its pages from
 * the address given (only that site, `safeGet`: public addresses only), makes a draft of each with its pictures, the
 * menu as the old site had it, in each of its languages the site may have (222: the pages translations of each other),
 * the text tidied by the AI when the instance has it (through AiBudgetService, against
 * the organization's AI limit; without it the page stays as read). The live site is not touched: drafts are published
 * or discarded on the Website page (website.controller.ts). One import per organization at a time, in this API
 * process; where it stands is in `website_imports`, pushed to whoever started it.
 */
@Injectable()
export class WebsiteImportService implements OnModuleInit {
  private readonly logger = new Logger('WebsiteImport');

  constructor(
    private readonly db: DbService,
    private readonly documents: DocumentsService,
    private readonly budget: AiBudgetService,
    private readonly notifications: NotificationsService,
    @Optional() private readonly jobs?: JobsService,
  ) {}

  onModuleInit(): void {
    this.jobs?.register({ name: 'core.websiteImportWatch', everyMs: 60_000, firstAfterMs: 30_000, run: () => this.brokenOff() });
  }

  /** Imports the API's restart broke off: marked failed, so another can start. */
  async brokenOff(): Promise<number> {
    const db = this.db.getDb();
    if (!db) return 0;
    const done = await db.execute(sql`
      UPDATE website_imports SET status = 'failed', error = 'website-import-interrupted', finished_at = ${clock.now().toISOString()}::timestamptz
      WHERE status = 'running' AND heartbeat_at < now() - make_interval(mins => ${STALE_MINUTES}) -- real time: a process's sign of life
      RETURNING organization_id`);
    return done.rows.length;
  }

  /** Whether an import runs for the organization now. */
  async running(tx: Db, orgId: string): Promise<boolean> {
    return (await tx.execute(sql`SELECT 1 FROM website_imports WHERE organization_id = ${orgId}::uuid AND status = 'running'
      AND heartbeat_at >= now() - make_interval(mins => ${STALE_MINUTES}) -- real time: a process's sign of life
    `)).rows.length > 0;
  }

  /** Removes the organization's drafts and their pictures (in the caller's transaction). */
  async dropDrafts(tx: Db, orgId: string): Promise<number> {
    const drafts = (await tx.execute(sql`SELECT id FROM website_pages WHERE organization_id = ${orgId}::uuid AND draft`)).rows as { id: string }[];
    for (const d of drafts) {
      const pictures = (await tx.execute(sql`SELECT id FROM documents WHERE organization_id = ${orgId}::uuid AND source_table = 'website_pages' AND source_table_id = ${d.id}`)).rows as { id: string }[];
      for (const p of pictures) await this.documents.remove(tx, p.id);
    }
    await tx.execute(sql`DELETE FROM website_pages WHERE organization_id = ${orgId}::uuid AND draft`);
    return drafts.length;
  }

  /** Removes the website's own documents nothing names any more: neither its background nor its footer's logos, an import's included. */
  async dropUnused(tx: Db, orgId: string): Promise<void> {
    const rows = (await tx.execute(sql`SELECT d.id FROM documents d WHERE d.organization_id = ${orgId}::uuid AND d.source_table = 'websites'
      AND NOT EXISTS (SELECT 1 FROM websites w WHERE w.organization_id = d.organization_id AND (w.background_document_id = d.id OR w.footer->'logos'->'items' @> jsonb_build_array(jsonb_build_object('picture', d.id::text))))
      AND NOT EXISTS (SELECT 1 FROM website_imports i WHERE i.organization_id = d.organization_id AND i.footer->'logos'->'items' @> jsonb_build_array(jsonb_build_object('picture', d.id::text)))`)).rows as { id: string }[];
    for (const d of rows) await this.documents.remove(tx, d.id);
  }

  /**
   * Starts an import (the caller may edit the website, the address is checked): earlier drafts go, the import runs on
   * after the answer. `website-import-running` while one runs.
   */
  async start(orgId: string, callerId: string, address: URL, options: ImportOptions): Promise<{ ok: true } | { ok: false; error: string }> {
    const started = await runInOrg(this.db, orgId, async (tx) => {
      if (await this.running(tx, orgId)) return { ok: false as const, error: 'website-import-running' };
      await this.dropDrafts(tx, orgId);
      const now = clock.now().toISOString();
      await tx.execute(sql`
        INSERT INTO website_imports (organization_id, address, status, started_by, started_at, step, pages_found, pages_done, pictures, tidied, error, problems, finished_at, heartbeat_at)
        VALUES (${orgId}::uuid, ${address.toString()}, 'running', ${callerId}::uuid, ${now}::timestamptz, 'read', 0, 0, 0, false, null, '[]'::jsonb, null,
          now()) -- real time: a process's sign of life
        ON CONFLICT (organization_id) DO UPDATE SET address = EXCLUDED.address, status = 'running', started_by = EXCLUDED.started_by,
          started_at = EXCLUDED.started_at, step = 'read', pages_found = 0, pages_done = 0, pictures = 0, tidied = false,
          error = null, problems = '[]'::jsonb, footer = null, design = null, finished_at = null, heartbeat_at = EXCLUDED.heartbeat_at`);
      await this.dropUnused(tx, orgId);
      return { ok: true as const };
    });
    if (!started) return { ok: false, error: 'offline' };
    if (!started.ok) return started;
    void this.run(orgId, callerId, address, options).catch((e: unknown) => this.logger.error(`Import for org ${orgId} failed: ${e instanceof Error ? e.stack : e}`));
    return { ok: true };
  }

  private changed(orgId: string, callerId: string): void {
    this.notifications.changed([callerId], 'website_imports', orgId);
  }

  private async progress(orgId: string, callerId: string, set: { step?: string; pagesFound?: number; pagesDone?: number; pictures?: number; problems?: ImportProblem[]; tidied?: boolean }): Promise<void> {
    await runInOrg(this.db, orgId, (tx) => tx.execute(sql`UPDATE website_imports SET
      heartbeat_at = now(), -- real time: a process's sign of life
      step = COALESCE(${set.step ?? null}, step), pages_found = COALESCE(${set.pagesFound ?? null}::int, pages_found),
      pages_done = COALESCE(${set.pagesDone ?? null}::int, pages_done), pictures = COALESCE(${set.pictures ?? null}::int, pictures),
      tidied = COALESCE(${set.tidied ?? null}::boolean, tidied),
      problems = COALESCE(${set.problems ? JSON.stringify(set.problems.slice(0, MAX_IMPORT_PROBLEMS)) : null}::jsonb, problems)
      WHERE organization_id = ${orgId}::uuid`));
    this.changed(orgId, callerId);
  }

  private async finish(orgId: string, callerId: string, error: string | null, problems: ImportProblem[]): Promise<void> {
    await runInOrg(this.db, orgId, (tx) => tx.execute(sql`UPDATE website_imports SET status = ${error ? 'failed' : 'done'}, step = 'done', error = ${error},
      problems = ${JSON.stringify(problems.slice(0, MAX_IMPORT_PROBLEMS))}::jsonb, finished_at = ${clock.now().toISOString()}::timestamptz,
      heartbeat_at = now() -- real time: a process's sign of life
      WHERE organization_id = ${orgId}::uuid`));
    this.changed(orgId, callerId);
  }

  private async run(orgId: string, callerId: string, start: URL, options: ImportOptions): Promise<void> {
    const problems: ImportProblem[] = [];
    const problem = (address: string, error: string) => {
      if (problems.length < MAX_IMPORT_PROBLEMS) problems.push({ address, error });
    };
    try {
      const old = await this.read(orgId, callerId, start, options, problems, problem);
      if (!old.pages.length) return await this.finish(orgId, callerId, problems[0]?.error ?? 'website-import-nothing', problems);
      const drafts = await this.drafts(orgId, old, options.language);
      if (options.design !== false && old.start) await this.design(orgId, old.start, problem);
      await this.progress(orgId, callerId, { step: 'pictures', pagesDone: old.pages.length, problems });
      const pictures = await this.pictures(orgId, callerId, drafts, problem);
      await this.progress(orgId, callerId, { step: 'tidy', pagesDone: 0, pictures: pictures.count, problems });
      const tidied = await this.texts(orgId, callerId, old, drafts, pictures.byPage, pictures.upright, options, problem);
      await this.footer(orgId, callerId, old, drafts, problem);
      await this.progress(orgId, callerId, { tidied, problems });
      await this.finish(orgId, callerId, null, problems);
      this.logger.log(`Import for org ${orgId}: ${old.pages.length} pages, ${pictures.count} pictures, ${tidied ? 'tidied' : 'as read'}, ${problems.length} problems`);
    } catch (e) {
      this.logger.warn(`Import for org ${orgId} broke off: ${e instanceof Error ? e.message : e}`);
      await this.finish(orgId, callerId, 'website-import-failed', problems).catch(() => {});
    }
  }

  /** One address of the old site, read: the page, null for what is no page of it (a problem noted where it is one). */
  private async fetchPage(url: string, host: string, http: boolean, problem: (a: string, e: string) => void): Promise<{ url: string; read: ReadPage; html: string } | null> {
    const get = async (address: string) => {
      for (let n = 0; ; n++) {
        const answer = await safeGet(address, { maxBytes: MAX_IMPORT_PAGE_BYTES, timeoutMs: 20_000, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5' });
        if (!BUSY.has(answer.status) || n >= PAUSES_MS.length) return answer;
        await new Promise((done) => setTimeout(done, PAUSES_MS[n]));
      }
    };
    let answer;
    try {
      answer = await get(url).catch((e: unknown) => {
        // The start page given without http(s): a site that has no https yet answers on http.
        if (!http || !(e instanceof FetchRefused) || (e.code !== 'fetch-failed' && e.code !== 'fetch-timeout')) throw e;
        return get(url.replace(/^https:/, 'http:'));
      });
    } catch (e) {
      problem(url, e instanceof FetchRefused ? `website-import-${e.code}` : 'website-import-fetch-failed');
      return null;
    }
    if (answer.status >= 400) {
      problem(url, answer.status === 404 || answer.status === 410 ? 'website-import-missing' : 'website-import-fetch-status');
      return null;
    }
    if (!/text\/html|application\/xhtml/.test(answer.contentType)) return null;
    // Where it led: another site is left alone.
    const final = pageKey(answer.url, answer.url, host);
    if (!final) return null;
    try {
      const html = new TextDecoder(pageCharset(answer.contentType, answer.body)).decode(answer.body);
      const read = readPage(html, final, host);
      return { url: read.plain ?? final, read, html };
    } catch {
      problem(url, 'website-import-unreadable');
      return null;
    }
  }

  /**
   * Reads the old site: in the main language first, then in each other one the site may have (`hreflang`), each from
   * its start page: the menu's pages and the footer's legal ones of every language, then the links in order, at most `maxWebsitePages` of a
   * language. A page is filed under the language it says it is in.
   */
  private async read(orgId: string, callerId: string, start: URL, options: ImportOptions, problems: ImportProblem[], problem: (a: string, e: string) => void): Promise<Old> {
    const host = start.hostname;
    const old: Old = { pages: [], at: new Map(), host, plain: new Set() };
    const first = pageKey(start.toString(), start.toString(), host) ?? start.toString();
    const began = Date.now(); // real time: how long the import reads
    const opening = await this.fetchPage(first, host, options.fallbackHttp === true, problem);
    if (!opening) return old;
    old.start = { url: opening.url, html: opening.html };
    const said = siteLanguageOf(opening.read.language);
    const inMain = options.languages ? opening.read.translations[options.language] : undefined;
    // The start page's language is the main one, unless the old site also has the main language itself.
    const main = said && said !== options.language && inMain ? options.language : said;
    const starts: { language: SiteLanguage | null; url: string }[] = [{ language: null, url: said === main ? first : inMain! }];
    if (options.languages) {
      for (const l of SITE_LANGUAGES) {
        const url = l === said ? first : opening.read.translations[l];
        if (url && l !== main && l !== options.language) starts.push({ language: l, url });
      }
      for (const [l, url] of Object.entries(opening.read.translations)) if (!siteLanguageOf(l)) problem(url, 'website-import-language');
    }
    const limits = importLimits(maxWebsitePages(), starts.length);
    const queued = new Set<string>();
    let fetches = 0;
    const count = (l: SiteLanguage | null) => old.pages.reduce((n, p) => n + (p.language === l ? 1 : 0), 0);
    // For each language: its start page and menu, and what its pages link to beyond.
    const queues = starts.map((s) => ({ ...s, menu: [s.url], links: [] as string[] }));
    const enqueue = (queue: string[], url: string) => {
      if (queued.has(sameKey(url))) return;
      queued.add(sameKey(url));
      queue.push(url);
    };
    for (const q of queues) queued.add(sameKey(q.url));
    for (const step of ['menu', 'links'] as const) {
      for (const q of queues) {
        const queue = q[step];
        while (queue.length && count(q.language) < limits.pages && fetches < limits.fetches && Date.now() - began < limits.readMs) { // real time: as above
          const batch: string[] = [];
          while (batch.length < PAGES_AT_ONCE && queue.length) {
            const url = queue.shift()!;
            if (oldPage(old, url) === undefined) batch.push(url);
          }
          if (!batch.length) break;
          fetches += batch.length;
          const answers = await Promise.all(batch.map((url) => (url === first ? Promise.resolve(opening) : this.fetchPage(url, host, false, problem))));
          for (const [i, page] of answers.entries()) {
            if (!page) continue;
            if (page.read.plain) old.plain.add(sameKey(page.read.plain));
            const here = old.at.get(sameKey(page.url));
            // A page already read is that page under another address.
            if (here !== undefined) {
              old.at.set(sameKey(batch[i]), here);
              continue;
            }
            const language = this.languageOf(page.read, q.language, main, options.language, starts);
            if (language === undefined || count(language) >= limits.pages) continue;
            const home = batch[i] === q.url && language === q.language;
            old.at.set(sameKey(page.url), old.pages.length);
            old.at.set(sameKey(batch[i]), old.pages.length);
            old.pages.push({ url: page.url, read: page.read, language, home });
            if (page.read.form === 'other') problem(page.url, 'website-import-form');
            if (home) page.read.menu = await this.submenus(page, host);
            if (home) for (const u of [...page.read.menu.flatMap((m) => [m.url, ...m.children.map((k) => k.url)]), ...page.read.footer.legal]) enqueue(q.menu, u);
            for (const u of page.read.links) enqueue(q.links, u);
          }
          await this.progress(orgId, callerId, { pagesFound: Math.min(limits.pages * starts.length, old.pages.length + queues.reduce((n, x) => n + x.menu.length + x.links.length, 0)), pagesDone: old.pages.length, problems });
        }
      }
    }
    for (const q of queues) {
      const left = [...q.menu, ...q.links].find((u) => oldPage(old, u) === undefined);
      if (left) problem(left, 'website-import-too-many-pages');
    }
    return old;
  }

  /** A start page's menu, with the submenus only its scripts hold (website-menu.ts) where an entry opens one the page lacks. */
  private async submenus(page: { url: string; read: ReadPage; html: string }, host: string): Promise<MenuEntry[]> {
    const { menu } = page.read;
    if (!menu.some((m) => m.more && !m.children.length)) return menu;
    const scripts: string[] = [];
    let bytes = 0;
    for (const url of menuScripts(page.html, page.url)) {
      if (bytes >= MAX_MENU_SCRIPT_BYTES) break;
      const answer = await safeGet(url, { maxBytes: MAX_MENU_SCRIPT_BYTES, timeoutMs: 15_000, accept: 'text/javascript,*/*;q=0.1' }).catch(() => null);
      if (!answer || answer.status >= 400 || /text\/html/.test(answer.contentType)) continue;
      bytes += answer.body.length;
      scripts.push(answer.body.toString('utf8'));
    }
    return submenusFrom(menu, scripts, page.url, host);
  }

  /**
   * The new site's language of a page found while reading `reading` (null: the main one): what the page says, else the
   * language it was found in; undefined for one that does not come along.
   */
  private languageOf(read: ReadPage, reading: SiteLanguage | null, main: SiteLanguage | null, site: SiteLanguage, starts: readonly { language: SiteLanguage | null }[]): SiteLanguage | null | undefined {
    if (!read.language) return reading;
    const said = siteLanguageOf(read.language);
    // Nothing tells the languages apart when the start page itself names one the site cannot be in.
    if (!said) return main ? undefined : reading;
    if (said === main || said === site || !main) return null;
    return starts.some((s) => s.language === said) ? said : undefined;
  }

  /** A draft for each page read: its path, title, place in the menu, language and the page it translates; its text comes later. */
  private async drafts(orgId: string, old: Old, siteLanguage: SiteLanguage): Promise<Draft[]> {
    const indexOf = (url: string | undefined) => (url ? oldPage(old, url) : undefined);
    const drafts: Draft[] = [];
    const taken = new Map<SiteLanguage | null, Set<string>>();
    const place = new Map<number, { order: number; parent: number | null; label: string; group?: string }>();
    // The menu as each language's start page shows it: its entries in order, their subpages one level down.
    for (const [h, home] of old.pages.entries()) {
      if (!home.home) continue;
      let order = 1;
      const put = (url: string, label: string, parent: number | null, group = '') => {
        const i = indexOf(url);
        if (i === undefined || old.pages[i].language !== home.language) return undefined;
        if (i === h) place.set(h, { order: 0, parent: null, label });
        else if (!place.has(i)) place.set(i, { order: order++, parent, label, group: parent === null ? '' : group });
        else return undefined;
        return i;
      };
      place.set(h, { order: 0, parent: null, label: '' });
      const under: { entry: MenuEntry; i: number | undefined }[] = [];
      // The entries first: a page that is one of them does not stand under another.
      for (const entry of home.read.menu) under.push({ entry, i: put(entry.url, entry.label, null) });
      for (const { entry, i } of under) {
        const parent = i === undefined || i === h ? null : i;
        for (const child of entry.children) put(child.url, child.label, parent, child.group);
        // A submenu that could not be read: the pages whose addresses stand under the entry's.
        if (entry.children.length || !entry.more || parent === null) continue;
        const start = `${sameKey(entry.url).replace(/\/$/, '')}/`;
        for (const p of old.pages.filter((x) => sameKey(x.url).startsWith(start) && !sameKey(x.url).slice(start.length).replace(/\/$/, '').includes('/')).slice(0, MAX_SUBMENU)) put(p.url, '', parent);
      }
    }
    for (const [i, f] of old.pages.entries()) {
      const mine = taken.get(f.language) ?? new Set<string>();
      taken.set(f.language, mine);
      const path = importPath(f.url, f.read.title, f.home, mine);
      mine.add(path);
      const at = place.get(i);
      drafts.push({ id: '', path, language: f.language, layout: pageLayout(f.read, f.home, at?.label ?? '', f.language ?? siteLanguage), page: f });
    }
    // The main language's page a page says it is the translation of, each of them once per language.
    const translated = new Set<string>();
    const translationOf = (f: Found): number | null => {
      if (!f.language) return null;
      const i = f.home ? old.pages.findIndex((p) => p.home && !p.language)
        : Object.values(f.read.translations).map(indexOf).find((k) => k !== undefined && old.pages[k].language === null)
          ?? old.pages.findIndex((p) => !p.language && p.read.translations[f.language!] !== undefined && sameKey(p.read.translations[f.language!]) === sameKey(f.url));
      if (i < 0 || translated.has(`${f.language}/${i}`)) return null;
      translated.add(`${f.language}/${i}`);
      return i;
    };
    const done = await runInOrg(this.db, orgId, async (tx) => {
      for (const [i, d] of drafts.entries()) {
        const at = place.get(i);
        const [row] = (await tx.execute(sql`
          INSERT INTO website_pages (organization_id, path, title, body, in_menu, menu_group, sort_order, hero_text, seo_title, seo_description, draft, imported_from, language)
          VALUES (${orgId}::uuid, ${d.path}, ${d.layout.title || d.path || '–'}, '', ${!!at}, ${at?.group ?? ''}, ${at ? at.order : 100_000 + i}, '', '',
                  ${d.page.read.description.slice(0, MAX_SEO_DESCRIPTION)}, true, ${d.page.url.slice(0, 2000)}, ${d.language})
          RETURNING id`)).rows as { id: string }[];
        d.id = row.id;
      }
      for (const [i, d] of drafts.entries()) {
        const parent = place.get(i)?.parent ?? null;
        const of = translationOf(d.page);
        if (parent !== null || of !== null) {
          await tx.execute(sql`UPDATE website_pages SET parent_id = ${parent === null ? null : drafts[parent].id}::uuid, translation_of = ${of === null ? null : drafts[of].id}::uuid WHERE id = ${d.id}::uuid`);
        }
      }
      return true;
    });
    if (!done) throw new Error('offline');
    return drafts;
  }

  /** One picture of the old site; null (and a problem noted) when it is none the site takes. */
  private async fetchPicture(src: string, problem: (a: string, e: string) => void): Promise<{ name: string; mimeType: string; buffer: Buffer } | null> {
    let answer;
    try {
      answer = await safeGet(src, { maxBytes: MAX_DOCUMENT_BYTES, timeoutMs: 30_000, accept: 'image/webp,image/jpeg,image/png,image/gif;q=0.9,*/*;q=0.5' });
    } catch (e) {
      problem(src, e instanceof FetchRefused ? `website-import-${e.code}` : 'website-import-fetch-failed');
      return null;
    }
    const type = answer.status >= 400 ? null : pictureType(answer.body);
    if (!type) {
      problem(src, answer.status >= 400 ? 'website-import-missing' : 'website-import-picture-type');
      return null;
    }
    const last = new URL(answer.url).pathname.split('/').pop() || 'bild';
    let name = last;
    try {
      name = decodeURIComponent(last);
    } catch {
      // A name that is no valid encoding is taken as it is.
    }
    return { name: name.replace(/[^\w.-]+/g, '_').slice(-120) || 'bild', mimeType: type, buffer: answer.body };
  }

  /**
   * Brings each page's pictures along as its documents; which picture became which document, by page. A picture on
   * several pages is fetched once; each page has its own copy (a page goes with its pictures).
   */
  private async pictures(orgId: string, callerId: string, drafts: readonly Draft[], problem: (a: string, e: string) => void): Promise<{ count: number; byPage: Map<string, string>[]; upright: Set<string> }> {
    const upright = new Set<string>();
    const byPage: Map<string, string>[] = drafts.map(() => new Map());
    const limits = importLimits(maxWebsitePages(), new Set(drafts.map((d) => d.language)).size);
    const stored = new Map<string, string | null>();
    let count = 0;
    let bytes = 0;
    let full = false;
    const again = async (id: string) => {
      const doc = await runInOrg(this.db, orgId, (tx) => this.documents.get(tx, id));
      return doc ? { name: doc.file_name, mimeType: doc.mime_type, buffer: await this.documents.read(doc) } : null;
    };
    for (const [i, d] of drafts.entries()) {
      if (full) break;
      const wanted = [...new Set([...(d.layout.hero ? [d.layout.hero] : []), ...d.page.read.pictures])].slice(0, MAX_PAGE_PICTURES);
      await inParallel(wanted, AT_ONCE, async (src) => {
        if (count >= limits.pictures || bytes >= limits.pictureBytes) {
          if (!full) problem(src, 'website-import-too-many-pictures');
          full = true;
          return;
        }
        const known = stored.get(src);
        if (known === null) return;
        const file = known ? await again(known).catch(() => null) : await this.fetchPicture(src, problem);
        const id = file ? await runInOrg(this.db, orgId, (tx) => this.documents.store(tx, orgId, callerId, file, { table: 'website_pages', id: d.id })) : null;
        if (!known) stored.set(src, id ?? null);
        if (!id || !file) return;
        byPage[i].set(src, id);
        const size = pictureSize(file.buffer);
        if (size && size.height > size.width * 1.1) upright.add(`doc:${id}`);
        count++;
        bytes += file.buffer.length;
      });
      await this.progress(orgId, callerId, { pictures: count });
    }
    return { count, byPage, upright };
  }

  /** Where an address of the old site leads on the new one: a page's path from the site's root; null for no page of it. */
  private pathOf(old: Old, drafts: readonly Draft[]): (href: string) => string | null {
    return (href) => {
      const key = pageKey(href, href, old.host);
      const i = key ? oldPage(old, key) : undefined;
      return i === undefined ? null : sitePath(drafts[i].language, drafts[i].path);
    };
  }

  /**
   * Each draft's text and title picture: the links to imported pages as their new paths, the pictures as the site's,
   * tidied by the AI where the instance has it (its tiles and bands stay as they were read). Whether the AI tidied
   * them (false when it is not there, not asked for or refused at the first page).
   */
  private async texts(orgId: string, callerId: string, old: Old, drafts: readonly Draft[], pictures: Map<string, string>[], upright: ReadonlySet<string>, options: ImportOptions, problem: (a: string, e: string) => void): Promise<boolean> {
    const pathOf = this.pathOf(old, drafts);
    let ai = options.tidy !== false && azureOpenAiAvailable();
    let tidied = false;
    let asked = 0;
    let done = 0;
    // The menu's pages first: the AI tidies so many and no more.
    const order = drafts.map((_, i) => i);
    await inParallel(order, AT_ONCE, async (i) => {
      const d = drafts[i];
      const { url } = d.page;
      let body = uprightTiles(rewriteBody(d.layout.markdown, pathOf, (src) => pictures[i].get(src) ?? null), (src) => upright.has(src));
      let description = '';
      const { text, held } = holdBlocks(body);
      if (ai && text.replace(/^\[\[keep \d+\]\]$/gm, '').trim()) {
        if (asked >= MAX_TIDY_PAGES) {
          ai = false;
          problem(url, 'website-import-tidy-limit');
        } else {
          asked++;
          const answer = await this.tidy(orgId, d.layout.title, text, d.language ?? options.language).catch((e: unknown) => (e instanceof Error ? e.message : 'website-import-ai-failed'));
          const whole = answer && typeof answer !== 'string' ? putBack(answer.markdown, held) : null;
          if (typeof answer === 'string') {
            // A refusal of the budget or the provider holds for the pages after it too.
            const over = /^ai-(budget|org-limit|provider-not|provider-unavailable)/.test(answer);
            if (ai || !over) problem(url, answer.startsWith('ai-') ? answer : 'website-import-ai-failed');
            if (over) ai = false;
          } else if (answer && whole !== null) {
            body = whole;
            description = answer.description;
            tidied = true;
          } else problem(url, 'website-import-ai-unusable');
        }
      }
      const clipped = clipBody(body);
      if (clipped.cut) problem(url, 'website-import-cut');
      const hero = d.layout.hero ? pictures[i].get(d.layout.hero) ?? null : null;
      // Without its picture a headline over it stands in the text.
      const headline = !hero && d.layout.heroText ? `## ${d.layout.heroText}\n\n` : '';
      await runInOrg(this.db, orgId, (tx) => tx.execute(sql`UPDATE website_pages SET body = ${clipBody(headline + clipped.body).body},
        hero_document_id = ${hero}::uuid, hero_text = ${hero ? d.layout.heroText : ''},
        seo_description = CASE WHEN seo_description = '' THEN ${description.slice(0, MAX_SEO_DESCRIPTION)} ELSE seo_description END
        WHERE id = ${d.id}::uuid AND draft`));
      done++;
      if (ai || done % 10 === 0 || done === drafts.length) await this.progress(orgId, callerId, { pagesDone: done });
    });
    return tidied;
  }

  /**
   * What the old site looks like (website-look.ts), for the drafts' preview and publishing: read from its start page's
   * stylesheets, its logo fetched. Without one it can read the drafts keep the website's design (a problem noted).
   */
  private async design(orgId: string, start: { url: string; html: string }, problem: (a: string, e: string) => void): Promise<void> {
    const css: string[] = [];
    let bytes = 0;
    const began = Date.now(); // real time: how long the stylesheets are waited for
    for (const sheet of stylesheetsOf(start.html, start.url).slice(0, MAX_STYLESHEETS)) {
      if (bytes >= MAX_LOOK_CSS_BYTES || Date.now() - began > 60_000) break; // real time: as above
      let text = '';
      if ('css' in sheet) text = sheet.css;
      else {
        const answer = await safeGet(sheet.url, { maxBytes: MAX_LOOK_CSS_BYTES, timeoutMs: 15_000, accept: 'text/css,*/*;q=0.1' }).catch(() => null);
        if (answer && answer.status < 400 && !/text\/html/.test(answer.contentType)) text = answer.body.toString('utf8');
      }
      bytes += text.length;
      css.push(text);
    }
    try {
      const found = readDesign(start.html, css, start.url);
      if (!found) return problem(start.url, 'website-import-design');
      const logo = found.logo ? await this.logo(found.logo, problem) : null;
      const design: SiteDesign = logo ? withLogo(found.design, logo.bytes, logo.mime) : found.design;
      await runInOrg(this.db, orgId, (tx) => tx.execute(sql`UPDATE website_imports SET design = ${JSON.stringify(design)}::jsonb WHERE organization_id = ${orgId}::uuid`));
    } catch (e) {
      this.logger.warn(`Import for org ${orgId}: the look was not read: ${e instanceof Error ? e.message : e}`);
      problem(start.url, 'website-import-design');
    }
  }

  /** The old site's logo: drawn in its page, or fetched; null (a problem noted) for one too large or of another kind. */
  private async logo(found: FoundLogo, problem: (a: string, e: string) => void): Promise<{ bytes: Buffer; mime: string } | null> {
    if (found.svg) return { bytes: Buffer.from(found.svg, 'utf8'), mime: 'image/svg+xml' };
    const url = found.url!;
    const answer = await safeGet(url, { maxBytes: MAX_LOGO_BYTES, timeoutMs: 15_000, accept: 'image/svg+xml,image/webp,image/png,image/jpeg,*/*;q=0.5' }).catch(() => null);
    const body = answer && answer.status < 400 ? answer.body : null;
    const mime = body ? logoType(body) : null;
    if (body && mime) return { bytes: body, mime };
    problem(url, 'website-import-logo');
    return null;
  }

  /** Keeps what the old site's footer said, for the drafts' publishing (it fills what the site's footer leaves empty). */
  private async footer(orgId: string, callerId: string, old: Old, drafts: readonly Draft[], problem: (a: string, e: string) => void): Promise<void> {
    const f = old.pages.find((p) => p.home && !p.language)?.read.footer;
    if (!f) return;
    const pathOf = this.pathOf(old, drafts);
    const footer: SiteFooter = { text: rewriteBody(f.text, pathOf, () => null), links: f.links, imprint: f.imprint ? pathOf(f.imprint) || null : null };
    // The partners' logos as documents of the website; one that cannot be fetched is shown by its name.
    const files = await Promise.all((f.logos?.items ?? []).map(async (l) => {
      const answer = await safeGet(l.picture, { maxBytes: MAX_FOOTER_LOGO_BYTES, timeoutMs: 15_000, accept: 'image/svg+xml,image/webp,image/png,image/jpeg,*/*;q=0.5' }).catch(() => null);
      const mimeType = answer && answer.status < 400 ? logoType(answer.body) : null;
      if (!mimeType) problem(l.picture, 'website-import-logo');
      return mimeType ? { name: new URL(l.picture).pathname.split('/').pop() || 'logo', mimeType, buffer: answer!.body } : null;
    }));
    await runInOrg(this.db, orgId, async (tx) => {
      const items: FooterLogos['items'] = [];
      for (const [i, l] of (f.logos?.items ?? []).entries()) {
        items.push({ name: l.name, link: l.link, picture: files[i] ? await this.documents.store(tx, orgId, callerId, files[i], { table: 'websites', id: orgId }) : null });
      }
      if (items.length) footer.logos = { title: f.logos!.title, gray: f.logos!.gray, items };
      await tx.execute(sql`UPDATE website_imports SET footer = ${JSON.stringify(footer)}::jsonb WHERE organization_id = ${orgId}::uuid`);
    });
  }

  /** One page tidied by the AI; null when its answer is unusable. Throws the refusal's code. */
  private async tidy(orgId: string, title: string, markdown: string, language: string): Promise<{ markdown: string; description: string } | null> {
    const target = await this.budget.chatTarget(orgId, 'standard');
    const messages = tidyMessages(title, markdown, language);
    const maxTokens = tidyMaxTokens(markdown);
    const inputChars = messages.reduce((n, m) => n + m.content.length, 0);
    const orgLimitChf = await this.budget.orgMonthlyLimitChf(orgId);
    // No user: the import limits itself (AT_ONCE at a time, at most MAX_TIDY_PAGES calls), against the organization's limit.
    const id = await this.budget.reserve({
      orgId, userId: null, subject: { table: 'website_imports', id: orgId }, kind: 'website-import', target,
      estimateChf: targetEstimateChf(target, inputChars, maxTokens), orgLimitChf,
    });
    const context = { orgId, orgLimitChf };
    try {
      const client = targetClient(target, target.reasoning ? 180_000 : 90_000);
      const completion = await retryStaleConnection(() => client.chat.completions.create({
        ...chatParams(target, maxTokens), messages, response_format: { type: 'json_object' },
      }));
      const usage = completion.usage;
      await this.budget.finish(id, {
        ok: true, inputTokens: usage?.prompt_tokens, outputTokens: usage?.completion_tokens,
        actualChf: usage ? targetChf(target, usage.prompt_tokens, usage.completion_tokens) : null,
      }, context);
      return checkTidied(completion.choices[0]?.message?.content ?? '', markdown);
    } catch (error) {
      const status = (error as { status?: number }).status;
      const code = chatErrorCode(status, 'website-import-ai-failed');
      await this.budget.finish(id, { ok: false, error: code, actualChf: status === undefined ? null : 0 }, context);
      throw new Error(code);
    }
  }
}
