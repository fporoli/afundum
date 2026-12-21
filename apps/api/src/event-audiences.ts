import { sql } from 'drizzle-orm';
import type { EventAnswer } from '@apensum/shared/events';
import type { Db } from './db.service';
import { clock, sqlNow, todayIn } from './clock';
import { modulesOf } from './modules-of';
import { orgTimeZone } from './country';

/**
 * Termine for a module's audiences (docs/PLUGINS.md "Event audiences"): a module offers groups it keeps (a club's Gruppen)
 * as whom a date is for, besides the core's teams, and names their people, with or without an account here. The core
 * keeps the dates, the answers and the mails; the module only says who is in what. A reference is
 * `<module>:<key>`, the module's key `<kind>:<id>` (`club:group:<id>`, a person `club:person:<id>`), the id a row of the
 * module's table `<kind>s` (the move maps it so, org-move-sources.ts).
 */

/** An audience to pick (a group), by the module's key. */
export interface EventAudience {
  /** `<kind>:<id>`, e.g. `group:<id>`; the core prefixes the module's id. */
  key: string;
  name: string;
  /** The audience it stands under (the picker indents it), or null. */
  parentKey?: string | null;
}

/** One of a module's people a date is for. */
export interface EventPerson {
  /** `person:<id>`; the core prefixes the module's id. */
  key: string;
  name: string;
  /** Where the invitation goes (their own address, or their household's), lower case; null: none. */
  email: string | null;
  /** de, fr, it or en. */
  locale: string;
  /** The account the module linked to them by hand, if any; the core also ties them by a proven address. */
  userId: string | null;
}

export interface EventAudienceSource {
  /** The audiences of the organization (whoever may set dates for everyone picks any; others those they lead). */
  list(db: Db, q: { orgId: string }): Promise<EventAudience[]>;
  /** The people of these audiences on that day (local, yyyy-mm-dd); no keys: everyone the module counts (a club's members). */
  people(db: Db, q: { orgId: string; keys: string[]; day: string }): Promise<EventPerson[]>;
  /**
   * An account's part: its people (linked by hand, or by its proven address `email`), the audiences they are in and those
   * they lead (a training group's leader sets its dates with `nav.events:edit:own`).
   */
  account(db: Db, q: { orgId: string; userId: string; email: string | null; day: string }): Promise<{ persons: string[]; audiences: string[]; leads: string[] }>;
  /** The people an address belongs to (an answer by a mail calendar from someone without an account). */
  byEmail(db: Db, q: { orgId: string; email: string; day: string }): Promise<string[]>;
  /** A page where those people see and answer their dates without signing in (in the invitation mail), or null. */
  answerLink?(db: Db, q: { orgId: string; email: string }): Promise<string | null>;
}

const SOURCES = new Map<string, EventAudienceSource>();

/** Registers a plugin's audiences (ApiPlugin.eventAudiences); asked only while its module is on. */
export function registerEventAudiences(module: string, source: EventAudienceSource): void {
  SOURCES.set(module, source);
}

/** Forgets every registered source (tests). */
export function clearEventAudiences(): void {
  SOURCES.clear();
}

/** The module a reference names and its key (`club:group:<id>` -> club, group:<id>), or null. */
export function splitRef(ref: string): { module: string; key: string } | null {
  const m = /^([a-z][a-z0-9]*):([a-z]+:[0-9a-f-]{36})$/i.exec(ref);
  return m ? { module: m[1], key: m[2] } : null;
}

/** The sources of the modules on in the organization. */
async function sourcesOn(db: Db, orgId: string): Promise<[string, EventAudienceSource][]> {
  if (SOURCES.size === 0) return [];
  const on = await modulesOf(db, orgId);
  return [...SOURCES.entries()].filter(([module]) => on[module] === true);
}

/** Whether any module on offers audiences (a club's Termine pick Gruppen). */
export async function hasAudiences(db: Db, orgId: string): Promise<boolean> {
  return (await sourcesOn(db, orgId)).length > 0;
}

/** The audiences to pick, as references with their names (a module that fails is logged and left out). */
export async function audienceChoices(db: Db, orgId: string): Promise<{ ref: string; name: string; parentRef: string | null }[]> {
  const out: { ref: string; name: string; parentRef: string | null }[] = [];
  for (const [module, source] of await sourcesOn(db, orgId)) {
    try {
      for (const a of await source.list(db, { orgId })) out.push({ ref: `${module}:${a.key}`, name: a.name, parentRef: a.parentKey ? `${module}:${a.parentKey}` : null });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`eventAudiences.list of ${module} failed: ${err instanceof Error ? err.message : err}`);
    }
  }
  return out;
}

/** An account's part in the modules' audiences: its people, the audiences they are in and those they lead (references). */
export interface AccountAudiences { persons: Set<string>; audiences: Set<string>; leads: Set<string> }

export const NO_AUDIENCES: AccountAudiences = { persons: new Set(), audiences: new Set(), leads: new Set() };

/** The account's proven address in the organization (an active member's, verified), lower case, or null. */
async function verifiedEmail(db: Db, orgId: string, userId: string): Promise<string | null> {
  const [row] = (await db.execute(sql`SELECT lower(u.email::text) AS email FROM users u
    JOIN organization_memberships m ON m.user_id = u.id AND m.organization_id = ${orgId}::uuid AND m.status = 'active'
    WHERE u.id = ${userId}::uuid AND u.email_verified_at IS NOT NULL`)).rows as { email: string }[];
  return row?.email ?? null;
}

/** What the modules say of an account: through the people it is (linked by hand, or by its proven address). */
export async function accountAudiences(db: Db, orgId: string, userId: string): Promise<AccountAudiences> {
  const sources = await sourcesOn(db, orgId);
  if (!sources.length) return NO_AUDIENCES;
  const email = await verifiedEmail(db, orgId, userId);
  const day = await localToday(db, orgId);
  const out: AccountAudiences = { persons: new Set(), audiences: new Set(), leads: new Set() };
  for (const [module, source] of sources) {
    try {
      const a = await source.account(db, { orgId, userId, email, day });
      for (const k of a.persons) out.persons.add(`${module}:${k}`);
      for (const k of a.audiences) out.audiences.add(`${module}:${k}`);
      for (const k of a.leads) out.leads.add(`${module}:${k}`);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`eventAudiences.account of ${module} failed: ${err instanceof Error ? err.message : err}`);
    }
  }
  return out;
}

/** Today in the organization's time zone. */
async function localToday(db: Db, orgId: string): Promise<string> {
  return todayIn(await orgTimeZone(db, orgId));
}

/** Whether every reference is an audience the organization's modules offer now. */
export async function validRefs(db: Db, orgId: string, refs: readonly string[]): Promise<boolean> {
  if (refs.length === 0) return true;
  const known = new Set((await audienceChoices(db, orgId)).map((c) => c.ref));
  return refs.every((r) => known.has(r));
}

/** One a date is for: an account (`user:<id>`) or a module's person without one (`club:person:<id>`), with their answer. */
export interface EventInvitee {
  key: string;
  userId: string | null;
  /** The module's people this is (an account may be several: a parent and the child linked to them). */
  personRefs: string[];
  name: string;
  email: string | null;
  locale: string;
  /** An account that may sign in (mails go only to these and to people without an account). */
  active: boolean;
  answer: EventAnswer | null;
  reason: string;
  answeredAt: string | null;
  via: 'app' | 'link' | 'mail' | null;
}

/** A date as the invitees are worked out from: its teams, its audiences and its local day. */
interface Scope { id: string; day: string; teams: number; refs: string[] }

/**
 * Who each date is for, with what they answered: the members and leads of its teams (none and no audiences: everyone
 * in the organization), and the people of its audiences (none and no teams: everyone each module on counts, e.g. a
 * club's members). A module's person tied to an account (linked by hand, or their address the account's proven one) is
 * that account; the others are guests. An account's own answer counts first, else one given for its people.
 */
export async function eventInvitees(db: Db, orgId: string, ids: readonly string[]): Promise<Map<string, EventInvitee[]>> {
  const out = new Map<string, EventInvitee[]>(ids.map((id) => [id, []]));
  if (ids.length === 0) return out;
  const idList = `{${ids.join(',')}}`;
  const zone = await orgTimeZone(db, orgId);
  const scopes = (await db.execute(sql`
    SELECT e.id, to_char(e.starts_at AT TIME ZONE ${zone}, 'YYYY-MM-DD') AS day,
      (SELECT count(*) FROM event_teams et WHERE et.event_id = e.id)::int AS teams,
      COALESCE((SELECT array_agg(a.ref ORDER BY a.ref) FROM event_audiences a WHERE a.event_id = e.id), '{}') AS refs
    FROM events e WHERE e.organization_id = ${orgId}::uuid AND e.id = ANY(${idList}::uuid[])`)).rows as unknown as Scope[];

  // The accounts by the core's rule: everyone (no teams, no audiences), or the members and leads of the date's teams.
  const accounts = (await db.execute(sql`
    SELECT e.id AS event_id, u.id AS user_id, u.email::text AS email, COALESCE(NULLIF(u.display_name, ''), u.email::text) AS name, u.locale,
      u.status = 'active' AS active
    FROM events e
    JOIN organization_memberships m ON m.organization_id = e.organization_id AND m.status = 'active'
    JOIN users u ON u.id = m.user_id AND (m.exit_at IS NULL OR m.exit_at > ${sqlNow()})
    WHERE e.organization_id = ${orgId}::uuid AND e.id = ANY(${idList}::uuid[]) AND (
      (NOT EXISTS (SELECT 1 FROM event_teams et WHERE et.event_id = e.id) AND NOT EXISTS (SELECT 1 FROM event_audiences a WHERE a.event_id = e.id))
      OR EXISTS (SELECT 1 FROM event_teams et JOIN team_members tm ON tm.team_id = et.team_id WHERE et.event_id = e.id AND tm.membership_id = m.id)
      OR EXISTS (SELECT 1 FROM event_teams et JOIN teams t ON t.id = et.team_id WHERE et.event_id = e.id AND t.lead_user_id = m.user_id))`)).rows as
    { event_id: string; user_id: string; email: string; name: string; locale: string | null; active: boolean }[];
  const byEvent = new Map<string, Map<string, EventInvitee>>(ids.map((id) => [id, new Map()]));
  const account = (r: { user_id: string; email: string; name: string; locale: string | null; active: boolean }): EventInvitee => ({
    key: `user:${r.user_id}`, userId: r.user_id, personRefs: [], name: r.name, email: r.email, locale: (r.locale ?? 'de').slice(0, 2), active: r.active,
    answer: null, reason: '', answeredAt: null, via: null,
  });
  for (const r of accounts) byEvent.get(r.event_id)?.set(`user:${r.user_id}`, account(r));

  // The modules' people: per date its audiences' (or everyone's, for a date for everyone), asked once per day and set.
  const sources = new Map(await sourcesOn(db, orgId));
  const asked = new Map<string, Promise<EventPerson[]>>();
  const peopleOf = (module: string, keys: string[], day: string): Promise<EventPerson[]> => {
    const id = `${module}|${day}|${keys.join(',')}`;
    if (!asked.has(id)) {
      asked.set(id, sources.get(module)!.people(db, { orgId, keys, day }).catch((err) => {
        // eslint-disable-next-line no-console
        console.error(`eventAudiences.people of ${module} failed: ${err instanceof Error ? err.message : err}`);
        return [];
      }));
    }
    return asked.get(id)!;
  };
  const persons = new Map<string, (EventPerson & { ref: string })[]>();
  for (const s of scopes) {
    const list: (EventPerson & { ref: string })[] = [];
    if (s.refs.length === 0 && s.teams === 0) {
      for (const module of sources.keys()) for (const p of await peopleOf(module, [], s.day)) list.push({ ...p, ref: `${module}:${p.key}` });
    } else {
      const byModule = new Map<string, string[]>();
      for (const ref of s.refs) {
        const r = splitRef(ref);
        if (r && sources.has(r.module)) byModule.set(r.module, [...(byModule.get(r.module) ?? []), r.key]);
      }
      for (const [module, keys] of byModule) for (const p of await peopleOf(module, keys, s.day)) list.push({ ...p, ref: `${module}:${p.key}` });
    }
    persons.set(s.id, list);
  }

  // Ties to accounts: linked by hand (an active member), else the person's address an active member's proven one.
  const all = [...persons.values()].flat();
  const ties = await tiesOf(db, orgId, all);
  const tiedUsers = [...new Set([...ties.values()])].filter((u) => ![...byEvent.values()].some((m) => m.has(`user:${u}`)));
  const users = new Map<string, EventInvitee>();
  if (tiedUsers.length) {
    for (const r of (await db.execute(sql`SELECT u.id AS user_id, u.email::text AS email, COALESCE(NULLIF(u.display_name, ''), u.email::text) AS name, u.locale,
        u.status = 'active' AS active FROM users u WHERE u.id = ANY(${`{${tiedUsers.join(',')}}`}::uuid[])`)).rows as { user_id: string; email: string; name: string; locale: string | null; active: boolean }[]) {
      users.set(r.user_id, account(r));
    }
  }
  for (const [eventId, list] of persons) {
    const m = byEvent.get(eventId)!;
    for (const p of list) {
      const userId = ties.get(p.ref) ?? null;
      if (userId) {
        let a = m.get(`user:${userId}`);
        if (!a) {
          const known = users.get(userId) ?? [...byEvent.values()].map((x) => x.get(`user:${userId}`)).find(Boolean);
          if (!known) continue;
          a = { ...known, personRefs: [] };
          m.set(a.key, a);
        }
        if (!a.personRefs.includes(p.ref)) a.personRefs.push(p.ref);
      } else if (!m.has(p.ref)) {
        m.set(p.ref, {
          key: p.ref, userId: null, personRefs: [p.ref], name: p.name, email: p.email, locale: p.locale, active: false,
          answer: null, reason: '', answeredAt: null, via: null,
        });
      }
    }
  }

  // The answers: an account's own first, else one given for one of its people (before the account was theirs).
  const answers = (await db.execute(sql`SELECT event_id, user_id, answer, reason, answered_at FROM event_responses WHERE event_id = ANY(${idList}::uuid[])`)).rows as
    { event_id: string; user_id: string; answer: EventAnswer; reason: string; answered_at: string }[];
  const guests = (await db.execute(sql`SELECT event_id, person_ref, answer, reason, answered_at, via FROM event_guest_responses WHERE event_id = ANY(${idList}::uuid[])`)).rows as
    { event_id: string; person_ref: string; answer: EventAnswer; reason: string; answered_at: string; via: 'link' | 'mail' }[];
  for (const g of guests) {
    const m = byEvent.get(g.event_id);
    const who = m && [...m.values()].find((i) => i.personRefs.includes(g.person_ref));
    if (who && (!who.answeredAt || new Date(g.answered_at) > new Date(who.answeredAt))) {
      Object.assign(who, { answer: g.answer, reason: g.reason, answeredAt: new Date(g.answered_at).toISOString(), via: g.via });
    }
  }
  for (const r of answers) {
    const who = byEvent.get(r.event_id)?.get(`user:${r.user_id}`);
    if (who) Object.assign(who, { answer: r.answer, reason: r.reason, answeredAt: new Date(r.answered_at).toISOString(), via: 'app' });
  }
  for (const [id, m] of byEvent) out.set(id, [...m.values()].sort((a, b) => a.name.localeCompare(b.name)));
  return out;
}

/** Each person's account (`ref` -> user id): linked by hand and an active member, else their address an active member's proven one. */
async function tiesOf(db: Db, orgId: string, people: readonly (EventPerson & { ref: string })[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!people.length) return out;
  const linked = [...new Set(people.map((p) => p.userId).filter((u): u is string => !!u && /^[0-9a-f-]{36}$/i.test(u)))];
  const emails = [...new Set(people.map((p) => (p.email ?? '').toLowerCase()).filter((e) => /^[^\s@,{}"]+@[^\s@,{}"]+$/.test(e)))];
  const rows = (await db.execute(sql`SELECT u.id, lower(u.email::text) AS email, u.email_verified_at IS NOT NULL AS verified FROM users u
    JOIN organization_memberships m ON m.user_id = u.id AND m.organization_id = ${orgId}::uuid AND m.status = 'active' AND (m.exit_at IS NULL OR m.exit_at > ${sqlNow()})
    WHERE u.id = ANY(${`{${linked.join(',')}}`}::uuid[]) OR lower(u.email::text) = ANY(${`{${emails.join(',')}}`}::text[])`)).rows as { id: string; email: string; verified: boolean }[];
  const members = new Set(rows.map((r) => r.id));
  const byEmail = new Map(rows.filter((r) => r.verified).map((r) => [r.email, r.id]));
  for (const p of people) {
    const id = p.userId && members.has(p.userId) ? p.userId : byEmail.get((p.email ?? '').toLowerCase());
    if (id) out.set(p.ref, id);
  }
  return out;
}

/**
 * Saves the answer of a module's person to a date they are among those it is for: as their account's when they are
 * one (so nobody answers twice), else as a guest's. `not-invited` when they are not among them.
 */
export async function saveGuestAnswer(
  db: Db, orgId: string, eventId: string, personRef: string, answer: EventAnswer, reason: string, via: 'link' | 'mail',
): Promise<{ ok: true; userId: string | null } | { ok: false; error: string }> {
  const who = ((await eventInvitees(db, orgId, [eventId])).get(eventId) ?? []).find((i) => i.personRefs.includes(personRef));
  if (!who) return { ok: false, error: 'not-invited' };
  const now = clock.now().toISOString();
  if (who.userId) {
    await db.execute(sql`
      INSERT INTO event_responses (event_id, user_id, answer, reason, answered_at) VALUES (${eventId}::uuid, ${who.userId}::uuid, ${answer}, ${reason}, ${now}::timestamptz)
      ON CONFLICT (event_id, user_id) DO UPDATE SET answer = EXCLUDED.answer, reason = EXCLUDED.reason, answered_at = EXCLUDED.answered_at`);
    return { ok: true, userId: who.userId };
  }
  await db.execute(sql`
    INSERT INTO event_guest_responses (event_id, person_ref, answer, reason, answered_at, via) VALUES (${eventId}::uuid, ${personRef}, ${answer}, ${reason}, ${now}::timestamptz, ${via})
    ON CONFLICT (event_id, person_ref) DO UPDATE SET answer = EXCLUDED.answer, reason = EXCLUDED.reason, answered_at = EXCLUDED.answered_at, via = EXCLUDED.via`);
  return { ok: true, userId: null };
}

/** The people an address belongs to in the modules on (references), for an answer by a mail calendar. */
export async function personsOfEmail(db: Db, orgId: string, email: string): Promise<string[]> {
  const out: string[] = [];
  const day = await localToday(db, orgId);
  for (const [module, source] of await sourcesOn(db, orgId)) {
    try {
      for (const k of await source.byEmail(db, { orgId, email: email.toLowerCase(), day })) out.push(`${module}:${k}`);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`eventAudiences.byEmail of ${module} failed: ${err instanceof Error ? err.message : err}`);
    }
  }
  return out;
}

/** Where a person without an account answers (a module's page for that address), or null. */
export async function answerLinkOf(db: Db, orgId: string, personRef: string, email: string): Promise<string | null> {
  const r = splitRef(personRef);
  const source = r ? SOURCES.get(r.module) : undefined;
  if (!source?.answerLink) return null;
  try {
    return await source.answerLink(db, { orgId, email });
  } catch {
    return null;
  }
}

/** A date as a module's page shows it to its people without an account (e.g. a club's «Mein Verein»). */
export interface GuestEvent {
  id: string;
  title: string;
  description: string;
  location: string;
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  askResponse: boolean;
  cancelled: boolean;
  /** The page's people this date is for, with their answers. */
  persons: { ref: string; answer: EventAnswer | null; reason: string }[];
  /** Who else comes, when its answers are public (names and answers, never the reasons). */
  others: { name: string; answer: EventAnswer | null }[] | null;
}

/**
 * The dates from `from` to `to` (local days) that these people of a module (`<module>:person:<id>`) are among those
 * they are for, with their answers (docs/PLUGINS.md "Event audiences"). The module checks first that the caller may
 * speak for them (a personal link of their address).
 */
export async function guestEvents(db: Db, orgId: string, personRefs: readonly string[], from: string, to: string): Promise<GuestEvent[]> {
  if (!personRefs.length || !(await modulesOf(db, orgId)).events) return [];
  const zone = await orgTimeZone(db, orgId);
  const rows = (await db.execute(sql`
    SELECT e.id, e.title, e.description, e.location, e.starts_at, e.ends_at, e.all_day, e.ask_response, e.answers_public, e.cancelled_at IS NOT NULL AS cancelled
    FROM events e
    WHERE e.organization_id = ${orgId}::uuid
      AND e.starts_at >= (${from}::date::timestamp AT TIME ZONE ${zone}) AND e.starts_at < ((${to}::date + 1)::timestamp AT TIME ZONE ${zone})
    ORDER BY e.starts_at, e.title LIMIT 200`)).rows as Record<string, any>[];
  if (!rows.length) return [];
  const invitees = await eventInvitees(db, orgId, rows.map((r) => r.id));
  const wanted = new Set(personRefs);
  const out: GuestEvent[] = [];
  for (const e of rows) {
    const list = invitees.get(e.id) ?? [];
    const persons = list.flatMap((i) => i.personRefs.filter((r) => wanted.has(r)).map((ref) => ({ ref, answer: i.answer, reason: i.reason })));
    if (!persons.length) continue;
    out.push({
      id: e.id, title: e.title, description: e.description, location: e.location,
      startsAt: new Date(e.starts_at).toISOString(), endsAt: e.ends_at ? new Date(e.ends_at).toISOString() : null,
      allDay: e.all_day, askResponse: e.ask_response, cancelled: e.cancelled, persons,
      others: e.answers_public ? list.filter((i) => !i.personRefs.some((r) => wanted.has(r))).map((i) => ({ name: i.name, answer: i.answer })) : null,
    });
  }
  return out;
}

/**
 * One of a module's people answers a date (through the module's page): only a date they are among those it is for,
 * that asks and stands. Saved as their account's answer when they are one, else as theirs.
 */
export async function answerAsGuest(
  db: Db, orgId: string, eventId: string, personRef: string, answer: EventAnswer, reason: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(eventId) || !splitRef(personRef)) return { ok: false, error: 'not-found' };
  const [e] = (await db.execute(sql`SELECT ask_response, cancelled_at IS NOT NULL AS cancelled FROM events WHERE id = ${eventId}::uuid AND organization_id = ${orgId}::uuid`)).rows as { ask_response: boolean; cancelled: boolean }[];
  if (!e) return { ok: false, error: 'not-found' };
  if (!e.ask_response || e.cancelled) return { ok: false, error: 'no-response-asked' };
  const res = await saveGuestAnswer(db, orgId, eventId, personRef, answer, answer === 'yes' ? '' : reason.slice(0, 500), 'link');
  return res.ok ? { ok: true } : res;
}
