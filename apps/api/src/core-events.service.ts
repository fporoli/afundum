import { Injectable, Logger, Optional, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AuditService } from './audit.service';
import { clock } from './clock';
import {
  CORE_EVENT_TYPES, KEEP_DAYS, MAX_ATTEMPTS, isCoreEventType, retryDelayMinutes, subscribersOf,
  type CoreEvent, type CoreEventInput,
} from './core-events';
import { DbService, type Db } from './db.service';
import { JobsService } from './jobs.service';
import { modulesOf } from './modules-of';
import { NotificationsService } from './notifications.service';
import { PeopleService } from './people.service';
import type { PluginCore } from './plugin';
import { VersionsService } from './versions.service';

/** The delivery job's name (Super Admin -> Instance). */
export const CORE_EVENTS_JOB = 'core.events';

/** Events one pass delivers at most; the rest wait for the next. */
const BATCH = 200;

interface EventRow {
  id: string;
  organization_id: string;
  type: string;
  record_table: string;
  record_id: string | null;
  user_id: string | null;
  actor_user_id: string | null;
  occurred_at: string | Date;
  pending: string[];
  attempts: number;
}

/**
 * The core's events for plugins (core-events.ts, docs/PLUGINS.md "Events"). `emit` writes one with the change (pass the
 * transaction, if any); the job core.events tells the subscribers, retries the ones that failed and forgets done events
 * after KEEP_DAYS.
 */
@Injectable()
export class CoreEventsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('CoreEvents');
  private readonly core: PluginCore;
  private nudge: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: DbService,
    versions: VersionsService,
    audit: AuditService,
    notifications: NotificationsService,
    @Optional() private readonly jobs?: JobsService,
    @Optional() people?: PeopleService,
  ) {
    this.core = { versions, audit, notifications, people };
  }

  onModuleInit(): void {
    this.jobs?.register({ name: CORE_EVENTS_JOB, everyMs: 30_000, firstAfterMs: 10_000, envSwitch: 'CORE_EVENTS', run: () => this.deliver() });
  }

  onModuleDestroy(): void {
    if (this.nudge) clearTimeout(this.nudge);
  }

  /**
   * Records an event for its subscribers, in `db` (the change's transaction, so it is sent only if the change stays).
   * Nothing is written when nobody subscribes. Outside a transaction an error is only logged; inside one Postgres aborts
   * the transaction on a failed statement, as for any other write of the change (the row has no checks a change can miss).
   */
  async emit(db: Db, input: CoreEventInput): Promise<void> {
    const names = subscribersOf(input.type).map((s) => s.name);
    if (!names.length) return;
    try {
      await db.execute(sql`
        INSERT INTO core_events (organization_id, type, record_table, record_id, user_id, actor_user_id, occurred_at, pending, next_attempt_at)
        VALUES (${input.organizationId}::uuid, ${input.type}, ${CORE_EVENT_TYPES[input.type]}, ${input.recordId}::uuid, ${input.userId ?? null}::uuid,
          ${input.actorUserId ?? null}::uuid, ${clock.now().toISOString()}::timestamptz, ${`{${names.join(',')}}`}::text[],
          now()) -- real time: delivery scheduling`);
    } catch (e) {
      this.log.warn(`${input.type} not recorded: ${e instanceof Error ? e.message : e}`);
      return;
    }
    // Delivered within a second or so rather than at the next pass; one still in its transaction then waits for that.
    if (this.jobs && !this.nudge) {
      this.nudge = setTimeout(() => {
        this.nudge = null;
        void this.jobs?.runNow(CORE_EVENTS_JOB);
      }, 1000);
      this.nudge.unref?.();
    }
  }

  /** One pass: tells the subscribers of the due events, schedules a retry for the ones that failed, forgets old ones. */
  async deliver(): Promise<string> {
    const db = this.db.getDb();
    if (!db) return 'offline';
    const rows = (await db.execute(sql`
      SELECT id, organization_id, type, record_table, record_id, user_id, actor_user_id, occurred_at, pending, attempts
      FROM core_events
      WHERE done_at IS NULL AND next_attempt_at <= now() -- real time: delivery scheduling
      ORDER BY occurred_at, id LIMIT ${BATCH}`)).rows as unknown as EventRow[];
    const modules = new Map<string, Record<string, boolean>>();
    let told = 0;
    let failed = 0;
    for (const row of rows) {
      const left: string[] = [];
      if (isCoreEventType(row.type)) {
        const event: CoreEvent = {
          id: row.id, type: row.type, organizationId: row.organization_id, recordTable: row.record_table, recordId: row.record_id,
          userId: row.user_id, actorUserId: row.actor_user_id, occurredAt: new Date(row.occurred_at).toISOString(),
        };
        for (const name of row.pending) {
          // A plugin no longer installed, or one whose module is off in the organization, is not told (nor later).
          const sub = subscribersOf(row.type).find((s) => s.name === name);
          if (!sub) continue;
          if (sub.module) {
            if (!modules.has(row.organization_id)) modules.set(row.organization_id, await modulesOf(db, row.organization_id));
            if (modules.get(row.organization_id)?.[sub.module] === false) continue;
          }
          try {
            await sub.handler(db, event, this.core);
            told++;
          } catch (e) {
            failed++;
            left.push(name);
            this.log.warn(`${name} on ${row.type} ${row.id} failed (try ${row.attempts + 1}): ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`);
          }
        }
      }
      const attempts = row.attempts + 1;
      const pending = `{${left.join(',')}}`;
      if (!left.length || attempts >= MAX_ATTEMPTS) {
        if (left.length) this.log.warn(`${row.type} ${row.id} given up for ${left.join(', ')} after ${attempts} tries`);
        await db.execute(sql`UPDATE core_events SET pending = ${pending}::text[], attempts = ${attempts},
          done_at = now() -- real time: delivery bookkeeping
          WHERE id = ${row.id}::uuid`);
      } else {
        await db.execute(sql`UPDATE core_events SET pending = ${pending}::text[], attempts = ${attempts},
          next_attempt_at = now() + make_interval(mins => ${retryDelayMinutes(attempts)}) -- real time: retry backoff
          WHERE id = ${row.id}::uuid`);
      }
    }
    await db.execute(sql`DELETE FROM core_events
      WHERE done_at < now() - make_interval(days => ${KEEP_DAYS}) -- real time: housekeeping`);
    return `${rows.length} events, ${told} delivered, ${failed} failed`;
  }
}
