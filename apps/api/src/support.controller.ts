import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { callerUserId, isOperator, isOrgMember, type Executor } from './access';
import { DbService } from './db.service';
import { organizations, users } from './db/schema';
import type { AuthenticatedRequest } from './jwt.guard';
import { SUPPORT_CONVERSATIONS_PER_HOUR, SupportService, cleanSupportText, iso } from './support.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Talking to a person (support.service.ts): `assistant/support*` for the signed-in person (their own conversations
 * in the organization they are in, nobody else's), `operator/support*` for the instance's operators (Super Admin ->
 * Support). Conversations of the channel `website` come from the former website chatbot (removed); they stay readable.
 *
 * From the assistant only what the person writes goes to the operators, never the assistant's conversation: it may
 * hold the organization's data, which operators do not see.
 */
@Controller()
export class SupportController {
  constructor(
    private readonly dbService: DbService,
    private readonly support: SupportService,
  ) {}

  private async member(db: Executor, orgId: unknown, req: AuthenticatedRequest): Promise<string | null> {
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || typeof orgId !== 'string' || !UUID.test(orgId) || !(await isOrgMember(db, orgId, callerId))) return null;
    return callerId;
  }

  private async operator(db: Executor, req: AuthenticatedRequest): Promise<string | null> {
    const id = req.user ? await callerUserId(db, req.user) : null;
    return id && (await isOperator(db, id)) ? id : null;
  }

  /** The caller's conversations with the support in this organization, with their messages; marks them read. */
  @Get('assistant/support')
  async mine(@Query('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true, conversations: [] };
    const me = await this.member(db, orgId, req);
    if (!me) return { ok: false, error: 'forbidden', conversations: [] };
    const rows = await this.support.mine(me, orgId);
    const messages = await this.support.messages(rows.map((r) => r.id));
    const unread = (r: (typeof rows)[number]) =>
      (messages.get(r.id) ?? []).some((m) => m.author === 'operator' && (!r.requester_read_at || Date.parse(m.at) > Date.parse(r.requester_read_at)));
    return {
      ok: true,
      conversations: rows.map((r) => ({ id: r.id, status: r.status, createdAt: iso(r.created_at), unread: unread(r), messages: messages.get(r.id) ?? [] })),
    };
  }

  /** Marks the caller's conversation read (the assistant showed the answers). */
  @Post('assistant/support/:id/read')
  async read(@Param('id') id: string, @Body() body: { orgId?: string }, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true };
    const me = await this.member(db, body?.orgId, req);
    const c = me && UUID.test(id) ? await this.support.conversation(id) : null;
    if (!c || c.user_id !== me || c.organization_id !== body.orgId) return { ok: false, error: 'not-found' };
    await this.support.touchRequester(id);
    return { ok: true };
  }

  /** `{ orgId, message }`: the caller asks the support, as themselves (their name and address from their account). */
  @Post('assistant/support')
  async start(@Body() body: { orgId?: string; message?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true };
    const me = await this.member(db, body?.orgId, req);
    if (!me) return { ok: false, error: 'forbidden' };
    const message = cleanSupportText(body.message);
    if (!message || message.length < 2) return { ok: false, error: 'invalid-message' };
    if ((await this.support.startedLastHour(me)) >= SUPPORT_CONVERSATIONS_PER_HOUR) return { ok: false, error: 'rate-limited' };
    const user = (await db.select({ name: users.display_name, email: users.email, locale: users.locale }).from(users).where(eq(users.id, me)).limit(1))[0];
    if (!user) return { ok: false, error: 'forbidden' };
    const { id } = await this.support.start({
      channel: 'assistant', name: user.name, email: String(user.email), lang: user.locale, message, userId: me, orgId: body.orgId,
    });
    return { ok: true, id };
  }

  /** `{ orgId, body }`: the caller writes into their own conversation (a closed one opens again). */
  @Post('assistant/support/:id/messages')
  async write(@Param('id') id: string, @Body() body: { orgId?: string; body?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true };
    const me = await this.member(db, body?.orgId, req);
    const c = me && UUID.test(id) ? await this.support.conversation(id) : null;
    if (!c || c.user_id !== me || c.organization_id !== body.orgId) return { ok: false, error: 'not-found' };
    const text = cleanSupportText(body.body);
    if (!text) return { ok: false, error: 'invalid-message' };
    const result = await this.support.requesterWrites(id, text);
    return result === 'ok' ? { ok: true } : { ok: false, error: result };
  }

  /** The operator page's list of conversations. */
  @Get('operator/support')
  async list(@Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true, conversations: [] };
    if (!(await this.operator(db, req))) return { ok: false, error: 'forbidden', conversations: [] };
    return { ok: true, conversations: await this.support.list() };
  }

  /** One conversation with its messages and the chatbot conversation before the hand-over; marks it read. */
  @Get('operator/support/:id')
  async thread(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true };
    if (!(await this.operator(db, req))) return { ok: false, error: 'forbidden' };
    const c = UUID.test(id) ? await this.support.conversation(id) : null;
    if (!c) return { ok: false, error: 'not-found' };
    const messages = (await this.support.messages([id])).get(id) ?? [];
    await this.support.markOperatorRead(id);
    const organization = c.organization_id
      ? (await db.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, c.organization_id)).limit(1))[0]?.name ?? null
      : null;
    return {
      ok: true,
      conversation: {
        id: c.id, channel: c.channel, name: c.name, email: c.email, phone: c.phone, lang: c.lang, status: c.status,
        createdAt: iso(c.created_at), lastMessageAt: iso(c.last_message_at), organization,
        transcript: Array.isArray(c.transcript) ? c.transcript : [],
        messages,
      },
    };
  }

  /** `{ body }`: the operator's answer. */
  @Post('operator/support/:id/reply')
  async reply(@Param('id') id: string, @Body() body: { body?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true };
    const me = await this.operator(db, req);
    if (!me) return { ok: false, error: 'forbidden' };
    const text = cleanSupportText(body?.body);
    if (!text) return { ok: false, error: 'invalid-message' };
    if (!UUID.test(id) || !(await this.support.operatorReplies(id, me, text))) return { ok: false, error: 'not-found' };
    return { ok: true };
  }

  /** `{ status: 'open' | 'closed' }`. */
  @Post('operator/support/:id/status')
  async status(@Param('id') id: string, @Body() body: { status?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true };
    if (!(await this.operator(db, req))) return { ok: false, error: 'forbidden' };
    if (body?.status !== 'open' && body?.status !== 'closed') return { ok: false, error: 'invalid-status' };
    if (!UUID.test(id) || !(await this.support.setStatus(id, body.status))) return { ok: false, error: 'not-found' };
    return { ok: true };
  }
}
