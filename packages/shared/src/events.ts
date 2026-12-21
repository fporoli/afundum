// Termine (module "events", docs/dev/FEATURES.md "Events"): what a date is, as the web sends it and the API checks
// it. A date is entered in Swiss local time (a day, a start and an end time); a weekly series repeats it on the same
// weekday at the same local time until a day, across the change to and from summer time.
//
// Keep this file erasable TypeScript (no enums, no imports) so Node tests can load it directly.

export type EventAnswer = 'yes' | 'no' | 'maybe';
export const EVENT_ANSWERS: readonly EventAnswer[] = ['yes', 'no', 'maybe'];

export const EVENT_TITLE_CHARS = 200;
export const EVENT_TEXT_CHARS = 4_000;
export const EVENT_LOCATION_CHARS = 300;
export const EVENT_REASON_CHARS = 500;
/** Occurrences a weekly series may have at most (a year of weekly trainings). */
export const EVENT_SERIES_MAX = 60;

/** A date as entered: local day and times (in the organization's time zone), who it is for, a weekly repetition until a day. */
export interface EventInput {
  title: string;
  description: string;
  location: string;
  /** yyyy-mm-dd */
  date: string;
  /** HH:MM; ignored for an all-day date. */
  start: string;
  /** HH:MM or '' (no end); on the same day, not before the start. */
  end: string;
  allDay: boolean;
  /** The teams it is for; none (and no audiences) = everyone in the organization. */
  teamIds: string[];
  /** The modules' audiences it is for (`<module>:<kind>:<id>`, e.g. a club's Gruppe `club:group:<id>`). */
  audienceRefs: string[];
  /** Ask those it is for to say yes, no or maybe. */
  askResponse: boolean;
  /** yyyy-mm-dd: repeat weekly until this day (inclusive); '' = once. */
  repeatUntil: string;
  /** Send it to those it is for as a calendar invitation by e-mail (and its changes). */
  mailInvite: boolean;
  /** Those it is for see who else comes (names and answers, not the reasons). */
  answersPublic: boolean;
  /** Shown on the organization's website (module "website"): title, time, place and text, never who comes. */
  onWebsite: boolean;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** A module's audience: `<module>:<kind>:<id>`. */
const AUDIENCE_REF = /^[a-z][a-z0-9]*:[a-z]+:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Audiences a date may be for at most. */
export const EVENT_AUDIENCES_MAX = 50;

const validDate = (v: string) => DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** A date as the API takes it, checked: the input, or the error's code. */
export function cleanEvent(raw: unknown): { ok: true; value: EventInput } | { ok: false; error: string } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const title = text(r.title, EVENT_TITLE_CHARS);
  if (!title) return { ok: false, error: 'event-title-required' };
  const date = typeof r.date === 'string' ? r.date : '';
  if (!validDate(date)) return { ok: false, error: 'invalid-date' };
  const allDay = r.allDay === true;
  const start = allDay ? '00:00' : typeof r.start === 'string' ? r.start : '';
  const end = allDay ? '' : typeof r.end === 'string' ? r.end : '';
  if (!TIME.test(start) || (end !== '' && !TIME.test(end))) return { ok: false, error: 'invalid-time' };
  if (end !== '' && end < start) return { ok: false, error: 'end-before-start' };
  const repeatUntil = typeof r.repeatUntil === 'string' ? r.repeatUntil : '';
  if (repeatUntil !== '' && (!validDate(repeatUntil) || repeatUntil < date)) return { ok: false, error: 'invalid-repeat' };
  const teamIds = Array.isArray(r.teamIds) ? [...new Set(r.teamIds.filter((t): t is string => typeof t === 'string' && UUID.test(t)))] : [];
  if (Array.isArray(r.teamIds) && teamIds.length !== r.teamIds.length) return { ok: false, error: 'invalid-team' };
  const rawRefs = Array.isArray(r.audienceRefs) ? r.audienceRefs : [];
  if (!rawRefs.every((t) => typeof t === 'string' && AUDIENCE_REF.test(t))) return { ok: false, error: 'invalid-audience' };
  const audienceRefs = [...new Set(rawRefs as string[])];
  if (audienceRefs.length > EVENT_AUDIENCES_MAX) return { ok: false, error: 'invalid-audience' };
  return {
    ok: true,
    value: {
      title, description: text(r.description, EVENT_TEXT_CHARS), location: text(r.location, EVENT_LOCATION_CHARS),
      date, start, end, allDay, teamIds, audienceRefs, askResponse: r.askResponse !== false, repeatUntil, mailInvite: r.mailInvite !== false, answersPublic: r.answersPublic === true, onWebsite: r.onWebsite === true,
    },
  };
}

/** Minutes the zone is ahead of UTC at that instant. */
function offsetMinutes(utcMs: number, timeZone: string): number {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(utcMs)).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  return Math.round((asUtc - utcMs) / 60_000);
}

/** The instant (ISO, UTC) of a local wall time in the zone (the organization's, `organizations.time_zone`). */
export function wallTimeToUtc(date: string, time: string, timeZone: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let at = guess - offsetMinutes(guess, timeZone) * 60_000;
  const second = offsetMinutes(at, timeZone);
  if (second !== offsetMinutes(guess, timeZone)) at = guess - second * 60_000;
  return new Date(at).toISOString();
}

/** The local day `n` days after `date`. */
function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * The occurrences of a date (its instants, UTC): one, or one a week on the same weekday and local time until
 * `repeatUntil`; null when a series would have more than EVENT_SERIES_MAX. Wall times are in `timeZone`, the
 * organization's.
 */
export function eventOccurrences(e: Pick<EventInput, 'date' | 'start' | 'end' | 'allDay' | 'repeatUntil'>, timeZone: string): { day: string; startsAt: string; endsAt: string | null }[] | null {
  const days: string[] = [];
  for (let day = e.date; days.length <= EVENT_SERIES_MAX && day <= (e.repeatUntil || e.date); day = addDays(day, 7)) days.push(day);
  if (days.length > EVENT_SERIES_MAX) return null;
  return days.map((day) => ({
    day,
    startsAt: wallTimeToUtc(day, e.allDay ? '00:00' : e.start, timeZone),
    endsAt: e.allDay || !e.end ? null : wallTimeToUtc(day, e.end, timeZone),
  }));
}

/** An answer as the API takes it: yes, no or maybe, and a reason (kept for no and maybe). */
export function cleanAnswer(raw: unknown): { ok: true; answer: EventAnswer; reason: string } | { ok: false; error: string } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (!EVENT_ANSWERS.includes(r.answer as EventAnswer)) return { ok: false, error: 'invalid-answer' };
  const answer = r.answer as EventAnswer;
  return { ok: true, answer, reason: answer === 'yes' ? '' : text(r.reason, EVENT_REASON_CHARS) };
}
