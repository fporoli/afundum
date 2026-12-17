import { Injectable, Optional, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { DbService, runAsSystem, type Db } from './db.service';
import { JobsService } from './jobs.service';
import { setHeldMailHandler, type MailOptions } from './mailer';
import { NotificationsService } from './notifications.service';
import { readValue, sealValue } from './sealed';
import { recipientsOf, sendsToCatcher, splitHeld } from './test-mailbox';

/**
 * The test mailbox (docs/dev/FEATURES.md "Test mailbox", changeset 202): an organization's mails to test addresses, and
 * all of them in its test mode, are kept here (sealed) instead of sent (test-mailbox.ts decides which). Its members read
 * those to their address, who holds section.admin.testMailbox all (test-mailbox.controller.ts). Kept 30 days.
 */

const KEEP_MS = 30 * 24 * 3600_000;

/** A held mail as stored: its attachments' bytes as base64. */
export type HeldMail = Omit<MailOptions, 'attachments' | 'bulk' | 'organizationId' | 'release' | 'personalLink'> & {
  attachments?: { filename: string; content: string; contentType?: string }[];
};

export const heldWhere = (id: string) => ({ table: 'test_mails', id });

@Injectable()
export class TestMailboxService implements OnModuleInit, OnModuleDestroy {
  constructor(
    private readonly db: DbService,
    @Optional() private readonly jobs?: JobsService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  onModuleInit(): void {
    setHeldMailHandler((orgId, mail) => this.hold(orgId, mail));
    this.jobs?.register({ name: 'core.testMailbox', everyMs: 6 * 3600_000, run: () => this.forget() });
  }

  onModuleDestroy(): void {
    setHeldMailHandler(null);
  }

  /** Keeps what the organization's mail holds; gives back the mail for the recipients left (null: none). */
  async hold(orgId: string, mail: MailOptions): Promise<MailOptions | null> {
    const outcome = await runAsSystem(this.db, async (db) => {
      const [row] = (await db.execute(sql`SELECT test_mode FROM organization_mail WHERE organization_id = ${orgId}::uuid`)).rows as { test_mode: boolean }[];
      const { held, send } = splitHeld(mail, !!row?.test_mode, !sendsToCatcher());
      if (held) await this.store(db, orgId, held);
      return { send };
    });
    return outcome === null ? mail : outcome.send; // offline: as before
  }

  private async store(db: Db, orgId: string, mail: MailOptions): Promise<void> {
    const { bulk: _bulk, organizationId: _org, release: _release, personalLink, attachments, ...rest } = mail;
    const id = randomUUID();
    const stored: HeldMail = {
      ...rest,
      ...(attachments?.length ? { attachments: attachments.map((a) => ({ filename: a.filename, content: a.content.toString('base64'), contentType: a.contentType })) } : {}),
    };
    const payload = (await sealValue(orgId, heldWhere(id), stored)) ?? stored;
    const recipients = recipientsOf(mail);
    const at = new Date().toISOString(); // real time: a mail kept for a while, as the outbox's
    await db.execute(sql`INSERT INTO test_mails (id, organization_id, recipients, personal_link, payload, held_at)
      VALUES (${id}::uuid, ${orgId}::uuid, ${sql`ARRAY[${sql.join(recipients.map((r) => sql`${r}`), sql`, `)}]::text[]`}, ${!!personalLink},
        ${JSON.stringify(payload)}::jsonb, ${at}::timestamptz)`);
    // Their open mailbox loads again: the recipients who are members here.
    const people = (await db.execute(sql`SELECT u.id FROM users u JOIN organization_memberships m ON m.user_id = u.id AND m.organization_id = ${orgId}::uuid
      WHERE lower(u.email::text) IN (${sql.join(recipients.map((r) => sql`${r}`), sql`, `)})`)).rows as { id: string }[];
    this.notifications?.changed(people.map((p) => p.id), 'test_mails', id);
  }

  /** A held mail's content (after the caller's access check). */
  async open(orgId: string, id: string, payload: unknown): Promise<HeldMail> {
    return readValue<HeldMail>(orgId, heldWhere(id), payload);
  }

  /** Forgets held mails older than 30 days. */
  async forget(now = Date.now()): Promise<number> { // real time: a mail kept for a while
    const gone = await runAsSystem(this.db, async (db) =>
      (await db.execute(sql`DELETE FROM test_mails WHERE held_at < ${new Date(now - KEEP_MS).toISOString()}::timestamptz RETURNING id`)).rows.length);
    return gone ?? 0;
  }
}
