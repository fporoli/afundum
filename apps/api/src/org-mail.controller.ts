import { Body, Controller, Get, Param, Post, Put, Req } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { OPERATOR_ORG_ID } from '@apensum/shared/operator';
import { AuditService } from './audit.service';
import { callerUserId, can, isOperator, isOrgMember } from './access';
import { DbService, runInOrg, type Db } from './db.service';
import type { AuthenticatedRequest } from './jwt.guard';
import { MailOutboxService, ownAccountReady, passwordWhere, type OrgMailRow } from './mail-outbox.service';
import { verifyAccount } from './mailer';
import { mailLimits } from './mail-limits';
import { publicHost } from './public-host';
import { readValue, sealValue, sealingAvailable } from './sealed';

/**
 * An organization's mail sending (docs/dev/FEATURES.md "Mail sending"): Organization settings -> E-Mail-Versand shows
 * its bulk mail's usage and limit and sets its own SMTP account (whoever edits Organization settings; the password
 * sealed, never answered, the host outside the instance's networks); every member reads how many of its mails wait
 * (the club's mailing page); the operator sets its limit over the instance's sender.
 */

const HOST = /^(?=.{1,200}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;
const UUID = /^[0-9a-f-]{36}$/i;
const EMAIL = /^[^\s@<>"]{1,100}@[^\s@<>"]{1,100}\.[a-z]{2,}$/i;

export interface MailSettingsInput {
  smtpHost?: unknown; smtpPort?: unknown; smtpSecure?: unknown; smtpUser?: unknown; smtpPassword?: unknown;
  fromAddress?: unknown; fromName?: unknown; useOwn?: unknown; ownDailyLimit?: unknown;
}

/** The settings as stored, checked: an error code, or the clean values (password: undefined keeps the stored one). */
export function cleanMailSettings(b: MailSettingsInput): { error: string } | {
  smtpHost: string | null; smtpPort: number | null; smtpSecure: boolean; smtpUser: string | null; smtpPassword: string | undefined;
  fromAddress: string | null; fromName: string | null; useOwn: boolean; ownDailyLimit: number | null;
} {
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const smtpHost = text(b.smtpHost, 200).toLowerCase() || null;
  if (smtpHost && !HOST.test(smtpHost)) return { error: 'invalid-host' };
  const port = b.smtpPort === '' || b.smtpPort == null ? null : Number(b.smtpPort);
  if (port !== null && !(Number.isInteger(port) && port >= 1 && port <= 65535)) return { error: 'invalid-port' };
  const fromAddress = text(b.fromAddress, 200) || null;
  if (fromAddress && !EMAIL.test(fromAddress)) return { error: 'invalid-email' };
  const limit = b.ownDailyLimit === '' || b.ownDailyLimit == null ? null : Number(b.ownDailyLimit);
  if (limit !== null && !(Number.isInteger(limit) && limit >= 1 && limit <= 100000)) return { error: 'invalid-limit' };
  const password = typeof b.smtpPassword === 'string' && b.smtpPassword !== '' ? b.smtpPassword.slice(0, 300) : undefined;
  return {
    smtpHost, smtpPort: port, smtpSecure: b.smtpSecure === true, smtpUser: text(b.smtpUser, 200) || null, smtpPassword: password,
    fromAddress, fromName: text(b.fromName, 120).replace(/["\r\n<>]/g, ' ') || null, useOwn: b.useOwn === true, ownDailyLimit: limit,
  };
}

@Controller()
export class OrgMailController {
  constructor(private readonly dbService: DbService, private readonly outbox: MailOutboxService, private readonly audit: AuditService) {}

  private async caller(db: Db, req: AuthenticatedRequest): Promise<string | null> {
    return req.user ? callerUserId(db, req.user) : null;
  }

  private async row(db: Db, orgId: string): Promise<OrgMailRow | null> {
    const [row] = (await db.execute(sql`SELECT * FROM organization_mail WHERE organization_id = ${orgId}::uuid`)).rows as unknown as OrgMailRow[];
    return row ?? null;
  }

  /** The settings (no password, only whether there is one), the usage and limits, and whether the caller may change them. */
  @Get('organizations/:orgId/mail-settings')
  async get(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    return (await runInOrg(this.dbService, orgId, async (db) => {
      const userId = await this.caller(db, req);
      if (!userId || !(await can(db, orgId, userId, 'nav.orgSettings', 'see'))) return { ok: false, error: 'forbidden' };
      const r = await this.row(db, orgId);
      return {
        ok: true,
        settings: {
          smtpHost: r?.smtp_host ?? '', smtpPort: r?.smtp_port ?? null, smtpSecure: !!r?.smtp_secure, smtpUser: r?.smtp_user ?? '',
          hasPassword: r?.smtp_password != null, fromAddress: r?.from_address ?? '', fromName: r?.from_name ?? '', useOwn: !!r?.use_own,
          ownDailyLimit: r?.own_daily_limit ?? null,
        },
        status: await this.outbox.status(db, orgId),
        /** The instance sends bulk mail through its own account (e.g. Amazon SES), not its mailbox. */
        bulkAccount: !!process.env.BULK_SMTP_HOST,
        canEdit: await can(db, orgId, userId, 'nav.orgSettings', 'edit'),
      };
    })) ?? { ok: true, offline: true };
  }

  /** Sets the organization's own account; with `useOwn` its bulk mail goes through it (once it is complete). */
  @Put('organizations/:orgId/mail-settings')
  async set(@Param('orgId') orgId: string, @Body() body: MailSettingsInput, @Req() req: AuthenticatedRequest) {
    return (await runInOrg(this.dbService, orgId, async (db) => {
      const userId = await this.caller(db, req);
      if (!userId || !(await can(db, orgId, userId, 'nav.orgSettings', 'edit'))) return { ok: false, error: 'forbidden' };
      const v = cleanMailSettings(body ?? {});
      if ('error' in v) return { ok: false, error: v.error };
      if (v.smtpPassword !== undefined && !sealingAvailable()) return { ok: false, error: 'sealing-unavailable' };
      if (v.smtpHost) {
        try {
          await publicHost(v.smtpHost);
        } catch {
          return { ok: false, error: 'private-host' };
        }
      }
      const before = await this.row(db, orgId);
      const password = v.smtpPassword !== undefined ? await sealValue(orgId, passwordWhere(orgId), v.smtpPassword) : before?.smtp_password ?? null;
      const next = { smtp_host: v.smtpHost, smtp_port: v.smtpPort, smtp_user: v.smtpUser, smtp_password: password, from_address: v.fromAddress };
      if (v.useOwn && !ownAccountReady({ ...(before ?? {}), ...next } as OrgMailRow)) return { ok: false, error: 'account-incomplete' };
      await db.execute(sql`INSERT INTO organization_mail (organization_id, smtp_host, smtp_port, smtp_secure, smtp_user, smtp_password, from_address, from_name, use_own, own_daily_limit)
        VALUES (${orgId}::uuid, ${v.smtpHost}, ${v.smtpPort}, ${v.smtpSecure}, ${v.smtpUser}, ${password == null ? null : JSON.stringify(password)}::jsonb,
          ${v.fromAddress}, ${v.fromName}, ${v.useOwn}, ${v.ownDailyLimit})
        ON CONFLICT (organization_id) DO UPDATE SET smtp_host = EXCLUDED.smtp_host, smtp_port = EXCLUDED.smtp_port, smtp_secure = EXCLUDED.smtp_secure,
          smtp_user = EXCLUDED.smtp_user, smtp_password = EXCLUDED.smtp_password, from_address = EXCLUDED.from_address, from_name = EXCLUDED.from_name,
          use_own = EXCLUDED.use_own, own_daily_limit = EXCLUDED.own_daily_limit`);
      // What changed, never a value (the account's host and user are the organization's business).
      void this.audit.record(orgId, userId, 'mail.settings', 'organization', orgId, { useOwn: v.useOwn }).catch(() => {});
      return { ok: true };
    })) ?? { ok: true, offline: true };
  }

  /** Tries the stored account: connects and logs in, sends nothing; only the error's code comes back. */
  @Post('organizations/:orgId/mail-settings/test')
  async test(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    return (await runInOrg(this.dbService, orgId, async (db) => {
      const userId = await this.caller(db, req);
      if (!userId || !(await can(db, orgId, userId, 'nav.orgSettings', 'edit'))) return { ok: false, error: 'forbidden' };
      const r = await this.row(db, orgId);
      if (!ownAccountReady(r)) return { ok: false, error: 'account-incomplete' };
      try {
        await publicHost(r!.smtp_host!);
      } catch {
        return { ok: false, error: 'private-host' };
      }
      const pass = await readValue<string>(orgId, passwordWhere(orgId), r!.smtp_password).catch(() => null);
      if (pass === null) return { ok: false, error: 'password-unreadable' };
      const failed = await verifyAccount({ host: r!.smtp_host!, port: r!.smtp_port!, secure: r!.smtp_secure, auth: { user: r!.smtp_user!, pass }, from: r!.from_address! });
      return failed ? { ok: false, error: 'connection-failed', code: failed } : { ok: true };
    })) ?? { ok: true, offline: true };
  }

  /** How the organization's bulk mail stands (counts only): every member, e.g. on the club's mailing page. */
  @Get('organizations/:orgId/mail-status')
  async status(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    if (!UUID.test(orgId)) return { ok: false, error: 'forbidden' };
    return (await runInOrg(this.dbService, orgId, async (db) => {
      const userId = await this.caller(db, req);
      if (!userId || !(await isOrgMember(db, orgId, userId))) return { ok: false, error: 'forbidden' };
      return { ok: true, status: await this.outbox.status(db, orgId) };
    })) ?? { ok: true, offline: true };
  }

  /**
   * The operator's overview (Super Admin -> E-Mail-Versand): the instance's limits and, per organization, its limit and
   * what went out in the last 24 hours, what waits, what failed (counts only).
   */
  @Get('operator/mail')
  async overview(@Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true, organizations: [] };
    const userId = await this.caller(db, req);
    if (!userId || !(await isOperator(db, userId))) return { ok: false, error: 'forbidden' };
    const since = new Date(Date.now() - 24 * 3600_000).toISOString(); // real time: a sending queue
    const rows = (await db.execute(sql`SELECT o.id, o.name, o.slug::text AS slug, m.shared_daily_limit AS "sharedDailyLimit", COALESCE(m.use_own, false) AS "useOwn",
        COALESCE(SUM(x.recipients) FILTER (WHERE x.status = 'sent' AND x.channel = 'shared' AND x.sent_at > ${since}::timestamptz), 0)::int AS "sentShared",
        COALESCE(SUM(x.recipients) FILTER (WHERE x.status = 'sent' AND x.channel = 'own' AND x.sent_at > ${since}::timestamptz), 0)::int AS "sentOwn",
        COALESCE(SUM(x.recipients) FILTER (WHERE x.status = 'pending'), 0)::int AS waiting,
        COUNT(x.id) FILTER (WHERE x.status = 'failed')::int AS failed
      FROM organizations o LEFT JOIN organization_mail m ON m.organization_id = o.id LEFT JOIN mail_outbox x ON x.organization_id = o.id
      WHERE o.id <> ${OPERATOR_ORG_ID}
      GROUP BY o.id, o.name, o.slug, m.shared_daily_limit, m.use_own ORDER BY o.name`)).rows;
    const limits = mailLimits();
    return { ok: true, limits, bulkAccount: !!process.env.BULK_SMTP_HOST, organizations: rows };
  }

  /** The operator's limit for one organization over the instance's sender (null: the instance's default). */
  @Put('operator/organizations/:orgId/mail-limit')
  async setLimit(@Param('orgId') orgId: string, @Body() body: { sharedDailyLimit?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true };
    const userId = await this.caller(db, req);
    if (!userId || !(await isOperator(db, userId))) return { ok: false, error: 'forbidden' };
    if (!UUID.test(orgId)) return { ok: false, error: 'not-found' };
    const raw = body?.sharedDailyLimit;
    const limit = raw === null || raw === '' || raw === undefined ? null : Number(raw);
    if (limit !== null && !(Number.isInteger(limit) && limit >= 0 && limit <= 100000)) return { ok: false, error: 'invalid-limit' };
    const [org] = (await db.execute(sql`SELECT id FROM organizations WHERE id = ${orgId}::uuid`)).rows;
    if (!org) return { ok: false, error: 'not-found' };
    await db.execute(sql`INSERT INTO organization_mail (organization_id, shared_daily_limit) VALUES (${orgId}::uuid, ${limit})
      ON CONFLICT (organization_id) DO UPDATE SET shared_daily_limit = EXCLUDED.shared_daily_limit`);
    void this.audit.record(orgId, userId, 'mail.limit', 'organization', orgId, { sharedDailyLimit: limit }).catch(() => {});
    return { ok: true, sharedDailyLimit: limit };
  }
}
