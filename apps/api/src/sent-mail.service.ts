import { Injectable, Optional, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { can } from './access';
import { sqlNow } from './clock';
import { DbService, runAsSystem, type Db } from './db.service';
import { htmlToText } from './demo.controller';
import { JobsService } from './jobs.service';
import { NotificationsService } from './notifications.service';
import { setSentMailHandler, type MailOptions, type SentOutcome } from './mailer';
import { readValue, sealValue } from './sealed';
import { addressOf, recipientsOf, withoutLinks } from './test-mailbox';

/**
 * The sent-mail record (docs/dev/FEATURES.md "Sent mail", changeset 211): every mail an organization sent, at once or
 * through the outbox, as it went out or failed for good. Kept sealed, read by who holds nav.sentMails
 * (sent-mail.controller.ts). The text keeps no link and no code (`recordedMail`): a member's personal link, an
 * invitation, a sign-up's code stay with their recipient. Kept 365 days (real time: a record of what went out).
 */

const KEEP_MS = 365 * 24 * 3600_000;
/** The longest text kept; a news mail's is seldom longer. */
export const MAX_RECORDED_TEXT = 20_000;
/** What a removed link or code becomes; the web says why (sentMails.linksRemoved). */
export const REMOVED_LINK = '[…]';

/** A sent mail as recorded. */
export interface RecordedMail {
  from: string;
  subject: string;
  text: string;
  cc: string[];
  replyTo: string | null;
  attachments: { filename: string; bytes: number }[];
}

/** Who reads the organization's mails (nav.sentMails): its active members whose roles let them see them. */
export async function mailReaders(db: Db, orgId: string): Promise<{ id: string; email: string; locale: string }[]> {
  const candidates = (await db.execute(sql`
    SELECT DISTINCT u.id, lower(u.email::text) AS email, u.locale FROM organization_memberships m JOIN users u ON u.id = m.user_id AND u.status = 'active'
    JOIN membership_roles mr ON mr.membership_id = m.id JOIN role_permissions rp ON rp.role_id = mr.role_id
      AND rp.permission_id IN ('nav.sentMails:see:all', 'nav.sentMails:edit:all')
    WHERE m.organization_id = ${orgId}::uuid AND m.status = 'active' AND (m.exit_at IS NULL OR m.exit_at > ${sqlNow()})`)).rows as { id: string; email: string; locale: string }[];
  const out: typeof candidates = [];
  for (const c of candidates) if (await can(db, orgId, c.id, 'nav.sentMails', 'see')) out.push(c);
  return out;
}

export const sentWhere = (id: string) => ({ table: 'sent_mails', id });

/** Who it is from as people read it: the name given, else the address given, else '' (the app). */
export function senderName(m: Pick<MailOptions, 'from' | 'fromName'>): string {
  return m.fromName || (m.from ? m.from.replace(/^"?([^"<]*)"?\s*<.*>$/, '$1').trim() || m.from : '');
}

/** What the record keeps of a mail: no HTML, no attachment's content, no link or code, the text at most 20,000 characters. */
export function recordedMail(m: MailOptions): RecordedMail {
  const text = m.text?.trim() || htmlToText(String(m.html ?? ''));
  return {
    from: senderName(m),
    subject: m.subject,
    text: withoutLinks(text, REMOVED_LINK).slice(0, MAX_RECORDED_TEXT),
    cc: (m.cc ?? []).map(addressOf),
    replyTo: m.replyTo ?? null,
    attachments: (m.attachments ?? []).map((a) => ({ filename: a.filename, bytes: a.content.length })),
  };
}

@Injectable()
export class SentMailService implements OnModuleInit, OnModuleDestroy {
  /** Organizations with a change to push soon: a mailing's mails come one by one, their readers hear once. */
  private readonly pending = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly db: DbService,
    @Optional() private readonly jobs?: JobsService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  onModuleInit(): void {
    setSentMailHandler((orgId, mail, outcome, bulk) => this.record(orgId, mail, outcome, bulk));
    this.jobs?.register({ name: 'core.sentMails', everyMs: 24 * 3600_000, run: () => this.forget() });
  }

  onModuleDestroy(): void {
    setSentMailHandler(null);
    for (const timer of this.pending.values()) clearTimeout(timer);
    this.pending.clear();
  }

  /** Records one mail of the organization as it went out or failed. */
  async record(orgId: string, mail: MailOptions, outcome: SentOutcome, bulk: boolean): Promise<void> {
    const id = randomUUID();
    const kept = recordedMail(mail);
    const payload = (await sealValue(orgId, sentWhere(id), kept)) ?? kept;
    const recipients = recipientsOf(mail);
    const at = new Date().toISOString(); // real time: a record of what went out
    await runAsSystem(this.db, (db) => db.execute(sql`INSERT INTO sent_mails (id, organization_id, recipients, bulk, status, error, payload, sent_at)
      VALUES (${id}::uuid, ${orgId}::uuid, ${sql`ARRAY[${sql.join(recipients.map((r) => sql`${r}`), sql`, `)}]::text[]`}, ${bulk},
        ${outcome.ok ? 'sent' : 'failed'}, ${outcome.ok ? null : outcome.error.slice(0, 60)}, ${JSON.stringify(payload)}::jsonb, ${at}::timestamptz)`));
    this.announce(orgId, id);
  }

  /** The open Sent tab reloads (live `sent_mails`): once for the mails of two seconds (real time: a push, no business time). */
  private announce(orgId: string, id: string): void {
    if (!this.notifications || this.pending.has(orgId)) return;
    const timer = setTimeout(() => {
      this.pending.delete(orgId);
      void runAsSystem(this.db, (db) => mailReaders(db, orgId))
        .then((readers) => { if (readers?.length) this.notifications?.changed(readers.map((r) => r.id), 'sent_mails', id); })
        .catch(() => {});
    }, 2000);
    timer.unref?.();
    this.pending.set(orgId, timer);
  }

  /** A recorded mail's content (after the caller's access check). */
  async open(orgId: string, id: string, payload: unknown): Promise<RecordedMail> {
    return readValue<RecordedMail>(orgId, sentWhere(id), payload);
  }

  /** Forgets what was sent more than 365 days ago. */
  async forget(now = Date.now()): Promise<number> { // real time: a record of what went out
    const gone = await runAsSystem(this.db, async (db) =>
      (await db.execute(sql`DELETE FROM sent_mails WHERE sent_at < ${new Date(now - KEEP_MS).toISOString()}::timestamptz RETURNING id`)).rows.length);
    return gone ?? 0;
  }
}
