import assert from 'node:assert/strict';
import { pageDescription } from '@apensum/shared/website';
import { test } from 'node:test';
import { fetchableUrl, isPublicAddress } from '../../apps/api/src/safe-fetch';
import { pictureSize, uprightTiles, holdBlocks, importLimits, pageLayout, putBack,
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

test('checkTidied: an answer with broken letters is unusable, a broken description is left out', () => {
  // As the AI sent it: "müssen" with a NUL and "fc" for the ü.
  assert.equal(checkTidied('{"markdown": "Wir m\\u0000fcssen gehen", "description": ""}', 'Wir müssen gehen'), null);
  assert.equal(checkTidied('{"markdown": "CO\\u00020", "description": ""}', 'CO₂'), null);
  assert.deepEqual(checkTidied('{"markdown": "a\\tb\\r\\nc ü", "description": "m\\u0000fcssen"}', 'x'), { markdown: 'a\tb\nc ü', description: '' });
});

test('readPage: a NUL in the old page is left out (Postgres stores none)', () => {
  const read = readPage('<html><head><title>Ver\0ein</title></head><body><main><h1>Ver\0ein</h1><p>Hal\0lo zusammen</p></main></body></html>', 'https://www.fc-beispiel.ch/', 'www.fc-beispiel.ch');
  assert.ok(!JSON.stringify(read).includes('\\u0000'));
  assert.match(read.markdown, /Hallo zusammen/);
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

const U = 'https://www.verein.example';
const teaser = (n: string) => `<article class="teaser"><div><img src="/${n}.jpg"><span>News</span></div><h3>Titel ${n}</h3><a href="/${n}/"><span>Titel ${n}</span></a></article>`;

test('teasers side by side become tiles, people too, a button link a button', () => {
  const read = readPage(`<html lang="de-CH"><body><main><h1>Themen</h1><p>Worum es geht.</p><div>${teaser('a')}${teaser('b')}</div>
    <p class="buttons"><a class="button" href="/alle/">Alle "Themen"</a></p>
    <div class="team">${['Anna', 'Beat', 'Carla'].map((n) => `<div class="column"><div><img src="/${n}.jpg"><h3>${n}</h3><p>Vorstand</p><a href="mailto:x@y.example">E-Mail</a></div></div>`).join('')}</div></main></body></html>`, `${U}/themen`, 'www.verein.example');
  assert.equal(read.language, 'de');
  assert.equal(read.markdown, ['Worum es geht.', '[[tiles]]', `### [Titel a](${U}/a/)`, `![](${U}/a.jpg)`, 'News', `### [Titel b](${U}/b/)`, `![](${U}/b.jpg)`, 'News', '[[end]]',
    `[[button text="Alle ”Themen”" link="${U}/alle/"]]`,
    '[[tiles]]', ...['Anna', 'Beat', 'Carla'].flatMap((n) => [`### ${n}`, `![](${U}/${n}.jpg)`, 'Vorstand', '[E-Mail](mailto:x@y.example)']), '[[end]]'].join('\n\n'));
});

test('a picture in two crops is one, and a question whose answer links somewhere stays text', () => {
  const big = '<article><h3>Klima</h3><a href="/klima/"><span>Klima</span></a><div><img alt="Mine" src="/mine-960x720.jpg"><img alt="Mine" src="/mine-1920x1080.jpg"></div></article>';
  const question = (n: number) => `<div><div><h3>Frage ${n}?</h3></div><div><p>Eine Antwort mit einem <a href="/bericht${n}/">Bericht</a> dazu.</p></div></div>`;
  const read = readPage(`<html lang="de"><body><main><h1>Themen</h1><div>${big}${teaser('b')}</div><div>${question(1)}${question(2)}</div></main></body></html>`, `${U}/themen`, 'www.verein.example');
  assert.equal(read.markdown, ['[[tiles]]', `### [Klima](${U}/klima/)`, `![](${U}/mine-1920x1080.jpg)`, `### [Titel b](${U}/b/)`, `![](${U}/b.jpg)`, 'News', '[[end]]',
    ...[1, 2].flatMap((n) => [`### Frage ${n}?`, `Eine Antwort mit einem [Bericht](${U}/bericht${n}/) dazu.`])].join('\n\n'));
});

const STAGED = (slides: string) => `<html lang="de"><head><link rel="alternate" hreflang="fr" href="${U}/fr/regions/"><link rel="alternate" hreflang="de" href="${U}/regionen/"></head>
  <body><header><nav><ul><li><a href="/regionen/">Regionen</a></li><li><a href="/team/">Team</a></li></ul></nav><a href="/fr/regions/">FR</a></header>
  <div class="layout-stage">${slides}</div><main><p>Text.</p></main></body></html>`;
const SLIDE = (n: number) => `<div class="swiper-slide"><p>Oben ${n}</p><h1>Schlagzeile ${n}</h1><p>Mehr dazu.</p><a class="button" href="/s${n}/">Los</a><img src="/hoch-960x1280.jpg"><img src="/breit${n}-2560x1440.jpg"></div>`;

test('the top of a page outside its content: its picture, headline and text', () => {
  const read = readPage(STAGED(SLIDE(1)), `${U}/regionen/`, 'www.verein.example');
  assert.equal(read.slides.length, 1);
  assert.deepEqual(read.slides[0], { label: 'Oben 1', headline: 'Schlagzeile 1', text: 'Mehr dazu.', button: { text: 'Los', link: `${U}/s1/` }, picture: `${U}/breit1-2560x1440.jpg` });
  // Its name in the menu is its title, the headline stands over the picture.
  const page = pageLayout(read, false, 'Regionen');
  assert.deepEqual([page.title, page.hero, page.heroText], ['Regionen', `${U}/breit1-2560x1440.jpg`, 'Schlagzeile 1']);
  assert.equal(page.markdown, `Mehr dazu.\n\n[[button text="Los" link="${U}/s1/"]]\n\nText.`);
});

test('a start page\'s slider: a band with the first picture, tiles for the others', () => {
  const page = pageLayout(readPage(STAGED(SLIDE(1) + SLIDE(2)), `${U}/`, 'www.verein.example'), true);
  assert.equal(page.hero, null);
  assert.ok(page.markdown.startsWith(`[[band color="dark"]]\n\n![](${U}/breit1-2560x1440.jpg)\n\nOben 1\n\n## Schlagzeile 1`));
  assert.ok(page.markdown.includes(`[[tiles]]\n\n### [Schlagzeile 2](${U}/s2/)`));
});

test('the page in other languages is known and no link to follow', () => {
  const read = readPage(STAGED(SLIDE(1)), `${U}/regionen/`, 'www.verein.example');
  assert.equal(read.translations.fr, `${U}/fr/regions`);
  assert.ok(!read.links.some((l) => l.includes('/fr/')));
  // Without hreflang the language links say it.
  assert.equal(readPage('<html lang="de"><body><a href="/en/">English</a><p>x</p></body></html>', `${U}/`, 'www.verein.example').translations.en, `${U}/en`);
});

test('the footer: contact text, social links, legal pages', () => {
  const { footer } = readPage(`<body><main><p>x</p></main><footer><div><p><b>Verein</b><br>Weg 1<br>3000 Bern</p><p><a href="mailto:info@verein.example">info@verein.example</a></p></div>
    <a href="http://linkedin.com/company/verein">in</a><a href="https://www.facebook.com/sharer/sharer.php?u=x">teilen</a><a href="/impressum/">Impressum</a><a href="/datenschutz/">Datenschutz</a></footer></body>`, `${U}/`, 'www.verein.example');
  assert.equal(footer.text, '**Verein**\nWeg 1\n3000 Bern\n\n[info@verein.example](mailto:info@verein.example)');
  assert.deepEqual(footer.links, { linkedin: 'https://linkedin.com/company/verein' });
  assert.equal(footer.imprint, `${U}/impressum`);
  assert.deepEqual(footer.legal, [`${U}/impressum`, `${U}/datenschutz`]);
});

test('tiles and bands stay out of the AI\'s hands and come back in their places', () => {
  const body = 'Text.\n\n[[tiles]]\n\n### A\n\n[[end]]\n\nMitte.\n\n[[contact]]';
  const { text, held } = holdBlocks(body);
  assert.equal(text, 'Text.\n\n[[keep 1]]\n\nMitte.\n\n[[keep 2]]');
  assert.equal(putBack(text, held), body);
  assert.equal(putBack('Text.\n\n[[keep 2]]\n\n[[keep 1]]', held), null);
  assert.equal(putBack('Text.\n\n[[keep 1]]', held), null);
});

test('button lines get the new addresses; what an import takes grows with the pages allowed', () => {
  assert.equal(rewriteBody(`[[button text="Los" link="${U}/s1/"]]`, () => 'fr/s1', () => null), '[[button text="Los" link="/fr/s1"]]');
  assert.deepEqual([importLimits(40).pages, importLimits(40).fetches, importLimits(40).pictures], [40, 150, 300]);
  assert.equal(importLimits(1000, 3).fetches, 4590);
});

test('a query that changes nothing is no page of its own', () => {
  const html = (c: string) => `<html><head><link rel="canonical" href="${U}${c}"></head><body><p>x</p></body></html>`;
  assert.equal(readPage(html('/spenden/'), `${U}/spenden?von=menu`, 'www.verein.example').plain, `${U}/spenden`);
  // One that names another page (the start page on every page) is not believed.
  assert.equal(readPage(html('/'), `${U}/index.php?id=7`, 'www.verein.example').plain, null);
  assert.equal(readPage(html('/liste?seite=2'), `${U}/liste?seite=2`, 'www.verein.example').plain, null);
});

test('a page built with utility classes: people without headings, drawn buttons, numbers, a picture under the headline', () => {
  const P = 'https://www.volley.example';
  const person = (name: string, sponsor = '') => `<article class="rounded-2xl"><div><img src="/${name}.jpg" alt="${name} Muster"></div><div class="p-4"><p class="eyebrow">Libero</p><p class="font-extrabold">${name} Muster</p><p>190 cm</p>${sponsor}</div></article>`;
  const read = (html: string) => readPage(`<html><body><main>${html}</main></body></html>`, `${P}/team`, 'www.volley.example');
  const people = read(`<h1>Team</h1><h2>Kader</h2><div class="grid">${person('Anna', '<a href="https://partner.example/"><img src="/p.jpg" alt="Partner AG"></a>')}${person('Beat')}</div>`).markdown;
  assert.equal(people, ['## Kader', '[[tiles]]', '### Anna Muster', `![](${P}/Anna.jpg)`, 'Libero', '190 cm', '[Partner AG](https://partner.example/)', '### Beat Muster', `![](${P}/Beat.jpg)`, 'Libero', '190 cm', '[[end]]'].join('\n\n'));
  // The board without pictures: who has an address to write to.
  const board = read(`<h1>Team</h1><ul class="x"></ul><div>${['Eva', 'Urs', 'Pia'].map((n) => `<div><p>${n}</p><p>Vorstand</p><a href="mailto:${n}@x.example">${n}@x.example</a></div>`).join('')}</div>`).markdown;
  assert.ok(board.startsWith('[[tiles]]\n\n### Eva\n\nVorstand\n\n[Eva@x.example](mailto:'), board);
  // A league is no numbered list.
  assert.equal(read('<h1>Team</h1><p>2. Liga</p><p>- 5 Grad</p>').markdown, '2\\. Liga\n\n\\- 5 Grad');
  const buttons = read('<h1>Team</h1><p>Text</p><div><a class="rounded-full bg-primary px-6" href="/a"><span>Swiss</span><span class="block">Tabelle</span></a><a class="rounded-full border px-6" href="/b">Mehr zum Team</a></div>').markdown;
  assert.ok(buttons.includes(`[[button text="Swiss Tabelle" link="${P}/a"]]\n\n[[button text="Mehr zum Team" link="${P}/b" style="outline"]]`), buttons);
  assert.equal(read('<h1>Team</h1><dl><div><dt>Mitglieder</dt><dd class="text-4xl">300+</dd></div><div><dt>Teams</dt><dd class="text-4xl">20+</dd></div></dl>').markdown, '[[tiles]]\n\n### 300+\n\nMitglieder\n\n### 20+\n\nTeams\n\n[[end]]');
  assert.equal(read('<h1>Team</h1><dl><dt>Halle:</dt><dd>Schönenwegen</dd><dt>Trainer</dt><dd>Eva</dd></dl>').markdown, '- **Halle:** Schönenwegen\n- **Trainer:** Eva');
  const top = read('<section class="relative"><img src="/team.jpg" class="w-full"><div class="absolute bottom-0"><p>Nationalliga A</p><h1>Herren 1</h1></div></section><p>Text</p>');
  assert.equal(top.slides[0]?.picture, `${P}/team.jpg`);
  assert.equal(top.markdown, 'Text');
  const league = pageLayout(read('<section class="relative"><img src="/team.jpg"><div class="absolute"><p>1. Liga</p><h1>Herren 2</h1></div></section><p>Text</p>'), false);
  assert.deepEqual([league.title, league.heroText], ['Herren 2', '1. Liga']);
  assert.equal(pageDescription('2\\. Liga'), '2. Liga');
});

test('tiles with upright pictures say so, by the pictures\' size', () => {
  const png = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
  png.writeUInt32BE(400, 16);
  png.writeUInt32BE(500, 20);
  assert.deepEqual(pictureSize(png), { width: 400, height: 500 });
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0x02, 0x58, 0x03, 0x20, 1, 0, 0, 0]);
  assert.deepEqual(pictureSize(jpeg), { width: 800, height: 600 });
  const body = '[[tiles]]\n\n### A\n\n![](doc:a)\n\n[[end]]\n\n[[tiles]]\n\n### B\n\n![](doc:b)\n\n[[end]]';
  assert.equal(uprightTiles(body, (src) => src === 'doc:a'), body.replace('[[tiles]]', '[[tiles shape="upright"]]'));
  assert.equal(holdBlocks(uprightTiles(body, () => true)).held.length, 2);
});
