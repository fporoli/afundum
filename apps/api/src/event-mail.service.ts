import { Injectable, Logger } from '@nestjs/common';
import type { AddressForm } from '@apensum/shared/addressForm';
import { addressed, orgAddressForm } from './address-form';
import { sql } from 'drizzle-orm';
import { appBaseUrl } from './app-url';
import type { Db } from './db.service';
import { buildCalendar, eventsMailbox, type IcalEvent } from './ical';
import { sendMail } from './mailer';
import { clock, sqlNow } from './clock';
import { PRODUCT } from '@apensum/shared/product';
import { DEFAULT_COUNTRY, countryTimeZone, regionalLocale } from '@apensum/shared/country';

/** A date's row as a calendar mail needs it. */
export interface MailEvent {
  id: string;
  seriesId: string | null;
  title: string;
  description: string;
  location: string;
  startsAt: string;
  endsAt: string | null;
  originalStart: string;
  allDay: boolean;
  askResponse: boolean;
  mailInvite: boolean;
  cancelled: boolean;
  sequence: number;
}

/** One a date is for: their address, name and language. */
export interface Invitee { userId: string; email: string; name: string; locale: string }

type Kind = 'new' | 'changed' | 'cancelled';

const TEXTS: Record<string, { subject: Record<Kind, string>; when: string; where: string; answer: string; noAnswer: string; series: (n: number) => string; open: string }> = {
  de: {
    subject: { new: 'Einladung', changed: 'Geändert', cancelled: 'Abgesagt' },
    when: 'Wann', where: 'Wo',
    answer: `Sagen Sie in Ihrem Kalender zu oder ab, oder in ${PRODUCT.name} unter Termine.`,
    noAnswer: 'Eine Antwort ist nicht nötig.',
    series: (n) => `Wöchentlich, ${n} Mal.`,
    open: `Termine in ${PRODUCT.name}`,
  },
  fr: {
    subject: { new: 'Invitation', changed: 'Modifié', cancelled: 'Annulé' },
    when: 'Quand', where: 'Où',
    answer: `Acceptez ou refusez dans votre calendrier, ou dans ${PRODUCT.name} sous Rendez-vous.`,
    noAnswer: 'Aucune réponse n’est nécessaire.',
    series: (n) => `Chaque semaine, ${n} fois.`,
    open: `Rendez-vous dans ${PRODUCT.name}`,
  },
  it: {
    subject: { new: 'Invito', changed: 'Modificato', cancelled: 'Annullato' },
    when: 'Quando', where: 'Dove',
    answer: `Accetti o rifiuti nel suo calendario, oppure in ${PRODUCT.name} sotto Appuntamenti.`,
    noAnswer: 'Non serve una risposta.',
    series: (n) => `Ogni settimana, ${n} volte.`,
    open: `Appuntamenti in ${PRODUCT.name}`,
  },
  en: {
    subject: { new: 'Invitation', changed: 'Changed', cancelled: 'Cancelled' },
    when: 'When', where: 'Where',
    answer: `Accept or decline in your calendar, or in ${PRODUCT.name} under Events.`,
    noAnswer: 'No answer is needed.',
    series: (n) => `Weekly, ${n} times.`,
    open: `Events in ${PRODUCT.name}`,
  },
};
/** The informal form of address (an organization's `addressForm`): the texts that differ. */
const INFORMAL: Record<string, { answer?: string }> = {
  de: { answer: `Sag in deinem Kalender zu oder ab, oder in ${PRODUCT.name} unter Termine.` },
};

/** Where the organization is: its time zone (the dates' wall times) and country (how it writes them). */
export interface EventPlace {
  timeZone: string;
  country: string;
}

/** The default country's place, where none is given. */
const DEFAULT_PLACE: EventPlace = { timeZone: countryTimeZone(DEFAULT_COUNTRY), country: DEFAULT_COUNTRY };

/** When a date is, in the organization's zone as the reader's language writes it in its country (Do., 03.12.2026, 18:30–20:00). */
export function eventWhen(e: Pick<MailEvent, 'startsAt' | 'endsAt' | 'allDay'>, locale: string, place: EventPlace = DEFAULT_PLACE): string {
  const loc = regionalLocale(TEXTS[locale] ? locale : 'de', place.country);
  const timeZone = place.timeZone;
  const day = new Intl.DateTimeFormat(loc, { timeZone, weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(e.startsAt));
  if (e.allDay) return day;
  const time = (iso: string) => new Intl.DateTimeFormat(loc, { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
  return `${day}, ${time(e.startsAt)}${e.endsAt ? `–${time(e.endsAt)}` : ''}`;
}

/** The mail's subject and text for one reader: what happened, the date, when and where, how to answer. */
export function eventMailText(kind: Kind, events: MailEvent[], locale: string, link: string, place: EventPlace = DEFAULT_PLACE, form: AddressForm = 'formal'): { subject: string; text: string } {
  const t = addressed(form, TEXTS[locale] ?? TEXTS.de, TEXTS[locale] ? INFORMAL[locale] : INFORMAL.de);
  const first = events[0];
  const subject = `${t.subject[kind]}: ${first.title.replace(/[\r\n]+/g, ' ')}, ${eventWhen(first, locale, place)}`;
  const lines = [first.title, '', `${t.when}: ${eventWhen(first, locale, place)}`];
  if (events.length > 1) lines.push(t.series(events.length));
  if (first.location) lines.push(`${t.where}: ${first.location}`);
  if (first.description) lines.push('', first.description);
  if (kind !== 'cancelled') lines.push('', first.askResponse ? t.answer : t.noAnswer);
  lines.push('', `${t.open}: ${link}`);
  return { subject, text: lines.join('\n') + '\n' };
}

/**
 * The calendar mails of Termine (module "events", docs/dev/FEATURES.md "Events"): an invitation (iTIP REQUEST) when
 * a date is set or changed, a cancellation (CANCEL) when it is cancelled or deleted or someone is no longer among
 * those it is for. One mail per person, naming only them; From and ORGANIZER are the organization's mailbox on this
 * instance (info+<instance>_<slug>@<product domain>, ical.ts), so calendars answer there (event-inbox.service.ts), Reply-To
 * the one who set it. Only dates with `mail_invite`. Best effort: never fails or holds up the request.
 */
@Injectable()
export class EventMailService {
  private readonly log = new Logger('EventMail');

  /** The dates (of one organization) as mails need them. */
  async load(db: Db, orgId: string, ids: string[]): Promise<MailEvent[]> {
    if (ids.length === 0) return [];
    const rows = (await db.execute(sql`
      SELECT id, series_id, title, description, location, starts_at, ends_at, original_start, all_day, ask_response, mail_invite,
        cancelled_at IS NOT NULL AS cancelled, ical_sequence
      FROM events WHERE organization_id = ${orgId}::uuid AND id = ANY(${`{${ids.join(',')}}`}::uuid[]) ORDER BY starts_at`)).rows as Record<string, any>[];
    return rows.map((r) => ({
      id: r.id, seriesId: r.series_id, title: r.title, description: r.description, location: r.location,
      startsAt: new Date(r.starts_at).toISOString(), endsAt: r.ends_at ? new Date(r.ends_at).toISOString() : null,
      originalStart: new Date(r.original_start).toISOString(), allDay: r.all_day, askResponse: r.ask_response,
      mailInvite: r.mail_invite, cancelled: r.cancelled, sequence: r.ical_sequence,
    }));
  }

  /** Who each date is for (its teams' members and leads, or everyone in the organization), active, with an address. */
  async invitees(db: Db, orgId: string, ids: string[]): Promise<Map<string, Invitee[]>> {
    const out = new Map<string, Invitee[]>(ids.map((id) => [id, []]));
    if (ids.length === 0) return out;
    const rows = (await db.execute(sql`
      SELECT e.id AS event_id, u.id AS user_id, u.email::text AS email, COALESCE(NULLIF(u.display_name, ''), u.email::text) AS name, u.locale
      FROM events e
      JOIN organization_memberships m ON m.organization_id = e.organization_id AND m.status = 'active'
      JOIN users u ON u.id = m.user_id AND u.status = 'active' AND (m.exit_at IS NULL OR m.exit_at > ${sqlNow()})
      WHERE e.organization_id = ${orgId}::uuid AND e.id = ANY(${`{${ids.join(',')}}`}::uuid[]) AND (
        NOT EXISTS (SELECT 1 FROM event_teams et WHERE et.event_id = e.id)
        OR EXISTS (SELECT 1 FROM event_teams et JOIN team_members tm ON tm.team_id = et.team_id WHERE et.event_id = e.id AND tm.membership_id = m.id)
        OR EXISTS (SELECT 1 FROM event_teams et JOIN teams t ON t.id = et.team_id WHERE et.event_id = e.id AND t.lead_user_id = m.user_id))
      ORDER BY u.email`)).rows as { event_id: string; user_id: string; email: string; name: string; locale: string | null }[];
    for (const r of rows) out.get(r.event_id)?.push({ userId: r.user_id, email: r.email, name: r.name, locale: (r.locale ?? 'de').slice(0, 2) });
    return out;
  }

  /**
   * Sends `kind` for these dates (already loaded, before a delete) to whom they are for (`to`, by date; default:
   * as now in the database), in the background. A new weekly series goes as one with a rule; anything else names
   * each occurrence of a series it touches (RECURRENCE-ID).
   */
  send(db: Db, orgId: string, actorId: string, kind: Kind, events: MailEvent[], to?: Map<string, Invitee[]>): void {
    const mailed = events.filter((e) => e.mailInvite);
    if (mailed.length === 0) return;
    void this.deliver(db, orgId, actorId, kind, mailed, to).catch((e) => this.log.warn(`Event mails failed: ${e instanceof Error ? e.message : e}`));
  }

  private async deliver(db: Db, orgId: string, actorId: string, kind: Kind, events: MailEvent[], to?: Map<string, Invitee[]>): Promise<void> {
    const [org] = (await db.execute(sql`SELECT name, slug::text AS slug, time_zone, country FROM organizations WHERE id = ${orgId}::uuid`)).rows as { name: string; slug: string; time_zone: string; country: string }[];
    const mailbox = org ? eventsMailbox(org.slug) : null;
    if (!org || !mailbox) return;
    const place: EventPlace = { timeZone: org.time_zone, country: org.country };
    const [actor] = (await db.execute(sql`SELECT email::text AS email, COALESCE(NULLIF(display_name, ''), email::text) AS name FROM users WHERE id = ${actorId}::uuid`)).rows as { email: string; name: string }[];
    const invited = to ?? (await this.invitees(db, orgId, events.map((e) => e.id)));
    // Each person's dates: one mail each.
    const byPerson = new Map<string, { who: Invitee; events: MailEvent[] }>();
    for (const e of events) {
      for (const who of invited.get(e.id) ?? []) {
        const p = byPerson.get(who.userId) ?? { who, events: [] };
        p.events.push(e);
        byPerson.set(who.userId, p);
      }
    }
    const method = kind === 'cancelled' ? 'CANCEL' : 'REQUEST';
    const organizerName = org.name.replace(/[\r\n"]+/g, ' ');
    const fromName = (actor ? `${actor.name} (${organizerName})` : organizerName).replace(/[\r\n"]+/g, ' ');
    const link = `${appBaseUrl()}/#/events`;
    const form = await orgAddressForm(db, orgId);
    for (const { who, events: mine } of byPerson.values()) {
      const content = buildCalendar({
        method,
        organizer: { email: mailbox, name: organizerName },
        attendee: { email: who.email, name: who.name },
        askResponse: mine.some((e) => e.askResponse),
        events: calendarEvents(kind, mine),
        stamp: clock.now().toISOString(),
        timeZone: place.timeZone,
      });
      const mail = eventMailText(kind, mine, who.locale, link, place, form);
      await sendMail({
        to: who.email, from: `"${fromName}" <${mailbox}>`, replyTo: actor?.email, subject: mail.subject, text: mail.text,
        icalEvent: { method, content },
        // The organization's bulk mail, always over the instance's sender: calendars answer to its address.
        bulk: { organizationId: orgId, shared: true },
      }).catch(() => {});
    }
  }
}

/**
 * The VEVENTs of a mail: a new weekly series (all its occurrences, unchanged) as one with RRULE until its last; one
 * date by itself; otherwise each occurrence of a series by its original start.
 */
export function calendarEvents(kind: Kind, events: MailEvent[]): IcalEvent[] {
  const plain = (e: MailEvent): IcalEvent => ({
    uid: e.seriesId ?? e.id, title: e.title, description: e.description, location: e.location, startsAt: e.startsAt,
    endsAt: e.endsAt, allDay: e.allDay, sequence: e.sequence, cancelled: e.cancelled,
  });
  const series = events[0]?.seriesId;
  if (kind === 'new' && series && events.length > 1 && events.every((e) => e.seriesId === series)) {
    const sorted = [...events].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    return [{ ...plain(sorted[0]), repeatUntil: sorted[sorted.length - 1].startsAt, sequence: Math.max(...sorted.map((e) => e.sequence)) }];
  }
  return events.map((e) => (e.seriesId ? { ...plain(e), recurrenceId: e.originalStart } : plain(e)));
}
