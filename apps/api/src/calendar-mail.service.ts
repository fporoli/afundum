import { Injectable, Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Db } from './db.service';
import { buildCalendar, eventsMailbox, type IcalEvent } from './ical';
import { sendMail } from './mailer';
import { clock, sqlNow } from './clock';

/** An entry of a module's calendar mail; its `uid` is the module's own (the core prefixes the module's id). */
export type CalendarMailEvent = Omit<IcalEvent, 'repeatUntil' | 'recurrenceId' | 'exdates'>;

/**
 * Calendar mails for modules (plugin contract), as Termine sends them (event-mail.service.ts): an entry put into a
 * person's calendar (iTIP REQUEST: new or changed, by its UID and a higher SEQUENCE) or taken out of it (CANCEL), from
 * the organization's mailbox on this instance (ical.ts `eventsMailbox`). The module keeps what it sent and writes the
 * texts in the person's language; the core builds the iCalendar object and sends it, one mail to one person who is an
 * active member. UIDs are `<module>-<uid>@<product domain>`, never a bare id, so answers to them are not taken for a Termin's.
 */
@Injectable()
export class CalendarMailService {
  private readonly log = new Logger('CalendarMail');

  /** The organization's mailbox calendar mails come from, or null (none on this instance: nothing is sent). */
  async mailbox(db: Db, orgId: string): Promise<string | null> {
    const [org] = (await db.execute(sql`SELECT slug::text AS slug FROM organizations WHERE id = ${orgId}::uuid`)).rows as { slug: string }[];
    return org ? eventsMailbox(org.slug) : null;
  }

  /**
   * Sends one person `events` as one mail (REQUEST or CANCEL) with this subject and text. True when it went out; false
   * when there is no mailbox, the person is no active member with an address, or the mail failed (logged): the module
   * then keeps it as not sent and tries again later.
   */
  async send(db: Db, m: {
    orgId: string; module: string; userId: string; method: 'REQUEST' | 'CANCEL'; events: CalendarMailEvent[]; subject: string; text: string;
    /** The calendar asks for an answer (RSVP), which comes back to the module's `calendarAnswers`. */
    askResponse?: boolean;
  }): Promise<boolean> {
    if (m.events.length === 0 || !/^[a-z][a-z0-9]*$/.test(m.module)) return false;
    const [org] = (await db.execute(sql`SELECT name, slug::text AS slug, time_zone FROM organizations WHERE id = ${m.orgId}::uuid`)).rows as { name: string; slug: string; time_zone: string }[];
    const mailbox = org ? eventsMailbox(org.slug) : null;
    if (!org || !mailbox) return false;
    const [who] = (await db.execute(sql`
      SELECT u.email::text AS email, COALESCE(NULLIF(u.display_name, ''), u.email::text) AS name
      FROM organization_memberships m JOIN users u ON u.id = m.user_id AND u.status = 'active' AND (m.exit_at IS NULL OR m.exit_at > ${sqlNow()})
      WHERE m.organization_id = ${m.orgId}::uuid AND m.user_id = ${m.userId}::uuid AND m.status = 'active'`)).rows as { email: string | null; name: string }[];
    if (!who?.email) return false;
    const organizerName = org.name.replace(/[\r\n"]+/g, ' ');
    const content = buildCalendar({
      method: m.method,
      organizer: { email: mailbox, name: organizerName },
      attendee: { email: who.email, name: who.name },
      askResponse: m.askResponse === true,
      events: m.events.map((e) => ({ ...e, uid: `${m.module}-${e.uid}` })),
      stamp: clock.now().toISOString(),
      timeZone: org.time_zone,
    });
    try {
      await sendMail({
        to: who.email, organizationId: m.orgId, from: `"${organizerName}" <${mailbox}>`, subject: m.subject.replace(/[\r\n]+/g, ' '), text: m.text,
        icalEvent: { method: m.method, content },
      });
      return true;
    } catch (e) {
      this.log.warn(`Calendar mail of ${m.module} failed: ${e instanceof Error ? e.message : e}`);
      return false;
    }
  }
}
