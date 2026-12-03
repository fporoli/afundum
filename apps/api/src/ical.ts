import { PRODUCT, PRODUCT_DOMAIN_PATTERN } from '@apensum/shared/product';
import { validZone, zoneOffsetMinutes } from '@apensum/shared/zones';

// Termine by e-mail (docs/dev/FEATURES.md "Events"): calendar mails as iTIP (RFC 5546) over iCalendar (RFC 5545).
// An invitation (REQUEST) or cancellation (CANCEL) goes from the instance's mailbox, the organizer, to each person a
// date is for; their calendar answers (REPLY) to that mailbox, which event-inbox.service.ts reads.
// Pure functions only: built and read here, sent and stored by event-mail.service.ts and event-inbox.service.ts.

/** The instance's short name in a mailbox address: dev, local, test, demo, preprod or prod. */
export function instanceTag(env: NodeJS.ProcessEnv = process.env): string {
  const name = (env.INSTANCE ?? '').trim().toLowerCase();
  if (name === 'development' || name === 'dev') return 'dev';
  if (['local', 'test', 'demo', 'preprod'].includes(name)) return name;
  return 'prod';
}

/**
 * The organization's calendar mailbox on this instance: `EVENTS_MAILBOX` (default PRODUCT.mail, packages/shared/src/product.ts) with the tag
 * `+<instance>_<organization's slug>`, e.g. info+demo_acme@<product domain>; null when EVENTS_MAILBOX is `off`.
 */
export function eventsMailbox(slug: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const base = (env.EVENTS_MAILBOX ?? '').trim() || PRODUCT.mail;
  if (base === 'off') return null;
  const at = base.lastIndexOf('@');
  if (at < 1) return null;
  const local = base.slice(0, at).split('+')[0];
  return `${local}+${instanceTag(env)}_${slug.toLowerCase()}@${base.slice(at + 1)}`;
}

/** The organization's slug an address of this instance's mailbox names (info+demo_acme@… -> acme), else null. */
export function slugOfMailbox(address: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const m = /^[^+@\s]+\+([a-z]+)_([a-z0-9][a-z0-9-]*)@/i.exec(address.trim());
  return m && m[1].toLowerCase() === instanceTag(env) ? m[2].toLowerCase() : null;
}

/** One date as a calendar shows it. */
export interface IcalEvent {
  /** The same for every occurrence of a series (the series' id, or the date's own). */
  uid: string;
  title: string;
  description: string;
  location: string;
  /** Instants (ISO, UTC); an all-day date counts by its local day. */
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  sequence: number;
  /** A series: weekly until this occurrence's start (ISO); the occurrences between are the series' own. */
  repeatUntil?: string | null;
  /** One occurrence of a series: the start it was created with. */
  recurrenceId?: string | null;
  /** Occurrences of the series that do not take place (their original starts). */
  exdates?: string[];
  cancelled?: boolean;
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** An offset in minutes as iCalendar writes it: +0100. */
const offset = (m: number) => `${m < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(m) / 60))}${pad(Math.abs(m) % 60)}`;

/** An instant shifted by an offset, as yyyymmddThhmmss. */
const wall = (ms: number, offsetMinutes: number) => {
  const d = new Date(ms + offsetMinutes * 60_000);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
};

/**
 * The zone's rules for the years `from` to `to`, as a VTIMEZONE (RFC 5545 3.6.5): every change of its offset (summer
 * time) in those years, found from Intl, so any organization's zone is written right (Zurich, Berlin, New York, ...).
 * A component from 1970 gives the offset before the first change.
 */
export function vtimezone(zone: string, from: number, to: number): string[] {
  const offsetAt = (ms: number) => zoneOffsetMinutes(new Date(ms), zone);
  const changes: { at: number; from: number; to: number }[] = [];
  for (let y = from; y <= to; y++) {
    for (let m = 0; m < 12; m++) {
      let lo = Date.UTC(y, m, 1);
      let hi = Date.UTC(y, m + 1, 1);
      const a = offsetAt(lo);
      const b = offsetAt(hi);
      if (a === b) continue;
      // The first minute of the new offset.
      while (hi - lo > 60_000) {
        const mid = lo + Math.floor((hi - lo) / 120_000) * 60_000;
        if (offsetAt(mid) === a) lo = mid;
        else hi = mid;
      }
      changes.push({ at: hi, from: a, to: b });
    }
  }
  const first = offsetAt(Date.UTC(from, 0, 1));
  const lines = ['BEGIN:VTIMEZONE', `TZID:${zone}`];
  const component = (kind: 'STANDARD' | 'DAYLIGHT', start: string, fromOffset: number, toOffset: number) =>
    lines.push(`BEGIN:${kind}`, `DTSTART:${start}`, `TZOFFSETFROM:${offset(fromOffset)}`, `TZOFFSETTO:${offset(toOffset)}`, `END:${kind}`);
  component(changes.length && first > Math.min(...changes.map((c) => c.to)) ? 'DAYLIGHT' : 'STANDARD', '19700101T000000', first, first);
  // The onset in the local time before it (RFC 5545: DTSTART is in TZOFFSETFROM).
  for (const c of changes) component(c.to > c.from ? 'DAYLIGHT' : 'STANDARD', wall(c.at, c.from), c.from, c.to);
  lines.push('END:VTIMEZONE');
  return lines;
}

/** An instant as the zone's wall time: yyyymmddThhmmss (and the day alone). */
function local(iso: string, zone: string): { stamp: string; day: string } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  const day = `${p.year}${p.month}${p.day}`;
  return { stamp: `${day}T${p.hour}${p.minute}${p.second}`, day };
}

const utc = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** Text as a property value takes it (backslash, semicolon, comma, line breaks escaped). */
export function escapeText(v: string): string {
  return v.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** A content line folded at 75 octets (RFC 5545 3.1), not inside a UTF-8 character. */
export function fold(line: string): string {
  const out: string[] = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (bytes + n > (out.length ? 74 : 75)) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

/** A name as a parameter value takes it (quoted, without quotes or line breaks). */
const param = (v: string) => `"${v.replace(/["\r\n]/g, ' ').trim()}"`;

/** When a date starts or a series' occurrence was set to start, as DTSTART / RECURRENCE-ID / EXDATE write it. */
function when(name: string, iso: string, allDay: boolean, zone: string): string {
  return allDay ? `${name};VALUE=DATE:${local(iso, zone).day}` : `${name};TZID=${zone}:${local(iso, zone).stamp}`;
}

/** The day after an all-day date (its DTEND). */
function nextDay(iso: string, zone: string): string {
  const d = local(iso, zone).day;
  const n = new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(4, 6)) - 1, Number(d.slice(6, 8)) + 1));
  return n.toISOString().slice(0, 10).replace(/-/g, '');
}

/**
 * A calendar mail's iCalendar object: METHOD REQUEST (invite or change) or CANCEL, one VEVENT each (a series and
 * the occurrences it names), from the organizer (the mailbox) to one attendee.
 */
export function buildCalendar(o: {
  method: 'REQUEST' | 'CANCEL';
  organizer: { email: string; name: string };
  attendee: { email: string; name: string };
  askResponse: boolean;
  events: IcalEvent[];
  /** The instant written as DTSTAMP (the time the mail is made). */
  stamp: string;
  /** The organization's time zone (`organizations.time_zone`): the dates' wall times are in it. */
  timeZone: string;
}): string {
  const zone = validZone(o.timeZone);
  const lines: string[] = ['BEGIN:VCALENDAR', `PRODID:-//${PRODUCT.name}//Termine//DE`, 'VERSION:2.0', 'CALSCALE:GREGORIAN', `METHOD:${o.method}`];
  const timed = o.events.filter((e) => !e.allDay);
  if (timed.length) {
    const years = timed.flatMap((e) => [e.startsAt, e.endsAt, e.repeatUntil, e.recurrenceId].filter((x): x is string => !!x).map((x) => new Date(x).getUTCFullYear()));
    lines.push(...vtimezone(zone, Math.min(...years) - 1, Math.max(...years) + 1));
  }
  for (const e of o.events) {
    lines.push('BEGIN:VEVENT', `UID:${e.uid}@${PRODUCT.domain}`, `DTSTAMP:${utc(o.stamp)}`, `SEQUENCE:${e.sequence}`);
    if (e.recurrenceId) lines.push(when('RECURRENCE-ID', e.recurrenceId, e.allDay, zone));
    lines.push(when('DTSTART', e.startsAt, e.allDay, zone));
    if (e.allDay) lines.push(`DTEND;VALUE=DATE:${nextDay(e.startsAt, zone)}`);
    else if (e.endsAt) lines.push(when('DTEND', e.endsAt, false, zone));
    if (e.repeatUntil && !e.recurrenceId) lines.push(`RRULE:FREQ=WEEKLY;UNTIL=${e.allDay ? local(e.repeatUntil, zone).day : utc(e.repeatUntil)}`);
    for (const x of e.exdates ?? []) lines.push(when('EXDATE', x, e.allDay, zone));
    lines.push(`SUMMARY:${escapeText(e.title)}`);
    if (e.description) lines.push(`DESCRIPTION:${escapeText(e.description)}`);
    if (e.location) lines.push(`LOCATION:${escapeText(e.location)}`);
    lines.push(`ORGANIZER;CN=${param(o.organizer.name)}:mailto:${o.organizer.email}`);
    lines.push(`ATTENDEE;CN=${param(o.attendee.name)};ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=${o.askResponse && o.method === 'REQUEST' ? 'TRUE' : 'FALSE'}:mailto:${o.attendee.email}`);
    lines.push(`STATUS:${o.method === 'CANCEL' || e.cancelled ? 'CANCELLED' : 'CONFIRMED'}`, 'TRANSP:OPAQUE', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

// ---------------------------------------------------------------------------------------------------------------
// Reading an answer

/** A property: its name, parameters (upper-case names) and raw value. */
interface Prop { name: string; params: Record<string, string>; value: string }

/** The content lines of an iCalendar text, unfolded and split into name, parameters and value. */
export function contentLines(text: string): Prop[] {
  const unfolded = text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n').filter((l) => l.trim());
  const out: Prop[] = [];
  for (const line of unfolded) {
    // The value begins at the first colon outside a quoted parameter value.
    let q = false;
    let i = 0;
    for (; i < line.length; i++) {
      if (line[i] === '"') q = !q;
      else if (line[i] === ':' && !q) break;
    }
    if (i >= line.length) continue;
    const [name, ...ps] = line.slice(0, i).match(/(?:[^;"]|"[^"]*")+/g) ?? [];
    if (!name) continue;
    const params: Record<string, string> = {};
    for (const p of ps) {
      const eq = p.indexOf('=');
      if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
    }
    out.push({ name: name.toUpperCase(), params, value: line.slice(i + 1) });
  }
  return out;
}

const unescapeText = (v: string) => v.replace(/\\n/gi, '\n').replace(/\\([;,\\])/g, '$1');

/**
 * An iCalendar date or date-time as an instant (ISO): UTC (Z), in its TZID (an IANA zone, as the invitations name the
 * organization's), or a day; a floating time is read as UTC.
 */
export function instantOf(p: Prop): string | null {
  const v = p.value.trim();
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(v);
  if (!m) return null;
  const [, y, mo, d, h = '00', mi = '00', s = '00', z] = m;
  if (z) return new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s)).toISOString();
  // A time in a zone: read in the zone the invitation named.
  const zone = validZone((p.params.TZID ?? 'UTC').replace(/^"|"$/g, ''));
  const guess = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
  const offset = (at: number) => {
    const l = local(new Date(at).toISOString(), zone).stamp;
    return Date.UTC(+l.slice(0, 4), +l.slice(4, 6) - 1, +l.slice(6, 8), +l.slice(9, 11), +l.slice(11, 13), +l.slice(13, 15)) - at;
  };
  let at = guess - offset(guess);
  if (offset(at) !== offset(guess)) at = guess - offset(at);
  return new Date(at).toISOString();
}

/** An answer as a calendar sends it. */
export interface IcalReply {
  uid: string;
  /** The occurrence it answers (its original start), or null for the whole series. */
  recurrenceId: string | null;
  attendee: string;
  partstat: string;
  comment: string;
}

/** The answers in an iTIP REPLY (one per VEVENT); [] for any other method. */
export function parseReply(text: string): IcalReply[] {
  const props = contentLines(text);
  const method = props.find((p) => p.name === 'METHOD')?.value.trim().toUpperCase();
  if (method !== 'REPLY') return [];
  const out: IcalReply[] = [];
  let cur: Partial<IcalReply> | null = null;
  let depth = 0;
  for (const p of props) {
    if (p.name === 'BEGIN') {
      if (p.value.trim().toUpperCase() === 'VEVENT') { cur = { recurrenceId: null, comment: '' }; depth = 0; } else if (cur) depth++;
      continue;
    }
    if (p.name === 'END') {
      if (cur && p.value.trim().toUpperCase() === 'VEVENT' && depth === 0) {
        if (cur.uid && cur.attendee && cur.partstat) out.push(cur as IcalReply);
        cur = null;
      } else if (cur) depth--;
      continue;
    }
    if (!cur || depth > 0) continue;
    if (p.name === 'UID') cur.uid = p.value.trim();
    else if (p.name === 'RECURRENCE-ID') cur.recurrenceId = instantOf(p);
    else if (p.name === 'ATTENDEE' && !cur.attendee) {
      cur.attendee = p.value.replace(/^mailto:/i, '').trim().toLowerCase();
      cur.partstat = (p.params.PARTSTAT ?? '').toUpperCase();
    } else if (p.name === 'COMMENT') cur.comment = unescapeText(p.value).trim();
  }
  return out;
}

/** A calendar's PARTSTAT as a Termin's answer. */
export function answerOf(partstat: string): 'yes' | 'no' | 'maybe' | null {
  return partstat === 'ACCEPTED' ? 'yes' : partstat === 'DECLINED' ? 'no' : partstat === 'TENTATIVE' ? 'maybe' : null;
}

const EVENT_UID = new RegExp(`^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})@${PRODUCT_DOMAIN_PATTERN}$`, 'i');

/** The date's id an invitation's UID carries (`<uuid>@<the product's mail domain>`), else null. */
export function idOfUid(uid: string): string | null {
  const m = EVENT_UID.exec(uid.trim());
  return m ? m[1].toLowerCase() : null;
}
