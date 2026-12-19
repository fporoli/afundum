import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { newSignupSecret, seatsLine, signupHash, signupLink, signupLinkPageHtml, signupMail, signupPageHtml, signupSecretAge, type SignupEvent } from '../../apps/api/src/event-signups';

const event: SignupEvent = {
  id: '11111111-2222-3333-4444-555555555555', orgId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', title: 'Grillabend <b>', description: 'Bring <i>Salat</i>',
  location: 'Clubhaus', startsAt: '2026-06-12T16:00:00.000Z', endsAt: '2026-06-12T20:00:00.000Z', allDay: false, open: true, onWebsite: true,
  cancelled: false, capacity: 20, deadline: '2026-06-10T21:59:00.000Z', fields: [{ type: 'choice', label: 'Menü', required: true, options: ['Fleisch', 'Vegi'] }],
  confirmed: 18, waiting: 0,
};
const site = { address: 'https://fc.example.ch', lang: 'de', title: 'FC Beispiel', replyTo: 'info@fc.example.ch' };

test('a secret carries its age; only its hash is kept', () => {
  const now = 1_780_000_000_000;
  const s = newSignupSecret(now);
  assert.equal(signupSecretAge(s, now + 5000), 5000);
  assert.equal(signupSecretAge(s, now - 1), null, 'not from the future');
  assert.equal(signupSecretAge('x.y', now), null);
  assert.equal(signupSecretAge(undefined, now), null);
  assert.match(signupHash(s), /^[0-9a-f]{64}$/);
  assert.notEqual(signupHash(s), signupHash(newSignupSecret(now)));
});

test('the page escapes what the organizer wrote and asks the questions', () => {
  const html = signupPageHtml(event, { lang: 'de', base: '', timeZone: 'Europe/Zurich', token: 't1', takes: true, state: '', form: { name: '"><script>' } });
  assert.ok(!html.includes('<script>') && !html.includes('<i>Salat'), 'escaped');
  assert.match(html, /action="\/signup\/11111111-2222-3333-4444-555555555555"/);
  assert.match(html, /Noch 2 Plätze frei/);
  assert.match(html, /name="f1"/);
  assert.match(html, /name="website"/, 'the bots’ field');
  assert.match(signupPageHtml(event, { lang: 'de', base: '', timeZone: 'UTC', token: '', takes: false, state: '' }), /keine Anmeldung/);
  assert.match(signupPageHtml(event, { lang: 'de', base: '', timeZone: 'UTC', token: '', takes: true, state: 'sent' }), /bestätigen Sie/);
});

test('seats: free, the last one, full, the deadline', () => {
  assert.equal(seatsLine({ capacity: null, confirmed: 3, deadline: null }, 'de', 'UTC'), '');
  assert.equal(seatsLine({ capacity: 5, confirmed: 4, deadline: null }, 'de', 'UTC'), 'Noch 1 Platz frei');
  assert.match(seatsLine({ capacity: 5, confirmed: 5, deadline: null }, 'en', 'UTC'), /waiting list/);
  assert.match(seatsLine({ capacity: null, confirmed: 0, deadline: '2026-06-10T21:59:00.000Z' }, 'de', 'Europe/Zurich'), /Anmeldeschluss: 10\. Juni 2026/);
});

test('mails: the link to confirm, then a way to cancel; from the site, answers to its address', () => {
  const to = { name: 'Anna', email: 'anna@example.ch' };
  const confirm = signupMail('confirm', site, event, to, 'abc.def', 'Europe/Zurich');
  assert.equal(confirm.to, 'anna@example.ch');
  assert.equal(confirm.replyTo, 'info@fc.example.ch');
  assert.equal(confirm.fromName, 'FC Beispiel');
  assert.match(confirm.text, /https:\/\/fc\.example\.ch\/signup\/11111111-2222-3333-4444-555555555555\/confirm\?s=abc\.def/);
  const moved = signupMail('moved', site, event, to, 'n.ew', 'Europe/Zurich');
  assert.match(moved.subject, /Ein Platz ist frei/);
  assert.match(moved.text, /\/cancel\?s=n\.ew/);
  assert.match(moved.text, /Wo: Clubhaus/);
  assert.equal(signupLink(site, event.id, 'cancel', 'a+b'), `https://fc.example.ch/signup/${event.id}/cancel?s=a%2Bb`);
});

test('a link’s page: a button that posts (never done by opening it), then how it went', () => {
  const ask = signupLinkPageHtml('confirm', event, { lang: 'de', base: '', timeZone: 'UTC', secret: 's"1' });
  assert.match(ask, /method="post" action="\/signup\/[^"]+\/confirm"/);
  assert.match(ask, /value="s&quot;1"/);
  const waiting = signupLinkPageHtml('confirm', event, { lang: 'de', base: '', timeZone: 'UTC', secret: 's', done: 'waiting', place: 3 });
  assert.match(waiting, /Warteliste \(Platz 3\)/);
  assert.match(waiting, /\/cancel\?s=s/);
  assert.match(signupLinkPageHtml('cancel', event, { lang: 'fr', base: '', timeZone: 'UTC', secret: 's', done: 'invalid' }), /role="alert"/);
});

test('a piece for other websites: framable by any, the site itself by none; nothing of the frame', async () => {
  const { EMBED_CSP } = await import('../../apps/api/src/public-site.controller');
  const { embedHtml } = await import('../../apps/api/src/website');
  assert.match(EMBED_CSP, /frame-ancestors \*/);
  assert.doesNotMatch(EMBED_CSP, /'none'.*frame-ancestors 'none'/);
  assert.match(EMBED_CSP, /default-src 'none'/, 'still no script');
  const html = embedHtml({ lang: 'de', title: 'Grill <b>', siteTitle: 'FC', base: '', styleVersion: 'bold', bodyHtml: '<p>x</p>' });
  assert.match(html, /<title>Grill &lt;b&gt; – FC<\/title>/);
  assert.match(html, /href="\/style\.css\?v=bold&amp;embed=site"/);
  assert.match(html, /<body class="embed">/);
  assert.doesNotMatch(html, /<nav|<footer|<script/);
});
