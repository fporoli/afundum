import { Injectable, Logger, Optional, type OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { ParsedMail } from 'mailparser';
import { can } from './access';
import { sqlNow } from './clock';
import { DbService, runAsSystem, type Db } from './db.service';
import { htmlToText } from './demo.controller';
import { instanceTag } from './ical';
import { JobsService } from './jobs.service';
import { sendMail } from './mailer';
import { mailReaders } from './sent-mail.service';
import { NotificationsService } from './notifications.service';
import { readValue, sealValue } from './sealed';

/**
 * Incoming mail (docs/dev/FEATURES.md "Incoming mail", changeset 213): a mail to the organization's address on this
 * instance (info+<instance>_<slug>@…) that is no calendar answer is handed here by the mailbox reader
 * (event-inbox.service.ts), kept sealed, and forwarded to the people the organization chose (none chosen: who holds
 * nav.sentMails), its answers going straight to the sender. An automatic reply is kept but never forwarded; a mail the
 * mailbox marked as spam is dropped; at most 200 a day per organization. Kept 365 days (real time). Its content is
 * never logged.
 */

const KEEP_MS = 365 * 24 * 3600_000;
/** The most mails an organization takes in a day; beyond, they are dropped (a flood, a loop). */
export const RECEIVED_PER_DAY = 200;
/** The most people one mail is forwarded to. */
export const FORWARD_MAX = 10;
/** The longest text kept. */
export const MAX_RECEIVED_TEXT = 50_000;
/** Attachments forwarded only up to this size in all; above, the forward says they are left out. */
export const FORWARD_ATTACHMENT_BYTES = 10 * 1024 * 1024;

/** A received mail as kept. */
export interface ReceivedMail {
  from: string;
  fromName: string;
  subject: string;
  text: string;
  cc: string[];
  attachments: { filename: string; bytes: number }[];
}

export const receivedWhere = (id: string) => ({ table: 'received_mails', id });

/** The value of a header as text (mailparser gives strings, objects or lists). */
function headerText(mail: Pick<ParsedMail, 'headers'>, name: string): string {
  const v = mail.headers.get(name);
  const one = (x: unknown) => (typeof x === 'object' && x && 'value' in x ? String((x as { value: unknown }).value) : String(x ?? ''));
  return (Array.isArray(v) ? v.map(one).join(' ') : one(v)).trim();
}

/** The mailbox's spam filter marked it (X-Spam-Flag: YES, X-Spam-Status: Yes…). */
export function isSpam(mail: Pick<ParsedMail, 'headers'>): boolean {
  return /^yes\b/i.test(headerText(mail, 'x-spam-flag')) || /^yes\b/i.test(headerText(mail, 'x-spam-status'));
}

/** An automatic mail (an absence notice, a delivery report, a list's): kept, never forwarded, so no two mailboxes loop. */
export function isAutomatic(mail: Pick<ParsedMail, 'headers'>): boolean {
  const submitted = headerText(mail, 'auto-submitted').toLowerCase();
  if (submitted && submitted !== 'no') return true;
  if (/^(bulk|junk|list|auto_reply)$/i.test(headerText(mail, 'precedence'))) return true;
  return !!headerText(mail, 'x-autoreply') || !!headerText(mail, 'x-autorespond');
}

/** What is kept of a parsed mail: its text (an HTML mail's as text), at most 50,000 characters; attachments by name and size. */
export function keptMail(mail: Pick<ParsedMail, 'from' | 'subject' | 'text' | 'html' | 'cc' | 'attachments'>): ReceivedMail {
  const sender = mail.from?.value[0];
  const ccList = (Array.isArray(mail.cc) ? mail.cc : mail.cc ? [mail.cc] : []).flatMap((a) => a.value.map((v) => (v.address ?? '').toLowerCase())).filter(Boolean);
  const text = (mail.text?.trim() || (typeof mail.html === 'string' ? htmlToText(mail.html) : '')).slice(0, MAX_RECEIVED_TEXT);
  return {
    from: (sender?.address ?? '').toLowerCase().slice(0, 320),
    fromName: (sender?.name ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200),
    subject: (mail.subject ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 500),
    text,
    cc: ccList,
    attachments: (mail.attachments ?? []).filter((a) => a.contentDisposition !== 'inline' || a.filename).map((a) => ({ filename: a.filename || 'attachment', bytes: a.size ?? a.content.length })),
  };
}

const FORWARD_TEXT = {
  en: { head: 'A mail to {{address}} from {{sender}}. Reply to answer the sender.', left: 'Its attachments are too large to forward; they are left out.' },
  de: { head: 'Eine E-Mail an {{address}} von {{sender}}. Antworte, um dem Absender zu antworten.', left: 'Die Anhänge sind zu gross zum Weiterleiten und fehlen hier.' },
  fr: { head: "Un e-mail à {{address}} de {{sender}}. Répondez pour répondre à l'expéditeur.", left: 'Les pièces jointes sont trop grandes pour être transférées ; elles manquent ici.' },
  it: { head: "Un'e-mail a {{address}} da {{sender}}. Rispondi per rispondere al mittente.", left: 'Gli allegati sono troppo grandi per essere inoltrati e mancano qui.' },
} as const;

/** The forward's text in the reader's language: who wrote to which address, then the mail. */
export function forwardText(locale: string, address: string, mail: ReceivedMail, attachmentsLeftOut: boolean): string {
  const tx = FORWARD_TEXT[(locale.slice(0, 2) as keyof typeof FORWARD_TEXT)] ?? FORWARD_TEXT.en;
  const sender = mail.fromName ? `${mail.fromName} <${mail.from}>` : mail.from;
  const head = tx.head.replace('{{address}}', address).replace('{{sender}}', sender);
  return `${head}\n${attachmentsLeftOut ? `${tx.left}\n` : ''}\n${'-'.repeat(40)}\n\n${mail.text}`;
}

/** The longest answer written in the app. */
export const MAX_REPLY_TEXT = 20_000;

/** An answer's subject: `Re: ` before the mail's, once. */
export function replySubject(subject: string): string {
  const s = subject.trim();
  return /^(re|aw|antw|r|rif|ré)\s*:/i.test(s) ? s : `Re: ${s || '(-)'}`;
}

const QUOTE_HEAD = {
  en: 'On {{date}}, {{sender}} wrote:',
  de: 'Am {{date}} schrieb {{sender}}:',
  fr: 'Le {{date}}, {{sender}} a écrit :',
  it: 'Il {{date}} {{sender}} ha scritto:',
} as const;

/**
 * An answer's text: what was written, then the mail quoted (`> ` before each line), headed by who wrote it when, in
 * the writer's language; `date` as the organization writes it.
 */
export function replyText(locale: string, written: string, mail: { from: string; fromName: string; text: string }, date: string): string {
  const head = (QUOTE_HEAD[(locale.slice(0, 2) as keyof typeof QUOTE_HEAD)] ?? QUOTE_HEAD.en)
    .replace('{{date}}', date).replace('{{sender}}', mail.fromName ? `${mail.fromName} <${mail.from}>` : mail.from);
  const quoted = mail.text.replace(/\s+$/, '').split('\n').map((l) => (l.startsWith('>') ? `>${l}` : `> ${l}`)).join('\n');
  return `${written.replace(/\s+$/, '')}\n\n${head}\n${quoted}\n`;
}

/** Whether an address is one of this instance's organization mailboxes (never forwarded to: it would loop). */
export function isInstanceMailbox(address: string, env: NodeJS.ProcessEnv = process.env): boolean {
  return address.toLowerCase().includes(`+${instanceTag(env)}_`);
}

@Injectable()
export class ReceivedMailService implements OnModuleInit {
  private readonly log = new Logger('ReceivedMail');

  constructor(
    private readonly db: DbService,
    @Optional() private readonly jobs?: JobsService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  /** The open Eingang tabs reload (live `received_mails`), e.g. after a mail was answered. */
  async announce(orgId: string, id: string): Promise<void> {
    const readers = await runAsSystem(this.db, (db) => mailReaders(db, orgId)).catch(() => null);
    if (readers?.length) this.notifications?.changed(readers.map((r) => r.id), 'received_mails', id);
  }

  onModuleInit(): void {
    this.jobs?.register({ name: 'core.receivedMails', everyMs: 24 * 3600_000, run: () => this.forget() });
  }

  /**
   * Takes one mail to the organization's address: kept and forwarded; 'dropped' when spam or over the day's limit.
   * `address`: the organization's address it came to (named in the forward).
   */
  async receive(orgId: string, address: string, mail: ParsedMail): Promise<'kept' | 'dropped'> {
    if (isSpam(mail)) return 'dropped';
    const kept = keptMail(mail);
    if (!kept.from || isInstanceMailbox(kept.from)) return 'dropped';
    const outcome = await runAsSystem(this.db, async (db) => {
      const since = new Date(Date.now() - 24 * 3600_000).toISOString(); // real time: a flood's limit
      const [c] = (await db.execute(sql`SELECT COUNT(*)::int AS n FROM received_mails WHERE organization_id = ${orgId}::uuid AND received_at > ${since}::timestamptz`)).rows as { n: number }[];
      if ((c?.n ?? 0) >= RECEIVED_PER_DAY) return null;
      const id = randomUUID();
      const payload = (await sealValue(orgId, receivedWhere(id), kept)) ?? kept;
      const at = new Date().toISOString(); // real time: when a mail came
      await db.execute(sql`INSERT INTO received_mails (id, organization_id, from_address, payload, received_at)
        VALUES (${id}::uuid, ${orgId}::uuid, ${kept.from}, ${JSON.stringify(payload)}::jsonb, ${at}::timestamptz)`);
      const readers = await this.holders(db, orgId);
      const forwardTo = isAutomatic(mail) ? [] : await this.forwardees(db, orgId, readers);
      return { id, readers, forwardTo };
    });
    if (!outcome) {
      this.log.warn(`organization ${orgId}: incoming mail dropped, ${RECEIVED_PER_DAY} in a day reached`);
      return 'dropped';
    }
    const reached: string[] = [];
    if (outcome.forwardTo.length) {
      const [org] = (await runAsSystem(this.db, (db) => db.execute(sql`SELECT name FROM organizations WHERE id = ${orgId}::uuid`)))?.rows as { name: string }[] ?? [];
      const total = mail.attachments.reduce((n, a) => n + a.content.length, 0);
      const attachments = total <= FORWARD_ATTACHMENT_BYTES
        ? mail.attachments.filter((a) => a.contentDisposition !== 'inline' || a.filename).map((a) => ({ filename: a.filename || 'attachment', content: a.content, contentType: a.contentType }))
        : [];
      for (const p of outcome.forwardTo) {
        try {
          await sendMail({
            to: p.email, subject: kept.subject || '(-)', text: forwardText(p.locale, address, kept, total > FORWARD_ATTACHMENT_BYTES),
            replyTo: kept.fromName ? `"${kept.fromName.replace(/"/g, "'")}" <${kept.from}>` : kept.from,
            fromName: `${kept.fromName || kept.from} via ${org?.name ?? ''}`.trim(),
            attachments, organizationId: orgId,
          }, 30_000);
          reached.push(p.id);
        } catch {
          // The relay refused: the mail is kept, its page names who got it.
        }
      }
    }
    const forwardedTo = reached.length ? sql`ARRAY[${sql.join(reached.map((u) => sql`${u}::uuid`), sql`, `)}]::uuid[]` : sql`'{}'::uuid[]`;
    await runAsSystem(this.db, (db) => db.execute(sql`UPDATE received_mails SET forwarded = ${reached.length}, forwarded_to = ${forwardedTo} WHERE id = ${outcome.id}::uuid`));
    this.notifications?.changed(outcome.readers.map((r) => r.id), 'received_mails', outcome.id);
    return 'kept';
  }

  /** Who reads the organization's mail: its active members holding nav.sentMails. */
  async holders(db: Db, orgId: string): Promise<{ id: string; email: string; locale: string }[]> {
    return mailReaders(db, orgId);
  }


  /** Whom the mail goes to: the people chosen (still active members), else who reads it; never a mailbox of this instance. */
  private async forwardees(db: Db, orgId: string, readers: { id: string; email: string; locale: string }[]) {
    const [row] = (await db.execute(sql`SELECT inbox_forward_to FROM organization_mail WHERE organization_id = ${orgId}::uuid`)).rows as { inbox_forward_to: string[] | null }[];
    const chosen = row?.inbox_forward_to ?? null;
    const people = chosen === null ? readers : chosen.length === 0 ? [] : (await db.execute(sql`
      SELECT u.id, lower(u.email::text) AS email, u.locale FROM organization_memberships m JOIN users u ON u.id = m.user_id AND u.status = 'active'
      WHERE m.organization_id = ${orgId}::uuid AND m.status = 'active' AND (m.exit_at IS NULL OR m.exit_at > ${sqlNow()})
        AND u.id IN (${sql.join(chosen.map((c) => sql`${c}::uuid`), sql`, `)})`)).rows as { id: string; email: string; locale: string }[];
    return people.filter((p) => p.email && !isInstanceMailbox(p.email)).slice(0, FORWARD_MAX);
  }

  /** A received mail's content (after the caller's access check). */
  async open(orgId: string, id: string, payload: unknown): Promise<ReceivedMail> {
    return readValue<ReceivedMail>(orgId, receivedWhere(id), payload);
  }

  /** Forgets what came more than 365 days ago. */
  async forget(now = Date.now()): Promise<number> { // real time: a record of what came
    const gone = await runAsSystem(this.db, async (db) =>
      (await db.execute(sql`DELETE FROM received_mails WHERE received_at < ${new Date(now - KEEP_MS).toISOString()}::timestamptz RETURNING id`)).rows.length);
    return gone ?? 0;
  }
}
