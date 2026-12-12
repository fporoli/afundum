import type { Db } from './db.service';
import type { PluginCore } from './plugin';

// The core's events for plugins (docs/PLUGINS.md "Events"): what happened, to which record, in which organization, as
// ids only. Written in the change's transaction (table core_events, 155) and delivered by the job core.events
// (core-events.service.ts) to the plugins that subscribe (ApiPlugin.coreEvents), at least once.

/** The events the core sends, and when. */
export const CORE_EVENT_TYPES = {
  /** Someone became an active member (registration, an accepted invitation, SCIM). Record: the membership. */
  'member.joined': 'organization_memberships',
  /** HR set (or changed) a member's last working day. Record: the membership. */
  'member.exit-set': 'organization_memberships',
  /** A working-time month was submitted for approval (`approved` follows at once where nobody approves). Record: the period. */
  'timesheet.submitted': 'timesheet_periods',
  /** A working-time month was approved: it is locked. Record: the period. */
  'timesheet.approved': 'timesheet_periods',
  /** A working-time month was sent back. Record: the period. */
  'timesheet.rejected': 'timesheet_periods',
  /** A submitted or approved working-time month was opened again. Record: the period. */
  'timesheet.reopened': 'timesheet_periods',
  /** An absence was approved, or recorded without approval (sickness, ...): the person is away those days. Record: the absence. */
  'absence.approved': 'absences',
} as const;

export type CoreEventType = keyof typeof CORE_EVENT_TYPES;

export function isCoreEventType(value: unknown): value is CoreEventType {
  return typeof value === 'string' && Object.hasOwn(CORE_EVENT_TYPES, value);
}

/** One event, as a subscriber gets it. Never people's data: read the record through the core's services. */
export interface CoreEvent {
  /** Unique: the same id comes again when a delivery is retried (keep handlers idempotent). */
  id: string;
  type: CoreEventType;
  organizationId: string;
  /** The record's table (CORE_EVENT_TYPES) and id. */
  recordTable: string;
  recordId: string | null;
  /** The person it is about. */
  userId: string | null;
  /** Who did it; null for the system (a job, SCIM). */
  actorUserId: string | null;
  /** When it happened, by the business clock (ISO). */
  occurredAt: string;
}

/**
 * A plugin's handler. It runs in the background, not in the request that made the change, and may run again for the
 * same event (a retry after an error, or after another subscriber's): use `event.id` to do a thing once. Throwing
 * means "try again later"; after MAX_ATTEMPTS the event is given up for this subscriber.
 */
export type CoreEventHandler = (db: Db, event: CoreEvent, core: PluginCore) => Promise<void>;

/** What the producer gives: the event without its id and time. */
export interface CoreEventInput {
  type: CoreEventType;
  organizationId: string;
  recordId: string | null;
  userId?: string | null;
  actorUserId?: string | null;
}

interface Subscriber { name: string; module: string | null; handler: CoreEventHandler }

/** type -> subscribers, in registration (plugin) order. */
const SUBSCRIBERS = new Map<CoreEventType, Subscriber[]>();

/**
 * Registers a subscriber's handlers (plugins.ts, from ApiPlugin.coreEvents): `name` is the plugin's id, `module` the module
 * that must be on in the organization (null: always). An unknown event type stops the start, as a typo would otherwise
 * never be noticed.
 */
export function registerEventHandlers(name: string, module: string | null, handlers: Readonly<Partial<Record<string, CoreEventHandler>>>): void {
  for (const [type, handler] of Object.entries(handlers)) {
    if (!handler) continue;
    if (!isCoreEventType(type)) throw new Error(`${name}: unknown core event ${type} (known: ${Object.keys(CORE_EVENT_TYPES).join(', ')})`);
    const list = SUBSCRIBERS.get(type) ?? [];
    if (list.some((s) => s.name === name)) throw new Error(`${name}: subscribes to ${type} twice`);
    list.push({ name, module, handler });
    SUBSCRIBERS.set(type, list);
  }
}

/** The subscribers of an event type. */
export function subscribersOf(type: CoreEventType): readonly Subscriber[] {
  return SUBSCRIBERS.get(type) ?? [];
}

/** Forgets every subscriber (tests). */
export function clearEventHandlers(): void {
  SUBSCRIBERS.clear();
}

/** Tries before an event is given up for a subscriber. */
export const MAX_ATTEMPTS = 8;

/** Minutes until the next try after `attempts` failed ones: 1, 2, 4, ... at most six hours. */
export function retryDelayMinutes(attempts: number): number {
  return Math.min(360, 2 ** Math.max(0, attempts - 1));
}

/** How long done events are kept (for an operator's look), in days. */
export const KEEP_DAYS = 30;
