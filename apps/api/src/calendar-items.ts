import type { Db } from './db.service';
import type { NotificationsService } from './notifications.service';
import { modulesOf } from './modules-of';
import { PRODUCT_DOMAIN_PATTERN } from '@apensum/shared/product';

/**
 * An entry a module adds to the Termine calendar (Events.tsx, tab Kalender), e.g. a published shift of the roster:
 * shown on its day and in the lists beside the dates, a click opens the module's page (`hash`); its person answers it as a
 * Termin (`calendarAnswers`). The module keeps it and its answers.
 */
export interface CalendarItem {
  /** Stable within the module (e.g. `<userId>:<date>`); the core prefixes the module's id. */
  id: string;
  /**
   * Whose entry it is (the caller, or one of the people picked in the calendar's filter); null for the organization's,
   * no one person's (e.g. a club's event), shown whoever is picked to all the module lets see it.
   */
  userId: string | null;
  title: string;
  /** Instants (ISO, UTC); an all-day entry counts by its local day. */
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  /** A colour (#rrggbb) for its mark, or null. */
  color: string | null;
  /** The page that shows it, e.g. `#/roster?month=2026-12`. */
  hash: string;
  /** The caller may answer it (their own, still to come): yes, maybe or no as for a Termin (`calendarAnswers`). */
  answerable?: boolean;
  /** What its person answered (shown to them and to whoever plans them), and why (maybe, no). */
  answer?: 'yes' | 'maybe' | 'no' | null;
  reason?: string;
}

/** An answer to a module's entry: given in the app (`itemId`, without the module's prefix) or by a mail calendar (`uid`, the part after `<module>-`). */
export interface CalendarAnswer {
  orgId: string;
  /**
   * Who answers: the caller, or the active member the mail came from (its calendar's attendee); null for a mail from an
   * address that is no member's (e.g. a mailbox the invitation was forwarded to): the module may then go by `uid`, when
   * that names one person's own invitation.
   */
  userId: string | null;
  answer: 'yes' | 'maybe' | 'no';
  reason: string;
  via: 'app' | 'mail';
  itemId?: string;
  uid?: string;
}

/** Saves an answer to one's own entry (the module checks it is theirs and still open), e.g. telling the planner of a no. */
export type CalendarAnswerHandler = (db: Db, answer: CalendarAnswer, core: { notifications: NotificationsService }) => Promise<{ ok: true } | { ok: false; error: string }>;

const ANSWERS = new Map<string, CalendarAnswerHandler>();

/** Registers a plugin's answers (ApiPlugin.calendarAnswers). */
export function registerCalendarAnswers(module: string, handler: CalendarAnswerHandler): void {
  ANSWERS.set(module, handler);
}

/** A module entry's UID: `<module>-<uid>@<the product's mail domain>`. */
const MODULE_UID = new RegExp(`^([a-z][a-z0-9]*)-([^@\\s]+)@${PRODUCT_DOMAIN_PATTERN}$`, 'i');

/** The module an id (`<module>:<id>`) or UID (`<module>-<uid>@<product domain>`, product.ts) names, and the rest. */
export function moduleOfItem(id: string): { module: string; rest: string } | null {
  const m = /^([a-z][a-z0-9]*):(.+)$/.exec(id);
  return m ? { module: m[1], rest: m[2] } : null;
}
export function moduleOfUid(uid: string): { module: string; rest: string } | null {
  const m = MODULE_UID.exec(uid.trim());
  return m ? { module: m[1].toLowerCase(), rest: m[2] } : null;
}

/** Hands an answer to the module of the entry (while it is on); `unknown-item` for no such module. */
export async function answerCalendarItem(
  db: Db, module: string, answer: CalendarAnswer, core: { notifications: NotificationsService },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const handler = ANSWERS.get(module);
  if (!handler || (await modulesOf(db, answer.orgId))[module] !== true) return { ok: false, error: 'unknown-item' };
  return handler(db, answer, core);
}

/**
 * A module's entries from `from` to `to` (local days, inclusive) of these people (`userIds`: the caller, or the people
 * picked in the calendar's filter), only those the caller may see: the module checks it with its own permission object.
 */
export type CalendarItemSource = (db: Db, query: { orgId: string; callerId: string; userIds: string[]; from: string; to: string }) => Promise<CalendarItem[]>;

const SOURCES: { module: string; source: CalendarItemSource }[] = [];

/** Registers a plugin's source (ApiPlugin.calendarItems); it is asked only while its module is on. */
export function registerCalendarItems(module: string, source: CalendarItemSource): void {
  SOURCES.push({ module, source });
}

/** Every module's entries for the calendar (modules switched off left out; one that fails is logged and left out). */
export async function calendarItemsOf(db: Db, query: { orgId: string; callerId: string; userIds: string[]; from: string; to: string }): Promise<(CalendarItem & { source: string })[]> {
  if (SOURCES.length === 0 || query.userIds.length === 0) return [];
  const modules = await modulesOf(db, query.orgId);
  const out: (CalendarItem & { source: string })[] = [];
  for (const { module, source } of SOURCES) {
    if (modules[module] !== true) continue;
    try {
      for (const item of await source(db, query)) out.push({ ...item, id: `${module}:${item.id}`, source: module });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`calendarItems of ${module} failed: ${err instanceof Error ? err.message : err}`);
    }
  }
  return out.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

/**
 * Whose entries of a module the caller may see (`all`, or ids): the calendar's filter by people offers them, besides
 * whom the caller may set dates for. E.g. the roster's: everyone with "see all" of the shift plan.
 */
export type CalendarPeopleSource = (db: Db, query: { orgId: string; callerId: string }) => Promise<'all' | string[]>;

const PEOPLE: { module: string; source: CalendarPeopleSource }[] = [];

/** Registers a plugin's people (ApiPlugin.calendarPeople); asked only while its module is on. */
export function registerCalendarPeople(module: string, source: CalendarPeopleSource): void {
  PEOPLE.push({ module, source });
}

/** Everyone whose entries some module on shows the caller (a module that fails is logged and left out). */
export async function calendarPeopleOf(db: Db, query: { orgId: string; callerId: string }): Promise<'all' | string[]> {
  if (PEOPLE.length === 0) return [];
  const modules = await modulesOf(db, query.orgId);
  const ids = new Set<string>();
  for (const { module, source } of PEOPLE) {
    if (modules[module] !== true) continue;
    try {
      const seen = await source(db, query);
      if (seen === 'all') return 'all';
      for (const id of seen) ids.add(id);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`calendarPeople of ${module} failed: ${err instanceof Error ? err.message : err}`);
    }
  }
  return [...ids];
}
