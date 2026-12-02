#!/usr/bin/env node
// Answers a Termin's invitation by e-mail as a calendar would, on an instance whose mails go to Mailpit
// (dev, local, test, demo, preprod; docs/dev/FEATURES.md "Events"): finds the newest invitation to the person in
// Mailpit and sends their iTIP REPLY to the organizer (the organization's mailbox, info+<instance>_<slug>@…) through
// Mailpit's send API. Within a minute the API reads it (event-inbox.service.ts) and saves the answer.
//
//   node scripts/event-reply.mjs --as ueli@acme.com [--answer yes|no|maybe] [--comment "Ferien"]
//                                [--title Training] [--mailpit http://localhost:8027]
//
// Mailpit: dev http://localhost:8027 (default), local http://localhost:8028, an instance's published inbox with its
// login in the URL, e.g. https://admin:<password>@maildemo.example.ch.
import { simpleParser } from 'mailparser';
import { PRODUCT } from '../packages/shared/src/product.ts';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
};
const who = opt('as');
const answer = opt('answer', 'yes');
const comment = opt('comment', '');
const title = opt('title', '');
const url = new URL(opt('mailpit', 'http://localhost:8027'));
// Basic auth from the URL (fetch takes no credentials in it).
const auth = url.username ? { Authorization: `Basic ${Buffer.from(`${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`).toString('base64')}` } : {};
url.username = '';
url.password = '';
const base = url.toString().replace(/\/$/, '');
const PARTSTAT = { yes: 'ACCEPTED', no: 'DECLINED', maybe: 'TENTATIVE' };
if (!who || !PARTSTAT[answer]) {
  console.error('usage: node scripts/event-reply.mjs --as <email> [--answer yes|no|maybe] [--comment <text>] [--title <text>] [--mailpit <url>]');
  process.exit(2);
}

const api = async (path, init) => {
  const res = await fetch(`${base}/api/v1/${path}`, { ...init, headers: { ...init?.headers, ...auth } });
  if (!res.ok) throw new Error(`Mailpit ${path}: HTTP ${res.status}`);
  return res;
};

// The newest invitation to the person (with the title, if given).
const query = `to:"${who}"${title ? ` subject:"${title}"` : ''}`;
const { messages = [] } = await (await api(`search?query=${encodeURIComponent(query)}&limit=50`)).json();
let invite = null;
for (const m of messages) {
  const mail = await simpleParser(Buffer.from(await (await api(`message/${m.ID}/raw`)).arrayBuffer()));
  const ics = mail.attachments.find((a) => /calendar/i.test(a.contentType))?.content.toString('utf8');
  if (ics && /METHOD:REQUEST/i.test(ics)) { invite = { mail, ics }; break; }
}
if (!invite) {
  console.error(`No invitation to ${who} in ${base}${title ? ` titled "${title}"` : ''}.`);
  process.exit(1);
}

// The first VEVENT's UID, RECURRENCE-ID, SUMMARY, ORGANIZER (unfolded lines).
const lines = invite.ics.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
const start = lines.findIndex((l) => l === 'BEGIN:VEVENT');
const vevent = lines.slice(start, lines.indexOf('END:VEVENT', start));
const prop = (name) => vevent.find((l) => l.startsWith(`${name}:`) || l.startsWith(`${name};`));
const organizer = prop('ORGANIZER');
const organizerMail = organizer.replace(/^.*mailto:/i, '');
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const reply = [
  'BEGIN:VCALENDAR', `PRODID:-//${PRODUCT.name}//event-reply.mjs//EN`, 'VERSION:2.0', 'METHOD:REPLY', 'BEGIN:VEVENT',
  prop('UID'), prop('RECURRENCE-ID'), prop('DTSTART'), prop('SEQUENCE'), `DTSTAMP:${stamp}`, organizer,
  `ATTENDEE;PARTSTAT=${PARTSTAT[answer]}:mailto:${who}`,
  comment ? `COMMENT:${comment.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n')}` : null,
  prop('SUMMARY'), 'END:VEVENT', 'END:VCALENDAR',
].filter(Boolean).join('\r\n') + '\r\n';

const summary = (prop('SUMMARY') ?? '').replace(/^SUMMARY:/, '');
const word = { yes: 'Accepted', no: 'Declined', maybe: 'Tentative' }[answer];
const sent = await (await api('send', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    From: { Email: who },
    To: [{ Email: organizerMail }],
    Subject: `${word}: ${summary}`,
    Text: comment || `${word}.`,
    Attachments: [{ Content: Buffer.from(reply).toString('base64'), Filename: 'reply.ics', ContentType: 'text/calendar; method=REPLY; charset=UTF-8' }],
  }),
})).json();
console.log(`${who} -> ${organizerMail}: ${word} "${summary}"${prop('RECURRENCE-ID') ? ` (${prop('RECURRENCE-ID').replace(/^[^:]*:/, '')})` : ''} [${sent.ID}]`);
