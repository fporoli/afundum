import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { sendMail, setSentMailHandler, type MailOptions, type SentOutcome } from '../../apps/api/src/mailer';
import { MAX_RECORDED_TEXT, recordedMail, REMOVED_LINK, senderName } from '../../apps/api/src/sent-mail.service';

test('the record keeps no link and no code: a personal link stays with its recipient', () => {
  const kept = recordedMail({
    to: 'anna@verein.ch',
    subject: 'Deine Helferschichten',
    text: 'Hallo Anna\nDein Link: https://app.apensum.ch/#/helpers?t=abcdefghijklmnopqrstuvwxyz123456\nCode 0b0b0b0b-1111-2222-3333-444444444444, bis bald.',
    fromName: 'Verein Social',
  });
  assert.equal(kept.from, 'Verein Social');
  assert.equal(kept.subject, 'Deine Helferschichten');
  assert.ok(!/https?:|abcdefghijklmnop|0b0b0b0b/.test(kept.text), kept.text);
  assert.ok(kept.text.includes(REMOVED_LINK));
  assert.ok(kept.text.startsWith('Hallo Anna'));
});

test('the record keeps the text of an HTML-only mail, Cc in lower case, and only the attachments\' names and sizes', () => {
  const kept = recordedMail({
    to: ['a@x.ch'], cc: ['Board <Vorstand@X.CH>'], replyTo: 'kasse@x.ch', subject: 'Rechnung',
    text: '', html: '<p>Guten Tag</p><p>Ihre Rechnung</p>',
    attachments: [{ filename: 'rechnung.pdf', content: Buffer.alloc(1234) }],
  });
  assert.match(kept.text, /Guten Tag\s+Ihre Rechnung/);
  assert.deepEqual(kept.cc, ['vorstand@x.ch']);
  assert.equal(kept.replyTo, 'kasse@x.ch');
  assert.deepEqual(kept.attachments, [{ filename: 'rechnung.pdf', bytes: 1234 }]);
  assert.equal(recordedMail({ to: 'a@x.ch', subject: 's', text: 'Wort '.repeat(MAX_RECORDED_TEXT / 4) }).text.length, MAX_RECORDED_TEXT);
});

test('the sender as people read it: the name, else the address\'s name, else the app', () => {
  assert.equal(senderName({ fromName: 'FC Social' }), 'FC Social');
  assert.equal(senderName({ from: '"Kasse" <kasse@x.ch>' }), 'Kasse');
  assert.equal(senderName({ from: 'kasse@x.ch' }), 'kasse@x.ch');
  assert.equal(senderName({}), '');
});

test('an organization\'s mail sent at once is recorded, failed too; a mail naming no organization is not', async () => {
  const seen: { orgId: string; subject: string; outcome: SentOutcome; bulk: boolean }[] = [];
  setSentMailHandler(async (orgId, mail: MailOptions, outcome, bulk) => { seen.push({ orgId, subject: mail.subject, outcome, bulk }); });
  const before = { host: process.env.SMTP_HOST, port: process.env.SMTP_PORT };
  process.env.SMTP_HOST = '127.0.0.1';
  process.env.SMTP_PORT = '1'; // nothing listens: the send fails at once
  try {
    await assert.rejects(sendMail({ to: 'a@x.ch', subject: 'Einladung', text: 't', organizationId: '11111111-1111-1111-1111-111111111111' }, 2000));
    await assert.rejects(sendMail({ to: 'a@x.ch', subject: 'Passwort', text: 't' }, 2000));
  } finally {
    setSentMailHandler(null);
    if (before.host === undefined) delete process.env.SMTP_HOST; else process.env.SMTP_HOST = before.host;
    if (before.port === undefined) delete process.env.SMTP_PORT; else process.env.SMTP_PORT = before.port;
  }
  assert.equal(seen.length, 1);
  assert.equal(seen[0].orgId, '11111111-1111-1111-1111-111111111111');
  assert.equal(seen[0].subject, 'Einladung');
  assert.equal(seen[0].outcome.ok, false);
  assert.equal(seen[0].bulk, false);
});
