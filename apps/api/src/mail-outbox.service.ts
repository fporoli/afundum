import { Injectable, Logger, Optional, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { DbService, runAsSystem, type Db } from './db.service';
import { JobsService } from './jobs.service';
import {
  bulkSmtpConfig, isTemporaryMailError, mailErrorCode, recordSent, sendMailVia, setBulkMailHandler, type MailOptions, type SmtpConfig,
} from './mailer';
import { dailyLimitOf, mailLimits, pickToSend, retryDelayMs, type MailLimits, type OrgMailLimits, type QueuedMail } from './mail-limits';
import { publicHost } from './public-host';
import { readValue, sealValue } from './sealed';

/**
 * The organizations' bulk mail (docs/dev/FEATURES.md "Mail sending", changeset 189): `sendMail` with `bulk` queues it
 * here (sealed), and the job `core.mailOutbox` sends it every minute within the limits (mail-limits.ts), over the
 * instance's bulk account or the organization's own (organization_mail). A sent mail's content is dropped at once; its
 * time and number of recipients stay two days, for the limits. A temporary refusal is tried again later (up to five
 * times), anything else fails for good with its code. The job's times are real time: a sending queue.
 */

const TICK_MS = 60_000;
const KEEP_SENT_MS = 2 * 24 * 3600_000;
const KEEP_FAILED_MS = 14 * 24 * 3600_000;
const DAY_MS = 24 * 3600_000;

/** A mail as it waits: its attachments' bytes as base64. */
type StoredMail = Omit<MailOptions, 'attachments' | 'bulk'> & { attachments?: { filename: string; content: string; contentType?: string }[] };

/** An organization's own SMTP account, as organization_mail holds it. */
export interface OrgMailRow {
  organization_id: string;
  smtp_host: string | null;
  smtp_port: number | null;
  smtp_secure: boolean;
  smtp_user: string | null;
  smtp_password: unknown;
  from_address: string | null;
  from_name: string | null;
  use_own: boolean;
  own_daily_limit: number | null;
  shared_daily_limit: number | null;
}

/** Whether the row has an account to send through (host, port, user, password, sender address). */
export function ownAccountReady(row: OrgMailRow | null | undefined): boolean {
  return !!row && !!row.smtp_host && !!row.smtp_port && !!row.smtp_user && row.smtp_password != null && !!row.from_address;
}

const where = (id: string) => ({ table: 'mail_outbox', id });
export const passwordWhere = (orgId: string) => ({ table: 'organization_mail', id: orgId });

/** The number of addresses a mail goes to (To and Cc), as providers count it. */
export function recipientsOf(options: Pick<MailOptions, 'to' | 'cc'>): number {
  return (Array.isArray(options.to) ? options.to.length : 1) + (options.cc?.length ?? 0);
}

@Injectable()
export class MailOutboxService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MailOutboxService.name);
  private running = false;

  constructor(private readonly db: DbService, @Optional() private readonly jobs?: JobsService) {}

  onModuleInit(): void {
    setBulkMailHandler((options) => this.enqueue(options));
    this.jobs?.register({ name: 'core.mailOutbox', everyMs: TICK_MS, envSwitch: 'MAIL_OUTBOX', run: () => this.tick() });
  }

  onModuleDestroy(): void {
    setBulkMailHandler(null);
  }

  /** Queues an organization's bulk mail; without a database it goes out at once (as before the outbox). */
  async enqueue(options: MailOptions & { bulk: NonNullable<MailOptions['bulk']> }): Promise<void> {
    const { bulk, ...mail } = options;
    const done = await runAsSystem(this.db, async (db) => {
      const own = bulk.shared ? null : await this.orgRow(db, bulk.organizationId);
      const channel = !bulk.shared && own?.use_own && ownAccountReady(own) ? 'own' : 'shared';
      const id = randomUUID();
      const stored: StoredMail = {
        ...mail,
        attachments: mail.attachments?.map((a) => ({ filename: a.filename, content: a.content.toString('base64'), contentType: a.contentType })),
      };
      const sealed = await sealValue(bulk.organizationId, where(id), stored);
      const now = new Date(); // real time: a sending queue
      await db.execute(sql`INSERT INTO mail_outbox (id, organization_id, channel, payload, recipients, queued_at, next_attempt_at)
        VALUES (${id}::uuid, ${bulk.organizationId}::uuid, ${channel}, ${JSON.stringify(sealed ?? { plain: stored })}::jsonb,
          ${recipientsOf(mail)}, ${now.toISOString()}::timestamptz, ${now.toISOString()}::timestamptz)`);
      return true;
    });
    if (!done) await sendMailVia(bulkSmtpConfig(), mail, 30_000);
  }

  private async orgRow(db: Db, orgId: string): Promise<OrgMailRow | null> {
    const [row] = (await db.execute(sql`SELECT * FROM organization_mail WHERE organization_id = ${orgId}::uuid`)).rows as unknown as OrgMailRow[];
    return row ?? null;
  }

  /** One turn: sends what the limits allow, tries again what was refused for a while, forgets what is old. */
  async tick(now = new Date()): Promise<number> { // real time: a sending queue
    if (this.running) return 0;
    this.running = true;
    try {
      return (await runAsSystem(this.db, (db) => this.turn(db, now, mailLimits()))) ?? 0;
    } finally {
      this.running = false;
    }
  }

  private async turn(db: Db, now: Date, limits: MailLimits): Promise<number> {
    const iso = now.toISOString();
    await db.execute(sql`DELETE FROM mail_outbox WHERE (status = 'sent' AND sent_at < ${new Date(now.getTime() - KEEP_SENT_MS).toISOString()}::timestamptz)
      OR (status = 'failed' AND next_attempt_at < ${new Date(now.getTime() - KEEP_FAILED_MS).toISOString()}::timestamptz)`);
    const waiting = (await db.execute(sql`SELECT id, organization_id AS "organizationId", channel, recipients FROM mail_outbox
      WHERE status = 'pending' AND next_attempt_at <= ${iso}::timestamptz ORDER BY queued_at, id LIMIT 500`)).rows as unknown as QueuedMail[];
    if (!waiting.length) return 0;
    const used = await this.usedSince(db, new Date(now.getTime() - DAY_MS));
    const orgIds = [...new Set(waiting.map((w) => w.organizationId))];
    const rows = (await db.execute(sql`SELECT * FROM organization_mail WHERE organization_id IN (${sql.join(orgIds.map((o) => sql`${o}::uuid`), sql`, `)})`)).rows as unknown as OrgMailRow[];
    const orgRows = new Map(rows.map((r) => [r.organization_id, r]));
    const orgs = new Map<string, OrgMailLimits>(rows.map((r) => [r.organization_id, { sharedDailyLimit: r.shared_daily_limit, useOwn: r.use_own, ownDailyLimit: r.own_daily_limit }]));
    const picked = new Set(pickToSend(waiting, used, orgs, limits));
    let sent = 0;
    for (const m of waiting) {
      if (!picked.has(m.id)) continue;
      if (await this.sendOne(db, m, orgRows.get(m.organizationId) ?? null)) sent += 1;
    }
    return sent;
  }

  /** What went out in the 24 hours before `since`'s end: per organization and channel, and the instance's shared sender. */
  private async usedSince(db: Db, since: Date) {
    const rows = (await db.execute(sql`SELECT organization_id AS "organizationId", channel, SUM(recipients)::int AS n FROM mail_outbox
      WHERE status = 'sent' AND sent_at > ${since.toISOString()}::timestamptz GROUP BY organization_id, channel`)).rows as { organizationId: string; channel: 'shared' | 'own'; n: number }[];
    const byOrg = new Map<string, { shared: number; own: number }>();
    let instanceShared = 0;
    for (const r of rows) {
      const mine = byOrg.get(r.organizationId) ?? { shared: 0, own: 0 };
      mine[r.channel] += r.n;
      byOrg.set(r.organizationId, mine);
      if (r.channel === 'shared') instanceShared += r.n;
    }
    return { byOrg, instanceShared };
  }

  private async sendOne(db: Db, m: QueuedMail, org: OrgMailRow | null): Promise<boolean> {
    const [row] = (await db.execute(sql`UPDATE mail_outbox SET attempts = attempts + 1 WHERE id = ${m.id}::uuid AND status = 'pending'
      RETURNING payload, attempts`)).rows as { payload: unknown; attempts: number }[];
    if (!row) return false;
    let mail: MailOptions | null = null;
    try {
      const raw = row.payload as { plain?: StoredMail };
      const stored = raw && 'plain' in raw ? raw.plain! : await readValue<StoredMail>(m.organizationId, where(m.id), row.payload);
      mail = { ...stored, attachments: stored.attachments?.map((a) => ({ filename: a.filename, content: Buffer.from(a.content, 'base64'), contentType: a.contentType })) };
      if (m.channel === 'own') {
        const config = await this.ownConfig(m.organizationId, org);
        await sendMailVia(config, { ...mail, from: undefined, fromName: org?.from_name || mail.fromName }, 30_000, false);
      } else {
        await sendMailVia(bulkSmtpConfig(), mail, 30_000);
      }
      const sentAt = new Date().toISOString(); // real time: a sending queue
      await db.execute(sql`UPDATE mail_outbox SET status = 'sent', sent_at = ${sentAt}::timestamptz, payload = '{}'::jsonb, error = NULL
        WHERE id = ${m.id}::uuid`);
      recordSent(m.organizationId, mail, { ok: true }, true);
      return true;
    } catch (err) {
      const delay = isTemporaryMailError(err) ? retryDelayMs(row.attempts) : null;
      const at = Date.now(); // real time: a sending queue
      const code = mailErrorCode(err);
      if (delay !== null) {
        await db.execute(sql`UPDATE mail_outbox SET error = ${code}, next_attempt_at = ${new Date(at + delay).toISOString()}::timestamptz
          WHERE id = ${m.id}::uuid`);
      } else {
        await db.execute(sql`UPDATE mail_outbox SET status = 'failed', error = ${code}, payload = '{}'::jsonb,
          next_attempt_at = ${new Date(at).toISOString()}::timestamptz WHERE id = ${m.id}::uuid`);
        this.logger.warn(`mail ${m.id} of organization ${m.organizationId} failed for good: ${code}`);
        if (mail) recordSent(m.organizationId, mail, { ok: false, error: code }, true);
      }
      return false;
    }
  }

  /** An organization's own account, its host checked first (publicHost); its sender with its name. */
  private async ownConfig(orgId: string, org: OrgMailRow | null): Promise<SmtpConfig> {
    if (!org || !ownAccountReady(org)) throw Object.assign(new Error('no own account'), { code: 'ENOACCOUNT' });
    await publicHost(org.smtp_host!);
    const pass = await readValue<string>(orgId, passwordWhere(orgId), org.smtp_password);
    return {
      host: org.smtp_host!, port: org.smtp_port!, secure: org.smtp_secure, auth: { user: org.smtp_user!, pass },
      from: org.from_name ? `"${org.from_name.replace(/["\r\n]/g, ' ')}" <${org.from_address}>` : org.from_address!,
    };
  }

  /**
   * An organization's sending as its settings show it: how many of its mails wait, how many went out in the last 24
   * hours on each channel, its limit, and the failures of the last two weeks (codes only).
   */
  async status(db: Db, orgId: string, now = new Date()): Promise<{ waiting: number; sentShared: number; sentOwn: number; limit: number | null; ownLimit: number | null; failed: number; channel: 'shared' | 'own' }> { // real time: a sending queue
    const since = new Date(now.getTime() - DAY_MS).toISOString();
    const [counts] = (await db.execute(sql`SELECT
        COALESCE(SUM(recipients) FILTER (WHERE status = 'pending'), 0)::int AS waiting,
        COALESCE(SUM(recipients) FILTER (WHERE status = 'sent' AND channel = 'shared' AND sent_at > ${since}::timestamptz), 0)::int AS "sentShared",
        COALESCE(SUM(recipients) FILTER (WHERE status = 'sent' AND channel = 'own' AND sent_at > ${since}::timestamptz), 0)::int AS "sentOwn",
        COUNT(*) FILTER (WHERE status = 'failed')::int AS failed
      FROM mail_outbox WHERE organization_id = ${orgId}::uuid`)).rows as { waiting: number; sentShared: number; sentOwn: number; failed: number }[];
    const org = await this.orgRow(db, orgId);
    const limits = mailLimits();
    const orgLimits: OrgMailLimits = { sharedDailyLimit: org?.shared_daily_limit ?? null, useOwn: !!org?.use_own, ownDailyLimit: org?.own_daily_limit ?? null };
    return {
      ...counts,
      limit: dailyLimitOf('shared', orgLimits, limits),
      ownLimit: dailyLimitOf('own', orgLimits, limits),
      channel: org?.use_own && ownAccountReady(org) ? 'own' : 'shared',
    };
  }
}
