import { Body, Controller, Delete, Get, Param, Post, Put, Req } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { appBaseUrl, AuditService, callerUserId, can, DbService, NotificationsService, PeopleService, sendMail, sqlNow, VersionsService, type AuthenticatedRequest, type Db } from '@apensum/api/plugin';
import { HourlyLimit, MAX_MAILS_PER_HOUR, mailLang, noteMail, parseAddresses } from './sharing';

/** Longest note, in characters. */
export const MAX_NOTE_CHARS = 2000;

/** A note's text as stored: trimmed, not empty, bounded; null when it is not one. */
export function cleanNoteText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text && text.length <= MAX_NOTE_CHARS ? text : null;
}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The vault's object kind of a private note (docs/VAULT.md): only its author holds its key. */
export const NOTE_KIND = 'notes.note';

/** A private note's envelope as the browser made it (`{v, iv, ct}`, base64), bounded; null when it is not one. */
export function cleanEnvelope(value: unknown): { v: number; iv: string; ct: string } | null {
  const e = value as { v?: unknown; iv?: unknown; ct?: unknown } | null;
  if (!e || typeof e !== 'object' || typeof e.v !== 'number' || typeof e.iv !== 'string' || typeof e.ct !== 'string') return null;
  if (!/^[A-Za-z0-9+/=_-]{8,64}$/.test(e.iv) || !/^[A-Za-z0-9+/=_-]{1,12000}$/.test(e.ct)) return null;
  return { v: e.v, iv: e.iv, ct: e.ct };
}

/**
 * Who may hold a private note's key (the vault's access rule, ApiPlugin.vaultObjects): its author, with the notes
 * page; null when there is no such private note.
 */
export async function noteVaultAccess(db: Db, q: { orgId: string; objectId: string; userId: string; action: 'see' | 'edit' }): Promise<boolean | null> {
  if (!UUID.test(q.objectId)) return null;
  const [n] = (await db.execute(sql`SELECT user_id FROM notes.notes WHERE id = ${q.objectId}::uuid AND organization_id = ${q.orgId}::uuid AND private`)).rows as { user_id: string }[];
  if (!n) return null;
  return n.user_id === q.userId && (await can(db, q.orgId, q.userId, 'nav.notes', q.action, q.userId));
}
const ids = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && UUID.test(x)))] : []);
const uuidArray = (list: readonly string[]) => `{${list.join(',')}}`;
/** Per person and hour across the instance: forwarding by mail sends the text out of the app. */
const mailLimit = new HourlyLimit(MAX_MAILS_PER_HOUR);

/**
 * Notes: each person's own notes in an organization. The example of how a plugin's handler authorizes
 * itself like the core's (CLAUDE.md, "Every org-scoped handler authorizes itself"): the database or an
 * offline answer, the caller from the token (never from the body), then the permission (`nav.notes`, which
 * the module switch also takes away). Errors are returned, not thrown; every write is in `versions`. A note can be shared
 * with colleagues or a department (they read it, notified) and forwarded by e-mail.
 */
@Controller('organizations/:orgId/notes')
export class NotesController {
  constructor(
    private readonly db: DbService,
    private readonly versions: VersionsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly people: PeopleService,
  ) {}

  /** The caller when they may `action` their own notes here, else null. */
  private async caller(db: Db, orgId: string, req: AuthenticatedRequest, action: 'see' | 'edit'): Promise<string | null> {
    const userId = req.user ? await callerUserId(db, req.user) : null;
    if (!userId || !UUID.test(orgId)) return null;
    return (await can(db, orgId, userId, 'nav.notes', action, userId)) ? userId : null;
  }

  /** The caller's notes, newest first, each with whom it is shared; and the notes others shared with the caller. */
  @Get()
  async list(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true, notes: [], shared: [] };
    const userId = await this.caller(db, orgId, req, 'see');
    if (!userId) return { ok: true, notes: [], shared: [] };
    const [own, shared] = await Promise.all([
      db.execute(sql`
        SELECT n.id, n.text, n.created_at::text AS created_at, n.shared_with, n.private, n.sealed
        FROM notes.notes n
        WHERE n.organization_id = ${orgId}::uuid AND n.user_id = ${userId}::uuid
        ORDER BY n.created_at DESC LIMIT 500`),
      db.execute(sql`
        SELECT n.id, n.text, n.created_at::text AS created_at, n.user_id AS author_id,
          ${userId}::uuid = ANY(n.hidden_by) AS hidden
        FROM notes.notes n
        WHERE n.organization_id = ${orgId}::uuid AND n.shared_with @> ARRAY[${userId}::uuid]
        ORDER BY n.created_at DESC LIMIT 500`),
    ]);
    // Names through the core (one query for every person shown).
    const ownRows = own.rows as { id: string; text: string; created_at: string; shared_with: string[] | null; private: boolean; sealed: unknown }[];
    const sharedRows = shared.rows as { id: string; text: string; created_at: string; author_id: string; hidden: boolean }[];
    const names = await this.people.names(db, orgId, [...ownRows.flatMap((n) => n.shared_with ?? []), ...sharedRows.map((n) => n.author_id)]);
    const nameOf = (id: string) => names.get(id) ?? '';
    return {
      ok: true,
      notes: ownRows.map((n) => ({
        id: n.id, text: n.text, created_at: n.created_at, ...(n.private ? { private: true, sealed: n.sealed } : {}),
        shared_with: (n.shared_with ?? []).filter((id) => names.has(id)).map((id) => ({ userId: id, name: nameOf(id) }))
          .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase())),
      })),
      shared: sharedRows.map(({ author_id, ...n }) => ({ ...n, author: nameOf(author_id) })),
    };
  }

  /** The caller's own note, or null. */
  private async ownNote(db: Db, orgId: string, userId: string, id: string): Promise<{ id: string; text: string; private: boolean } | null> {
    if (!UUID.test(id)) return null;
    const rows = await db.execute(sql`SELECT id, text, private FROM notes.notes WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid AND user_id = ${userId}::uuid`);
    return (rows.rows[0] as { id: string; text: string; private: boolean } | undefined) ?? null;
  }

  /** The active members among `userIds`, and everyone of `departmentIds` (their assignment in force, and its leader) today. */
  private async recipients(db: Db, orgId: string, userIds: string[], departmentIds: string[]): Promise<string[]> {
    if (!userIds.length && !departmentIds.length) return [];
    return this.people.activePeople(db, orgId, { userIds, departmentIds });
  }

  /** Gives a note to recipients who don't have it yet and tells them (in their language); returns how many were new. */
  private async give(db: Db, orgId: string, authorId: string, note: { id: string; text: string }, people: string[]): Promise<number> {
    const others = people.filter((id) => id !== authorId);
    if (!others.length) return 0;
    // In one statement: those not on the note yet are added, and only they are told.
    const [row] = (await db.execute(sql`
      WITH cur AS (SELECT shared_with FROM notes.notes WHERE id = ${note.id}::uuid FOR UPDATE),
           add AS (SELECT COALESCE(array_agg(u), '{}') AS ids FROM unnest(${uuidArray(others)}::uuid[]) AS u, cur WHERE NOT (u = ANY(cur.shared_with)))
      UPDATE notes.notes SET shared_with = shared_with || (SELECT ids FROM add)
      WHERE id = ${note.id}::uuid RETURNING (SELECT ids FROM add) AS added`)).rows as { added: string[] | null }[];
    const added = (row?.added ?? []).map((user_id) => ({ user_id }));
    if (!added.length) return 0;
    const author = (await this.people.profiles(db, orgId, [authorId])).get(authorId);
    void this.versions.record('notes.notes', note.id, 'update_delta', authorId, { shared_with_added: added.map((a) => a.user_id) }).catch(() => {});
    await this.notifications.notifyMany({
      organizationId: orgId, recipientUserIds: added.map((a) => a.user_id), type: 'notes.shared',
      title: `${author?.name ?? 'Someone'} shared a note with you`, body: note.text.slice(0, 200),
      text: { key: 'notes.notice.shared', vars: { who: author?.name ?? '' } },
      sourceTable: 'notes.notes', sourceTableUuid: note.id, data: { noteId: note.id },
    }).catch(() => {});
    return added.length;
  }

  /** Shares one's own note with colleagues and/or departments (`{userIds, departmentIds}`); they are notified. */
  @Post(':id/share')
  async share(@Param('orgId') orgId: string, @Param('id') id: string, @Body() body: { userIds?: unknown; departmentIds?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const userId = await this.caller(db, orgId, req, 'edit');
    if (!userId) return { ok: false, error: 'forbidden' };
    const note = await this.ownNote(db, orgId, userId, id);
    if (!note) return { ok: false, error: 'not-found' };
    if (note.private) return { ok: false, error: 'note-private' };
    const people = await this.recipients(db, orgId, ids(body?.userIds), ids(body?.departmentIds));
    if (!people.some((p) => p !== userId)) return { ok: false, error: 'no-recipients' };
    const added = await this.give(db, orgId, userId, note, people);
    const recordId = note.id;
    void this.audit.record(orgId, userId, 'notes.share', 'notes', recordId, { people: added }).catch(() => {});
    return { ok: true, added };
  }

  /** Takes a share back: the author from anyone, a recipient from themselves (`me`: hides it). */
  @Delete(':id/share/:userId')
  async unshare(@Param('orgId') orgId: string, @Param('id') id: string, @Param('userId') who: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const userId = await this.caller(db, orgId, req, 'see');
    if (!userId) return { ok: false, error: 'forbidden' };
    const target = who === 'me' ? userId : who;
    if (!UUID.test(id) || !UUID.test(target)) return { ok: false, error: 'not-found' };
    if (target !== userId && !(await this.ownNote(db, orgId, userId, id))) return { ok: false, error: 'forbidden' };
    const removed = await db.execute(sql`UPDATE notes.notes SET shared_with = array_remove(shared_with, ${target}::uuid), hidden_by = array_remove(hidden_by, ${target}::uuid)
      WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid AND ${target}::uuid = ANY(shared_with) RETURNING id`);
    if (!removed.rows.length) return { ok: false, error: 'not-found' };
    void this.versions.record('notes.notes', id, 'update_delta', userId, { shared_with_removed: target }).catch(() => {});
    return { ok: true };
  }

  /**
   * A recipient hides a note shared with them, or shows it again (`{hidden}`): it stays shared, only their list changes.
   */
  @Put(':id/hidden')
  async hide(@Param('orgId') orgId: string, @Param('id') id: string, @Body() body: { hidden?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const userId = await this.caller(db, orgId, req, 'see');
    if (!userId) return { ok: false, error: 'forbidden' };
    if (!UUID.test(id) || typeof body?.hidden !== 'boolean') return { ok: false, error: 'not-found' };
    const changed = await db.execute(sql`UPDATE notes.notes
      SET hidden_by = ${body.hidden ? sql`array_append(array_remove(hidden_by, ${userId}::uuid), ${userId}::uuid)` : sql`array_remove(hidden_by, ${userId}::uuid)`}
      WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid AND ${userId}::uuid = ANY(shared_with) RETURNING id`);
    if (!changed.rows.length) return { ok: false, error: 'not-found' };
    void this.versions.record('notes.notes', id, 'update_delta', userId, body.hidden ? { hidden_by_added: userId } : { hidden_by_removed: userId }).catch(() => {});
    return { ok: true };
  }

  /**
   * Forwards one's own note by e-mail (`{addresses, message?}`, at most 10, any address): colleagues among them get it
   * shared too (so the link works for them, in their language); someone outside gets the text without a link. Reply-To
   * is the author. The audit log says that it was mailed and to how many, never to whom or what.
   */
  @Post(':id/mail')
  async mail(@Param('orgId') orgId: string, @Param('id') id: string, @Body() body: { addresses?: unknown; message?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const userId = await this.caller(db, orgId, req, 'edit');
    if (!userId) return { ok: false, error: 'forbidden' };
    const note = await this.ownNote(db, orgId, userId, id);
    if (!note) return { ok: false, error: 'not-found' };
    if (note.private) return { ok: false, error: 'note-private' };
    const parsed = parseAddresses(body?.addresses);
    if (!parsed.ok) return parsed;
    const message = typeof body?.message === 'string' ? body.message.trim().slice(0, 1000) : '';
    if (!mailLimit.take(userId, parsed.addresses.length)) return { ok: false, error: 'mail-limit' };
    const me = (await this.people.profiles(db, orgId, [userId])).get(userId);
    if (!me) return { ok: false, error: 'forbidden' };
    // Colleagues by their address: shared (notified), mailed in their language with the link.
    const members = await this.people.activeByEmail(db, orgId, parsed.addresses);
    await this.give(db, orgId, userId, note, members.map((m) => m.id));
    const link = `${appBaseUrl()}/#/notes?id=${note.id}`;
    let failed = 0;
    for (const address of parsed.addresses) {
      const member = members.find((m) => m.email === address);
      const mail = noteMail(mailLang(member?.locale ?? me.locale), { sender: me.name, senderEmail: me.email, text: note.text, message, link: member ? link : null });
      await sendMail({ to: address, organizationId: orgId, subject: mail.subject, text: mail.text, replyTo: me.email }).catch(() => { failed++; });
    }
    const recordId = note.id;
    void this.audit.record(orgId, userId, 'notes.mail', 'notes', recordId, { addresses: parsed.addresses.length }).catch(() => {});
    if (failed === parsed.addresses.length) return { ok: false, error: 'mail-failed' };
    return { ok: true, sent: parsed.addresses.length - failed, failed };
  }


  @Post()
  async create(@Param('orgId') orgId: string, @Body() body: { text?: unknown; private?: unknown; id?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const userId = await this.caller(db, orgId, req, 'edit');
    if (!userId) return { ok: false, error: 'forbidden' };
    // A private note: the browser picks its id (its envelope is bound to it), then takes its key from the vault and
    // stores the envelope with PUT; the server never sees its text.
    if (body?.private === true) {
      if (typeof body.id !== 'string' || !UUID.test(body.id)) return { ok: false, error: 'invalid-note' };
      const made = (await db.execute(sql`
        INSERT INTO notes.notes (id, organization_id, user_id, text, private, created_at) VALUES (${body.id}::uuid, ${orgId}::uuid, ${userId}::uuid, '', true, ${sqlNow()})
        ON CONFLICT (id) DO NOTHING RETURNING id, created_at::text AS created_at`)).rows as { id: string; created_at: string }[];
      if (!made.length) return { ok: false, error: 'invalid-note' };
      void this.versions.record('notes.notes', body.id, 'insert', userId, { private: true }).catch(() => {});
      return { ok: true, note: { id: body.id, text: '', created_at: made[0].created_at, private: true, sealed: null } };
    }
    const text = cleanNoteText(body?.text);
    if (!text) return { ok: false, error: 'invalid-note' };
    const [note] = (await db.execute(sql`
      INSERT INTO notes.notes (organization_id, user_id, text, created_at) VALUES (${orgId}::uuid, ${userId}::uuid, ${text}, ${sqlNow()})
      RETURNING id, text, created_at::text AS created_at`)).rows as { id: string; text: string; created_at: string }[];
    void this.versions.record('notes.notes', note.id, 'insert', userId, { text }).catch(() => {});
    return { ok: true, note };
  }

  /** Changes the text of one of the caller's own notes (someone else's is "not found"); whom it is shared with see the new text. */
  @Put(':id')
  async update(@Param('orgId') orgId: string, @Param('id') id: string, @Body() body: { text?: unknown; sealed?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const userId = await this.caller(db, orgId, req, 'edit');
    if (!userId) return { ok: false, error: 'forbidden' };
    const own = await this.ownNote(db, orgId, userId, id);
    if (!own) return { ok: false, error: 'not-found' };
    // A private note takes only its envelope (made in the author's browser); history says that it changed, never what.
    if (own.private) {
      const sealed = cleanEnvelope(body?.sealed);
      if (!sealed) return { ok: false, error: 'note-private' };
      const [note] = (await db.execute(sql`
        UPDATE notes.notes SET sealed = ${JSON.stringify(sealed)}::jsonb WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid AND user_id = ${userId}::uuid
        RETURNING id, created_at::text AS created_at`)).rows as { id: string; created_at: string }[];
      void this.versions.record('notes.notes', id, 'update_delta', userId, { sealed: 'changed' }).catch(() => {});
      return { ok: true, note: { id, text: '', created_at: note.created_at, private: true, sealed } };
    }
    const text = cleanNoteText(body?.text);
    if (!text) return { ok: false, error: 'invalid-note' };
    const [note] = (await db.execute(sql`
      UPDATE notes.notes SET text = ${text} WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid AND user_id = ${userId}::uuid
      RETURNING id, text, created_at::text AS created_at`)).rows as { id: string; text: string; created_at: string }[];
    if (!note) return { ok: false, error: 'not-found' };
    void this.versions.record('notes.notes', id, 'update_delta', userId, { text }).catch(() => {});
    return { ok: true, note };
  }

  /** Deletes one of the caller's own notes (someone else's is "not found"). */
  @Delete(':id')
  async remove(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const userId = await this.caller(db, orgId, req, 'edit');
    if (!userId) return { ok: false, error: 'forbidden' };
    if (!UUID.test(id)) return { ok: false, error: 'not-found' };
    const deleted = await db.execute(sql`
      DELETE FROM notes.notes WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid AND user_id = ${userId}::uuid
      RETURNING id`);
    if (!deleted.rows.length) return { ok: false, error: 'not-found' };
    void this.versions.record('notes.notes', id, 'delete', userId, {}).catch(() => {});
    return { ok: true };
  }
}
