import { Injectable, Logger, Optional, type OnModuleInit } from '@nestjs/common';
import { JobsService } from './jobs.service';
import { ModuleRef } from '@nestjs/core';
import type { INestApplicationContext } from '@nestjs/common';
import { DbService } from './db.service';
import { canonicalDemoName, createDemoCompany, demoDomain, dropDemoCompany, randomDemoName } from './demo-company';

/** How many ready companies the pool keeps (`DEMO_POOL`; 0 or unset: no pool, the instance is not the demo). */
export const demoPoolSize = (): number => Math.max(0, Math.min(50, Number(process.env.DEMO_POOL ?? 0) || 0));
/** At most so many companies handed out at once. */
const MAX_CLAIMED = 50;
/** A company unused for so long is removed. */
const UNUSED_MS = 3 * 24 * 3_600_000;
/** A ready company older than this is built again (its history would end days ago). */
const FREE_MS = 24 * 3_600_000;
/** A build that never finished (the API restarted meanwhile). */
const STUCK_MS = 3_600_000;
const TICK_MS = 10 * 60_000;
/** Postgres advisory lock: one builder per database. */
const LOCK = 7_216_533;

/**
 * The demo instance's pool of demo companies (docs/dev/DEMO_DATA.md "Demo companies"): keeps `DEMO_POOL` companies
 * ready (built in this process through the API's services, `demo-company.ts`, inside the business clock of their own,
 * so requests are not touched), hands one to each visitor (`claim`), finds it again by its name (`find`), and removes
 * those unused for three days. The pool's times are its own bookkeeping: real time.
 */
@Injectable()
export class DemoPoolService implements OnModuleInit {
  private readonly log = new Logger('DemoPool');
  private running = false;
  private touched = new Map<string, number>();

  constructor(private readonly db: DbService, private readonly moduleRef: ModuleRef, @Optional() private readonly jobs?: JobsService) {}

  onModuleInit() {
    if (!demoPoolSize() || !this.db.getPool()) return;
    // Soon after the start (an empty pool after a reset fills at once, the first company in some 20 seconds), then
    // every ten minutes.
    this.jobs?.register({ name: 'core.demoPool', everyMs: TICK_MS, firstAfterMs: 5_000, run: () => this.tick() });
  }

  /** Whether the instance hands out demo companies. */
  enabled(): boolean {
    return demoPoolSize() > 0 && !!this.db.getPool();
  }

  /** Removes what is unused or stale, then builds up to the pool's size, one company at a time. */
  async tick(): Promise<void> {
    const pool = this.db.getPool();
    if (!pool || this.running) return;
    this.running = true;
    const client = await pool.connect();
    try {
      const [{ locked }] = (await client.query('SELECT pg_try_advisory_lock($1) AS locked', [LOCK])).rows;
      if (!locked) return;
      try {
        const now = Date.now(); // real time: the pool's bookkeeping
        const gone = (await pool.query(`SELECT name FROM demo_companies
          WHERE (status = 'claimed' AND COALESCE(last_used_at, claimed_at) < $1) OR (status = 'free' AND created_at < $2) OR (status = 'building' AND created_at < $3)`,
          [new Date(now - UNUSED_MS), new Date(now - FREE_MS), new Date(now - STUCK_MS)])).rows as { name: string }[];
        for (const g of gone) await this.remove(g.name);
        for (let guard = 0; guard < demoPoolSize(); guard++) {
          const [{ ready }] = (await pool.query(`SELECT count(*)::int AS ready FROM demo_companies WHERE status IN ('free', 'building')`)).rows;
          if (ready >= demoPoolSize()) break;
          await this.build();
        }
      } finally {
        await client.query('SELECT pg_advisory_unlock($1)', [LOCK]);
      }
    } catch (e) {
      this.log.error(`pool: ${e instanceof Error ? e.message : e}`);
    } finally {
      client.release();
      this.running = false;
    }
  }

  /** Builds one company under a name not in use. */
  private async build(): Promise<void> {
    const pool = this.db.getPool()!;
    let name: string | null = null;
    for (let i = 0; !name && i < 100; i++) {
      const candidate = randomDemoName();
      const taken = await pool.query(`SELECT 1 FROM demo_companies WHERE name = $1 UNION SELECT 1 FROM organizations WHERE slug = $2`, [candidate, candidate.toLowerCase()]);
      if (!taken.rowCount) name = candidate;
    }
    if (!name) throw new Error('no free name');
    await pool.query(`INSERT INTO demo_companies (name, status, created_at) VALUES ($1, 'building', $2)`, [name, new Date()]); // real time: the pool's bookkeeping
    const started = Date.now(); // real time: how long a build takes
    try {
      const r = await createDemoCompany(this.moduleRef as unknown as INestApplicationContext, { name });
      await pool.query(`UPDATE demo_companies SET status = 'free', organization_id = $2, created_at = $3 WHERE name = $1`, [name, r.orgId, new Date()]); // real time: as above
      this.log.log(`built ${name} in ${Math.round((Date.now() - started) / 1000)} s`); // real time: as above
    } catch (e) {
      await pool.query(`DELETE FROM demo_companies WHERE name = $1`, [name]);
      throw e;
    }
  }

  /** Removes a company and its people. */
  async remove(name: string): Promise<void> {
    const pool = this.db.getPool()!;
    await dropDemoCompany(pool, name);
    await pool.query(`DELETE FROM demo_companies WHERE name = $1`, [name]);
    this.log.log(`removed ${name}`);
  }

  /**
   * Hands out a ready company (the newest): its name and the account the visitor starts as (Ueli's). Null when none is
   * ready or as many are handed out as allowed. The pool builds the next one right after.
   */
  async claim(): Promise<{ name: string; organizationId: string; email: string } | null> {
    const pool = this.db.getPool();
    if (!pool) return null;
    const [{ claimed }] = (await pool.query(`SELECT count(*)::int AS claimed FROM demo_companies WHERE status = 'claimed'`)).rows;
    if (claimed >= MAX_CLAIMED) return null;
    const now = new Date(); // real time: the pool's bookkeeping
    const [row] = (await pool.query(`UPDATE demo_companies SET status = 'claimed', claimed_at = $1, last_used_at = $1
      WHERE id = (SELECT id FROM demo_companies WHERE status = 'free' ORDER BY created_at DESC LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING name, organization_id`, [now])).rows as { name: string; organization_id: string }[];
    void this.tick();
    return row ? { name: row.name, organizationId: row.organization_id, email: `ueli@${demoDomain(row.name)}` } : null;
  }

  /** A handed-out company by the name the visitor typed (any case and spacing), or null. */
  async find(raw: unknown): Promise<{ name: string; organizationId: string; email: string } | null> {
    const name = canonicalDemoName(raw);
    const pool = this.db.getPool();
    if (!name || !pool) return null;
    const [row] = (await pool.query(`SELECT name, organization_id FROM demo_companies WHERE name = $1 AND status = 'claimed'`, [name])).rows as { name: string; organization_id: string }[];
    if (!row) return null;
    await this.touch(row.organization_id, true);
    return { name: row.name, organizationId: row.organization_id, email: `ueli@${demoDomain(row.name)}` };
  }

  /** The company is in use (a sign-in): kept three more days. At most every ten minutes per company. */
  async touch(organizationId: string, force = false): Promise<void> {
    const pool = this.db.getPool();
    const now = Date.now(); // real time: the pool's bookkeeping
    if (!pool || (!force && now - (this.touched.get(organizationId) ?? 0) < TICK_MS)) return;
    this.touched.set(organizationId, now);
    await pool.query(`UPDATE demo_companies SET last_used_at = $2 WHERE organization_id = $1 AND status = 'claimed'`, [organizationId, new Date(now)]).catch(() => {});
  }
}
