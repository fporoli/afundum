import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { Pool, type PoolClient } from 'pg';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from './db/schema';

export type Db = NodePgDatabase<typeof schema>;

/** Non-owner Postgres role used inside `withOrg` so Row-Level Security applies (changelog 164, renamed by 170). */
export const APP_DB_ROLE = 'app_tenant';

/**
 * The organization the current request works in (org-scope.interceptor.ts, from the route's `:orgId`), or the one
 * of `withOrg`: while it is set, `getDb()` runs every query as `app_tenant` for that organization.
 */
export const orgScope = new AsyncLocalStorage<{ orgId: string; db?: Db }>();

const SCOPE = `SELECT set_config('role', '${APP_DB_ROLE}', false), set_config('app.org_id', $1, false)`;
const UNSCOPE = `SELECT set_config('role', 'none', false), set_config('app.org_id', '', false)`;

/**
 * A view of the pool for one organization (Drizzle takes it for a pool: its name holds "Pool"). Each query, and each
 * transaction (`connect()`), gets a connection switched to `app_tenant` with `app.org_id` set for the session, and
 * switched back before it returns to the pool; a connection whose reset fails is dropped. Nothing is held between
 * queries, so a request keeps no connection while it waits for something else, and a query a request left running
 * after its answer (a history row) still goes to its organization.
 */
export class OrgScopedPool {
  constructor(private readonly pool: Pool, readonly orgId: string) {}

  async connect(): Promise<PoolClient> {
    const client = await this.pool.connect();
    try {
      await client.query(SCOPE, [this.orgId]);
    } catch (e) {
      client.release(e as Error);
      throw e;
    }
    const release = client.release;
    let released = false;
    client.release = ((err?: Error | boolean) => {
      if (released) return;
      released = true;
      client.release = release;
      if (err) return release.call(client, err);
      client.query(UNSCOPE).then(() => release.call(client), (e: Error) => release.call(client, e));
    }) as PoolClient['release'];
    return client;
  }

  async query(config: unknown, values?: unknown[]): Promise<unknown> {
    const client = await this.connect();
    try {
      return await client.query(config as never, values as never);
    } finally {
      client.release();
    }
  }
}

@Injectable()
export class DbService {
  pool: Pool | null = null;
  private db: Db | null = null;

  /** Raw pool escape hatch — prefer getDb() for anything new. */
  getPool(): Pool | null {
    if (this.pool) return this.pool;
    if (!process.env.DATABASE_URL) return null;
    // A connection that can't be made within 5 s fails the query instead of waiting forever (a database that is away).
    this.pool = new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
    // An idle connection the database drops (a restart of Postgres) is only logged: without a listener the
    // pool's 'error' event would end the whole process. The pool opens a new connection on the next query.
    this.pool.on('error', (err) => console.warn(`database connection lost: ${err.message}`));
    return this.pool;
  }

  /**
   * Typed Drizzle client. Returns null when DATABASE_URL isn't set (offline demo mode).
   * Inside an organization's scope (a request with `:orgId`, `withOrg`) it runs as `app_tenant` for that organization
   * (OrgScopedPool), so Row-Level Security applies; elsewhere (jobs, logins, `withSystem`) as the connection's owner.
   */
  getDb(): Db | null {
    const base = this.systemDb();
    const scope = orgScope.getStore();
    if (!base || !scope || !this.pool) return base;
    scope.db ??= drizzle(new OrgScopedPool(this.pool, scope.orgId) as unknown as Pool, { schema });
    return scope.db;
  }

  /**
   * The connection owner's client, outside any organization's scope: for what deliberately looks across organizations
   * (the instance's AI budget, a domain another organization holds). Everything else takes getDb().
   */
  systemDb(): Db | null {
    if (this.db) return this.db;
    const pool = this.getPool();
    if (!pool) return null;
    this.db = drizzle(pool, { schema });
    return this.db;
  }

  /**
   * Runs `fn` inside a transaction scoped to `orgId` under the unprivileged `app_tenant` role
   * (`SET LOCAL ROLE` + `SET LOCAL app.org_id`), so PostgreSQL enforces Row-Level Security on
   * RLS-enabled tables without needing a second connection pool.
   */
  async withOrg<T>(orgId: string, fn: (tx: Db) => Promise<T>): Promise<T> {
    const db = this.systemDb();
    if (!db) throw new Error('Database not configured');
    // What `fn` reaches through getDb() instead of `tx` is that organization's too.
    if (typeof (db as { transaction?: unknown }).transaction !== 'function') return orgScope.run({ orgId }, () => fn(db));
    return orgScope.run({ orgId }, () => db.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL ROLE app_tenant`);
      await tx.execute(sql`SELECT set_config('app.org_id', ${orgId}, true)`);
      return fn(tx as unknown as Db);
    }));
  }

  /**
   * Runs `fn` in system context (connection owner, outside tenant RLS) for deliberate
   * cross-organization checks, pre-org lookups, and background jobs.
   */
  async withSystem<T>(fn: (db: Db) => Promise<T>): Promise<T> {
    const db = this.systemDb();
    if (!db) throw new Error('Database not configured');
    // Out of the request's scope: getDb() inside `fn` is the owner's too.
    return orgScope.exit(() => fn(db));
  }
}

/**
 * Runs `fn` in `withOrg` (or returns `null` when offline without a database). Also accepts
 * lightweight test doubles that only stub `getDb()`.
 */
export async function runInOrg<T>(dbService: DbService, orgId: string, fn: (tx: Db) => Promise<T>): Promise<T | null> {
  const db = dbService.getDb();
  if (!db) return null;
  if (typeof (dbService as Partial<DbService>).withOrg === 'function') {
    return dbService.withOrg(orgId, fn);
  }
  return fn(db);
}

/**
 * Runs `fn` in `withSystem` (or returns `null` when offline without a database). Also accepts
 * lightweight test doubles that only stub `getDb()`.
 */
export async function runAsSystem<T>(dbService: DbService, fn: (db: Db) => Promise<T>): Promise<T | null> {
  const db = dbService.getDb();
  if (!db) return null;
  if (typeof (dbService as Partial<DbService>).withSystem === 'function') {
    return dbService.withSystem(fn);
  }
  return fn(db);
}
