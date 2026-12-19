import { Body, Controller, Delete, Get, Param, Post, Put, Req } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AuditService } from './audit.service';
import { callerUserId, can } from './access';
import { sqlNow } from './clock';
import { DbService, runInOrg, type Db } from './db.service';
import { eventsMailbox } from './ical';
import type { AuthenticatedRequest } from './jwt.guard';
import { orgTimeZone } from './country';
import { sendMail } from './mailer';
import { FORWARD_MAX, MAX_REPLY_TEXT, ReceivedMailService, isInstanceMailbox, replySubject, replyText } from './received-mail.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OBJECT = 'nav.sentMails';
/** The newest mails listed. */
export const RECEIVED_LISTED = 500;

interface Row { id: string; from_address: string; forwarded: number; forwarded_names: string[] | null; replied_name: string | null; replied_at: string | null; payload: unknown; received_at: string }

/** The names of whom a mail was forwarded to (215; null for older mails, which keep only the count). */
const FORWARDED_NAMES = sql`(SELECT array_agg(u.display_name ORDER BY u.display_name) FROM users u WHERE u.id = ANY(r.forwarded_to)) AS forwarded_names,
  (SELECT u.display_name FROM users u WHERE u.id = r.replied_by) AS replied_name, r.replied_at`;

/** Who answered a mail in the app and when (216), as the page shows it. */
const replied = (r: Row) => (r.replied_at ? { repliedBy: r.replied_name ?? '', repliedAt: new Date(r.replied_at).toISOString() } : { repliedBy: null, repliedAt: null });

/**
 * Incoming mail (docs/dev/FEATURES.md "Incoming mail", received-mail.service.ts): who holds nav.sentMails `see` reads
 * what came to the organization's address, its address and whom it goes to; `edit` also chooses them, answers a mail
 * and deletes one (spam). The audit log says that the choice changed or a mail was answered or deleted, never whom or what.
 */
@Controller()
export class ReceivedMailController {
  constructor(private readonly dbService: DbService, private readonly received: ReceivedMailService, private readonly audit: AuditService) {}

  private async who(db: Db, orgId: string, req: AuthenticatedRequest) {
    const userId = req.user ? await callerUserId(db, req.user) : null;
    if (!userId || !(await can(db, orgId, userId, OBJECT, 'see'))) return null;
    return { userId, canEdit: await can(db, orgId, userId, OBJECT, 'edit') };
  }

  /** The address, whom mail goes to (and, for who may choose, the members to choose from), and the newest mails. */
  @Get('organizations/:orgId/received-mails')
  async list(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    if (!UUID.test(orgId)) return { ok: false, error: 'forbidden' };
    return (await runInOrg(this.dbService, orgId, async (db) => {
      const me = await this.who(db, orgId, req);
      if (!me) return { ok: false, error: 'forbidden' };
      const [org] = (await db.execute(sql`SELECT o.slug::text AS slug, m.inbox_forward_to FROM organizations o
        LEFT JOIN organization_mail m ON m.organization_id = o.id WHERE o.id = ${orgId}::uuid`)).rows as { slug: string; inbox_forward_to: string[] | null }[];
      const readers = await this.received.holders(db, orgId);
      const members = me.canEdit ? (await db.execute(sql`SELECT u.id, u.display_name AS name, lower(u.email::text) AS email
        FROM organization_memberships m JOIN users u ON u.id = m.user_id AND u.status = 'active'
        WHERE m.organization_id = ${orgId}::uuid AND m.status = 'active' AND (m.exit_at IS NULL OR m.exit_at > ${sqlNow()})
        ORDER BY u.display_name`)).rows as { id: string; name: string; email: string }[] : [];
      const rows = (await db.execute(sql`SELECT r.id, r.from_address, r.forwarded, ${FORWARDED_NAMES}, r.payload, r.received_at FROM received_mails r
        WHERE r.organization_id = ${orgId}::uuid ORDER BY r.received_at DESC, r.id LIMIT ${RECEIVED_LISTED}`)).rows as unknown as Row[];
      const mails = await Promise.all(rows.map(async (r) => {
        const m = await this.received.open(orgId, r.id, r.payload).catch(() => null);
        return {
          id: r.id, from: r.from_address, fromName: m?.fromName ?? '', subject: m?.subject ?? '', forwarded: r.forwarded, forwardedTo: r.forwarded_names ?? null, ...replied(r),
          at: new Date(r.received_at).toISOString(), snippet: (m?.text ?? '').replace(/\s+/g, ' ').slice(0, 140), attachments: m?.attachments.length ?? 0,
        };
      }));
      return {
        ok: true, address: org ? eventsMailbox(org.slug) : null, canEdit: me.canEdit,
        forwardTo: org?.inbox_forward_to ?? null, readers: readers.map((r) => r.id), members, forwardMax: FORWARD_MAX,
        mails, more: rows.length === RECEIVED_LISTED,
      };
    })) ?? { ok: true, offline: true, address: null, canEdit: false, forwardTo: null, readers: [], members: [], forwardMax: FORWARD_MAX, mails: [], more: false };
  }

  /** Whom incoming mail goes to: members of the organization (at most 10), `null` who reads it, `[]` nobody. */
  @Put('organizations/:orgId/received-mails/forward')
  async setForward(@Param('orgId') orgId: string, @Body() body: { forwardTo?: unknown }, @Req() req: AuthenticatedRequest) {
    if (!UUID.test(orgId)) return { ok: false, error: 'forbidden' };
    return (await runInOrg(this.dbService, orgId, async (db) => {
      const me = await this.who(db, orgId, req);
      if (!me?.canEdit) return { ok: false, error: 'forbidden' };
      const raw = body?.forwardTo;
      let ids: string[] | null = null;
      if (raw !== null) {
        if (!Array.isArray(raw) || raw.some((x) => typeof x !== 'string' || !UUID.test(x))) return { ok: false, error: 'invalid-input' };
        ids = [...new Set(raw as string[])];
        if (ids.length > FORWARD_MAX) return { ok: false, error: 'invalid-input' };
        if (ids.length) {
          const found = (await db.execute(sql`SELECT m.user_id::text AS id FROM organization_memberships m
            WHERE m.organization_id = ${orgId}::uuid AND m.status = 'active' AND m.user_id IN (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})`)).rows as { id: string }[];
          if (found.length !== ids.length) return { ok: false, error: 'invalid-input' };
        }
      }
      const value = ids === null ? sql`NULL` : sql`ARRAY[${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)}]::uuid[]`;
      await db.execute(sql`INSERT INTO organization_mail (organization_id, inbox_forward_to) VALUES (${orgId}::uuid, ${value})
        ON CONFLICT (organization_id) DO UPDATE SET inbox_forward_to = EXCLUDED.inbox_forward_to`);
      void this.audit.record(orgId, me.userId, 'mail.inbox-forward', 'organization', orgId, {}).catch(() => {});
      return { ok: true, forwardTo: ids };
    })) ?? { ok: true, offline: true };
  }

  /** One mail: its text, Cc and attachments' names. */
  @Get('organizations/:orgId/received-mails/:id')
  async one(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    if (!UUID.test(orgId) || !UUID.test(id)) return { ok: false, error: 'not-found' };
    return (await runInOrg(this.dbService, orgId, async (db) => {
      if (!(await this.who(db, orgId, req))) return { ok: false, error: 'forbidden' };
      const r = await this.row(db, orgId, id);
      if (!r) return { ok: false, error: 'not-found' };
      const m = await this.received.open(orgId, r.id, r.payload);
      return { ok: true, mail: { id: r.id, forwarded: r.forwarded, forwardedTo: r.forwarded_names ?? null, ...replied(r), at: new Date(r.received_at).toISOString(), ...m } };
    })) ?? { ok: true, offline: true };
  }

  /**
   * Answers a mail from the app, for who may edit (nav.sentMails `edit`): to its sender, in the organization's name,
   * its answers going to the organization's address (back into Eingang); the text written, then the mail quoted. It is
   * recorded under Gesendet as any mail of the organization, and the mail shows who answered it when. The audit log
   * says that it was answered, never what.
   */
  @Post('organizations/:orgId/received-mails/:id/reply')
  async reply(@Param('orgId') orgId: string, @Param('id') id: string, @Body() body: { text?: unknown }, @Req() req: AuthenticatedRequest) {
    if (!UUID.test(orgId) || !UUID.test(id)) return { ok: false, error: 'not-found' };
    const written = typeof body?.text === 'string' ? body.text.trim() : '';
    if (!written || written.length > MAX_REPLY_TEXT) return { ok: false, error: 'invalid-input' };
    const prepared = await runInOrg(this.dbService, orgId, async (db) => {
      const me = await this.who(db, orgId, req);
      if (!me?.canEdit) return { ok: false as const, error: 'forbidden' };
      const r = await this.row(db, orgId, id);
      if (!r) return { ok: false as const, error: 'not-found' };
      const m = await this.received.open(orgId, r.id, r.payload);
      // Never to one of this instance's mailboxes (it would come back in).
      if (isInstanceMailbox(m.from)) return { ok: false as const, error: 'invalid-input' };
      const [org] = (await db.execute(sql`SELECT name, slug::text AS slug FROM organizations WHERE id = ${orgId}::uuid`)).rows as { name: string; slug: string }[];
      const [u] = (await db.execute(sql`SELECT locale FROM users WHERE id = ${me.userId}::uuid`)).rows as { locale: string | null }[];
      return { ok: true as const, userId: me.userId, mail: m, receivedAt: r.received_at, org, locale: u?.locale ?? 'de', timeZone: await orgTimeZone(db, orgId) };
    });
    if (!prepared) return { ok: true, offline: true };
    if (!prepared.ok) return prepared;
    const { mail, org, locale } = prepared;
    const date = new Intl.DateTimeFormat(`${locale.slice(0, 2)}-CH`, { dateStyle: 'short', timeStyle: 'short', timeZone: prepared.timeZone }).format(new Date(prepared.receivedAt));
    try {
      // Outside the transaction (the relay may take seconds); recorded under Gesendet by sendMail.
      await sendMail({
        to: mail.from, subject: replySubject(mail.subject), text: replyText(locale, written, mail, date),
        fromName: org?.name, replyTo: (org && eventsMailbox(org.slug)) || undefined, organizationId: orgId,
      }, 30_000);
    } catch {
      return { ok: false, error: 'mail-failed' };
    }
    const at = new Date().toISOString(); // real time: a record of what went out, as sent_mails.sent_at
    await runInOrg(this.dbService, orgId, (db) => db.execute(sql`UPDATE received_mails SET replied_by = ${prepared.userId}::uuid, replied_at = ${at}::timestamptz
      WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid`));
    void this.audit.record(orgId, prepared.userId, 'mail.received-reply', 'received_mails', id, {}).catch(() => {});
    void this.received.announce(orgId, id);
    return { ok: true, repliedAt: at };
  }

  /** Deletes a mail (spam, a mistake). */
  @Delete('organizations/:orgId/received-mails/:id')
  async remove(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    if (!UUID.test(orgId) || !UUID.test(id)) return { ok: false, error: 'not-found' };
    return (await runInOrg(this.dbService, orgId, async (db) => {
      const me = await this.who(db, orgId, req);
      if (!me?.canEdit) return { ok: false, error: 'forbidden' };
      const gone = (await db.execute(sql`DELETE FROM received_mails WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid RETURNING id`)).rows.length;
      if (!gone) return { ok: false, error: 'not-found' };
      void this.audit.record(orgId, me.userId, 'mail.received-delete', 'received_mails', id, {}).catch(() => {});
      return { ok: true };
    })) ?? { ok: true, offline: true };
  }

  private async row(db: Db, orgId: string, id: string): Promise<Row | null> {
    const [r] = (await db.execute(sql`SELECT r.id, r.from_address, r.forwarded, ${FORWARDED_NAMES}, r.payload, r.received_at FROM received_mails r
      WHERE r.id = ${id}::uuid AND r.organization_id = ${orgId}::uuid`)).rows as unknown as Row[];
    return r ?? null;
  }
}
