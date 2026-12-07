import { Injectable, Logger, Optional, type OnModuleInit } from '@nestjs/common';
import { JobsService } from './jobs.service';
import { createHash, randomBytes } from 'node:crypto';
import { and, asc, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import { OPERATOR_ORG_ID } from '@apensum/shared/operator';
import { appBaseUrl } from './app-url';
import { DbService, type Db } from './db.service';
import { organizations, support_conversations, support_messages, users } from './db/schema';
import { sendMail, type MailOptions } from './mailer';
import { NotificationsGateway } from './notifications.gateway';
import { NotificationsService } from './notifications.service';
import { pushToOperator, type OperatorPush } from './operator-push';
import { PRODUCT } from '@apensum/shared/product';

/**
 * Talking to a person (docs/dev/AI.md "Talking to a person", changeset 138): a question handed over to the instance's
 * operators from a website's chatbot (channel `website`, a plugin's public endpoints) or from the app's assistant
 * (SupportController, `assistant`). Operators answer on Super Admin -> Support; the answer shows in the chat (the
 * visitor's tab asks for it with its token) or in the assistant (live, and a notification), and goes by mail when the
 * person is not there.
 *
 * What leaves Switzerland: nothing. The push to the operator's phone (ntfy) says only that someone wrote, with a link
 * to the conversation on the operator page. A conversation is deleted SUPPORT_RETENTION_DAYS after its last message.
 * The times are real time: people writing to each other, never the business clock.
 */

export const SUPPORT_RETENTION_DAYS = 30;
export const MAX_SUPPORT_MESSAGE = 3000;
/** Messages a person may write into one conversation per hour, and conversations they may start per hour (assistant). */
export const SUPPORT_MESSAGES_PER_HOUR = 20;
export const SUPPORT_CONVERSATIONS_PER_HOUR = 3;
/** A visitor whose chat asked within this time still has it open: the answer reaches them there, no mail. */
export const SUPPORT_SEEN_MS = 90_000;
const CLEANUP_MS = 60 * 60 * 1000;

/** `order`: a license ordered on Organization settings -> Modules (141), from the signed-in person like `assistant`. */
export type SupportChannel = 'website' | 'assistant' | 'order';
export type SupportLang = 'de' | 'fr' | 'it' | 'en';

export interface SupportMessage {
  id: string;
  author: 'requester' | 'operator';
  body: string;
  at: string;
  /** The operator's first name (answers only). */
  by?: string | null;
}

/** A new secret for the visitor's tab, and what is stored of it (its hash only). */
export function supportToken(): { token: string; hash: string } {
  const token = randomBytes(24).toString('base64url');
  return { token, hash: hashSupportToken(token) };
}

export function hashSupportToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** A token as the chat sends it (base64url, 32 characters), else null. */
export function cleanSupportToken(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{32}$/.test(value) ? value : null;
}

/** A message as people write it: trimmed, at most MAX_SUPPORT_MESSAGE characters; null when empty or not text. */
export function cleanSupportText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\r\n/g, '\n').trim();
  return text ? text.slice(0, MAX_SUPPORT_MESSAGE) : null;
}

export function supportLang(value: unknown): SupportLang {
  const lang = typeof value === 'string' ? value.slice(0, 2).toLowerCase() : '';
  return lang === 'fr' || lang === 'it' || lang === 'en' ? lang : 'de';
}

/** The operator page's link to one conversation (in the ntfy push and the mails to the operators). */
export function supportLink(id: string): string {
  return `${appBaseUrl()}/#/super-admin/support?id=${id}`;
}

const REPLY_MAIL: Record<SupportLang, { subject: string; greeting: (name: string) => string; website: string; assistant: (link: string) => string; yours: string }> = {
  de: {
    subject: `Antwort von ${PRODUCT.name}`,
    greeting: (n) => `Grüezi ${n}`,
    website: 'Antworten Sie einfach auf diese E-Mail.',
    assistant: (l) => `Sie sehen die Antwort auch im Assistenten von ${PRODUCT.name} und können dort weiterschreiben: ${l}`,
    yours: 'Ihre Nachricht',
  },
  fr: {
    subject: `Réponse d’${PRODUCT.name}`,
    greeting: (n) => `Bonjour ${n}`,
    website: 'Répondez simplement à cet e-mail.',
    assistant: (l) => `Vous trouvez aussi la réponse dans l’assistant d’${PRODUCT.name}, où vous pouvez continuer à écrire : ${l}`,
    yours: 'Votre message',
  },
  it: {
    subject: `Risposta di ${PRODUCT.name}`,
    greeting: (n) => `Buongiorno ${n}`,
    website: 'Risponda semplicemente a questa e-mail.',
    assistant: (l) => `Trova la risposta anche nell’assistente di ${PRODUCT.name}, dove può continuare a scrivere: ${l}`,
    yours: 'Il suo messaggio',
  },
  en: {
    subject: `Answer from ${PRODUCT.name}`,
    greeting: (n) => `Hello ${n}`,
    website: 'Simply reply to this e-mail.',
    assistant: (l) => `You also find the answer in ${PRODUCT.name}'s assistant, where you can write on: ${l}`,
    yours: 'Your message',
  },
};

/** The answer by mail to someone who is not in the chat or the app right now (Reply-To the operators' address). */
export function supportReplyMail(
  c: { channel: SupportChannel; name: string; email: string; lang: string },
  reply: string,
  operatorName: string | null,
  lastRequesterMessage: string | null,
  replyTo: string,
): MailOptions {
  const m = REPLY_MAIL[supportLang(c.lang)];
  const quoted = lastRequesterMessage ? ['', `--- ${m.yours} ---`, lastRequesterMessage] : [];
  return {
    to: c.email,
    replyTo,
    subject: m.subject,
    text: [
      `${m.greeting(c.name.replace(/[\r\n]+/g, ' ').trim())},`,
      '',
      reply,
      '',
      operatorName ? `${operatorName}, ${PRODUCT.name}` : `${PRODUCT.name}`,
      '',
      c.channel === 'website' ? m.website : m.assistant(appBaseUrl()),
      ...quoted,
      '',
    ].join('\n'),
  };
}

const OPERATOR_TEXT: Record<SupportLang, { started: string; wrote: string }> = {
  de: { started: 'Support: neue Frage über {{channel}}', wrote: 'Support: neue Nachricht' },
  fr: { started: 'Support : nouvelle question via {{channel}}', wrote: 'Support : nouveau message' },
  it: { started: 'Supporto: nuova domanda tramite {{channel}}', wrote: 'Supporto: nuovo messaggio' },
  en: { started: 'Support: new question through {{channel}}', wrote: 'Support: new message' },
};
const CHANNEL_NAME: Record<SupportLang, Record<SupportChannel, string>> = {
  de: { website: 'den Website-Chat', assistant: 'den Assistenten', order: 'eine Bestellung' },
  fr: { website: 'le chat du site', assistant: 'l’assistant', order: 'une commande' },
  it: { website: 'la chat del sito', assistant: 'l’assistente', order: 'un ordine' },
  en: { website: 'the website chat', assistant: 'the assistant', order: 'an order' },
};

/** The bell's title for an operator, in their language. */
export function operatorNoticeTitle(locale: string | null | undefined, channel: SupportChannel, started: boolean): string {
  const lang = supportLang(locale);
  return started ? OPERATOR_TEXT[lang].started.replace('{{channel}}', CHANNEL_NAME[lang][channel]) : OPERATOR_TEXT[lang].wrote;
}

/** A time as Postgres writes it ('2026-11-29 13:31:51.373+00') as ISO, which every browser reads. */
export function iso(value: string): string {
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? value : new Date(ms).toISOString();
}

/** The first name of a display name, for the signature of an answer. */
export function firstName(displayName: string | null | undefined): string | null {
  const name = (displayName ?? '').trim().split(/\s+/)[0];
  return name || null;
}

interface ConversationRow {
  id: string;
  channel: SupportChannel;
  user_id: string | null;
  organization_id: string | null;
  name: string;
  email: string;
  phone: string | null;
  lang: string;
  transcript: unknown;
  status: 'open' | 'closed';
  created_at: string;
  last_message_at: string;
  operator_read_at: string | null;
  requester_read_at: string | null;
  requester_seen_at: string | null;
}

@Injectable()
export class SupportService implements OnModuleInit {
  private readonly logger = new Logger('Support');
  /** Replaceable in tests. */
  now: () => Date = () => new Date(); // real time: people writing to each other, and the retention
  send: (mail: MailOptions) => Promise<void> = (mail) => sendMail(mail, 10_000);
  push: (push: OperatorPush) => Promise<boolean> = (push) => pushToOperator(push);

  constructor(
    private readonly dbService: DbService,
    private readonly notifications: NotificationsService,
    private readonly gateway: NotificationsGateway,
    @Optional() private readonly jobs?: JobsService,
  ) {}

  onModuleInit(): void {
    this.jobs?.register({ name: 'core.supportCleanup', everyMs: CLEANUP_MS, firstAfterMs: 0, run: () => this.cleanup() });
  }

  /**
   * Outside the request's organization (DbService.systemDb): the inbox is the operators', across every organization and
   * the website's conversations without one; who may see or write what, the controllers check.
   */
  private db(): Db {
    const db = typeof this.dbService.systemDb === 'function' ? this.dbService.systemDb() : this.dbService.getDb();
    if (!db) throw new Error('offline');
    return db;
  }

  /** Deletes the conversations whose last message is older than SUPPORT_RETENTION_DAYS (their messages with them). */
  async cleanup(): Promise<number> {
    const db = this.dbService.getDb();
    if (!db) return 0;
    const cutoff = new Date(this.now().getTime() - SUPPORT_RETENTION_DAYS * 24 * 3600 * 1000).toISOString();
    const gone = await db.delete(support_conversations).where(sql`${support_conversations.last_message_at} < ${cutoff}`).returning({ id: support_conversations.id });
    if (gone.length) this.logger.log(`Deleted ${gone.length} support conversation(s) older than ${SUPPORT_RETENTION_DAYS} days.`);
    return gone.length;
  }

  /** Starts a conversation with its first message; tells the operators. Website: returns the tab's token. */
  async start(input: {
    channel: SupportChannel;
    name: string;
    email: string;
    phone?: string | null;
    lang: string;
    message: string;
    transcript?: { role: string; content: string }[];
    userId?: string | null;
    orgId?: string | null;
  }): Promise<{ id: string; token: string | null }> {
    const db = this.db();
    const at = this.now().toISOString();
    const secret = input.channel === 'website' ? supportToken() : null;
    const [row] = await db
      .insert(support_conversations)
      .values({
        channel: input.channel,
        token_hash: secret?.hash ?? null,
        user_id: input.channel !== 'website' ? input.userId ?? null : null,
        organization_id: input.channel !== 'website' ? input.orgId ?? null : null,
        name: input.name,
        email: input.email,
        phone: input.phone || null,
        lang: supportLang(input.lang),
        transcript: input.transcript ?? [],
        created_at: at,
        last_message_at: at,
        requester_read_at: at,
        requester_seen_at: at,
      })
      .returning({ id: support_conversations.id });
    await db.insert(support_messages).values({ conversation_id: row.id, author: 'requester', body: input.message, created_at: at });
    await this.tellOperators(row.id, input.channel, input.name, true);
    return { id: row.id, token: secret?.token ?? null };
  }

  /** The person writes again (the chat or the assistant); a closed conversation opens again. False: too many. */
  async requesterWrites(conversationId: string, body: string): Promise<'ok' | 'rate-limited'> {
    const db = this.db();
    const now = this.now();
    const hourAgo = new Date(now.getTime() - 3600 * 1000).toISOString();
    const recent = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(support_messages)
      .where(and(eq(support_messages.conversation_id, conversationId), eq(support_messages.author, 'requester'), gt(support_messages.created_at, hourAgo)));
    if ((recent[0]?.n ?? 0) >= SUPPORT_MESSAGES_PER_HOUR) return 'rate-limited';
    const at = now.toISOString();
    await db.insert(support_messages).values({ conversation_id: conversationId, author: 'requester', body, created_at: at });
    const [c] = await db
      .update(support_conversations)
      .set({ last_message_at: at, status: 'open', requester_read_at: at, requester_seen_at: at })
      .where(eq(support_conversations.id, conversationId))
      .returning({ channel: support_conversations.channel, name: support_conversations.name });
    if (c) await this.tellOperators(conversationId, c.channel as SupportChannel, c.name, false);
    return 'ok';
  }

  /** An operator answers: into the chat or the assistant, and by mail when the person is not there now. */
  async operatorReplies(conversationId: string, operatorId: string, body: string): Promise<boolean> {
    const db = this.db();
    const c = await this.conversation(conversationId);
    if (!c) return false;
    const at = this.now().toISOString();
    await db.insert(support_messages).values({ conversation_id: conversationId, author: 'operator', operator_user_id: operatorId, body, created_at: at });
    await db.update(support_conversations).set({ last_message_at: at, operator_read_at: at }).where(eq(support_conversations.id, conversationId));

    const operator = (await db.select({ name: users.display_name }).from(users).where(eq(users.id, operatorId)).limit(1))[0];
    const lastAsked = (
      await db
        .select({ body: support_messages.body })
        .from(support_messages)
        .where(and(eq(support_messages.conversation_id, conversationId), eq(support_messages.author, 'requester')))
        .orderBy(desc(support_messages.created_at))
        .limit(1)
    )[0]?.body ?? null;

    let present: boolean;
    if (c.channel !== 'website' && c.user_id) {
      present = this.gateway.isOnline(c.user_id);
      if (c.organization_id) {
        await this.notifications
          .notifyMany({
            organizationId: c.organization_id,
            recipientUserIds: [c.user_id],
            type: 'support.reply',
            title: `${PRODUCT.name}-Support`,
            body: body.slice(0, 200),
            sourceTable: 'support_conversations',
            sourceTableUuid: conversationId,
            text: { key: 'notice.supportReply' },
          })
          .catch(() => {});
      }
      this.notifications.changed([c.user_id], 'support_conversations', conversationId);
    } else {
      const seen = c.requester_seen_at ? new Date(c.requester_seen_at).getTime() : 0;
      present = this.now().getTime() - seen < SUPPORT_SEEN_MS;
    }
    if (!present) {
      const mail = supportReplyMail(c, body, firstName(operator?.name), lastAsked, process.env.CONTACT_EMAIL || PRODUCT.mail);
      await this.send(mail).catch((err) => this.logger.warn(`Support answer by mail failed: ${err instanceof Error ? err.message : err}`));
    }
    await this.changedForOperators(conversationId);
    return true;
  }

  async setStatus(conversationId: string, status: 'open' | 'closed'): Promise<boolean> {
    const updated = await this.db()
      .update(support_conversations)
      .set({ status })
      .where(eq(support_conversations.id, conversationId))
      .returning({ id: support_conversations.id });
    if (updated.length) await this.changedForOperators(conversationId);
    return updated.length > 0;
  }

  async conversation(id: string): Promise<ConversationRow | null> {
    const rows = await this.db().select().from(support_conversations).where(eq(support_conversations.id, id)).limit(1);
    return (rows[0] as ConversationRow | undefined) ?? null;
  }

  /** The conversation a visitor's token opens, or null. */
  async byToken(token: string): Promise<ConversationRow | null> {
    const rows = await this.db().select().from(support_conversations).where(eq(support_conversations.token_hash, hashSupportToken(token))).limit(1);
    return (rows[0] as ConversationRow | undefined) ?? null;
  }

  /** The messages of conversations, oldest first, with the operators' first names. */
  async messages(conversationIds: string[]): Promise<Map<string, SupportMessage[]>> {
    const out = new Map<string, SupportMessage[]>();
    if (!conversationIds.length) return out;
    const rows = await this.db()
      .select({
        id: support_messages.id,
        conversationId: support_messages.conversation_id,
        author: support_messages.author,
        body: support_messages.body,
        at: support_messages.created_at,
        operator: users.display_name,
      })
      .from(support_messages)
      .leftJoin(users, eq(users.id, support_messages.operator_user_id))
      .where(inArray(support_messages.conversation_id, conversationIds))
      .orderBy(asc(support_messages.created_at), asc(support_messages.id));
    for (const r of rows) {
      const list = out.get(r.conversationId) ?? [];
      list.push({ id: r.id, author: r.author as SupportMessage['author'], body: r.body, at: iso(r.at), ...(r.author === 'operator' ? { by: firstName(r.operator) } : {}) });
      out.set(r.conversationId, list);
    }
    return out;
  }

  /** The visitor's chat asked: it is there now (an answer needs no mail), and has read what came. */
  async touchRequester(conversationId: string): Promise<void> {
    const at = this.now().toISOString();
    await this.db().update(support_conversations).set({ requester_seen_at: at, requester_read_at: at }).where(eq(support_conversations.id, conversationId));
  }

  /** A person's conversations from the assistant in one organization, newest first. */
  async mine(userId: string, orgId: string): Promise<ConversationRow[]> {
    return (await this.db()
      .select()
      .from(support_conversations)
      .where(and(eq(support_conversations.user_id, userId), eq(support_conversations.organization_id, orgId)))
      .orderBy(desc(support_conversations.last_message_at))) as ConversationRow[];
  }

  /** How many conversations this person started within the last hour (the assistant's limit). */
  async startedLastHour(userId: string): Promise<number> {
    const hourAgo = new Date(this.now().getTime() - 3600 * 1000).toISOString();
    const rows = await this.db()
      .select({ n: sql<number>`count(*)::int` })
      .from(support_conversations)
      .where(and(eq(support_conversations.user_id, userId), gt(support_conversations.created_at, hourAgo)));
    return rows[0]?.n ?? 0;
  }

  /** The operator page's list: open ones first, then by the last message; unread = the person wrote since. */
  async list() {
    const rows = await this.db()
      .select({
        id: support_conversations.id,
        channel: support_conversations.channel,
        name: support_conversations.name,
        email: support_conversations.email,
        status: support_conversations.status,
        lastMessageAt: support_conversations.last_message_at,
        createdAt: support_conversations.created_at,
        organization: organizations.name,
        unread: sql<boolean>`EXISTS (SELECT 1 FROM support_messages m WHERE m.conversation_id = ${support_conversations.id}
          AND m.author = 'requester' AND (${support_conversations.operator_read_at} IS NULL OR m.created_at > ${support_conversations.operator_read_at}))`,
        last: sql<string | null>`(SELECT m.body FROM support_messages m WHERE m.conversation_id = ${support_conversations.id} ORDER BY m.created_at DESC LIMIT 1)`,
      })
      .from(support_conversations)
      .leftJoin(organizations, eq(organizations.id, support_conversations.organization_id))
      .orderBy(sql`${support_conversations.status} = 'closed'`, desc(support_conversations.last_message_at));
    return rows.map((r) => ({ ...r, lastMessageAt: iso(r.lastMessageAt), createdAt: iso(r.createdAt), last: r.last ? r.last.slice(0, 160) : null }));
  }

  async markOperatorRead(conversationId: string): Promise<void> {
    await this.db().update(support_conversations).set({ operator_read_at: this.now().toISOString() }).where(eq(support_conversations.id, conversationId));
  }

  /** Runs `fn` outside the request's organization (DbService.withSystem); test doubles without it run it as it is. */
  private asSystem<T>(fn: () => Promise<T>): Promise<T> {
    return typeof this.dbService.withSystem === 'function' ? this.dbService.withSystem(fn) : fn();
  }

  private async operators(): Promise<{ id: string; locale: string | null }[]> {
    return (
      await this.db().execute(sql`
        SELECT u.id, u.locale FROM organization_memberships m JOIN users u ON u.id = m.user_id
        WHERE m.organization_id = ${OPERATOR_ORG_ID} AND m.status = 'active' AND u.status = 'active'`)
    ).rows as { id: string; locale: string | null }[];
  }

  private async changedForOperators(conversationId: string): Promise<void> {
    const ops = await this.operators().catch(() => []);
    this.notifications.changed(ops.map((o) => o.id), 'support_conversations', conversationId);
  }

  /** The bell for each operator (in their language, with the name: it stays in Switzerland) and the phone's push (no name). */
  private async tellOperators(conversationId: string, channel: SupportChannel, name: string, started: boolean): Promise<void> {
    const ops = await this.operators().catch(() => []);
    for (const o of ops) {
      // The Admin organization's bell, written outside the requester's organization (Row-Level Security).
      await this.asSystem(() => this.notifications
        .notifyMany({
          organizationId: OPERATOR_ORG_ID,
          recipientUserIds: [o.id],
          type: 'operator.support',
          title: operatorNoticeTitle(o.locale, channel, started),
          body: name,
          sourceTable: 'support_conversations',
          sourceTableUuid: conversationId,
        }))
        .catch(() => {});
    }
    this.notifications.changed(ops.map((o) => o.id), 'support_conversations', conversationId);
    // That someone wrote, not who or what: the push leaves Switzerland.
    void this.push({
      title: started ? (channel === 'website' ? 'Website-Chat: Bitte um Rückmeldung' : channel === 'order' ? 'Lizenz: neue Bestellung' : 'Assistent: Bitte um Rückmeldung') : 'Support: neue Nachricht',
      message: started ? `Jemand möchte mit ${PRODUCT.name} sprechen. Antworten auf der Operator-Seite (Support).` : 'Im Support-Gespräch kam eine neue Nachricht.',
      click: supportLink(conversationId),
      tags: ['speech_balloon'],
      priority: 4,
    });
  }
}
