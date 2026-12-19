import { Controller, Get, Param, Req } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { callerUserId, can } from './access';
import { DbService, runInOrg, type Db } from './db.service';
import type { AuthenticatedRequest } from './jwt.guard';
import { SentMailService } from './sent-mail.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OBJECT = 'nav.sentMails';
/** The newest mails listed; older ones go after 365 days anyway. */
export const SENT_MAILS_LISTED = 500;

interface Row { id: string; recipients: string[]; bulk: boolean; status: 'sent' | 'failed'; error: string | null; payload: unknown; sent_at: string }

/**
 * The sent-mail record (docs/dev/FEATURES.md "Sent mail", sent-mail.service.ts): who holds nav.sentMails `see` reads
 * every mail the organization sent, newest first, and each one's text (links and codes removed when it was recorded).
 * Read only: nothing here changes or sends a mail.
 */
@Controller()
export class SentMailController {
  constructor(private readonly dbService: DbService, private readonly sent: SentMailService) {}

  private async allowed(db: Db, orgId: string, req: AuthenticatedRequest): Promise<boolean> {
    const userId = req.user ? await callerUserId(db, req.user) : null;
    return !!userId && (await can(db, orgId, userId, OBJECT, 'see'));
  }

  /** The newest mails (at most 500): when, to whom, from, subject, sent or failed, and the start of the text. */
  @Get('organizations/:orgId/sent-mails')
  async list(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    if (!UUID.test(orgId)) return { ok: false, error: 'forbidden' };
    return (await runInOrg(this.dbService, orgId, async (db) => {
      if (!(await this.allowed(db, orgId, req))) return { ok: false, error: 'forbidden' };
      const rows = (await db.execute(sql`SELECT id, recipients, bulk, status, error, payload, sent_at FROM sent_mails
        WHERE organization_id = ${orgId}::uuid ORDER BY sent_at DESC, id LIMIT ${SENT_MAILS_LISTED}`)).rows as unknown as Row[];
      const mails = await Promise.all(rows.map(async (r) => {
        const m = await this.sent.open(orgId, r.id, r.payload).catch(() => null);
        return {
          id: r.id, to: r.recipients, bulk: r.bulk, status: r.status, error: r.error, at: new Date(r.sent_at).toISOString(),
          from: m?.from ?? '', subject: m?.subject ?? '', snippet: (m?.text ?? '').replace(/\s+/g, ' ').slice(0, 140),
          attachments: m?.attachments.length ?? 0,
        };
      }));
      return { ok: true, mails, more: rows.length === SENT_MAILS_LISTED };
    })) ?? { ok: true, offline: true, mails: [], more: false };
  }

  /** One mail: its text, Cc, reply address and attachments' names. */
  @Get('organizations/:orgId/sent-mails/:id')
  async one(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    if (!UUID.test(orgId) || !UUID.test(id)) return { ok: false, error: 'not-found' };
    return (await runInOrg(this.dbService, orgId, async (db) => {
      if (!(await this.allowed(db, orgId, req))) return { ok: false, error: 'forbidden' };
      const [r] = (await db.execute(sql`SELECT id, recipients, bulk, status, error, payload, sent_at FROM sent_mails
        WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid`)).rows as unknown as Row[];
      if (!r) return { ok: false, error: 'not-found' };
      const m = await this.sent.open(orgId, r.id, r.payload);
      return {
        ok: true,
        mail: { id: r.id, to: r.recipients, bulk: r.bulk, status: r.status, error: r.error, at: new Date(r.sent_at).toISOString(), ...m },
      };
    })) ?? { ok: true, offline: true };
  }
}
