import { Body, Controller, Delete, Get, Param, Post, Put, Query, Req } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AuditService } from './audit.service';
import { callerUserId, can, isOrgMember } from './access';
import { DbService, runInOrg, type Db } from './db.service';
import { htmlToText } from './demo.controller';
import type { AuthenticatedRequest } from './jwt.guard';
import { sendMail } from './mailer';
import { NotificationsService } from './notifications.service';
import { isTestAddress, linksShown, withoutLinks } from './test-mailbox';
import { TestMailboxService, type HeldMail } from './test-mailbox.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OBJECT = 'section.admin.testMailbox';
/** What a hidden personal link becomes; the web shows why (testMailbox.linkHidden). */
export const HIDDEN_LINK = '[…]';

interface Row { id: string; recipients: string[]; personal_link: boolean; payload: unknown; held_at: string }

/**
 * The test mailbox (docs/dev/FEATURES.md "Test mailbox", test-mailbox.service.ts): every member reads the held mails
 * to their own address; who holds section.admin.testMailbox `see` reads all of the organization's, `edit` also
 * switches its test mode. A personal link (an invitation) of a mail to a real address shows only to that address.
 */
@Controller()
export class TestMailboxController {
  constructor(
    private readonly dbService: DbService,
    private readonly mailbox: TestMailboxService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** The caller, their address and what they may here; null when they are no member. */
  private async who(db: Db, orgId: string, req: AuthenticatedRequest) {
    const userId = req.user ? await callerUserId(db, req.user) : null;
    if (!userId || !(await isOrgMember(db, orgId, userId))) return null;
    const [u] = (await db.execute(sql`SELECT lower(email::text) AS email FROM users WHERE id = ${userId}::uuid`)).rows as { email: string }[];
    return {
      userId,
      email: u?.email ?? null,
      seeAll: await can(db, orgId, userId, OBJECT, 'see'),
      canSwitch: await can(db, orgId, userId, OBJECT, 'edit'),
    };
  }

  private mayRead(me: { seeAll: boolean; email: string | null }, row: Pick<Row, 'recipients'>): boolean {
    return me.seeAll || (!!me.email && row.recipients.includes(me.email));
  }

  private async testMode(db: Db, orgId: string): Promise<boolean> {
    const [row] = (await db.execute(sql`SELECT test_mode FROM organization_mail WHERE organization_id = ${orgId}::uuid`)).rows as { test_mode: boolean }[];
    return !!row?.test_mode;
  }

  /**
   * The held mails the caller may read, newest first (at most 100), with the test mode; `summary=1`: only the test mode
   * and how many there are (the banner and the menu entry).
   */
  @Get('organizations/:orgId/test-mailbox')
  async list(@Param('orgId') orgId: string, @Query('summary') summary: string | undefined, @Req() req: AuthenticatedRequest) {
    if (!UUID.test(orgId)) return { ok: false, error: 'forbidden' };
    return (await runInOrg(this.dbService, orgId, async (db) => {
      const me = await this.who(db, orgId, req);
      if (!me) return { ok: false, error: 'forbidden' };
      const mine = me.seeAll ? sql`true` : me.email ? sql`${me.email} = ANY(recipients)` : sql`false`;
      const testMode = await this.testMode(db, orgId);
      const base = { ok: true, testMode, seeAll: me.seeAll, canSwitch: me.canSwitch };
      if (summary === '1') {
        const [c] = (await db.execute(sql`SELECT COUNT(*)::int AS n FROM test_mails WHERE organization_id = ${orgId}::uuid AND ${mine}`)).rows as { n: number }[];
        return { ...base, count: c?.n ?? 0 };
      }
      const rows = (await db.execute(sql`SELECT id, recipients, personal_link, payload, held_at FROM test_mails
        WHERE organization_id = ${orgId}::uuid AND ${mine} ORDER BY held_at DESC, id LIMIT 100`)).rows as unknown as Row[];
      const mails = await Promise.all(rows.map(async (r) => {
        const m = await this.mailbox.open(orgId, r.id, r.payload).catch(() => null);
        const text = m ? (m.text?.trim() || htmlToText(String(m.html ?? ''))) : '';
        const snippet = linksShown(r.recipients, r.personal_link, me.email) ? text : withoutLinks(text, HIDDEN_LINK);
        return { id: r.id, to: r.recipients, subject: m?.subject ?? '', from: senderName(m), at: new Date(r.held_at).toISOString(), snippet: snippet.replace(/\s+/g, ' ').slice(0, 140) };
      }));
      return { ...base, count: mails.length, mails };
    })) ?? { ok: true, offline: true, testMode: false, seeAll: false, canSwitch: false, count: 0, mails: [] };
  }

  /** One held mail: its text (the HTML reduced to text when there is none), a personal link hidden from others. */
  @Get('organizations/:orgId/test-mailbox/:id')
  async one(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    if (!UUID.test(orgId) || !UUID.test(id)) return { ok: false, error: 'not-found' };
    return (await runInOrg(this.dbService, orgId, async (db) => {
      const me = await this.who(db, orgId, req);
      if (!me) return { ok: false, error: 'forbidden' };
      const row = await this.row(db, orgId, id);
      if (!row || !this.mayRead(me, row)) return { ok: false, error: 'not-found' };
      const m = await this.mailbox.open(orgId, row.id, row.payload);
      const shown = linksShown(row.recipients, row.personal_link, me.email);
      const text = m.text?.trim() || htmlToText(String(m.html ?? ''));
      return {
        ok: true,
        mail: {
          id: row.id, from: senderName(m), to: asList(m.to), cc: m.cc ?? [], replyTo: m.replyTo ?? null, subject: m.subject,
          at: new Date(row.held_at).toISOString(), text: shown ? text : withoutLinks(text, HIDDEN_LINK), linksHidden: !shown,
          attachments: (m.attachments ?? []).map((a) => ({ filename: a.filename, bytes: Math.floor((a.content.length * 3) / 4) })),
          /** Real addresses it would reach: "send for real". */
          realRecipients: row.recipients.filter((r) => !isTestAddress(r)).length,
        },
      };
    })) ?? { ok: true, offline: true };
  }

  /** Sends a held mail for real to its real addresses (never to test ones, which nobody receives), then forgets it. */
  @Post('organizations/:orgId/test-mailbox/:id/send')
  async release(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    if (!UUID.test(orgId) || !UUID.test(id)) return { ok: false, error: 'not-found' };
    return (await runInOrg(this.dbService, orgId, async (db) => {
      const me = await this.who(db, orgId, req);
      if (!me) return { ok: false, error: 'forbidden' };
      const row = await this.row(db, orgId, id);
      if (!row || !this.mayRead(me, row)) return { ok: false, error: 'not-found' };
      const m = await this.mailbox.open(orgId, row.id, row.payload);
      const to = asList(m.to).filter((a) => !isTestAddress(a));
      const cc = (m.cc ?? []).filter((a) => !isTestAddress(a));
      if (!to.length && !cc.length) return { ok: false, error: 'test-mail-only-test-addresses' };
      try {
        await sendMail({
          ...m, to: to.length ? to : cc, cc: to.length && cc.length ? cc : undefined, release: true,
          attachments: m.attachments?.map((a) => ({ filename: a.filename, content: Buffer.from(a.content, 'base64'), contentType: a.contentType })),
        }, 20_000);
      } catch {
        return { ok: false, error: 'mail-failed' };
      }
      await db.execute(sql`DELETE FROM test_mails WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid`);
      // That a held mail went out, and to how many; never to whom or what.
      void this.audit.record(orgId, me.userId, 'test-mail.send', 'test_mails', id, { recipients: to.length + cc.length }).catch(() => {});
      return { ok: true };
    })) ?? { ok: true, offline: true };
  }

  /** Deletes a held mail the caller may read. */
  @Delete('organizations/:orgId/test-mailbox/:id')
  async remove(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    if (!UUID.test(orgId) || !UUID.test(id)) return { ok: false, error: 'not-found' };
    return (await runInOrg(this.dbService, orgId, async (db) => {
      const me = await this.who(db, orgId, req);
      if (!me) return { ok: false, error: 'forbidden' };
      const row = await this.row(db, orgId, id);
      if (!row || !this.mayRead(me, row)) return { ok: false, error: 'not-found' };
      await db.execute(sql`DELETE FROM test_mails WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid`);
      return { ok: true };
    })) ?? { ok: true, offline: true };
  }

  /** Switches the organization's test mode: on, none of its mails go out, they land in the test mailbox. */
  @Put('organizations/:orgId/test-mode')
  async setTestMode(@Param('orgId') orgId: string, @Body() body: { on?: unknown }, @Req() req: AuthenticatedRequest) {
    if (!UUID.test(orgId)) return { ok: false, error: 'forbidden' };
    return (await runInOrg(this.dbService, orgId, async (db) => {
      const userId = req.user ? await callerUserId(db, req.user) : null;
      if (!userId || !(await can(db, orgId, userId, OBJECT, 'edit'))) return { ok: false, error: 'forbidden' };
      const on = body?.on === true;
      await db.execute(sql`INSERT INTO organization_mail (organization_id, test_mode) VALUES (${orgId}::uuid, ${on})
        ON CONFLICT (organization_id) DO UPDATE SET test_mode = EXCLUDED.test_mode`);
      void this.audit.record(orgId, userId, 'mail.test-mode', 'organization', orgId, { on }).catch(() => {});
      // Everyone here sees the banner come or go.
      const members = (await db.execute(sql`SELECT user_id::text AS id FROM organization_memberships WHERE organization_id = ${orgId}::uuid AND status = 'active'`)).rows as { id: string }[];
      this.notifications.changed(members.map((m) => m.id), 'test_mails', orgId);
      return { ok: true, testMode: on };
    })) ?? { ok: true, offline: true };
  }

  private async row(db: Db, orgId: string, id: string): Promise<Row | null> {
    const [row] = (await db.execute(sql`SELECT id, recipients, personal_link, payload, held_at FROM test_mails
      WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid`)).rows as unknown as Row[];
    return row ?? null;
  }
}

function asList(to: string | string[] | undefined): string[] {
  return to === undefined ? [] : Array.isArray(to) ? to : [to];
}

/** Who it is from as people read it: the name given, else the address given, else the app. */
function senderName(m: HeldMail | null): string {
  if (!m) return '';
  return m.fromName || (m.from ? m.from.replace(/^"?([^"<]*)"?\s*<.*>$/, '$1').trim() || m.from : '');
}
