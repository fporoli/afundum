import { Injectable, Logger, Optional, type OnModuleInit } from '@nestjs/common';
import { JobsService } from './jobs.service';
import { sql } from 'drizzle-orm';
import { simpleParser, type AddressObject, type ParsedMail } from 'mailparser';
import { DbService, type Db } from './db.service';
import { eventRights, invitedTo, saveAnswer } from './events.controller';
import { answerOf, eventsMailbox, idOfUid, instanceTag, parseReply, slugOfMailbox } from './ical';
import { ReceivedMailService } from './received-mail.service';
import { VersionsService } from './versions.service';
import { NotificationsService } from './notifications.service';
import { answerCalendarItem, moduleOfUid } from './calendar-items';
import { personsOfEmail, saveGuestAnswer } from './event-audiences';
import { clock, sqlNow } from './clock';
import { PRODUCT } from '@apensum/shared/product';

const TICK_MS = 60 * 1000;

/** Where answers are read: an IMAP mailbox (prod), this instance's Mailpit (every other), or nowhere. */
export type InboxSource = { kind: 'imap'; host: string; port: number; secure: boolean; user: string; pass: string; folder: string; done: string } | { kind: 'mailpit'; url: string } | null;

/**
 * The source from the environment: EVENTS_INBOX `off` = none; IMAP_HOST, IMAP_USER and IMAP_PASSWORD = that mailbox
 * (IMAP_PORT 993, IMAP_SECURE true, IMAP_FOLDER INBOX, IMAP_DONE_FOLDER the product's name); otherwise MAILPIT_URL (the
 * instances' catcher; development's on localhost), as no real mail reaches them.
 */
export function inboxSource(env: NodeJS.ProcessEnv = process.env): InboxSource {
  if ((env.EVENTS_INBOX ?? '').trim() === 'off' || (env.EVENTS_MAILBOX ?? '').trim() === 'off') return null;
  if (env.IMAP_HOST && env.IMAP_USER && env.IMAP_PASSWORD) {
    return {
      kind: 'imap', host: env.IMAP_HOST, port: Number(env.IMAP_PORT) || 993, secure: env.IMAP_SECURE !== 'false',
      user: env.IMAP_USER, pass: env.IMAP_PASSWORD, folder: env.IMAP_FOLDER || 'INBOX', done: env.IMAP_DONE_FOLDER || `${PRODUCT.name}`,
    };
  }
  const url = env.MAILPIT_URL || (instanceTag(env) === 'dev' ? `http://localhost:${env.MAILPIT_UI_PORT || 8025}` : '');
  return url ? { kind: 'mailpit', url: url.replace(/\/$/, '') } : null;
}

/** What became of one mail. */
export type Outcome = 'saved' | 'not-ours' | 'no-reply' | 'unknown-sender' | 'no-event' | 'received';

/** A mail's addresses (To, Cc, Delivered-To and X-Original-To, lower case). */
function recipients(mail: ParsedMail): string[] {
  const list = (a: AddressObject | AddressObject[] | undefined) => (Array.isArray(a) ? a : a ? [a] : []).flatMap((x) => x.value.map((v) => (v.address ?? '').toLowerCase()));
  const header = (name: string) => {
    const v = mail.headers.get(name);
    return (Array.isArray(v) ? v : v ? [v] : []).map((x) => String(typeof x === 'object' && x && 'text' in x ? (x as { text: string }).text : x).replace(/^.*<|>.*$/g, '').trim().toLowerCase());
  };
  return [...list(mail.to), ...list(mail.cc), ...header('delivered-to'), ...header('x-original-to')].filter(Boolean);
}

/** Whether any of a mail's addresses is this instance's mailbox (`+<instance>_` in it, e.g. info+prod_acme@…). */
export function forInstance(addresses: readonly string[], tag = `+${instanceTag()}_`): boolean {
  return addresses.some((a) => a.toLowerCase().includes(tag));
}

/** An address without its plus tag (fporoli+club@gmail.com -> fporoli@gmail.com), as a mail calendar may answer from it. */
export function withoutPlusTag(address: string): string {
  return address.trim().toLowerCase().replace(/\+[^@]*@/, '@');
}

/** How far back the mailbox is read for answers (the IMAP server's own search can't find a part of an address). */
const LOOKBACK_DAYS = 30;

/** The calendar parts of a mail (an attachment or an alternative of type text/calendar). */
function calendars(mail: ParsedMail): string[] {
  return mail.attachments.filter((a) => /^(text|application)\/(calendar|ics)/i.test(a.contentType) || /\.ics$/i.test(a.filename ?? '')).map((a) => a.content.toString('utf8'));
}

/**
 * Answers to Termine by e-mail (docs/dev/FEATURES.md "Events"): every minute the instance's mailbox is read for
 * mails to info+<instance>_<slug>@… (ical.ts); a calendar's answer (iTIP REPLY: accepted, declined, tentative,
 * with its comment as the reason) becomes the sender's yes, no or maybe, as if they had answered in the app: only one
 * the date is for, who may see dates, from the address the invitation went to, while it asks and stands. An answer to
 * the whole series counts for its dates to come. An answer to a module's entry (UID `<module>-…`, e.g. a shift) goes to
 * that module (`calendarAnswers`). Read mails leave the mailbox (Mailpit: deleted; IMAP: moved to
 * IMAP_DONE_FOLDER). A mail that is no calendar answer is the organization's incoming mail (received-mail.service.ts).
 * The mail's content is never logged.
 */
@Injectable()
export class EventInboxService implements OnModuleInit {
  private readonly log = new Logger('EventInbox');
  private running = false;

  constructor(
    private readonly dbService: DbService, private readonly versions: VersionsService, private readonly notifications: NotificationsService,
    @Optional() private readonly jobs?: JobsService,
    @Optional() private readonly received?: ReceivedMailService,
  ) {}

  onModuleInit(): void {
    const source = inboxSource();
    if (!this.dbService.getDb() || !source) return;
    this.log.log(`Answers to Termine read from ${source.kind === 'imap' ? `IMAP ${source.host} (${source.user})` : `Mailpit ${source.url}`}`);
    this.jobs?.register({ name: 'core.eventInbox', everyMs: TICK_MS, run: () => this.run() });
  }

  /** One pass over the mailbox; how many answers were saved. */
  async run(source: InboxSource = inboxSource()): Promise<number> {
    if (!source || this.running || !this.dbService.getDb()) return 0;
    this.running = true;
    try {
      return source.kind === 'imap' ? await this.fromImap(source) : await this.fromMailpit(source.url);
    } finally {
      this.running = false;
    }
  }

  private async fromMailpit(base: string): Promise<number> {
    const tag = `+${instanceTag()}_`;
    const api = async (path: string, init?: RequestInit) => fetch(`${base}/api/v1/${path}`, { ...init, signal: AbortSignal.timeout(10_000) });
    const res = await api(`search?query=${encodeURIComponent(`to:"${tag}"`)}&limit=100`);
    if (!res.ok) return 0;
    const found = ((await res.json()).messages ?? []) as { ID: string }[];
    let saved = 0;
    for (const m of found) {
      const raw = await api(`message/${encodeURIComponent(m.ID)}/raw`);
      if (!raw.ok) continue;
      const outcome = await this.handle(Buffer.from(await raw.arrayBuffer()));
      if (outcome === 'saved') saved++;
      // Whatever it was, it has been read (a mail not for this instance would not have been found).
      await api('messages', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ IDs: [m.ID] }) }).catch(() => undefined);
    }
    return saved;
  }

  private async fromImap(s: Extract<InboxSource, { kind: 'imap' }>): Promise<number> {
    const { ImapFlow } = await import('imapflow');
    const client = new ImapFlow({ host: s.host, port: s.port, secure: s.secure, auth: { user: s.user, pass: s.pass }, logger: false });
    await client.connect();
    let saved = 0;
    try {
      const lock = await client.getMailboxLock(s.folder);
      try {
        // The server's TO search matches whole addresses only (Infomaniak: "+prod_" finds nothing), so the recent mails'
        // addresses are read and this instance's picked here; the rest stays untouched.
        const since = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000); // real time: how far back the mailbox is read
        const recent = (await client.search({ since }, { uid: true })) || [];
        const uids: number[] = [];
        if (recent.length) {
          for await (const m of client.fetch(recent, { envelope: true, headers: ['delivered-to', 'x-original-to'] }, { uid: true })) {
            const addresses = [...(m.envelope?.to ?? []), ...(m.envelope?.cc ?? [])].map((a) => a.address ?? '');
            const headers = m.headers ? m.headers.toString() : '';
            if (forInstance([...addresses, headers])) uids.push(m.uid);
          }
        }
        if (uids.length === 0) return 0;
        const done: number[] = [];
        for await (const msg of client.fetch(uids, { source: true }, { uid: true })) {
          if (!msg.source) continue;
          // Only mails to this instance's tag: the server's TO search is by substring.
          const outcome = await this.handle(msg.source);
          if (outcome === 'saved') saved++;
          if (outcome !== 'not-ours') done.push(msg.uid);
        }
        if (done.length) {
          await client.mailboxCreate(s.done).catch(() => undefined);
          await client.messageMove(done, s.done, { uid: true }).catch(async () => {
            await client.messageFlagsAdd(done, ['\\Seen'], { uid: true }).catch(() => undefined);
          });
        }
      } finally {
        lock.release();
      }
    } finally {
      await client.logout().catch(() => undefined);
    }
    return saved;
  }

  /** One mail: the answers it carries saved for its sender. */
  async handle(source: Buffer | string): Promise<Outcome> {
    const db = this.dbService.getDb();
    if (!db) return 'not-ours';
    const mail = await simpleParser(source);
    const slug = recipients(mail).map((a) => slugOfMailbox(a)).find((x): x is string => !!x);
    if (!slug) return 'not-ours';
    const replies = calendars(mail).flatMap(parseReply);
    if (replies.length === 0) {
      // No calendar answer: a mail to the organization (incoming mail, received-mail.service.ts).
      const orgId = this.received ? await this.orgOf(db, slug) : null;
      const address = eventsMailbox(slug);
      if (!orgId || !address) return 'no-reply';
      await this.received!.receive(orgId, address, mail);
      return 'received';
    }
    const sender = (mail.from?.value[0]?.address ?? '').toLowerCase();
    let saved = false;
    for (const r of replies) {
      // Only one's own answer: the calendar's attendee is the mail's sender.
      if (!sender || withoutPlusTag(r.attendee) !== withoutPlusTag(sender)) continue;
      const answer = answerOf(r.partstat);
      if (!answer) continue;
      const id = idOfUid(r.uid);
      if (id) {
        if (await this.save(db, slug, sender, id, r.recurrenceId, answer, r.comment)) saved = true;
        else if (await this.saveGuest(db, slug, sender, id, r.recurrenceId, answer, r.comment)) saved = true;
        continue;
      }
      // A module's entry (`<module>-<uid>@<product domain>`, e.g. a shift): the module saves it as if given in the app. From an
      // address that is no member's (an invitation forwarded to another mailbox), the module goes by the UID alone.
      const item = moduleOfUid(r.uid);
      const orgId = item ? (await this.memberOf(db, slug, sender))?.orgId ?? (await this.orgOf(db, slug)) : null;
      if (item && orgId) {
        const who = await this.memberOf(db, slug, sender);
        const res = await answerCalendarItem(db, item.module, {
          orgId, userId: who?.userId ?? null, answer, reason: answer === 'yes' ? '' : r.comment.slice(0, 500), via: 'mail', uid: item.rest,
        }, { notifications: this.notifications });
        if (res.ok) saved = true;
      }
    }
    if (saved) return 'saved';
    return (await this.memberOf(db, slug, sender)) ? 'no-event' : 'unknown-sender';
  }

  private async orgOf(db: Db, slug: string): Promise<string | null> {
    const [row] = (await db.execute(sql`SELECT id FROM organizations WHERE slug = ${slug}`)).rows as { id: string }[];
    return row?.id ?? null;
  }

  /**
   * The organization's active member a mail comes from: by its address, else the one member whose address is the same
   * apart from a plus tag (Gmail answers an invitation to fporoli+club@gmail.com from fporoli@gmail.com; both reach
   * the same mailbox). Two members that differ only by their tags: neither (ambiguous).
   */
  private async memberOf(db: Db, slug: string, email: string): Promise<{ orgId: string; userId: string } | null> {
    const rows = (await db.execute(sql`
      SELECT o.id AS org_id, u.id AS user_id, lower(u.email::text) = ${email.toLowerCase()} AS exact FROM organizations o
      JOIN organization_memberships m ON m.organization_id = o.id AND m.status = 'active'
      JOIN users u ON u.id = m.user_id AND u.status = 'active' AND (m.exit_at IS NULL OR m.exit_at > ${sqlNow()})
      WHERE o.slug = ${slug} AND regexp_replace(lower(u.email::text), '[+][^@]*@', '@') = ${withoutPlusTag(email)}`)).rows as { org_id: string; user_id: string; exact: boolean }[];
    const row = rows.find((r) => r.exact) ?? (rows.length === 1 ? rows[0] : undefined);
    return row ? { orgId: row.org_id, userId: row.user_id } : null;
  }

  /** The dates a UID names that take answers: the occurrence, or a series' dates to come. */
  private async answerable(db: Db, orgId: string, uidId: string, recurrenceId: string | null): Promise<{ id: string; teams: string[]; refs: string[] }[]> {
    const now = clock.now().toISOString();
    return (await db.execute(sql`
      SELECT e.id, COALESCE((SELECT array_agg(et.team_id::text) FROM event_teams et WHERE et.event_id = e.id), '{}') AS teams,
        COALESCE((SELECT array_agg(a.ref) FROM event_audiences a WHERE a.event_id = e.id), '{}') AS refs
      FROM events e
      WHERE e.organization_id = ${orgId}::uuid AND (e.id = ${uidId}::uuid OR e.series_id = ${uidId}::uuid)
        AND e.ask_response AND e.cancelled_at IS NULL AND e.mail_invite
        AND (${recurrenceId}::timestamptz IS NULL AND (e.series_id IS NULL OR e.starts_at >= ${now}::timestamptz)
             OR e.original_start = ${recurrenceId}::timestamptz)`)).rows as { id: string; teams: string[]; refs: string[] }[];
  }

  /**
   * An answer from an address that is no member's: the modules' people of that address (a club's members without an
   * account, event-audiences.ts) among those the date is for; each of them answers so (a household's one address
   * answers for all of its people the date is for).
   */
  private async saveGuest(db: Db, slug: string, email: string, uidId: string, recurrenceId: string | null, answer: 'yes' | 'no' | 'maybe', comment: string): Promise<boolean> {
    const orgId = await this.orgOf(db, slug);
    if (!orgId) return false;
    const persons = [...new Set([...(await personsOfEmail(db, orgId, email)), ...(withoutPlusTag(email) !== email.toLowerCase() ? await personsOfEmail(db, orgId, withoutPlusTag(email)) : [])])];
    if (!persons.length) return false;
    const reason = answer === 'yes' ? '' : comment.slice(0, 500);
    let saved = false;
    for (const e of await this.answerable(db, orgId, uidId, recurrenceId)) {
      for (const ref of persons) {
        const res = await saveGuestAnswer(db, orgId, e.id, ref, answer, reason, 'mail');
        if (res.ok) {
          void this.versions.record('event_responses', e.id, 'update_delta', res.userId, { answer, by: 'mail' }).catch(() => {});
          saved = true;
        }
      }
    }
    return saved;
  }

  /** Saves the answer to the date the UID names (a series' occurrence, or its dates to come); whether any was. */
  private async save(db: Db, slug: string, email: string, uidId: string, recurrenceId: string | null, answer: 'yes' | 'no' | 'maybe', comment: string): Promise<boolean> {
    const who = await this.memberOf(db, slug, email);
    if (!who) return false;
    const r = await eventRights(db, who.orgId, who.userId);
    if (!r.see) return false;
    const rows = await this.answerable(db, who.orgId, uidId, recurrenceId);
    const reason = answer === 'yes' ? '' : comment.slice(0, 500);
    let saved = false;
    for (const e of rows) {
      if (!invitedTo(r, e.teams, e.refs)) continue;
      await saveAnswer(db, e.id, who.userId, answer, reason);
      void this.versions.record('event_responses', e.id, 'update_delta', who.userId, { answer, by: 'mail' }).catch(() => {});
      saved = true;
    }
    return saved;
  }
}
