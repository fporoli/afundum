import { Body, Controller, Delete, Get, Param, Put, Req } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AuditService } from './audit.service';
import { callerUserId, can } from './access';
import { sqlNow } from './clock';
import { DbService, runInOrg, type Db } from './db.service';
import { eventsMailbox } from './ical';
import type { AuthenticatedRequest } from './jwt.guard';
import { FORWARD_MAX, ReceivedMailService } from './received-mail.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OBJECT = 'nav.sentMails';
/** The newest mails listed. */
export const RECEIVED_LISTED = 500;

interface Row { id: string; from_address: string; forwarded: number; payload: unknown; received_at: string }

/**
 * Incoming mail (docs/dev/FEATURES.md "Incoming mail", received-mail.service.ts): who holds nav.sentMails `see` reads
 * what came to the organization's address, its address and whom it goes to; `edit` also chooses them and deletes a
 * mail (spam). The audit log says that the choice changed or a mail was deleted, never whom or what.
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
      const rows = (await db.execute(sql`SELECT id, from_address, forwarded, payload, received_at FROM received_mails
        WHERE organization_id = ${orgId}::uuid ORDER BY received_at DESC, id LIMIT ${RECEIVED_LISTED}`)).rows as unknown as Row[];
      const mails = await Promise.all(rows.map(async (r) => {
        const m = await this.received.open(orgId, r.id, r.payload).catch(() => null);
        return {
          id: r.id, from: r.from_address, fromName: m?.fromName ?? '', subject: m?.subject ?? '', forwarded: r.forwarded,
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
      return { ok: true, mail: { id: r.id, forwarded: r.forwarded, at: new Date(r.received_at).toISOString(), ...m } };
    })) ?? { ok: true, offline: true };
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
    const [r] = (await db.execute(sql`SELECT id, from_address, forwarded, payload, received_at FROM received_mails
      WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid`)).rows as unknown as Row[];
    return r ?? null;
  }
}
