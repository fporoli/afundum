import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  answerOf, buildCalendar, contentLines, eventsMailbox, fold, idOfUid, instanceTag, instantOf, parseReply, slugOfMailbox, vtimezone,
} from '../../apps/api/src/ical';
import { calendarEvents, eventMailText, type MailEvent } from '../../apps/api/src/event-mail.service';
import { inboxSource } from '../../apps/api/src/event-inbox.service';
import { PRODUCT } from '@apensum/shared/product';

test('the mailbox names the instance and the organization', () => {
  assert.equal(instanceTag({ INSTANCE: 'development' }), 'dev');
  assert.equal(instanceTag({ INSTANCE: 'demo' }), 'demo');
  assert.equal(instanceTag({}), 'prod');
  assert.equal(instanceTag({ INSTANCE: 'production' }), 'prod');
  assert.equal(eventsMailbox('Acme', { INSTANCE: 'demo' }), `info+demo_acme@${PRODUCT.domain}`);
  assert.equal(eventsMailbox('globx', {}), `info+prod_globx@${PRODUCT.domain}`);
  assert.equal(eventsMailbox('acme', { INSTANCE: 'test', EVENTS_MAILBOX: 'termine@club.ch' }), 'termine+test_acme@club.ch');
  assert.equal(eventsMailbox('acme', { EVENTS_MAILBOX: 'off' }), null);
  assert.equal(slugOfMailbox(`info+demo_acme@${PRODUCT.domain}`, { INSTANCE: 'demo' }), 'acme');
  // Another instance's answers are not this one's.
  assert.equal(slugOfMailbox(`info+prod_acme@${PRODUCT.domain}`, { INSTANCE: 'demo' }), null);
  assert.equal(slugOfMailbox(`${PRODUCT.mail}`, { INSTANCE: 'demo' }), null);
});

test('answers are read from IMAP when set, else from the instance\'s Mailpit, or not at all', () => {
  assert.equal(inboxSource({ EVENTS_INBOX: 'off', MAILPIT_URL: 'http://m:8025' }), null);
  assert.deepEqual(inboxSource({ MAILPIT_URL: 'http://m:8025/' }), { kind: 'mailpit', url: 'http://m:8025' });
  assert.deepEqual(inboxSource({ INSTANCE: 'development' }), { kind: 'mailpit', url: 'http://localhost:8025' });
  assert.equal(inboxSource({}), null);
  const imap = inboxSource({ IMAP_HOST: 'mail.x', IMAP_USER: `${PRODUCT.mail}`, IMAP_PASSWORD: 'p', MAILPIT_URL: 'http://m:8025' });
  assert.equal(imap?.kind, 'imap');
});

const base: MailEvent = {
  id: '11111111-1111-1111-1111-111111111111', seriesId: null, title: 'Training, Halle 2', description: 'Mit Ball;\nund Schuhen', location: 'Allmend',
  startsAt: '2026-12-03T17:30:00.000Z', endsAt: '2026-12-03T19:00:00.000Z', originalStart: '2026-12-03T17:30:00.000Z',
  allDay: false, askResponse: true, mailInvite: true, cancelled: false, sequence: 0,
};

test('a new weekly series goes as one event with a rule, in Zurich time across summer time', () => {
  const series = '22222222-2222-2222-2222-222222222222';
  const occ = [0, 1, 2].map((i) => ({ ...base, id: `0000000${i}-0000-0000-0000-000000000000`, seriesId: series, startsAt: new Date(Date.parse(base.startsAt) + i * 7 * 86_400_000).toISOString() }));
  const [e] = calendarEvents('new', occ);
  assert.equal(e.uid, series);
  assert.equal(e.repeatUntil, occ[2].startsAt);
  const ics = buildCalendar({
    timeZone: 'Europe/Zurich', method: 'REQUEST', organizer: { email: `info+demo_acme@${PRODUCT.domain}`, name: 'Acme' }, attendee: { email: 'ueli@acme.com', name: 'Ueli' },
    askResponse: true, events: [e], stamp: '2026-11-30T10:00:00.000Z',
  });
  assert.match(ics, /METHOD:REQUEST\r\n/);
  assert.ok(ics.includes(`UID:22222222-2222-2222-2222-222222222222@${PRODUCT.domain}`));
  assert.match(ics, /DTSTART;TZID=Europe\/Zurich:20261203T183000/);
  assert.match(ics, /RRULE:FREQ=WEEKLY;UNTIL=20261217T173000Z/);
  assert.match(ics, /SUMMARY:Training\\, Halle 2/);
  assert.match(ics, /DESCRIPTION:Mit Ball\\;\\nund Schuhen/);
  assert.match(ics, /RSVP=TRUE/);
  // Every line at most 75 octets.
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line);
  // Summer time: a date in July is 18:30 local too.
  const july = buildCalendar({ timeZone: 'Europe/Zurich', method: 'REQUEST', organizer: { email: 'o@x', name: 'O' }, attendee: { email: 'a@x', name: 'A' }, askResponse: false, events: calendarEvents('changed', [{ ...base, startsAt: '2027-07-01T16:30:00.000Z', endsAt: null }]), stamp: base.startsAt });
  assert.match(july, /DTSTART;TZID=Europe\/Zurich:20270701T183000/);
  assert.match(july, /RSVP=FALSE/);
});

test('a change or cancellation names each occurrence of a series by its original start', () => {
  const moved = { ...base, seriesId: '22222222-2222-2222-2222-222222222222', startsAt: '2026-12-04T17:30:00.000Z', sequence: 2 };
  const [e] = calendarEvents('changed', [moved]);
  assert.equal(e.recurrenceId, base.originalStart);
  const ics = buildCalendar({ timeZone: 'Europe/Zurich', method: 'CANCEL', organizer: { email: 'o@x', name: 'O' }, attendee: { email: 'a@x', name: 'A' }, askResponse: true, events: [e], stamp: base.startsAt });
  assert.match(ics, /RECURRENCE-ID;TZID=Europe\/Zurich:20261203T183000/);
  assert.match(ics, /DTSTART;TZID=Europe\/Zurich:20261204T183000/);
  assert.match(ics, /STATUS:CANCELLED/);
  assert.match(ics, /SEQUENCE:2/);
  // An all-day date counts by days.
  const allDay = buildCalendar({ timeZone: 'Europe/Zurich', method: 'REQUEST', organizer: { email: 'o@x', name: 'O' }, attendee: { email: 'a@x', name: 'A' }, askResponse: true, events: calendarEvents('new', [{ ...base, allDay: true, startsAt: '2026-12-02T23:00:00.000Z', endsAt: null }]), stamp: base.startsAt });
  assert.match(allDay, /DTSTART;VALUE=DATE:20261203\r\nDTEND;VALUE=DATE:20261204/);
  assert.doesNotMatch(allDay, /VTIMEZONE/);
});

test('long lines fold without splitting a character', () => {
  const line = `SUMMARY:${'ä'.repeat(80)}`;
  const folded = fold(line);
  for (const part of folded.split('\r\n')) assert.ok(Buffer.byteLength(part) <= 75);
  assert.equal(folded.replace(/\r\n /g, ''), line);
});

test('the mail says what happened, in the reader\'s language', () => {
  const de = eventMailText('new', [base], 'de', 'https://app/#/events');
  assert.equal(de.subject, 'Einladung: Training, Halle 2, Do., 03.12.2026, 18:30–20:00');
  assert.match(de.text, /Wo: Allmend/);
  assert.match(de.text, /Sagen Sie in Ihrem Kalender zu oder ab/);
  assert.match(eventMailText('cancelled', [base], 'fr', 'x').subject, /^Annulé: /);
  assert.doesNotMatch(eventMailText('cancelled', [base], 'it', 'x').text, /Accetti/);
});

test('a calendar\'s answer is read: attendee, PARTSTAT, occurrence, comment', () => {
  const reply = [
    'BEGIN:VCALENDAR', 'METHOD:REPLY', 'BEGIN:VEVENT', `UID:22222222-2222-2222-2222-222222222222@${PRODUCT.domain}`,
    'RECURRENCE-ID;TZID=Europe/Zurich:20261210T183000',
    'ATTENDEE;CN="Ueli; A";PARTSTAT=DECLINED:mailto:Ueli@Acme.com', 'COMMENT:Ferien\\, leider', 'BEGIN:VALARM', 'UID:x', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n');
  const [r] = parseReply(reply);
  assert.deepEqual(r, { uid: `22222222-2222-2222-2222-222222222222@${PRODUCT.domain}`, recurrenceId: '2026-12-10T17:30:00.000Z', attendee: 'ueli@acme.com', partstat: 'DECLINED', comment: 'Ferien, leider' });
  assert.equal(idOfUid(r.uid), '22222222-2222-2222-2222-222222222222');
  assert.equal(idOfUid('abc@google.com'), null);
  assert.equal(answerOf('ACCEPTED'), 'yes');
  assert.equal(answerOf('TENTATIVE'), 'maybe');
  assert.equal(answerOf('NEEDS-ACTION'), null);
  // An invitation is not an answer.
  assert.deepEqual(parseReply(reply.replace('METHOD:REPLY', 'METHOD:REQUEST')), []);
  // Folded lines and UTC times.
  assert.equal(instantOf(contentLines('X:20260701T120000Z')[0]), '2026-07-01T12:00:00.000Z');
  assert.equal(contentLines('ATTENDEE;PARTSTAT=ACCEPTED:mailto:ue\r\n li@acme.com')[0].value, 'mailto:ueli@acme.com');
});

test("an invitation carries the organization's time zone, with its summer time where it has one", () => {
  const ny = vtimezone('America/New_York', 2027, 2027).join('\n');
  assert.match(ny, /TZID:America\/New_York/);
  assert.match(ny, /BEGIN:DAYLIGHT\nDTSTART:20270314T020000\nTZOFFSETFROM:-0500\nTZOFFSETTO:-0400/);
  assert.match(ny, /BEGIN:STANDARD\nDTSTART:20271107T020000\nTZOFFSETFROM:-0400\nTZOFFSETTO:-0500/);
  const zh = vtimezone('Europe/Zurich', 2027, 2027).join('\n');
  assert.match(zh, /DTSTART:20270328T020000\nTZOFFSETFROM:\+0100\nTZOFFSETTO:\+0200/);
  assert.match(zh, /DTSTART:20271031T030000\nTZOFFSETFROM:\+0200\nTZOFFSETTO:\+0100/);
  const utc = vtimezone('UTC', 2027, 2027);
  assert.deepEqual(utc.filter((l) => l.startsWith('BEGIN:')), ['BEGIN:VTIMEZONE', 'BEGIN:STANDARD'], 'no change, one component');
  const ics = buildCalendar({
    timeZone: 'America/New_York', method: 'REQUEST', organizer: { email: 'o@x', name: 'O' }, attendee: { email: 'a@x', name: 'A' }, askResponse: true,
    events: calendarEvents('new', [{ ...base, startsAt: '2027-07-01T13:00:00.000Z', endsAt: null }]), stamp: '2027-06-01T00:00:00.000Z',
  });
  assert.match(ics, /DTSTART;TZID=America\/New_York:20270701T090000/);
  assert.equal(instantOf(contentLines('DTSTART;TZID=America/New_York:20270701T090000')[0]), '2027-07-01T13:00:00.000Z');
});

test('one without an account answers through the link of their address, not in the app', () => {
  const base: MailEvent = {
    id: 'e1', seriesId: null, title: 'Chlausabend', description: '', location: 'Turnhalle', startsAt: '2026-12-05T17:00:00.000Z',
    endsAt: null, originalStart: '2026-12-05T17:00:00.000Z', allDay: false, askResponse: true, mailInvite: true, cancelled: false, sequence: 0,
  };
  const guest = eventMailText('new', [base], 'de', 'https://club/#/help/fc/abc', undefined, 'informal', true);
  assert.match(guest.text, /über den Link unten/);
  assert.match(guest.text, /Deine Termine: https:\/\/club\/#\/help\/fc\/abc/);
  assert.doesNotMatch(guest.text, /unter Termine/);
  // A cancellation carries no link.
  assert.doesNotMatch(eventMailText('cancelled', [base], 'de', '', undefined, 'formal', true).text, /Ihre Termine/);
});
