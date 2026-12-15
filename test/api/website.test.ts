import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanAlbum, cleanContactEmail, cleanPage, ownHostLabels, siteAddress, sitesDomain } from '../../apps/api/src/website.controller';
import { siteContactMail, siteLogo } from '../../apps/api/src/public-site.controller';
import { DEFAULT_FRAME, SITE_TEMPLATES, cleanTemplate, cleanFooter, cleanSocialLink, fillFrame, firstPicture, frameProblem, pageDescription, readFooter } from '@apensum/shared/website';
import { blockFormFields, blockFormValues, contactFormHtml, contactToken, contactTokenAge, footerHtml, notFoundPage, robotsTxt, sitemapXml, pageBodyHtml, pageTextHtml, registerWebsiteBlocks, siteCss, siteHtml, shade, tint, websiteBlocksFor, type WebsiteBlockContext } from '../../apps/api/src/website';

const ctx = { db: null, orgId: 'o', slug: 'social', lang: 'de', appUrl: 'https://app.example.ch', base: '', timeZone: 'Europe/Zurich', today: '2026-12-09', path: '', query: {} } as unknown as WebsiteBlockContext;

test('the domain comes from SITES_DOMAIN; development falls back to localhost, production to none', () => {
  assert.equal(sitesDomain({ SITES_DOMAIN: ' Apensum.ch ' } as NodeJS.ProcessEnv), 'apensum.ch');
  assert.equal(sitesDomain({ NODE_ENV: 'production' } as NodeJS.ProcessEnv), null);
  assert.equal(sitesDomain({} as NodeJS.ProcessEnv), 'localhost');
  assert.equal(siteAddress('fc', { SITES_DOMAIN: 'apensum.ch' } as NodeJS.ProcessEnv), 'https://fc.apensum.ch/');
  assert.equal(siteAddress('fc', { API_PORT: '8001' } as NodeJS.ProcessEnv), 'http://fc.localhost:8001/api/v1/public/site/');
});

test('the instance\'s own hosts stay free', () => {
  assert.deepEqual(ownHostLabels({ APP_BASE_URL: 'https://appdemo.apensum.ch', PUBLIC_API_URL: 'https://apidemo.apensum.ch/api/v1' } as NodeJS.ProcessEnv), ['appdemo', 'apidemo']);
  assert.deepEqual(ownHostLabels({ APP_BASE_URL: 'nonsense' } as NodeJS.ProcessEnv), []);
});

test('a page is checked', () => {
  assert.deepEqual(cleanPage({ title: ' Über uns ', path: 'ueber-uns', body: 'x' }), { ok: true, value: { title: 'Über uns', path: 'ueber-uns', body: 'x', inMenu: true, heroDocumentId: null, heroText: '' } });
  const hero = cleanPage({ title: 'a', heroDocumentId: '11111111-2222-3333-4444-555555555555', heroText: ' Willkommen ' });
  assert.ok(hero.ok && hero.value.heroDocumentId === '11111111-2222-3333-4444-555555555555' && hero.value.heroText === 'Willkommen');
  assert.ok(cleanPage({ title: 'a', heroDocumentId: '../x' }).ok && (cleanPage({ title: 'a', heroDocumentId: '../x' }) as { value: { heroDocumentId: null } }).value.heroDocumentId === null);
  assert.deepEqual(cleanPage({ title: 'a', heroText: 'x'.repeat(201) }), { ok: false, error: 'website-text-too-long' });
  assert.deepEqual(cleanPage({ title: '' }), { ok: false, error: 'name-required' });
  assert.deepEqual(cleanPage({ title: 'a', path: '../x' }), { ok: false, error: 'website-invalid-path' });
  assert.deepEqual(cleanPage({ title: 'a', body: 'x'.repeat(20_001) }), { ok: false, error: 'website-text-too-long' });
});

test('a page\'s text is escaped; its own pictures and safe links only', () => {
  const html = pageTextHtml('<script>alert(1)</script>\n\n![Bild](doc:11111111-2222-3333-4444-555555555555) [x](javascript:alert(1)) [ok](https://example.ch)', '');
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('src="/images/11111111-2222-3333-4444-555555555555"'));
  assert.ok(!html.includes('javascript:'));
  assert.ok(html.includes('href="https://example.ch"'));
});

test('blocks are drawn where they stand; unknown ones leave nothing', async () => {
  registerWebsiteBlocks('testmod', [{ id: 'testmod_hello', names: { en: 'Hello', de: 'Hallo', fr: 'Salut', it: 'Ciao' }, render: async (c) => `<p>Hallo ${c.slug}</p>` }]);
  assert.deepEqual(websiteBlocksFor({ testmod: false }).map((b) => b.id).includes('testmod_hello'), false);
  const blocks = websiteBlocksFor({ testmod: true });
  const html = await pageBodyHtml('Vorher\n[[testmod_hello]]\n[[gone]]\nNachher', ctx, blocks);
  assert.equal(html, '<p>Vorher</p>\n<section class="block block-testmod_hello"><p>Hallo social</p></section>\n<p>Nachher</p>');
});

test('the page around it: titles escaped, the menu marks the current page, no script', () => {
  const html = siteHtml({ lang: 'de', siteTitle: 'FC <Muster>', pageTitle: 'Über uns', path: 'ueber-uns', base: '', logo: null, bodyHtml: '<p>x</p>',
    menu: [{ path: '', title: 'Start' }, { path: 'ueber-uns', title: 'Über uns' }] });
  assert.ok(html.includes('<title>Über uns – FC &lt;Muster&gt;</title>'));
  assert.ok(html.includes('<a href="/ueber-uns" aria-current="page">'));
  assert.ok(html.includes('<link rel="stylesheet" href="/style.css?v=classic">'));
  assert.ok(html.includes('<h1>Über uns</h1>'));
  assert.ok(!/<script/i.test(html));
  // In development the paths start at the API's.
  assert.ok(siteHtml({ lang: 'de', siteTitle: 's', pageTitle: 'p', path: '', base: '/api/v1/public/site', logo: null, bodyHtml: '', menu: [] }).includes('href="/api/v1/public/site/style.css?v=classic"'));
});

test('a title picture carries the page\'s title and its line, escaped', () => {
  const html = siteHtml({ lang: 'de', siteTitle: 's', pageTitle: 'Über <uns>', path: 'x', base: '', logo: null, bodyHtml: '', menu: [], template: 'modern',
    hero: { src: '/images/11111111-2222-3333-4444-555555555555', text: 'Seit 1920 <b>' } });
  assert.ok(html.includes('<section class="hero"><img src="/images/11111111-2222-3333-4444-555555555555" alt="">'));
  assert.ok(html.includes('<h1>Über &lt;uns&gt;</h1><p>Seit 1920 &lt;b&gt;</p>'));
  assert.equal(html.match(/<h1>/g)?.length, 1);
  assert.ok(html.includes('style.css?v=modern'));
});

test('the stylesheet takes the organization\'s color', () => {
  assert.ok(siteCss({ headerColor: '#123456' }).includes('header{background:#123456;color:#ffffff}'));
  assert.ok(siteCss(null).includes('header{background:#1a7f6e'));
});

test('each design has its own look in the organization\'s color', () => {
  const b = { headerColor: '#123456' };
  const [classic, modern, friendly] = (['classic', 'modern', 'friendly'] as const).map((t) => siteCss(b, t));
  assert.notEqual(classic, modern);
  assert.notEqual(modern, friendly);
  assert.ok(modern.includes('border-bottom-color:#123456'));
  assert.ok(friendly.includes('font-family:Georgia'));
  assert.ok(friendly.includes(`background:${tint('#123456', 0.92)}`));
  assert.equal(tint('#000000', 0.5), '#808080');
  assert.equal(tint('nope', 0.5), '#ffffff');
  assert.equal(shade('#ffffff', 0.5), '#808080');
  // A light color is darkened for links on white.
  assert.ok(siteCss({ headerColor: '#c6e639' }).includes(`a{color:${shade('#c6e639', 0.45)}}`));
});

test('the eight designs: each its own, in the organization\'s color, none loading from elsewhere', () => {
  const b = { headerColor: '#123456' };
  const css = Object.fromEntries(SITE_TEMPLATES.map((t) => [t, siteCss(b, t)]));
  assert.equal(new Set(Object.values(css)).size, SITE_TEMPLATES.length);
  for (const t of SITE_TEMPLATES) {
    assert.ok(!/url\(|@import/i.test(css[t]), `${t} loads nothing`);
    assert.ok(css[t].includes('#123456'), `${t} takes the color`);
  }
  assert.ok(css.sporty.includes('border-bottom:6px solid #123456') && css.sporty.includes('text-transform:uppercase'));
  assert.ok(css.journal.includes('font-family:Georgia') && css.journal.includes('4px double'));
  assert.ok(css.dark.includes('background:#101317'));
  // A dark color is lightened for links on the dark page.
  assert.ok(css.dark.includes(`a{color:${tint('#123456', 0.45)}}`));
  assert.ok(css.sidebar.includes('@media (min-width:900px)') && css.sidebar.includes('position:fixed'));
  assert.ok(css.playful.includes('radial-gradient') && css.playful.includes('rotate(-1.2deg)'));
  // An unknown one is the classic design.
  assert.equal(cleanTemplate('sporty'), 'sporty');
  assert.equal(cleanTemplate('neon'), 'classic');
});

test('two columns: [[columns]], [[next]], [[end]]; one left open ends with the page', async () => {
  assert.equal(await pageBodyHtml('[[columns]]\nLinks\n[[next]]\nRechts\n[[end]]\nDarunter', ctx, []),
    '<div class="columns"><div class="column">\n<p>Links</p>\n</div><div class="column">\n<p>Rechts</p>\n</div></div>\n<p>Darunter</p>');
  assert.equal(await pageBodyHtml('[[columns]]\nNur links', ctx, []), '<div class="columns"><div class="column">\n<p>Nur links</p>\n</div></div>');
  // A stray [[next]] or [[end]] leaves nothing.
  assert.equal(await pageBodyHtml('[[next]]\nText\n[[end]]', ctx, []), '<p>Text</p>');
  assert.throws(() => registerWebsiteBlocks('x', [{ id: 'columns', names: { en: '', de: '', fr: '', it: '' }, render: async () => '' }]));
});

test('an album and the contact address are checked', () => {
  assert.deepEqual(cleanAlbum({ title: ' Sommerfest ', day: '2026-07-04', eventId: 'nope' }), { ok: true, value: { title: 'Sommerfest', day: '2026-07-04', eventId: null } });
  assert.deepEqual(cleanAlbum({ title: '', day: '2026-07-04' }), { ok: false, error: 'name-required' });
  assert.deepEqual(cleanAlbum({ title: 'a', day: '4.7.2026' }), { ok: false, error: 'invalid-date' });
  assert.equal(cleanContactEmail(' '), null);
  assert.equal(cleanContactEmail('info@verein.ch'), 'info@verein.ch');
  assert.equal(cleanContactEmail('no'), undefined);
});

test('the contact form: a signed time of its own organization, no script, a line after sending', () => {
  const now = 1_800_000_000_000;
  const token = contactToken('org-a', now - 10_000);
  assert.equal(contactTokenAge('org-a', token, now), 10_000);
  assert.equal(contactTokenAge('org-b', token, now), null);
  assert.equal(contactTokenAge('org-a', token.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')), now), null);
  assert.equal(contactTokenAge('org-a', 'nonsense', now), null);
  assert.equal(contactTokenAge('org-a', contactToken('org-a', now + 5000), now), null);
  const form = contactFormHtml('de', '', 'ueber-uns', '', token);
  assert.ok(form.includes('action="/contact"') && form.includes('name="page" value="ueber-uns"') && form.includes('name="website"'));
  assert.ok(!/<script/i.test(form));
  assert.ok(contactFormHtml('fr', '', '', 'sent', token).includes('Merci'));
  assert.ok(contactFormHtml('de', '', '', 'expired', token).includes('zu lange offen'));
});

test('a contact message goes to the site\'s address with the visitor as Reply-To', () => {
  const mail = siteContactMail({ name: 'Anna\nBcc: x', email: 'anna@example.ch', message: 'Hallo' }, 'info@verein.ch', 'FC Muster', 'fc.apensum.ch');
  assert.equal(mail?.to, 'info@verein.ch');
  assert.equal(mail?.replyTo, 'anna@example.ch');
  assert.equal(mail?.subject, '[FC Muster] Kontaktformular: Anna Bcc: x');
  assert.equal(siteContactMail({ name: 'A', email: 'nope', message: 'Hallo' }, 'i@v.ch', 's', 'u'), null);
  assert.equal(siteContactMail({ name: 'A', email: 'a@b.ch', message: '' }, 'i@v.ch', 's', 'u'), null);
});

test('an own frame: its placeholders filled once, the design\'s head kept; an unusable one falls back', () => {
  const page = { lang: 'de', siteTitle: 'FC <M>', pageTitle: 'Start', path: '', base: '', logo: null, menu: [], bodyHtml: '<p>{{menu}}</p>' };
  const own = siteHtml({ ...page, frame: '<div class="mine"><b>{{siteTitle}}</b>{{heading}}{{content}}{{unknown}}</div>' });
  assert.ok(own.includes('<div class="mine"><b>FC &lt;M&gt;</b><h1>Start</h1>\n<p>{{menu}}</p>{{unknown}}</div>'));
  assert.ok(own.includes('<link rel="stylesheet"') && own.includes('<meta charset="utf-8">'));
  assert.ok(!own.includes('<footer>'));
  // A frame that would run something is never used.
  const bad = siteHtml({ ...page, frame: '<script>alert(1)</script>{{content}}' });
  assert.ok(!bad.includes('<script>') && bad.includes('<footer>'));
});

test('what an own frame may not hold', () => {
  assert.equal(frameProblem(''), null);
  assert.equal(frameProblem(DEFAULT_FRAME), null);
  assert.equal(frameProblem('<main></main>'), 'website-frame-content');
  for (const bad of ['<script src="x"></script>', '<SCRIPT>', '<meta http-equiv="refresh" content="0;url=https://evil">', '<iframe src="x">', '<style>a{}</style>',
    '<img src="x" onerror="alert(1)">', '<a href="javascript:alert(1)">x</a>', '<form action="/x">', '<base href="https://evil/">', '<link rel="stylesheet" href="https://x">',
    '<object data="x">', '<embed src="x">', '< script>']) {
    assert.equal(frameProblem(`${bad}{{content}}`), 'website-frame-forbidden', bad);
  }
  assert.equal(frameProblem('<a href="https://example.ch" class="x">ok</a><svg viewBox="0 0 1 1"><path d="M0 0"/></svg>{{content}}'), null);
  assert.equal(fillFrame('{{a}}{{b}}', { a: '{{b}}', b: 'B' }), '{{b}}B');
});

test('the own CSS comes after the design\'s', () => {
  const css = siteCss(null, 'modern', 'body{background:hotpink}');
  assert.ok(css.endsWith('body{background:hotpink}\n'));
  assert.ok(css.indexOf('border-bottom-color') < css.indexOf('hotpink'));
  assert.ok(!siteCss(null, 'modern', '  ').includes('own CSS'));
});

test('the head names the page for search engines and link previews, escaped, and the tab\'s icon', () => {
  const html = siteHtml({ lang: 'fr', siteTitle: 'FC "M"', pageTitle: 'Équipe', path: 'equipe', base: '', logo: null, bodyHtml: '', menu: [],
    meta: { description: 'Nos <équipes>', url: 'https://fc-m.example.ch/equipe', image: 'https://fc-m.example.ch/images/x' }, icon: '/logo.png?v=1' });
  assert.ok(html.includes('<meta name="description" content="Nos &lt;équipes&gt;">'));
  assert.ok(html.includes('<link rel="canonical" href="https://fc-m.example.ch/equipe">'));
  assert.ok(html.includes('<meta property="og:title" content="Équipe">'));
  assert.ok(html.includes('<meta property="og:site_name" content="FC &quot;M&quot;">'));
  assert.ok(html.includes('<meta property="og:image" content="https://fc-m.example.ch/images/x">'));
  assert.ok(html.includes('<meta property="og:locale" content="fr_CH">'));
  assert.ok(html.includes('<meta name="twitter:card" content="summary_large_image">'));
  assert.ok(html.includes('<link rel="icon" href="/logo.png?v=1">'));
  // Without them, nothing.
  // A logo is no wide picture.
  assert.ok(siteHtml({ lang: 'de', siteTitle: 's', pageTitle: 'p', path: '', base: '', logo: null, bodyHtml: '', menu: [], meta: { description: '', url: 'https://x.ch/', image: 'https://x.ch/logo.png', wide: false } })
    .includes('<meta name="twitter:card" content="summary">'));
  const bare = siteHtml({ lang: 'de', siteTitle: 's', pageTitle: 'p', path: '', base: '', logo: null, bodyHtml: '', menu: [] });
  assert.ok(!bare.includes('og:') && !bare.includes('rel="icon"'));
});

test('a page\'s description: the title picture\'s line, else its text as plain words, cut at a word', () => {
  assert.equal(pageDescription('# Hallo\n\nWir sind **der** Verein. [Mehr](https://x.ch)', 'Seit 1920'), 'Seit 1920');
  assert.equal(pageDescription('# Hallo\n\n![Bild](doc:00000000-0000-0000-0000-000000000001)\n\nWir sind **der** Verein. [Mehr](https://x.ch)\n\n[[events]]'), 'Hallo Wir sind der Verein. Mehr');
  const long = pageDescription('wort '.repeat(80));
  assert.ok(long.length <= 160 && long.endsWith('wort…'));
  assert.equal(pageDescription('[[events]]'), '');
  // What follows a block is its heading: left out once the text before is long enough.
  assert.equal(pageDescription(`${'Wir sind ein Verein. '.repeat(5)}\n\n[[events]]\n\n## Nächste Termine`), 'Wir sind ein Verein. '.repeat(5).trim());
  assert.equal(pageDescription('Wir sind ein Verein.\n\n## Nächste Termine\n\n[[events]]\n\nMehr'), 'Wir sind ein Verein. Mehr');
  assert.equal(firstPicture('Text ![a](doc:0000000A-0000-0000-0000-000000000001) ![b](doc:00000000-0000-0000-0000-000000000002)'), '0000000a-0000-0000-0000-000000000001');
  assert.equal(firstPicture('![a](https://x.ch/a.png)'), null);
});

test('a footer: https links only, a short text, a page for the legal notice', () => {
  assert.equal(cleanSocialLink('instagram.com/fc-muster'), 'https://instagram.com/fc-muster');
  assert.equal(cleanSocialLink(' '), '');
  assert.equal(cleanSocialLink('http://facebook.com/x'), null);
  assert.equal(cleanSocialLink('javascript:alert(1)'), null);
  assert.equal(cleanSocialLink('https://x"onmouseover=1'), null);
  assert.deepEqual(cleanFooter({ text: ' Hauptstrasse 1 ', links: { instagram: 'instagram.com/fc', facebook: '', mastodon: 'https://m.ch' }, imprint: 'impressum' }),
    { text: 'Hauptstrasse 1', links: { instagram: 'https://instagram.com/fc' }, imprint: 'impressum' });
  assert.deepEqual(cleanFooter(undefined), { text: '', links: {}, imprint: null });
  assert.equal(cleanFooter({ text: 'x'.repeat(1001) }), null);
  assert.equal(cleanFooter({ links: { youtube: 'ftp://x.ch' } }), null);
  assert.equal(cleanFooter({ imprint: '../x' }), null);
  // A stored one is read leniently.
  assert.deepEqual(readFooter({ text: 'a', links: { tiktok: 'ftp://x', linkedin: 'https://linkedin.com/x' }, imprint: 7 }), { text: 'a', links: { linkedin: 'https://linkedin.com/x' }, imprint: null });
});

test('the footer: its text (links, no pictures), the social links, the legal notice only when that page is there', () => {
  const footer = { text: 'Postfach <1>, [Mail](mailto:info@fc.ch) ![x](doc:00000000-0000-0000-0000-000000000001)', links: { facebook: 'https://facebook.com/fc', instagram: 'https://instagram.com/fc' }, imprint: 'impressum' };
  const html = footerHtml(footer, 'FC <M>', '', 'de', ['', 'impressum']);
  assert.ok(html.includes('Postfach &lt;1&gt;'));
  assert.ok(html.includes('<a href="mailto:info@fc.ch" rel="noopener">Mail</a>'));
  assert.ok(!html.includes('<img'));
  assert.ok(html.indexOf('Instagram') < html.indexOf('Facebook'), 'in the networks\' order');
  assert.ok(html.includes('<a href="https://instagram.com/fc" rel="noopener me">Instagram</a>'));
  assert.ok(html.includes('FC &lt;M&gt; · <a href="/impressum">Impressum</a> · '));
  assert.ok(!footerHtml(footer, 'FC', '', 'de', ['']).includes('Impressum'), 'no link to a page that is gone');
  assert.ok(footerHtml(footer, 'FC', '', 'fr', ['impressum']).includes('Mentions légales'));
  // Without a footer: the site's title and the product, as before.
  assert.ok(/^<div class="footer-meta">FC · .+<\/div>$/.test(footerHtml(null, 'FC', '', 'de')));
  // The designs' frame draws it.
  assert.ok(siteHtml({ lang: 'de', siteTitle: 'FC', pageTitle: 'p', path: '', base: '', logo: null, bodyHtml: '', menu: [], footer, paths: ['impressum'] }).includes('<footer><div class="wrap"><div class="footer-text">'));
});

test('a page that is not there: a line in the site\'s language and a way home', () => {
  const de = notFoundPage('de', '/api/v1/public/site');
  assert.equal(de.title, 'Seite nicht gefunden');
  assert.ok(de.bodyHtml.includes('<a class="button" href="/api/v1/public/site/">Zur Startseite</a>'));
  assert.equal(notFoundPage('xx', '').title, 'Page not found');
});

test('the sitemap lists every page once, robots.txt points to it', () => {
  const xml = sitemapXml('https://fc.example.ch', ['', 'team', 'a&b', 'team']);
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.equal((xml.match(/<loc>/g) ?? []).length, 3);
  assert.ok(xml.includes('<loc>https://fc.example.ch/</loc>') && xml.includes('<loc>https://fc.example.ch/a&amp;b</loc>'));
  assert.equal(robotsTxt('https://fc.example.ch'), 'User-agent: *\nAllow: /\nSitemap: https://fc.example.ch/sitemap.xml\n');
});

test('the logo the site serves: a known picture type of the branding, with a version', () => {
  const png = siteLogo({ logo: `data:image/png;base64,${Buffer.from('png!').toString('base64')}` });
  assert.equal(png?.ext, 'png');
  assert.equal(png?.bytes.toString(), 'png!');
  assert.match(png?.version ?? '', /^[0-9a-f]{10}$/);
  assert.equal(siteLogo({ logo: 'data:image/svg+xml;base64,PHN2Zz4=' })?.ext, 'svg');
  assert.equal(siteLogo({ logo: 'data:text/html;base64,PHN2Zz4=' }), null);
  assert.equal(siteLogo(null), null);
});

test('a block\'s own form: the hidden fields first (signed time, page, the bots\' field); only text fields of their own come back', () => {
  const html = blockFormFields('o', 'verein"', 1_800_000_000_000);
  const t = /name="t" value="([^"]+)"/.exec(html)?.[1] ?? '';
  assert.equal(contactTokenAge('o', t, 1_800_000_005_000), 5000);
  assert.equal(contactTokenAge('other', t, 1_800_000_005_000), null);
  assert.ok(html.includes('name="page" value="verein&quot;"'));
  assert.ok(html.includes('class="hp" aria-hidden="true"') && html.includes('name="website"'));
  assert.deepEqual(blockFormValues({ t, page: 'x', website: '', firstName: 'Lea', 'bad key': 'x', list: ['a'], n: 3, long: 'a'.repeat(3000) }),
    { firstName: 'Lea', long: 'a'.repeat(2000) });
});
