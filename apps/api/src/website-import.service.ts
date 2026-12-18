import { Injectable, Logger, Optional, type OnModuleInit } from '@nestjs/common';
import { MAX_PAGE_TITLE, MAX_SEO_DESCRIPTION } from '@apensum/shared/website';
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
  MAX_IMPORT_FETCHES, MAX_IMPORT_PAGE_BYTES, MAX_IMPORT_PAGES, MAX_IMPORT_PICTURE_BYTES_TOTAL, MAX_IMPORT_PICTURES, MAX_IMPORT_PROBLEMS,
  checkTidied, clipBody, importPath, pageCharset, pageKey, pictureType, readPage, rewriteBody, samePage, tidyMaxTokens, tidyMessages, type MenuEntry, type ReadPage,
} from './website-import';

/** A picture a page may hold (as the editor's upload, website.controller.ts). */
const MAX_PAGE_PICTURES = 30;
/** An import whose heartbeat is older than this was broken off (the API restarted): it is marked failed. */
const STALE_MINUTES = 5;
/** The longest an import reads pages (then it goes on with what it has). */
const READ_BUDGET_MS = 8 * 60_000;

export interface ImportProblem { address: string; error: string }

interface Found { url: string; aliases: string[]; read: ReadPage }

/**
 * Brings an old website along (docs/dev/FEATURES.md "Website", "Bringing the old site along"): reads its pages from
 * the address given (only that site, `safeGet`: public addresses only), makes a draft of each with its pictures, the
 * menu as the old site had it, the text tidied by the AI when the instance has it (through AiBudgetService, against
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

  /**
   * Starts an import (the caller may edit the website, the address is checked): earlier drafts go, the import runs on
   * after the answer. `website-import-running` while one runs.
   */
  async start(orgId: string, callerId: string, address: URL, language: string, fallbackHttp = false): Promise<{ ok: true } | { ok: false; error: string }> {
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
          error = null, problems = '[]'::jsonb, finished_at = null, heartbeat_at = EXCLUDED.heartbeat_at`);
      return { ok: true as const };
    });
    if (!started) return { ok: false, error: 'offline' };
    if (!started.ok) return started;
    void this.run(orgId, callerId, address, language, fallbackHttp).catch((e: unknown) => this.logger.error(`Import for org ${orgId} failed: ${e instanceof Error ? e.stack : e}`));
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

  private async run(orgId: string, callerId: string, start: URL, language: string, fallbackHttp: boolean): Promise<void> {
    const problems: ImportProblem[] = [];
    const problem = (address: string, error: string) => {
      if (problems.length < MAX_IMPORT_PROBLEMS) problems.push({ address, error });
    };
    try {
      const found = await this.read(orgId, callerId, start, fallbackHttp, problems, problem);
      if (!found.length) return await this.finish(orgId, callerId, problems[0]?.error ?? 'website-import-nothing', problems);
      const drafts = await this.drafts(orgId, found);
      await this.progress(orgId, callerId, { step: 'pictures', pagesDone: found.length, problems });
      const pictures = await this.pictures(orgId, callerId, found, drafts, problem);
      await this.progress(orgId, callerId, { step: 'tidy', pagesDone: 0, pictures: pictures.count, problems });
      const tidied = await this.texts(orgId, callerId, found, drafts, pictures.byPage, language, problem);
      await this.progress(orgId, callerId, { tidied, problems });
      await this.finish(orgId, callerId, null, problems);
      this.logger.log(`Import for org ${orgId}: ${found.length} pages, ${pictures.count} pictures, ${tidied ? 'tidied' : 'as read'}, ${problems.length} problems`);
    } catch (e) {
      this.logger.warn(`Import for org ${orgId} broke off: ${e instanceof Error ? e.message : e}`);
      await this.finish(orgId, callerId, 'website-import-failed', problems).catch(() => {});
    }
  }

  /** Reads the site's pages, the start page and its menu's pages first, then the links in order. */
  private async read(orgId: string, callerId: string, start: URL, fallbackHttp: boolean, problems: ImportProblem[], problem: (a: string, e: string) => void): Promise<Found[]> {
    const host = start.hostname;
    const first = pageKey(start.toString(), start.toString(), host) ?? start.toString();
    const queue: string[] = [first];
    const queued = new Set<string>([first]);
    const found: Found[] = [];
    const began = Date.now(); // real time: how long the import reads
    let fetches = 0;
    while (queue.length && found.length < MAX_IMPORT_PAGES && fetches < MAX_IMPORT_FETCHES && Date.now() - began < READ_BUDGET_MS) { // real time: as above
      const url = queue.shift()!;
      fetches++;
      let answer;
      const get = (address: string) => safeGet(address, { maxBytes: MAX_IMPORT_PAGE_BYTES, timeoutMs: 20_000, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5' });
      try {
        answer = await get(url).catch((e: unknown) => {
          // The start page given without http(s): a site that has no https yet answers on http.
          if (found.length || !fallbackHttp || !(e instanceof FetchRefused) || (e.code !== 'fetch-failed' && e.code !== 'fetch-timeout')) throw e;
          return get(url.replace(/^https:/, 'http:'));
        });
      } catch (e) {
        problem(url, e instanceof FetchRefused ? `website-import-${e.code}` : 'website-import-fetch-failed');
        continue;
      }
      if (answer.status >= 400) {
        problem(url, answer.status === 404 || answer.status === 410 ? 'website-import-missing' : 'website-import-fetch-status');
        continue;
      }
      if (!/text\/html|application\/xhtml/.test(answer.contentType)) continue;
      // Where it led: another site is left alone; a page already read is that page under another address.
      const final = pageKey(answer.url, answer.url, host);
      if (!final) continue;
      const same = found.find((f) => samePage(f.url, final) || f.aliases.some((a) => samePage(a, final)));
      if (same) {
        if (!same.aliases.includes(url)) same.aliases.push(url);
        continue;
      }
      const html = new TextDecoder(pageCharset(answer.contentType, answer.body)).decode(answer.body);
      let read: ReadPage;
      try {
        read = readPage(html, final, host);
      } catch {
        problem(url, 'website-import-unreadable');
        continue;
      }
      found.push({ url: final, aliases: url === final ? [] : [url], read });
      const next = found.length === 1 ? [...read.menu.flatMap((m) => [m.url, ...m.children.map((k) => k.url)]), ...read.links] : read.links;
      for (const link of next) {
        if (!queued.has(link)) {
          queued.add(link);
          queue.push(link);
        }
      }
      await this.progress(orgId, callerId, { pagesFound: Math.min(MAX_IMPORT_PAGES, found.length + queue.length), pagesDone: found.length, problems });
    }
    if (found.length >= MAX_IMPORT_PAGES && queue.length) problem(queue[0], 'website-import-too-many-pages');
    return found;
  }

  /** A draft for each page read: its path, title, text as read, place in the menu. Their ids by the page's index. */
  private async drafts(orgId: string, found: Found[]): Promise<string[]> {
    const taken = new Set<string>();
    const paths = found.map((f, i) => {
      const path = importPath(f.url, f.read.title, i === 0, taken);
      taken.add(path);
      return path;
    });
    // The menu as the start page shows it: its entries in order, their subpages one level down.
    const menu: MenuEntry[] = found[0].read.menu;
    const indexOf = (url: string) => found.findIndex((f) => samePage(f.url, url) || f.aliases.some((a) => samePage(a, url)));
    const place = new Map<number, { order: number; parent: number | null }>();
    place.set(0, { order: 0, parent: null });
    let order = 1;
    for (const entry of menu) {
      const i = indexOf(entry.url);
      if (i < 0 || place.has(i)) continue;
      place.set(i, { order: order++, parent: null });
      for (const child of entry.children) {
        const k = indexOf(child.url);
        if (k > 0 && !place.has(k)) place.set(k, { order: order++, parent: i === 0 ? null : i });
      }
    }
    const ids = await runInOrg(this.db, orgId, async (tx) => {
      const out: string[] = [];
      for (const [i, f] of found.entries()) {
        const at = place.get(i);
        const [row] = (await tx.execute(sql`
          INSERT INTO website_pages (organization_id, path, title, body, in_menu, sort_order, hero_text, seo_title, seo_description, draft, imported_from)
          VALUES (${orgId}::uuid, ${paths[i]}, ${f.read.title.slice(0, MAX_PAGE_TITLE) || paths[i] || '–'}, '', ${!!at}, ${at ? at.order : 1000 + i}, '', '',
                  ${f.read.description.slice(0, MAX_SEO_DESCRIPTION)}, true, ${f.url.slice(0, 2000)})
          RETURNING id`)).rows as { id: string }[];
        out.push(row.id);
      }
      for (const [i, at] of place) {
        if (at.parent !== null) await tx.execute(sql`UPDATE website_pages SET parent_id = ${out[at.parent]}::uuid WHERE id = ${out[i]}::uuid`);
      }
      return out;
    });
    if (!ids) throw new Error('offline');
    return ids;
  }

  /** Brings each page's pictures along as its documents; which picture became which document, by page. */
  private async pictures(orgId: string, callerId: string, found: Found[], drafts: string[], problem: (a: string, e: string) => void): Promise<{ count: number; byPage: Map<string, string>[] }> {
    const byPage: Map<string, string>[] = found.map(() => new Map());
    let count = 0;
    let bytes = 0;
    for (const [i, f] of found.entries()) {
      for (const src of f.read.pictures.slice(0, MAX_PAGE_PICTURES)) {
        if (count >= MAX_IMPORT_PICTURES || bytes >= MAX_IMPORT_PICTURE_BYTES_TOTAL) {
          problem(src, 'website-import-too-many-pictures');
          break;
        }
        let answer;
        try {
          answer = await safeGet(src, { maxBytes: MAX_DOCUMENT_BYTES, timeoutMs: 30_000, accept: 'image/webp,image/jpeg,image/png,image/gif;q=0.9,*/*;q=0.5' });
        } catch (e) {
          problem(src, e instanceof FetchRefused ? `website-import-${e.code}` : 'website-import-fetch-failed');
          continue;
        }
        if (answer.status >= 400) {
          problem(src, 'website-import-missing');
          continue;
        }
        const type = pictureType(answer.body);
        if (!type) {
          problem(src, 'website-import-picture-type');
          continue;
        }
        const name = decodeURIComponent(new URL(answer.url).pathname.split('/').pop() || 'bild').replace(/[^\w.-]+/g, '_').slice(-120) || 'bild';
        const id = await runInOrg(this.db, orgId, (tx) => this.documents.store(tx, orgId, callerId, { name, mimeType: type, buffer: answer.body }, { table: 'website_pages', id: drafts[i] }));
        if (!id) continue;
        byPage[i].set(src, id);
        count++;
        bytes += answer.body.length;
        if (count % 5 === 0) await this.progress(orgId, callerId, { pictures: count });
      }
    }
    return { count, byPage };
  }

  /**
   * Each draft's text: the links to imported pages as their new paths, the pictures as the site's, tidied by the AI
   * where the instance has it. Whether the AI tidied them (false when it is not there or refused at the first page).
   */
  private async texts(orgId: string, callerId: string, found: Found[], drafts: string[], pictures: Map<string, string>[], language: string, problem: (a: string, e: string) => void): Promise<boolean> {
    const host = found[0] ? new URL(found[0].url).hostname : '';
    const paths = ((await runInOrg(this.db, orgId, (tx) => tx.execute(sql`SELECT id, path FROM website_pages WHERE organization_id = ${orgId}::uuid AND draft`)))?.rows ?? []) as { id: string; path: string }[];
    const pathById = new Map(paths.map((p) => [p.id, p.path]));
    const pathOf = (href: string): string | null => {
      const key = pageKey(href, href, host);
      if (!key) return null;
      const i = found.findIndex((f) => samePage(f.url, key) || f.aliases.some((a) => samePage(a, key)));
      return i < 0 ? null : pathById.get(drafts[i]) ?? null;
    };
    let ai = azureOpenAiAvailable();
    let tidied = false;
    for (const [i, f] of found.entries()) {
      const read = rewriteBody(f.read.markdown, pathOf, (src) => pictures[i].get(src) ?? null);
      let body = read;
      let description = '';
      if (ai && read.trim()) {
        const answer = await this.tidy(orgId, f.read.title, read, language).catch((e: unknown) => (e instanceof Error ? e.message : 'website-import-ai-failed'));
        if (typeof answer === 'string') {
          problem(f.url, answer.startsWith('ai-') ? answer : 'website-import-ai-failed');
          // A refusal of the budget or the provider holds for the pages after it too.
          if (/^ai-(budget|org-limit|provider-not|provider-unavailable)/.test(answer)) ai = false;
        } else if (answer) {
          body = answer.markdown;
          description = answer.description;
          tidied = true;
        } else problem(f.url, 'website-import-ai-unusable');
      }
      const clipped = clipBody(body);
      if (clipped.cut) problem(f.url, 'website-import-cut');
      await runInOrg(this.db, orgId, (tx) => tx.execute(sql`UPDATE website_pages SET body = ${clipped.body},
        seo_description = CASE WHEN seo_description = '' THEN ${description.slice(0, MAX_SEO_DESCRIPTION)} ELSE seo_description END
        WHERE id = ${drafts[i]}::uuid AND draft`));
      await this.progress(orgId, callerId, { pagesDone: i + 1 });
    }
    return tidied;
  }

  /** One page tidied by the AI; null when its answer is unusable. Throws the refusal's code. */
  private async tidy(orgId: string, title: string, markdown: string, language: string): Promise<{ markdown: string; description: string } | null> {
    const target = await this.budget.chatTarget(orgId, 'standard');
    const messages = tidyMessages(title, markdown, language);
    const maxTokens = tidyMaxTokens(markdown);
    const inputChars = messages.reduce((n, m) => n + m.content.length, 0);
    const orgLimitChf = await this.budget.orgMonthlyLimitChf(orgId);
    // No user: the import limits itself (one at a time, at most MAX_IMPORT_PAGES calls), against the organization's limit.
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
