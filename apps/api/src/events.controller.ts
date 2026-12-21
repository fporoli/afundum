import { Body, Controller, Delete, Get, Param, Post, Put, Query, Req } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { cleanAnswer, cleanEvent, eventOccurrences, type EventAnswer } from '@apensum/shared/events';
import { grantedScopes } from '@apensum/shared/permissions';
import { DbService, type Db } from './db.service';
import { callerUserId, can, isOrgMember, permissionIdsOf } from './access';
import type { AuthenticatedRequest } from './jwt.guard';
import { VersionsService } from './versions.service';
import { AuditService } from './audit.service';
import { clock, sqlNow, todayIn } from './clock';
import { EventMailService, type Invitee } from './event-mail.service';
import { eventsMailbox } from './ical';
import { answerCalendarItem, calendarItemsOf, calendarPeopleOf, moduleOfItem } from './calendar-items';
import { NotificationsService } from './notifications.service';
import { orgTimeZone } from './country';
import { modulesOf } from './modules-of';
import { NO_AUDIENCES, accountAudiences, audienceChoices, eventInvitees, validRefs, type AccountAudiences } from './event-audiences';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A date as the page shows it. */
export interface EventRow {
  id: string;
  seriesId: string | null;
  title: string;
  description: string;
  location: string;
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  askResponse: boolean;
  /** Sent as a calendar invitation by e-mail. */
  mailInvite: boolean;
  /** Those it is for see who else comes. */
  answersPublic: boolean;
  /** Shown on the organization's website (website.controller.ts). */
  onWebsite: boolean;
  cancelled: boolean;
  teams: { id: string; name: string }[];
  /** The modules' audiences it is for (a club's Gruppen): reference and name. */
  audiences: { ref: string; name: string }[];
  myAnswer: EventAnswer | null;
  myReason: string;
  /** Whether the caller is among those it is for (and may answer). */
  invited: boolean;
  counts: { yes: number; no: number; maybe: number };
  editable: boolean;
  /** Who it is for and what they answered: on a date the caller may edit, or one whose answers its people see (the calendar's filter by people). */
  invitees?: { userId: string; answer: EventAnswer | null }[];
  /** Sign-ups from the website, on a date the caller may edit that takes or took them: open, seats, how many have one, wait. */
  signups?: { open: boolean; capacity: number | null; confirmed: number; waiting: number };
}

/**
 * What the caller may do with dates: whether at all, for everyone (`all`), for the teams and modules' audiences they
 * lead (`own`); the teams they are in and their part in the modules' audiences (event-audiences.ts).
 */
export interface Rights { see: boolean; all: boolean; ownTeams: Set<string>; myTeams: Set<string>; ownRefs?: Set<string>; mine?: AccountAudiences }

/**
 * May one with these rights set a date for these teams and audiences (none = everyone): `all`, or every one of them
 * led by them.
 */
export function maySetEvent(r: Rights, teamIds: string[], refs: readonly string[] = []): boolean {
  const own = r.ownRefs ?? new Set<string>();
  return r.all || (teamIds.length + refs.length > 0 && teamIds.every((t) => r.ownTeams.has(t)) && refs.every((x) => own.has(x)));
}

/** Is the date for the person (everyone's, one of their teams, or an audience one of their people is in)? */
export function invitedTo(r: Rights, teamIds: string[], refs: readonly string[] = []): boolean {
  const mine = r.mine?.audiences ?? new Set<string>();
  return (teamIds.length === 0 && refs.length === 0) || teamIds.some((t) => r.myTeams.has(t)) || refs.some((x) => mine.has(x));
}

/** The caller's rights on dates and the teams they are in or lead (also for answers by e-mail, event-inbox.service.ts). */
export async function eventRights(db: Db, orgId: string, callerId: string): Promise<Rights> {
  const held = await permissionIdsOf(db, orgId, callerId);
  const see = grantedScopes(held, 'nav.events', 'see').size > 0;
  const edit = grantedScopes(held, 'nav.events', 'edit');
  const rows = (await db.execute(sql`
    SELECT t.id, t.lead_user_id = ${callerId}::uuid AS leads
    FROM teams t
    WHERE t.organization_id = ${orgId}::uuid AND (t.lead_user_id = ${callerId}::uuid OR EXISTS (
      SELECT 1 FROM team_members tm JOIN organization_memberships m ON m.id = tm.membership_id
      WHERE tm.team_id = t.id AND m.user_id = ${callerId}::uuid AND m.status = 'active'))`)).rows as { id: string; leads: boolean }[];
  // The modules' audiences: those the caller's people are in, and those they lead (a training group's leader).
  const mine = see || edit.size ? await accountAudiences(db, orgId, callerId) : NO_AUDIENCES;
  return {
    see,
    all: edit.has('all'),
    ownTeams: edit.has('own') ? new Set(rows.filter((r) => r.leads).map((r) => r.id)) : new Set(),
    myTeams: new Set(rows.map((r) => r.id)),
    // A module's audiences one leads (a club's training group, by the register): its dates are theirs to set, with
    // `edit:own` or merely seeing dates (a club's trainers hold no manager role).
    ownRefs: edit.has('own') || see ? mine.leads : new Set(),
    mine,
  };
}

/** Whether everyone in the organization sees every date and who comes (`settings.events.seeAll`). */
export async function seeAllOf(db: Db, orgId: string): Promise<boolean> {
  const [org] = (await db.execute(sql`SELECT (settings -> 'events' ->> 'seeAll') = 'true' AS see_all FROM organizations WHERE id = ${orgId}::uuid`)).rows as { see_all: boolean | null }[];
  return org?.see_all === true;
}

/** Saves one's yes, no or maybe (and reason) to a date, as of now. */
export async function saveAnswer(db: Db, eventId: string, userId: string, answer: EventAnswer, reason: string): Promise<void> {
  const now = clock.now().toISOString();
  await db.execute(sql`
    INSERT INTO event_responses (event_id, user_id, answer, reason, answered_at) VALUES (${eventId}::uuid, ${userId}::uuid, ${answer}, ${reason}, ${now}::timestamptz)
    ON CONFLICT (event_id, user_id) DO UPDATE SET answer = EXCLUDED.answer, reason = EXCLUDED.reason, answered_at = EXCLUDED.answered_at`);
}

/**
 * Termine (module "events", changeset 145, docs/dev/FEATURES.md "Events"): dates for everyone in the organization or
 * for some teams, e.g. a club's trainings, with yes / no / maybe from those they are for. Reading needs `nav.events`
 * and being one it is for (or one who may edit it); setting one needs `edit` on everyone (`all`) or on the teams one
 * leads (`own`, every team of the date led by the caller). The module off takes `nav.events` away.
 */
@Controller('organizations/:orgId/events')
export class EventsController {
  constructor(
    private readonly db: DbService, private readonly versions: VersionsService, private readonly mail: EventMailService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  /** The audit log's line about events (a series: the first, with how many), never what they say. */
  private log(orgId: string, callerId: string, action: string, targetType: string, targetId: string, metadata: Record<string, unknown> = {}): void {
    void this.audit.record(orgId, callerId, action, targetType, targetId, metadata).catch(() => {});
  }

  private rights(db: Db, orgId: string, callerId: string): Promise<Rights> {
    return eventRights(db, orgId, callerId);
  }

  private maySet(r: Rights, teamIds: string[], refs: readonly string[] = []): boolean {
    return maySetEvent(r, teamIds, refs);
  }

  /**
   * The caller, their rights and the organization's choice `settings.events.seeAll` (Termine's setting "everyone sees
   * every date and who comes"): then everyone who sees dates sees all of them, every team's, answering still only
   * those they are for.
   */
  private async caller(req: AuthenticatedRequest, orgId: string): Promise<{ db: Db; callerId: string; r: Rights; seeAll: boolean } | null> {
    const db = this.db.getDb();
    if (!db || !UUID.test(orgId)) return null;
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await isOrgMember(db, orgId, callerId))) return null;
    return { db, callerId, r: await this.rights(db, orgId, callerId), seeAll: await seeAllOf(db, orgId) };
  }

  /** The dates from `from` to `to` (local days; default: from today, three months) the caller is for or may edit. */
  @Get()
  async list(
    @Param('orgId') orgId: string, @Query('from') from: string | undefined, @Query('to') to: string | undefined, @Req() req: AuthenticatedRequest,
    @Query('people') people?: string,
  ) {
    const a = await this.caller(req, orgId);
    if (!a || !a.r.see) return { ok: true, events: [], teams: [], canCreate: false, items: [] };
    // Days in the organization's time zone.
    const zone = await orgTimeZone(a.db, orgId);
    const today = todayIn(zone);
    const first = from && DATE.test(from) ? from : today;
    const last = to && DATE.test(to) ? to : new Date(Date.parse(`${first}T12:00:00Z`) + 92 * 86_400_000).toISOString().slice(0, 10);
    const rows = (await a.db.execute(sql`
      SELECT e.id, e.series_id, e.title, e.description, e.location, e.starts_at, e.ends_at, e.all_day, e.ask_response, e.mail_invite, e.answers_public, e.on_website, e.cancelled_at IS NOT NULL AS cancelled,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) ORDER BY t.name) FROM event_teams et JOIN teams t ON t.id = et.team_id WHERE et.event_id = e.id), '[]'::jsonb) AS teams,
        COALESCE((SELECT array_agg(a.ref ORDER BY a.ref) FROM event_audiences a WHERE a.event_id = e.id), '{}') AS refs,
        r.answer AS my_answer, r.reason AS my_reason,
        -- The answers of accounts and of people without one (event_guest_responses).
        ((SELECT count(*) FILTER (WHERE x.answer = 'yes') FROM event_responses x WHERE x.event_id = e.id)
          + (SELECT count(*) FILTER (WHERE x.answer = 'yes') FROM event_guest_responses x WHERE x.event_id = e.id))::int AS yes,
        ((SELECT count(*) FILTER (WHERE x.answer = 'no') FROM event_responses x WHERE x.event_id = e.id)
          + (SELECT count(*) FILTER (WHERE x.answer = 'no') FROM event_guest_responses x WHERE x.event_id = e.id))::int AS no,
        ((SELECT count(*) FILTER (WHERE x.answer = 'maybe') FROM event_responses x WHERE x.event_id = e.id)
          + (SELECT count(*) FILTER (WHERE x.answer = 'maybe') FROM event_guest_responses x WHERE x.event_id = e.id))::int AS maybe,
        e.signup_open, e.signup_capacity,
        (SELECT count(*) FROM event_signups s WHERE s.event_id = e.id AND s.status = 'confirmed')::int AS signed_up,
        (SELECT count(*) FROM event_signups s WHERE s.event_id = e.id AND s.status = 'waiting')::int AS waiting
      FROM events e
      LEFT JOIN event_responses r ON r.event_id = e.id AND r.user_id = ${a.callerId}::uuid
      WHERE e.organization_id = ${orgId}::uuid
        AND e.starts_at >= (${first}::date::timestamp AT TIME ZONE ${zone})
        AND e.starts_at < ((${last}::date + 1)::timestamp AT TIME ZONE ${zone})
      ORDER BY e.starts_at, e.title`)).rows as Record<string, any>[];
    const events: EventRow[] = [];
    // The modules' audiences by reference, with their names (a club's Gruppen).
    const choices = await audienceChoices(a.db, orgId);
    const audienceName = new Map(choices.map((c) => [c.ref, c.name]));
    for (const e of rows) {
      const teams = e.teams as { id: string; name: string }[];
      const refs = e.refs as string[];
      const invited = invitedTo(a.r, teams.map((t) => t.id), refs);
      const editable = this.maySet(a.r, teams.map((t) => t.id), refs);
      if (!invited && !editable && !a.seeAll) continue;
      events.push({
        id: e.id, seriesId: e.series_id, title: e.title, description: e.description, location: e.location,
        startsAt: new Date(e.starts_at).toISOString(), endsAt: e.ends_at ? new Date(e.ends_at).toISOString() : null,
        allDay: e.all_day, askResponse: e.ask_response, mailInvite: e.mail_invite, answersPublic: e.answers_public, onWebsite: e.on_website, cancelled: e.cancelled, teams, invited,
        // A group's name may say more than its people should read (a club's «Mahnfälle»): who may not edit the date
        // reads only the names of the groups they are in.
        audiences: refs.map((ref) => ({ ref, name: editable || a.r.mine?.audiences.has(ref) ? audienceName.get(ref) ?? '' : '' })),
        myAnswer: e.my_answer ?? null, myReason: e.my_reason ?? '', counts: { yes: e.yes, no: e.no, maybe: e.maybe }, editable,
        // Sign-ups from the website (event-signups.controller.ts): their numbers, only for who may edit the date.
        ...(editable && (e.signup_open || e.signed_up || e.waiting) ? { signups: { open: e.signup_open, capacity: e.signup_capacity, confirmed: e.signed_up, waiting: e.waiting } } : {}),
      });
    }
    // The teams the caller may set dates for (all of the organization's, or the ones they lead).
    const teams = (await a.db.execute(sql`SELECT id, name FROM teams WHERE organization_id = ${orgId}::uuid ORDER BY name`)).rows as { id: string; name: string }[];
    const own = a.r.ownRefs ?? new Set<string>();
    const canCreate = a.r.all || a.r.ownTeams.size > 0 || own.size > 0;
    // For whoever sets dates: who each of theirs is for and what they answered (the calendar's filter by people),
    // and the people that may be (everyone, or the members and leads of the teams they lead).
    const shown = (e: EventRow) => e.editable || (e.answersPublic && (e.invited || a.seeAll));
    const editableIds = events.filter(shown).map((e) => e.id);
    if (editableIds.length) {
      // The accounts among them (the calendar's filter is by people with an account).
      const inv = await eventInvitees(a.db, orgId, editableIds);
      for (const e of events) {
        if (shown(e)) e.invitees = (inv.get(e.id) ?? []).filter((i) => i.userId).map((i) => ({ userId: i.userId!, answer: i.answer }));
      }
    }
    // The people the calendar's filter offers: whom the caller may set dates for, those of the dates whose answers
    // they see, and those whose entries a module shows them (e.g. the whole shift plan with "see all").
    const seenIds = [...new Set(events.flatMap((e) => (e.invitees ?? []).map((p) => p.userId)))];
    const ownTeams = [...a.r.ownTeams];
    const byModules = await calendarPeopleOf(a.db, { orgId, callerId: a.callerId });
    const moduleIds = byModules === 'all' ? [] : byModules.filter((id) => UUID.test(id));
    const members: { id: string; name: string }[] = canCreate || byModules === 'all' || moduleIds.length ? (await a.db.execute(sql`
      SELECT DISTINCT u.id, COALESCE(NULLIF(u.display_name, ''), u.email::text) AS name
      FROM organization_memberships m JOIN users u ON u.id = m.user_id AND (m.exit_at IS NULL OR m.exit_at > ${sqlNow()})
      WHERE m.organization_id = ${orgId}::uuid AND m.status = 'active' AND (${byModules === 'all'} OR m.user_id = ANY(${`{${moduleIds.join(',')}}`}::uuid[])
        OR (${canCreate} AND (${a.r.all} OR EXISTS (
          SELECT 1 FROM teams t WHERE t.id = ANY(${`{${ownTeams.join(',')}}`}::uuid[]) AND (t.lead_user_id = m.user_id
            OR EXISTS (SELECT 1 FROM team_members tm WHERE tm.team_id = t.id AND tm.membership_id = m.id))))))
      ORDER BY name`)).rows as { id: string; name: string }[] : [];
    const known = new Set(members.map((m) => m.id));
    const others = seenIds.filter((id) => !known.has(id));
    if (others.length) {
      members.push(...((await a.db.execute(sql`
        SELECT id, COALESCE(NULLIF(display_name, ''), email::text) AS name FROM users WHERE id = ANY(${`{${others.join(',')}}`}::uuid[])`)).rows as { id: string; name: string }[]));
      members.sort((x, y) => x.name.localeCompare(y.name));
    }
    // The mailbox invitations come from and answers go to (for whoever sets dates).
    const [org] = canCreate ? (await a.db.execute(sql`SELECT slug::text AS slug FROM organizations WHERE id = ${orgId}::uuid`)).rows as { slug: string }[] : [];
    // The modules' entries (e.g. published shifts) of the caller, or of the people picked in the calendar's filter
    // (each module shows only what the caller may see of them), in the lists and the calendar.
    const picked = (people ?? '').split(',').filter((id) => UUID.test(id)).slice(0, 50);
    const items = await calendarItemsOf(a.db, { orgId, callerId: a.callerId, userIds: picked.length ? picked : [a.callerId], from: first, to: last });
    return { ok: true, events, items, teams: teams.filter((t) => a.r.all || a.r.ownTeams.has(t.id)), canCreate, members, mailbox: org ? eventsMailbox(org.slug) : null,
      // The modules' audiences the caller may set dates for (all, or those they lead), e.g. a club's Gruppen.
      audiences: choices.filter((c) => a.r.all || own.has(c.ref)),
      // The website module on: a date may be shown there (`on_website`).
      website: (await modulesOf(a.db, orgId)).website === true,
      seeAll: a.seeAll, canConfigure: await can(a.db, orgId, a.callerId, 'nav.orgSettings', 'edit') };
  }

  /** A new date, once or weekly until a day (each occurrence its own row, `series_id` the same). */
  @Post()
  async create(@Param('orgId') orgId: string, @Body() body: unknown, @Req() req: AuthenticatedRequest) {
    const a = await this.caller(req, orgId);
    if (!a) return { ok: false, error: 'forbidden' };
    const c = cleanEvent(body);
    if (!c.ok) return c;
    const e = c.value;
    if (!this.maySet(a.r, e.teamIds, e.audienceRefs)) return { ok: false, error: 'forbidden' };
    if (!(await this.teamsOf(a.db, orgId, e.teamIds))) return { ok: false, error: 'invalid-team' };
    if (!(await validRefs(a.db, orgId, e.audienceRefs))) return { ok: false, error: 'invalid-audience' };
    const occurrences = eventOccurrences(e, await orgTimeZone(a.db, orgId));
    if (!occurrences) return { ok: false, error: 'too-many-occurrences' };
    const seriesId = occurrences.length > 1 ? randomUUID() : null;
    const ids: string[] = [];
    await a.db.transaction(async (tx) => {
      for (const o of occurrences) {
        const id = randomUUID();
        ids.push(id);
        await tx.execute(sql`
          INSERT INTO events (id, organization_id, series_id, title, description, location, starts_at, original_start, ends_at, all_day, ask_response, mail_invite, answers_public, on_website, created_by)
          VALUES (${id}::uuid, ${orgId}::uuid, ${seriesId}::uuid, ${e.title}, ${e.description}, ${e.location}, ${o.startsAt}::timestamptz, ${o.startsAt}::timestamptz,
                  ${o.endsAt}::timestamptz, ${e.allDay}, ${e.askResponse}, ${e.mailInvite}, ${e.answersPublic}, ${e.onWebsite}, ${a.callerId}::uuid)`);
        for (const t of e.teamIds) await tx.execute(sql`INSERT INTO event_teams (event_id, team_id) VALUES (${id}::uuid, ${t}::uuid)`);
        for (const ref of e.audienceRefs) await tx.execute(sql`INSERT INTO event_audiences (event_id, ref) VALUES (${id}::uuid, ${ref})`);
      }
    });
    for (const id of ids) void this.versions.record('events', id, 'insert', a.callerId, { title: e.title, teams: e.teamIds, audiences: e.audienceRefs, series_id: seriesId }).catch(() => {});
    if (ids.length) this.log(orgId, a.callerId, 'event.create', 'event', ids[0], ids.length > 1 ? { count: ids.length } : {});
    if (e.mailInvite) this.mail.send(a.db, orgId, a.callerId, 'new', await this.mail.load(a.db, orgId, ids));
    return { ok: true, ids, seriesId };
  }

  /** Changes one occurrence (its day, times, texts and teams); the rest of its series stays. */
  @Put(':id')
  async update(@Param('orgId') orgId: string, @Param('id') id: string, @Body() body: unknown, @Req() req: AuthenticatedRequest) {
    const a = await this.caller(req, orgId);
    if (!a) return { ok: false, error: 'forbidden' };
    const current = await this.editableEvent(a, orgId, id);
    if (!current) return { ok: false, error: 'forbidden' };
    const c = cleanEvent({ ...(body as object), repeatUntil: '' });
    if (!c.ok) return c;
    const e = c.value;
    if (!this.maySet(a.r, e.teamIds, e.audienceRefs)) return { ok: false, error: 'forbidden' };
    if (!(await this.teamsOf(a.db, orgId, e.teamIds))) return { ok: false, error: 'invalid-team' };
    if (!(await validRefs(a.db, orgId, e.audienceRefs))) return { ok: false, error: 'invalid-audience' };
    const [o] = eventOccurrences(e, await orgTimeZone(a.db, orgId)) ?? [];
    // Who it was for: whoever is no longer gets a cancellation.
    const before = (await this.mail.invitees(a.db, orgId, [id])).get(id) ?? [];
    const [wasMailed] = await this.mail.load(a.db, orgId, [id]);
    await a.db.transaction(async (tx) => {
      await tx.execute(sql`UPDATE events SET title = ${e.title}, description = ${e.description}, location = ${e.location}, starts_at = ${o.startsAt}::timestamptz,
        ends_at = ${o.endsAt}::timestamptz, all_day = ${e.allDay}, ask_response = ${e.askResponse}, mail_invite = ${e.mailInvite}, answers_public = ${e.answersPublic}, on_website = ${e.onWebsite},
        ical_sequence = ical_sequence + 1 WHERE id = ${id}::uuid`);
      await tx.execute(sql`DELETE FROM event_teams WHERE event_id = ${id}::uuid`);
      for (const t of e.teamIds) await tx.execute(sql`INSERT INTO event_teams (event_id, team_id) VALUES (${id}::uuid, ${t}::uuid)`);
      await tx.execute(sql`DELETE FROM event_audiences WHERE event_id = ${id}::uuid`);
      for (const ref of e.audienceRefs) await tx.execute(sql`INSERT INTO event_audiences (event_id, ref) VALUES (${id}::uuid, ${ref})`);
    });
    void this.versions.record('events', id, 'update_delta', a.callerId, { title: e.title, starts_at: o.startsAt, teams: e.teamIds, audiences: e.audienceRefs }).catch(() => {});
    this.log(orgId, a.callerId, 'event.update', 'event', id);
    const now = await this.mail.load(a.db, orgId, [id]);
    const after = (await this.mail.invitees(a.db, orgId, [id])).get(id) ?? [];
    if (now[0]?.mailInvite) {
      this.mail.send(a.db, orgId, a.callerId, 'changed', now, new Map([[id, after]]));
      const stays = new Set(after.map((p) => p.key));
      this.mail.send(a.db, orgId, a.callerId, 'cancelled', now, new Map([[id, before.filter((p) => !stays.has(p.key))]]));
    } else if (wasMailed?.mailInvite && now[0]) {
      // No longer sent by mail: out of the calendars it went to.
      this.mail.send(a.db, orgId, a.callerId, 'cancelled', [{ ...now[0], mailInvite: true }], new Map([[id, before]]));
    }
    return { ok: true };
  }

  /** Cancels (or takes back the cancellation of) one occurrence or the rest of its series from it on. */
  @Post(':id/cancel')
  async cancel(@Param('orgId') orgId: string, @Param('id') id: string, @Body() body: { series?: unknown; undo?: unknown }, @Req() req: AuthenticatedRequest) {
    const a = await this.caller(req, orgId);
    if (!a) return { ok: false, error: 'forbidden' };
    const current = await this.editableEvent(a, orgId, id);
    if (!current) return { ok: false, error: 'forbidden' };
    const at = body?.undo === true ? null : clock.now().toISOString();
    const ids = await this.targets(a.db, orgId, current, body?.series === true);
    await a.db.execute(sql`UPDATE events SET cancelled_at = ${at}::timestamptz, ical_sequence = ical_sequence + 1 WHERE id = ANY(${`{${ids.join(',')}}`}::uuid[])`);
    for (const x of ids) void this.versions.record('events', x, 'update_delta', a.callerId, { cancelled: at !== null }).catch(() => {});
    this.log(orgId, a.callerId, at === null ? 'event.uncancel' : 'event.cancel', 'event', id, ids.length > 1 ? { count: ids.length } : {});
    this.mail.send(a.db, orgId, a.callerId, at === null ? 'changed' : 'cancelled', await this.mail.load(a.db, orgId, ids));
    return { ok: true, count: ids.length };
  }

  /** Deletes one occurrence or the rest of its series from it on (with their answers). */
  @Delete(':id')
  async remove(@Param('orgId') orgId: string, @Param('id') id: string, @Query('series') series: string | undefined, @Req() req: AuthenticatedRequest) {
    const a = await this.caller(req, orgId);
    if (!a) return { ok: false, error: 'forbidden' };
    const current = await this.editableEvent(a, orgId, id);
    if (!current) return { ok: false, error: 'forbidden' };
    const ids = await this.targets(a.db, orgId, current, series === '1');
    // Cancelled in the calendars it went to (what they were and who they were for, read before they go).
    const gone = (await this.mail.load(a.db, orgId, ids)).filter((e) => !e.cancelled).map((e) => ({ ...e, sequence: e.sequence + 1 }));
    const to: Map<string, Invitee[]> = await this.mail.invitees(a.db, orgId, gone.map((e) => e.id));
    await a.db.execute(sql`DELETE FROM events WHERE id = ANY(${`{${ids.join(',')}}`}::uuid[])`);
    for (const x of ids) void this.versions.record('events', x, 'delete', a.callerId, {}).catch(() => {});
    this.log(orgId, a.callerId, 'event.delete', 'event', id, ids.length > 1 ? { count: ids.length } : {});
    this.mail.send(a.db, orgId, a.callerId, 'cancelled', gone, to);
    return { ok: true, count: ids.length };
  }

  /** The caller's yes, no or maybe (with a reason): only one the date is for, while it asks and stands. */
  /**
   * One's answer to a module's entry (`{id, answer, reason}`, e.g. a shift): handed to the module, which checks it is
   * the caller's and still open (and tells the planner of a no).
   */
  @Post('items/answer')
  async answerItem(@Param('orgId') orgId: string, @Body() body: { id?: unknown; answer?: unknown; reason?: unknown }, @Req() req: AuthenticatedRequest) {
    const a = await this.caller(req, orgId);
    if (!a) return { ok: false, error: 'forbidden' };
    if (!a.r.see) return { ok: false, error: 'forbidden' };
    const item = typeof body?.id === 'string' ? moduleOfItem(body.id) : null;
    if (!item) return { ok: false, error: 'unknown-item' };
    const clean = cleanAnswer(body);
    if (!clean.ok) return clean;
    return answerCalendarItem(a.db, item.module, {
      orgId, userId: a.callerId, answer: clean.answer, reason: clean.reason, via: 'app', itemId: item.rest,
    }, { notifications: this.notifications });
  }

  @Post(':id/response')
  async respond(@Param('orgId') orgId: string, @Param('id') id: string, @Body() body: unknown, @Req() req: AuthenticatedRequest) {
    const a = await this.caller(req, orgId);
    if (!a || !a.r.see || !UUID.test(id)) return { ok: false, error: 'forbidden' };
    const c = cleanAnswer(body);
    if (!c.ok) return c;
    const event = await this.eventOf(a.db, orgId, id);
    if (!event) return { ok: false, error: 'not-found' };
    if (!invitedTo(a.r, event.teams, event.refs)) return { ok: false, error: 'forbidden' };
    if (!event.askResponse || event.cancelled) return { ok: false, error: 'no-response-asked' };
    await saveAnswer(a.db, id, a.callerId, c.answer, c.reason);
    // One answer per person: what was given for the caller's people before (through a module's page) gives way.
    const persons = [...(a.r.mine?.persons ?? [])];
    if (persons.length) await a.db.execute(sql`DELETE FROM event_guest_responses WHERE event_id = ${id}::uuid AND person_ref = ANY(${`{${persons.join(',')}}`}::text[])`);
    void this.versions.record('event_responses', id, 'update_delta', a.callerId, { answer: c.answer }).catch(() => {});
    return { ok: true, answer: c.answer, reason: c.reason };
  }

  /** Termine's setting (whoever edits the organization's settings): everyone sees every date and who comes. */
  @Put('settings/visibility')
  async setSettings(@Param('orgId') orgId: string, @Body() body: { seeAll?: unknown }, @Req() req: AuthenticatedRequest) {
    const a = await this.caller(req, orgId);
    if (!a || !(await can(a.db, orgId, a.callerId, 'nav.orgSettings', 'edit'))) return { ok: false, error: 'forbidden' };
    if (typeof body?.seeAll !== 'boolean') return { ok: false, error: 'invalid-settings' };
    await a.db.execute(sql`UPDATE organizations SET settings = jsonb_set(COALESCE(settings, '{}'::jsonb), '{events}',
      COALESCE(settings -> 'events', '{}'::jsonb) || jsonb_build_object('seeAll', ${body.seeAll}::boolean)) WHERE id = ${orgId}::uuid`);
    void this.versions.record('organizations', orgId, 'update_delta', a.callerId, { events_see_all: body.seeAll }).catch(() => {});
    this.log(orgId, a.callerId, 'event.visibility', 'organization', orgId);
    return { ok: true, seeAll: body.seeAll };
  }

  /**
   * Who a date is for and what they answered: yes, no, maybe or not yet; for whoever may edit it, with the reasons,
   * and for those it is for when its answers are public (`answers_public`), without them.
   */
  @Get(':id/responses')
  async responses(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const a = await this.caller(req, orgId);
    if (!a) return { ok: true, people: [] };
    const event = await this.eventOf(a.db, orgId, id);
    if (!event) return { ok: true, people: [] };
    const editable = this.maySet(a.r, event.teams, event.refs);
    if (!editable && !(a.r.see && event.answersPublic && (a.seeAll || invitedTo(a.r, event.teams, event.refs)))) return { ok: true, people: [] };
    // Accounts and the modules' people without one (`userId` null: they answer through the module's page or by mail).
    const people = (await eventInvitees(a.db, orgId, [id])).get(id) ?? [];
    return {
      ok: true,
      people: people.map((p) => ({
        userId: p.userId, key: p.key, name: p.name, answer: p.answer, reason: editable ? p.reason : '',
        answeredAt: p.answeredAt, guest: p.userId === null,
      })),
    };
  }

  // -------------------------------------------------------------------------------------------------------------

  /** Every id is a team of the organization. */
  private async teamsOf(db: Db, orgId: string, teamIds: string[]): Promise<boolean> {
    if (teamIds.length === 0) return true;
    const rows = (await db.execute(sql`SELECT count(*)::int AS n FROM teams WHERE organization_id = ${orgId}::uuid AND id = ANY(${`{${teamIds.join(',')}}`}::uuid[])`)).rows as { n: number }[];
    return rows[0]?.n === teamIds.length;
  }

  private async eventOf(db: Db, orgId: string, id: string): Promise<{ id: string; seriesId: string | null; startsAt: string; teams: string[]; refs: string[]; askResponse: boolean; answersPublic: boolean; cancelled: boolean } | null> {
    if (!UUID.test(id)) return null;
    const [e] = (await db.execute(sql`
      SELECT e.id, e.series_id, e.starts_at, e.ask_response, e.answers_public, e.cancelled_at IS NOT NULL AS cancelled,
        COALESCE((SELECT array_agg(et.team_id::text) FROM event_teams et WHERE et.event_id = e.id), '{}') AS teams,
        COALESCE((SELECT array_agg(a.ref) FROM event_audiences a WHERE a.event_id = e.id), '{}') AS refs
      FROM events e WHERE e.id = ${id}::uuid AND e.organization_id = ${orgId}::uuid`)).rows as Record<string, any>[];
    return e ? { id: e.id, seriesId: e.series_id, startsAt: new Date(e.starts_at).toISOString(), teams: e.teams, refs: e.refs, askResponse: e.ask_response, answersPublic: e.answers_public, cancelled: e.cancelled } : null;
  }

  /** The date, when the caller may edit it (everyone's, or every one of its teams and audiences led by the caller). */
  private async editableEvent(a: { db: Db; r: Rights }, orgId: string, id: string) {
    const e = await this.eventOf(a.db, orgId, id);
    return e && this.maySet(a.r, e.teams, e.refs) ? e : null;
  }

  /** The occurrence, or with `series` it and the later ones of its series (the caller may edit them). */
  private async targets(db: Db, orgId: string, e: { id: string; seriesId: string | null; startsAt: string }, series: boolean): Promise<string[]> {
    if (!series || !e.seriesId) return [e.id];
    const rows = (await db.execute(sql`SELECT id FROM events WHERE organization_id = ${orgId}::uuid AND series_id = ${e.seriesId}::uuid AND starts_at >= ${e.startsAt}::timestamptz`)).rows as { id: string }[];
    return rows.map((r) => r.id);
  }
}
