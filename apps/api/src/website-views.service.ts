import { Injectable, Optional, type OnModuleInit } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { clock, sqlToday } from './clock';
import { DbService, type Db } from './db.service';
import { JobsService } from './jobs.service';
import { VIEWS_KEPT_MONTHS, VIEWS_TOP_PAGES, type ViewsRange } from './website-views';

export interface ViewsReport {
  range: ViewsRange;
  /** Each day (`YYYY-MM-DD`) or month (`YYYY-MM`) of the range, oldest first, with its views (0 included). */
  buckets: { label: string; views: number }[];
  total: number;
  /** The views of the range of the same length just before. */
  before: number;
  /** The pages with the most views in the range, by the path they were viewed at. */
  pages: { path: string; views: number }[];
}

/**
 * Visitor counts of an organization's website (docs/dev/FEATURES.md "Website", 207): the public site counts a page's
 * view (`count`, after it sent the page to a visitor, `isVisit`), the Website page reads them (`report`), a job drops
 * those older than VIEWS_KEPT_MONTHS. Nothing of the visitor is kept: no address, no cookie, no browser, no referrer.
 */
@Injectable()
export class WebsiteViewsService implements OnModuleInit {
  constructor(
    private readonly db: DbService,
    @Optional() private readonly jobs?: JobsService,
  ) {}

  onModuleInit(): void {
    this.jobs?.register({ name: 'core.websiteViewsPrune', everyMs: 24 * 60 * 60_000, firstAfterMs: 15 * 60_000, run: () => this.prune() });
  }

  /** One view of a page of the organization's site today (the organization's day). */
  async count(db: Db, orgId: string, path: string): Promise<void> {
    await db.execute(sql`
      INSERT INTO website_views (organization_id, day, path, views) VALUES (${orgId}::uuid, ${sqlToday(orgId)}, ${path.slice(0, 200)}, 1)
      ON CONFLICT (organization_id, day, path) DO UPDATE SET views = website_views.views + 1`);
  }

  /** Drops the counts older than VIEWS_KEPT_MONTHS; how many rows went. */
  async prune(): Promise<number> {
    const db = this.db.getDb();
    if (!db) return 0;
    const gone = await db.execute(sql`DELETE FROM website_views
      WHERE day < ((${clock.now().toISOString()}::timestamptz)::date - make_interval(months => ${VIEWS_KEPT_MONTHS}))::date RETURNING 1`);
    return gone.rows.length;
  }

  /** The organization's views in a range (the caller authorized): by day or month, the total, the one before, the pages. */
  async report(tx: Db, orgId: string, range: ViewsRange): Promise<ViewsReport> {
    const monthly = range === '12m';
    const n = monthly ? 12 : 30;
    // The range's first day and the first of the one before it, in the organization's day.
    const [r] = (await tx.execute(monthly
      ? sql`SELECT to_char((date_trunc('month', ${sqlToday(orgId)}) - interval '11 months')::date, 'YYYY-MM-DD') AS start,
          to_char((date_trunc('month', ${sqlToday(orgId)}) - interval '23 months')::date, 'YYYY-MM-DD') AS prev, to_char(${sqlToday(orgId)}, 'YYYY-MM-DD') AS today`
      : sql`SELECT to_char(${sqlToday(orgId)} - 29, 'YYYY-MM-DD') AS start, to_char(${sqlToday(orgId)} - 59, 'YYYY-MM-DD') AS prev,
          to_char(${sqlToday(orgId)}, 'YYYY-MM-DD') AS today`)).rows as { start: string; prev: string; today: string }[];
    const buckets = (await tx.execute(monthly
      ? sql`SELECT to_char(b.month, 'YYYY-MM') AS label, COALESCE(sum(v.views), 0)::int AS views
          FROM (SELECT (${r.start}::date + make_interval(months => k))::date AS month FROM generate_series(0, ${n - 1}) AS k) b
          LEFT JOIN website_views v ON v.organization_id = ${orgId}::uuid AND v.day >= b.month AND v.day < (b.month + interval '1 month')::date
          GROUP BY b.month ORDER BY b.month`
      : sql`SELECT to_char(b.day, 'YYYY-MM-DD') AS label, COALESCE(sum(v.views), 0)::int AS views
          FROM (SELECT ${r.start}::date + k AS day FROM generate_series(0, ${n - 1}) AS k) b
          LEFT JOIN website_views v ON v.organization_id = ${orgId}::uuid AND v.day = b.day
          GROUP BY b.day ORDER BY b.day`)).rows as { label: string; views: number }[];
    const [before] = (await tx.execute(sql`SELECT COALESCE(sum(views), 0)::int AS views FROM website_views
      WHERE organization_id = ${orgId}::uuid AND day >= ${r.prev}::date AND day < ${r.start}::date`)).rows as { views: number }[];
    const pages = (await tx.execute(sql`SELECT path, sum(views)::int AS views FROM website_views
      WHERE organization_id = ${orgId}::uuid AND day >= ${r.start}::date AND day <= ${r.today}::date
      GROUP BY path ORDER BY sum(views) DESC, path LIMIT ${VIEWS_TOP_PAGES}`)).rows as { path: string; views: number }[];
    return {
      range,
      buckets: buckets.map((b) => ({ label: b.label, views: Number(b.views) })),
      total: buckets.reduce((s, b) => s + Number(b.views), 0),
      before: Number(before?.views ?? 0),
      pages: pages.map((p) => ({ path: p.path, views: Number(p.views) })),
    };
  }
}
