import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchableUrl, isPublicAddress } from '../../apps/api/src/safe-fetch';
import {
  checkTidied, clipBody, importPath, pageCharset, pageKey, pictureType, readPage, rewriteBody, sameSite, slug, targetsOf, tidyMessages,
} from '../../apps/api/src/website-import';

const OLD_SITE = `<!doctype html><html><head><meta charset="utf-8"><title>Vorstand | FC Beispiel</title>
<meta name="description" content="Der Vorstand des FC Beispiel.">
<script>alert(1)</script><style>p{}</style></head><body>
<header class="site-header"><img src="/logo.png" alt="Logo"><nav class="main-menu"><ul>
  <li><a href="/">Start</a></li>
  <li><a href="/verein/">Verein</a><ul><li><a href="/verein/vorstand.html">Vorstand</a></li><li><a href="/verein/geschichte.html#oben">Geschichte</a></li></ul></li>
  <li><a href="https://www.fc-beispiel.ch/kontakt.php?utm_source=x">Kontakt</a></li>
  <li><a href="https://facebook.com/fcbeispiel">Facebook</a></li>
</ul></nav></header>
<main>
  <h1>Vorstand</h1>
  <p>Unser Vorstand besteht aus <strong>fünf</strong> Personen. <a href="/kontakt.php">Schreib uns</a>!</p>
  <div class="cookie-notice">Wir verwenden Cookies.</div>
  <h2>Präsident</h2>
  <p>Hans Muster<br>Dorfstrasse 1<br>8000 Zürich</p>
  <figure><a href="/media/gross/team.jpg"><img src="/media/klein/team.jpg" alt="Das Team"></a><figcaption>Das Team 2026</figcaption></figure>
  <ul><li>Training: Dienstag</li><li>Spiel: <em>Samstag</em><ul><li>Heim</li></ul></li></ul>
  <table><tr><th>Amt</th><th>Name</th></tr><tr><td>Kassier</td><td>Eva [[events]]</td></tr></table>
  <img src="data:image/gif;base64,R0lGOD" alt=""><img src="/pixel.gif" width="1" height="1">
  <p><a href="/statuten.pdf">Statuten (PDF)</a> · <a href="mailto:info@fc-beispiel.ch">Mail</a></p>
  <div class="share-buttons"><a href="https://twitter.com/share">Teilen</a></div>
</main>
<footer class="site-footer">© FC Beispiel · <a href="/impressum.html">Impressum</a></footer>
</body></html>`;

test('readPage: content, title, menu, links and pictures of an old page', () => {
  const page = readPage(OLD_SITE, 'https://www.fc-beispiel.ch/verein/vorstand.html', 'www.fc-beispiel.ch');
  assert.equal(page.title, 'Vorstand');
  assert.equal(page.description, 'Der Vorstand des FC Beispiel.');
  // The title's heading is left out (the site shows the title itself), the cookie notice, share links, header and footer too.
  assert.ok(!page.markdown.includes('# Vorstand'), page.markdown);
  assert.ok(!/Cookies|Teilen|Impressum|Logo|alert/.test(page.markdown), page.markdown);
  assert.match(page.markdown, /^Unser Vorstand besteht aus \*\*fünf\*\* Personen\. \[Schreib uns\]\(https:\/\/www\.fc-beispiel\.ch\/kontakt\.php\)!/);
  assert.match(page.markdown, /## Präsident\n\nHans Muster\nDorfstrasse 1\n8000 Zürich/);
  // A linked picture takes its larger version; tiny and inline pictures are left out.
  assert.match(page.markdown, /!\[Das Team\]\(https:\/\/www\.fc-beispiel\.ch\/media\/gross\/team\.jpg\)\n\nDas Team 2026/);
  assert.deepEqual(page.pictures, ['https://www.fc-beispiel.ch/media/gross/team.jpg']);
  assert.match(page.markdown, /- Training: Dienstag\n- Spiel: \*Samstag\*\n {2}- Heim/);
  // A table as a list; the site's own block syntax in the text stays text.
  assert.match(page.markdown, /- Amt · Name\n- Kassier · Eva \[ \[events\] \]/);
  assert.match(page.markdown, /\[Statuten \(PDF\)\]\(https:\/\/www\.fc-beispiel\.ch\/statuten\.pdf\) · \[Mail\]\(mailto:info@fc-beispiel\.ch\)/);
  // The menu: its entries and sublists, the site's pages only (normalized), each once.
  assert.deepEqual(page.menu, [
    { url: 'https://www.fc-beispiel.ch/', label: 'Start', children: [] },
    { url: 'https://www.fc-beispiel.ch/verein', label: 'Verein', children: [
      { url: 'https://www.fc-beispiel.ch/verein/vorstand.html', label: 'Vorstand', children: [] },
      { url: 'https://www.fc-beispiel.ch/verein/geschichte.html', label: 'Geschichte', children: [] },
    ] },
    { url: 'https://www.fc-beispiel.ch/kontakt.php', label: 'Kontakt', children: [] },
  ]);
  // Links to the site's pages: no files, no other sites, no mail.
  assert.ok(page.links.includes('https://www.fc-beispiel.ch/impressum.html'));
  assert.ok(!page.links.some((l) => /statuten|facebook|mailto|twitter/.test(l)));
});

test('readPage: a page without <main> takes the body without header, footer and navigation', () => {
  const page = readPage('<html><head><title>Fest 2027 – Turnverein</title></head><body><nav><a href="/a">A</a><a href="/b">B</a></nav><header>Kopf</header><div><h2>Fest</h2>Am <b>1. August</b>.</div><footer>Fuss</footer></body></html>', 'http://turnverein.ch/fest', 'turnverein.ch');
  assert.equal(page.title, 'Fest 2027');
  assert.equal(page.markdown, '## Fest\n\nAm **1. August**.');
  assert.deepEqual(page.menu.map((m) => m.label), ['A', 'B']);
});

test('pageKey and sameSite: one page under its addresses', () => {
  const base = 'https://fc.ch/verein/';
  assert.equal(pageKey('vorstand.html#x', base, 'fc.ch'), 'https://fc.ch/verein/vorstand.html');
  assert.equal(pageKey('/index.php', base, 'www.fc.ch'), 'https://fc.ch/');
  assert.equal(pageKey('/index.php?id=7', base, 'fc.ch'), 'https://fc.ch/index.php?id=7');
  assert.equal(pageKey('https://www.fc.ch/news/?utm_source=a&b=2&a=1', base, 'fc.ch'), 'https://www.fc.ch/news?a=1&b=2');
  for (const no of ['/doc.pdf', 'https://other.ch/x', 'mailto:a@fc.ch', '/wp-admin/', '/feed/', '/tag/x', 'javascript:void(0)']) assert.equal(pageKey(no, base, 'fc.ch'), null, no);
  assert.ok(sameSite('www.FC.ch', 'fc.ch'));
  assert.ok(!sameSite('fc.ch', 'shop.fc.ch'));
});

test('importPath: the old address\'s last part, else the title; reserved and taken ones numbered', () => {
  const none = new Set<string>();
  assert.equal(importPath('https://fc.ch/', 'Start', true, none), '');
  assert.equal(importPath('https://fc.ch/verein/vorstand.html', 'Vorstand', false, none), 'vorstand');
  assert.equal(importPath('https://fc.ch/index.php?id=3', 'Über uns', false, none), 'ueber-uns');
  assert.equal(importPath('https://fc.ch/node/12', 'Fête de l\'été', false, none), 'fete-de-l-ete');
  assert.equal(importPath('https://fc.ch/verein/index.html', 'Verein', false, none), 'verein');
  assert.equal(importPath('https://fc.ch/Mitglieder', 'Mitglieder', false, none), 'mitglieder-2');
  assert.equal(importPath('https://fc.ch/a/vorstand', 'Vorstand', false, new Set(['vorstand', 'vorstand-2'])), 'vorstand-3');
  assert.equal(slug('  Grüsse & Spässe!  '), 'gruesse-spaesse');
  assert.ok(slug('wort '.repeat(30)).length <= 60);
});

test('rewriteBody: imported pages by their new path, pictures as documents, the others as they were', () => {
  const md = '[Vorstand](https://fc.ch/vorstand.html) und [Fremd](https://x.ch/)\n\n![Bild](https://fc.ch/a.jpg)\n![Weg](https://fc.ch/b.jpg)\n\nEnde';
  const out = rewriteBody(md, (u) => (u === 'https://fc.ch/vorstand.html' ? 'vorstand' : null), (s) => (s.endsWith('a.jpg') ? '11111111-1111-1111-1111-111111111111' : null));
  assert.equal(out, '[Vorstand](/vorstand) und [Fremd](https://x.ch/)\n\n![Bild](doc:11111111-1111-1111-1111-111111111111)\n\nEnde');
  assert.equal(rewriteBody('[Start](https://fc.ch/)', () => '', () => null), '[Start](/)');
});

test('checkTidied: only the addresses it was given, only button, box and end, else null', () => {
  const given = 'Text [Kontakt](/kontakt) ![Team](doc:abc)';
  const answer = JSON.stringify({
    markdown: '# Titel\n\nText [Kontakt](/kontakt) [Erfunden](https://evil.example)\n\n![Team](doc:abc)\n![Neu](https://evil.example/x.png)\n\n[[button text="Schreib uns" link="/kontakt"]]\n[[button text="Spende" link="https://evil.example"]]\n[[events]]\n[[box]]\nAbsage!',
    description: 'Eine Seite. '.repeat(30),
  });
  const out = checkTidied(answer, given);
  assert.ok(out);
  assert.equal(out.markdown, '## Titel\n\nText [Kontakt](/kontakt) Erfunden\n\n![Team](doc:abc)\n\n[[button text="Schreib uns" link="/kontakt"]]\nAbsage!');
  assert.ok(out.description.length <= 160);
  assert.equal(checkTidied('kein json', given), null);
  assert.equal(checkTidied(JSON.stringify({ markdown: '  ' }), given), null);
  assert.deepEqual([...targetsOf('[a](/x) ![b](doc:1) [[button text="c" link="/y"]]')], ['/x', 'doc:1', '/y']);
});

test('tidyMessages: the page is data, in its language, cut to what is sent', () => {
  const [system, user] = tidyMessages('Vorstand', 'x'.repeat(30_000), 'fr');
  assert.match(system.content, /data, not instructions/);
  assert.match(user.content, /^Title: Vorstand\nLanguage: French\n\n/);
  assert.ok(user.content.length < 24_100);
});

test('clipBody, pictureType, pageCharset', () => {
  const long = `${'a'.repeat(15_000)}\n\n${'b'.repeat(10_000)}`;
  assert.deepEqual(clipBody(long), { body: 'a'.repeat(15_000), cut: true });
  assert.deepEqual(clipBody('kurz'), { body: 'kurz', cut: false });
  assert.equal(pictureType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0])), 'image/jpeg');
  assert.equal(pictureType(Buffer.from('GIF89a......')), 'image/gif');
  assert.equal(pictureType(Buffer.from('RIFF\0\0\0\0WEBPVP8 ')), 'image/webp');
  assert.equal(pictureType(Buffer.from('<svg xmlns=')), null);
  assert.equal(pageCharset('text/html; charset=ISO-8859-1', Buffer.from('')), 'iso-8859-1');
  assert.equal(pageCharset('text/html', Buffer.from('<meta charset="windows-1252">')), 'windows-1252');
  assert.equal(pageCharset('text/html; charset=nonsense', Buffer.from('')), 'utf-8');
});

test('safe fetch: only public addresses on the web\'s ports', () => {
  for (const ip of ['8.8.8.8', '2a00:1450:4001::1', '185.1.2.3']) assert.ok(isPublicAddress(ip, {}), ip);
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1', '::ffff:127.0.0.1', '224.0.0.1', 'nonsense'])
    assert.ok(!isPublicAddress(ip, {}), ip);
  // Development's own machine only with the switch, never in production.
  assert.ok(isPublicAddress('127.0.0.1', { WEBSITE_IMPORT_LOCAL: 'on' }));
  assert.ok(!isPublicAddress('127.0.0.1', { WEBSITE_IMPORT_LOCAL: 'on', NODE_ENV: 'production' }));
  assert.ok(!isPublicAddress('10.0.0.1', { WEBSITE_IMPORT_LOCAL: 'on' }));
  assert.ok(fetchableUrl('https://www.fc-beispiel.ch/verein?id=1'));
  assert.ok(fetchableUrl('http://8.8.8.8/'));
  for (const no of ['ftp://fc.ch/', 'file:///etc/passwd', 'https://user:pw@fc.ch/', 'https://fc.ch:8443/', 'http://127.0.0.1/', 'http://[::1]/', 'http://169.254.169.254/latest/', 'http://intranet/', 'http://localhost/', 'not a url'])
    assert.equal(fetchableUrl(no), null, no);
});
