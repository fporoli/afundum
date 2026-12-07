import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { Pool } from 'pg';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from './db/schema';

export type Db = NodePgDatabase<typeof schema>;

/** Non-owner Postgres role used inside `withOrg` so Row-Level Security applies (changelog 164, renamed by 170). */
export const APP_DB_ROLE = 'app_tenant';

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

  /** Typed Drizzle client. Returns null when DATABASE_URL isn't set (offline demo mode). */
  getDb(): Db | null {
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
    const db = this.getDb();
    if (!db) throw new Error('Database not configured');
    if (typeof (db as { transaction?: unknown }).transaction !== 'function') return fn(db);
    return db.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL ROLE app_tenant`);
      await tx.execute(sql`SELECT set_config('app.org_id', ${orgId}, true)`);
      return fn(tx as unknown as Db);
    });
  }

  /**
   * Runs `fn` in system context (connection owner, outside tenant RLS) for deliberate
   * cross-organization checks, pre-org lookups, and background jobs.
   */
  async withSystem<T>(fn: (db: Db) => Promise<T>): Promise<T> {
    const db = this.getDb();
    if (!db) throw new Error('Database not configured');
    return fn(db);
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
