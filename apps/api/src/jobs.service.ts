import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from './db.service';

/**
 * Background jobs of the core and the modules (docs/dev/FEATURES.md "Background jobs"): a reminder pass, a mailbox to
 * read, a cleanup. A job runs every so often; it never runs twice at once, and by default only on one API instance at a
 * time (a Postgres advisory lock per job), so a second instance does not send the same reminders again. Operators see
 * each job's last run on the Super Admin page and can start one there.
 */
export interface JobDefinition {
  /** `<module>.<job>` (`billing.capWarnings`), the core's `core.<job>`: in the log and on the operators' page. */
  name: string;
  /** How often it runs (milliseconds). */
  everyMs: number;
  /** When it first runs after the start (default: after `everyMs`; 0: at once). */
  firstAfterMs?: number;
  /** The work; what it resolves to is shown as the last result when it is a number or a short text. */
  run: () => Promise<unknown>;
  /**
   * True: every instance runs it (it looks after the instance itself: its disk, its memory). Otherwise one instance at
   * a time; another one skips that turn.
   */
  everyInstance?: boolean;
  /** The environment variable whose `off` turns the job off on this instance (e.g. `TRIGGERS`), beside `JOBS=off`. */
  envSwitch?: string;
}

export interface JobStatus {
  name: string;
  everyMs: number;
  everyInstance: boolean;
  /** Runs on its own on this instance (not switched off). */
  scheduled: boolean;
  running: boolean;
  runs: number;
  failures: number;
  /** Turns another instance had (the lock was held). */
  skipped: number;
  lastStartedAt: string | null;
  lastFinishedAt: string | null;
  lastMs: number | null;
  lastResult: string | null;
  /** The last failure's message, shortened; cleared by the next run that succeeds. */
  lastError: string | null;
  nextAt: string | null;
}

interface Job extends JobDefinition { status: JobStatus; timer: NodeJS.Timeout | null }

/** A job's advisory lock key: a fixed namespace and the job's name, hashed by Postgres. */
const LOCK_SQL = `SELECT pg_try_advisory_lock(hashtext('apensum-job'), hashtext($1)) AS locked`;
const UNLOCK_SQL = `SELECT pg_advisory_unlock(hashtext('apensum-job'), hashtext($1))`;

/** Whether a job runs on its own on this instance: not with `JOBS=off`, its name in `JOBS_OFF`, or its switch `off`. */
export function jobSwitchedOn(def: Pick<JobDefinition, 'name' | 'envSwitch'>, env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.JOBS === 'off') return false;
  if ((env.JOBS_OFF ?? '').split(/[\s,]+/).includes(def.name)) return false;
  return !(def.envSwitch && env[def.envSwitch] === 'off');
}

/** What a run resolved to, as the status shows it. */
export function resultText(v: unknown): string | null {
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (typeof v === 'string') return v.slice(0, 120);
  if (Array.isArray(v)) return String(v.length);
  return null;
}

@Injectable()
export class JobsService implements OnModuleDestroy {
  private readonly log = new Logger('Jobs');
  private readonly jobs = new Map<string, Job>();
  private stopped = false;

  constructor(private readonly db: DbService) {}

  /** Adds a job (in a service's onModuleInit); it then runs on its own unless switched off or the API is offline. */
  register(def: JobDefinition): void {
    if (!/^[a-z][a-z0-9]*\.[a-zA-Z][a-zA-Z0-9_-]*$/.test(def.name)) throw new Error(`job ${def.name} must be <module>.<job>`);
    if (this.jobs.has(def.name)) throw new Error(`job ${def.name} is registered twice`);
    if (!(def.everyMs >= 1000)) throw new Error(`job ${def.name}: everyMs must be at least 1000`);
    const scheduled = jobSwitchedOn(def) && !!this.db.getDb();
    const job: Job = {
      ...def, timer: null,
      status: {
        name: def.name, everyMs: def.everyMs, everyInstance: !!def.everyInstance, scheduled, running: false, runs: 0, failures: 0, skipped: 0,
        lastStartedAt: null, lastFinishedAt: null, lastMs: null, lastResult: null, lastError: null, nextAt: null,
      },
    };
    this.jobs.set(def.name, job);
    if (scheduled) this.schedule(job, def.firstAfterMs ?? def.everyMs);
  }

  /** Every job's status, by name. */
  list(): JobStatus[] {
    return [...this.jobs.values()].map((j) => ({ ...j.status })).sort((a, b) => a.name.localeCompare(b.name));
  }

  has(name: string): boolean {
    return this.jobs.has(name);
  }

  /**
   * Runs a job now (an operator's start, a test) under the same rules: not while it runs, on one instance at a time.
   * 'busy' when it runs already (here or on another instance).
   */
  async runNow(name: string): Promise<'done' | 'failed' | 'busy' | 'unknown'> {
    const job = this.jobs.get(name);
    if (!job) return 'unknown';
    return this.execute(job);
  }

  onModuleDestroy(): void {
    this.stopped = true;
    for (const j of this.jobs.values()) if (j.timer) clearTimeout(j.timer);
  }

  private schedule(job: Job, inMs: number): void {
    if (this.stopped) return;
    job.status.nextAt = new Date(Date.now() + inMs).toISOString(); // real time: job scheduling
    job.timer = setTimeout(() => {
      job.timer = null;
      void this.execute(job).finally(() => this.schedule(job, job.everyMs));
    }, inMs);
    job.timer.unref?.();
  }

  private async execute(job: Job): Promise<'done' | 'failed' | 'busy'> {
    if (job.status.running) return 'busy';
    job.status.running = true;
    const pool = job.everyInstance ? null : this.db.getPool();
    let client: PoolClient | null = null;
    try {
      if (pool) {
        client = await pool.connect();
        const locked = (await client.query(LOCK_SQL, [job.name])).rows[0]?.locked === true;
        if (!locked) {
          job.status.skipped++;
          return 'busy';
        }
      }
      const started = Date.now(); // real time: job bookkeeping
      job.status.lastStartedAt = new Date(started).toISOString();
      try {
        job.status.lastResult = resultText(await job.run());
        job.status.lastError = null;
        return 'done';
      } catch (e) {
        job.status.failures++;
        job.status.lastError = (e instanceof Error ? e.message : String(e)).slice(0, 300);
        this.log.warn(`${job.name} failed: ${job.status.lastError}`);
        return 'failed';
      } finally {
        job.status.runs++;
        job.status.lastFinishedAt = new Date().toISOString(); // real time: job bookkeeping
        job.status.lastMs = Date.now() - started; // real time: job bookkeeping
        if (client) await client.query(UNLOCK_SQL, [job.name]).catch(() => {});
      }
    } catch (e) {
      // The lock could not be asked for (the database gone for a moment): this turn is skipped, never run unlocked.
      this.log.warn(`${job.name} not started: ${e instanceof Error ? e.message : e}`);
      return 'failed';
    } finally {
      client?.release();
      job.status.running = false;
    }
  }
}
