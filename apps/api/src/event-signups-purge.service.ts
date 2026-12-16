import { Injectable, Logger, Optional, type OnModuleInit } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { SIGNUP_KEEP_DAYS, SIGNUP_PENDING_MS } from '@apensum/shared/eventSignup';
import { DbService, type Db } from './db.service';
import { JobsService } from './jobs.service';
import { AuditService } from './audit.service';
import { clock } from './clock';
import { buryRows } from './backup-restore';

const HOUR = 60 * 60_000;

/** The sign-ups whose time is up: of dates ended SIGNUP_KEEP_DAYS ago, and unconfirmed ones whose link has ended. */
export function purgeCutoffs(now: Date): { ended: string; pending: string } {
  return {
    ended: new Date(now.getTime() - SIGNUP_KEEP_DAYS * 24 * HOUR).toISOString(),
    pending: new Date(now.getTime() - SIGNUP_PENDING_MS).toISOString(),
  };
}

/**
 * Deletes the sign-ups to dates whose time is up (docs/dev/FEATURES.md "Events", "Sign-ups"): those of a date that
 * ended SIGNUP_KEEP_DAYS ago (its start when it has no end; cancelled ones alike), and unconfirmed ones whose link has
 * ended. Their rows are buried (backup_tombstones), so taking things back from a backup leaves them out; the audit log
 * says per date only how many went. Every six hours (`SIGNUP_PURGE=off` turns it off); the time is the business clock.
 */
/** A deleted sign-up: whose, of which date, as what. */
export interface PurgedSignup { id: string; organization_id: string; event_id: string; status: string }

export async function purgeSignups(db: Db, now = clock.now()): Promise<PurgedSignup[]> {
  const at = purgeCutoffs(now);
  return db.transaction(async (tx) => {
    const gone = (await tx.execute(sql`
      DELETE FROM event_signups s USING events e
      WHERE e.id = s.event_id AND (COALESCE(e.ends_at, e.starts_at) < ${at.ended}::timestamptz
        OR (s.status = 'pending' AND s.signed_up_at < ${at.pending}::timestamptz))
      RETURNING s.id, s.organization_id, s.event_id, s.status`)).rows as unknown as PurgedSignup[];
    const byOrg = new Map<string, string[]>();
    for (const r of gone) byOrg.set(r.organization_id, [...(byOrg.get(r.organization_id) ?? []), r.id]);
    for (const [orgId, ids] of byOrg) await buryRows(tx, orgId, 'public.event_signups', ids);
    return gone;
  });
}

/** Per date, how many that had a seat or waited went (unconfirmed ones are nobody's yet): what the audit log says. */
export function purgeCounts(gone: readonly PurgedSignup[]): Map<string, { orgId: string; count: number }> {
  const counts = new Map<string, { orgId: string; count: number }>();
  for (const r of gone) {
    if (r.status === 'pending') continue;
    const c = counts.get(r.event_id) ?? { orgId: r.organization_id, count: 0 };
    c.count++;
    counts.set(r.event_id, c);
  }
  return counts;
}

@Injectable()
export class EventSignupsPurgeService implements OnModuleInit {
  private readonly log = new Logger('SignupPurge');
  private running = false;

  constructor(private readonly db: DbService, @Optional() private readonly jobs?: JobsService, @Optional() private readonly audit?: AuditService) {}

  onModuleInit(): void {
    this.jobs?.register({ name: 'core.signupPurge', everyMs: 6 * HOUR, firstAfterMs: 5 * 60_000, envSwitch: 'SIGNUP_PURGE', run: () => this.run() });
  }

  /** Deletes the sign-ups due; returns how many. */
  async run(): Promise<number> {
    const db = this.db.getDb();
    if (!db || this.running) return 0;
    this.running = true;
    try {
      const gone = await purgeSignups(db);
      for (const [eventId, c] of purgeCounts(gone)) void this.audit?.record(c.orgId, null, 'event.signups-purge', 'event', eventId, { count: c.count }).catch(() => {});
      return gone.length;
    } catch (err) {
      this.log.error(`Sign-ups could not be deleted: ${err instanceof Error ? err.message : err}`);
      throw err;
    } finally {
      this.running = false;
    }
  }
}
