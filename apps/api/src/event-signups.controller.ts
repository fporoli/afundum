import { Body, Controller, Delete, Get, Param, Put, Req } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { cleanSignupSettings, SIGNUP_PENDING_MS, type SignupStatus } from '@apensum/shared/eventSignup';
import { wallTimeToUtc } from '@apensum/shared/events';
import { DbService, type Db } from './db.service';
import { callerUserId, isOrgMember } from './access';
import type { AuthenticatedRequest } from './jwt.guard';
import { AuditService } from './audit.service';
import { clock } from './clock';
import { orgTimeZone } from './country';
import { eventRights, maySetEvent } from './events.controller';
import { removeSignup, seatsChanged, signupEvent, signupMail, signupSiteOf, type MovedUp, type SignupEvent } from './event-signups';
import { sendMail } from './mailer';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** A sign-up as its organizer sees it. */
export interface SignupItem {
  id: string;
  name: string;
  email: string;
  phone: string;
  answers: { label: string; answer: string }[];
  message: string;
  status: SignupStatus;
  signedUpAt: string;
  confirmedAt: string | null;
}

/**
 * A date's sign-ups from the website (event-signups.ts, docs/dev/FEATURES.md "Events", "Sign-ups"), for who may edit
 * the date (as `EventsController`: `nav.events` edit on everyone, or on every one of its teams they lead): who signed
 * up, with their answers; the settings (open, seats, deadline, questions); taking one off, whose seat goes to the
 * first waiting. Unconfirmed ones whose link has ended are not shown.
 */
@Controller('organizations/:orgId/events/:id/signups')
export class EventSignupsController {
  constructor(private readonly db: DbService, private readonly audit: AuditService) {}

  /** Replaceable in tests. */
  send = (mail: Parameters<typeof sendMail>[0]) => sendMail(mail, 10_000);

  /** The date, when the caller may edit it. */
  private async editable(req: AuthenticatedRequest, orgId: string, id: string): Promise<{ db: Db; callerId: string; e: SignupEvent } | null> {
    const db = this.db.getDb();
    if (!db || !UUID.test(orgId) || !UUID.test(id)) return null;
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await isOrgMember(db, orgId, callerId))) return null;
    const e = await signupEvent(db, orgId, id);
    if (!e) return null;
    const [row] = (await db.execute(sql`SELECT team_ids::text[] AS teams FROM events WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid`)).rows as { teams: string[] }[];
    return maySetEvent(await eventRights(db, orgId, callerId), row?.teams ?? []) ? { db, callerId, e } : null;
  }

  /** Mails those who moved up from the waiting list, best effort. */
  private async tellMovedUp(db: Db, e: SignupEvent, moved: MovedUp[]): Promise<void> {
    if (!moved.length) return;
    const site = await signupSiteOf(db, e.orgId);
    if (!site) return;
    const timeZone = await orgTimeZone(db, e.orgId);
    for (const m of moved) await this.send({ ...signupMail('moved', site, e, m, m.secret, timeZone), organizationId: e.orgId }).catch(() => {});
  }

  @Get()
  async list(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const a = await this.editable(req, orgId, id);
    if (!a) return { ok: true, editable: false, settings: null, signups: [] as SignupItem[], page: null, embed: null };
    const timeZone = await orgTimeZone(a.db, orgId);
    const since = new Date(clock.now().getTime() - SIGNUP_PENDING_MS).toISOString();
    const rows = (await a.db.execute(sql`
      SELECT id, name, email, phone, answers, message, status, signed_up_at, confirmed_at FROM event_signups
      WHERE event_id = ${id}::uuid AND (status <> 'pending' OR signed_up_at >= ${since}::timestamptz)
      ORDER BY CASE status WHEN 'confirmed' THEN 0 WHEN 'waiting' THEN 1 WHEN 'pending' THEN 2 ELSE 3 END, confirmed_at NULLS LAST, signed_up_at, id`)).rows as Record<string, any>[];
    const [d] = (await a.db.execute(sql`SELECT to_char(signup_deadline AT TIME ZONE ${timeZone}, 'YYYY-MM-DD') AS day FROM events WHERE id = ${id}::uuid`)).rows as { day: string | null }[];
    const site = await signupSiteOf(a.db, orgId);
    return {
      ok: true, editable: true,
      settings: { open: a.e.open, capacity: a.e.capacity, deadline: d?.day ?? '', fields: a.e.fields },
      onWebsite: a.e.onWebsite,
      /** The date's page on the website, once it is published. */
      page: site ? `${site.address}/signup/${id}` : null,
      /** The sign-up for another website's iframe (a site for everyone only). */
      embed: site && !site.membersOnly ? `${site.address}/_embed/signup/${id}` : null,
      signups: rows.map((r): SignupItem => ({
        id: r.id, name: r.name, email: r.email, phone: r.phone, answers: Array.isArray(r.answers) ? r.answers : [], message: r.message, status: r.status,
        signedUpAt: new Date(r.signed_up_at).toISOString(), confirmedAt: r.confirmed_at ? new Date(r.confirmed_at).toISOString() : null,
      })),
    };
  }

  /** The sign-up's settings; more seats (or none) move the waiting up, who get a mail. */
  @Put()
  async settings(@Param('orgId') orgId: string, @Param('id') id: string, @Body() body: unknown, @Req() req: AuthenticatedRequest) {
    const a = await this.editable(req, orgId, id);
    if (!a) return { ok: false, error: 'forbidden' };
    const clean = cleanSignupSettings(body);
    if (!clean.ok) return clean;
    const s = clean.value;
    const deadline = s.deadline ? wallTimeToUtc(s.deadline, '23:59', await orgTimeZone(a.db, orgId)) : null;
    await a.db.execute(sql`
      UPDATE events SET signup_open = ${s.open}, signup_capacity = ${s.capacity}, signup_deadline = ${deadline}::timestamptz,
        signup_spec = ${JSON.stringify({ fields: s.fields })}::jsonb
      WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid`);
    const e = (await signupEvent(a.db, orgId, id))!;
    const moved = await seatsChanged(a.db, e);
    void this.tellMovedUp(a.db, e, moved).catch(() => {});
    void this.audit.record(orgId, a.callerId, 'event.signups', 'event', id).catch(() => {});
    return { ok: true, movedUp: moved.length };
  }

  /** Takes a sign-up off (its data goes); its seat goes to the first waiting, who gets a mail. */
  @Delete(':signupId')
  async remove(@Param('orgId') orgId: string, @Param('id') id: string, @Param('signupId') signupId: string, @Req() req: AuthenticatedRequest) {
    const a = await this.editable(req, orgId, id);
    if (!a) return { ok: false, error: 'forbidden' };
    if (!UUID.test(signupId)) return { ok: false, error: 'not-found' };
    const moved = await removeSignup(a.db, a.e, signupId);
    if (moved === null) return { ok: false, error: 'not-found' };
    void this.tellMovedUp(a.db, a.e, moved).catch(() => {});
    void this.audit.record(orgId, a.callerId, 'event.signup-remove', 'event', id).catch(() => {});
    return { ok: true, movedUp: moved.length };
  }
}
