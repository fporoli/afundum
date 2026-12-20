import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { simpleParser } from 'mailparser';
import { EventInboxService } from '../../apps/api/src/event-inbox.service';
import { eventsMailbox } from '../../apps/api/src/ical';
import { forwardText, isAutomatic, isInstanceMailbox, isSpam, keptMail, MAX_RECEIVED_TEXT } from '../../apps/api/src/received-mail.service';

// The organization's address as the product writes it (its mail domain, or EVENTS_MAILBOX), on the instance `prod`.
const SOCIAL = eventsMailbox('social', { ...process.env, INSTANCE: 'prod' })!;

const raw = (headers: string, body = 'Hallo Verein\r\n\r\nWann ist das nächste Training?\r\n') =>
  `From: "Anna Muster" <Anna@Example.ch>\r\nTo: ${SOCIAL}\r\nCc: Board <Board@X.CH>\r\nSubject: Frage zum Training\r\n${headers}Content-Type: text/plain; charset=utf-8\r\n\r\n${body}`;

test('what is kept of a mail: sender in lower case, its name, subject, text, Cc; attachments by name and size', async () => {
  const kept = keptMail(await simpleParser(raw('')));
  assert.equal(kept.from, 'anna@example.ch');
  assert.equal(kept.fromName, 'Anna Muster');
  assert.equal(kept.subject, 'Frage zum Training');
  assert.match(kept.text, /Wann ist das nächste Training\?/);
  assert.deepEqual(kept.cc, ['board@x.ch']);
  assert.deepEqual(kept.attachments, []);
  const long = keptMail(await simpleParser(raw('', `${'Wort '.repeat(MAX_RECEIVED_TEXT / 4)}\r\n`)));
  assert.equal(long.text.length, MAX_RECEIVED_TEXT);
});

test('spam the mailbox marked is dropped; an automatic reply is kept but not forwarded', async () => {
  assert.equal(isSpam(await simpleParser(raw('X-Spam-Flag: YES\r\n'))), true);
  assert.equal(isSpam(await simpleParser(raw('X-Spam-Status: Yes, score=9\r\n'))), true);
  assert.equal(isSpam(await simpleParser(raw('X-Spam-Status: No, score=0\r\n'))), false);
  assert.equal(isAutomatic(await simpleParser(raw('Auto-Submitted: auto-replied\r\n'))), true);
  assert.equal(isAutomatic(await simpleParser(raw('Precedence: bulk\r\n'))), true);
  assert.equal(isAutomatic(await simpleParser(raw('Auto-Submitted: no\r\n'))), false);
  assert.equal(isAutomatic(await simpleParser(raw(''))), false);
});

test('the forward says who wrote to which address, in the reader\'s language, and when attachments are left out', () => {
  const mail = { from: 'anna@example.ch', fromName: 'Anna Muster', subject: 's', text: 'Hallo', cc: [], attachments: [] };
  const de = forwardText('de', SOCIAL, mail, false);
  assert.ok(de.startsWith(`Eine E-Mail an ${SOCIAL} von Anna Muster <anna@example.ch>`));
  assert.ok(de.endsWith('Hallo'));
  assert.match(forwardText('xx', 'a@b.ch', mail, true), /too large to forward/);
});

test('an address of this instance\'s mailboxes is never forwarded to (it would loop)', () => {
  assert.equal(isInstanceMailbox(SOCIAL, { INSTANCE: 'prod' }), true);
  assert.equal(isInstanceMailbox(eventsMailbox('x', { ...process.env, INSTANCE: 'demo' })!.toUpperCase(), { INSTANCE: 'demo' }), true);
  assert.equal(isInstanceMailbox('anna+club@gmail.com', { INSTANCE: 'prod' }), false);
});

test('the mailbox reader hands a mail that is no calendar answer to the organization\'s incoming mail', async () => {
  const before = process.env.INSTANCE;
  process.env.INSTANCE = 'prod';
  try {
    const db = { execute: async () => ({ rows: [{ id: 'org-1' }] }) };
    const got: { orgId: string; address: string; subject?: string }[] = [];
    const received = { receive: async (orgId: string, address: string, mail: { subject?: string }) => { got.push({ orgId, address, subject: mail.subject }); return 'kept' as const; } };
    const inbox = new EventInboxService({ getDb: () => db } as never, {} as never, {} as never, undefined, received as never);
    assert.equal(await inbox.handle(raw('')), 'received');
    assert.deepEqual(got, [{ orgId: 'org-1', address: SOCIAL, subject: 'Frage zum Training' }]);
    // A mail to another instance's address is not this one's.
    assert.equal(await inbox.handle(raw('').replace('+prod_social', '+demo_social')), 'not-ours');
    assert.equal(got.length, 1);
  } finally {
    if (before === undefined) delete process.env.INSTANCE; else process.env.INSTANCE = before;
  }
});

test('an answer: Re: once, the text written, then the mail quoted under who wrote it when', async () => {
  const { replySubject, replyText } = await import('../../apps/api/src/received-mail.service');
  assert.equal(replySubject('Frage zum Training'), 'Re: Frage zum Training');
  assert.equal(replySubject('Re: Frage'), 'Re: Frage');
  assert.equal(replySubject('AW: Frage'), 'AW: Frage');
  assert.equal(replySubject(' '), 'Re: (-)');
  const mail = { from: 'anna@example.com', fromName: 'Anna Muster', text: 'Findet es statt?\n> alt\n\n' };
  assert.equal(replyText('de-CH', 'Ja, um 10 Uhr.\n', mail, '19.12.26, 13:34'),
    'Ja, um 10 Uhr.\n\nAm 19.12.26, 13:34 schrieb Anna Muster <anna@example.com>:\n> Findet es statt?\n>> alt\n');
  assert.match(replyText('fr', 'Oui', { ...mail, fromName: '' }, 'x'), /^Oui\n\nLe x, anna@example.com a écrit :\n/);
  assert.match(replyText('xx', 'Yes', mail, 'x'), /On x, Anna Muster/);
});
