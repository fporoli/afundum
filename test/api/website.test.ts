import { test } from 'node:test';
import assert from 'node:assert/strict';
import { devSiteAddress, cleanAlbum, cleanContactEmail, cleanPage, ownHostLabels, siteAddress, sitesDomain } from '../../apps/api/src/website.controller';
import { contactAnswers, siteContactMail, siteLogo, subpageTiles } from '../../apps/api/src/public-site.controller';
import { menuGroups, mergeFooter, MAX_REDIRECTS, cleanSitePath, sitePath, splitSitePath, DEFAULT_FRAME, SITE_TEMPLATES, blockLine, buttonHref, deadLinks, findRedirect, oldAddress, pageLinks, parseRedirects, readRedirects, redirectTarget, redirectsText, pageTree, siteFonts, orgSiteFont, siteFontFaces, cleanTemplate, contactParams, contactSpec, pageParts, parentProblem, siteMenu, splitTiles, cleanFooter, cleanSocialLink, fillFrame, firstPicture, frameProblem, pageDescription, readFooter } from '@apensum/shared/website';
import { tilesHtml, blockFormFields, blockFormValues, contactFormHtml, fontsCss, siteFontFile, contactToken, contactTokenAge, footerHtml, notFoundPage, robotsTxt, sitemapXml, pageBodyHtml, pageTextHtml, registerWebsiteBlocks, siteCss, siteHtml, shade, tint, websiteBlocksFor, type WebsiteBlockContext } from '../../apps/api/src/website';
import { maxWebsitePages, siteRobotsTag } from '../../apps/api/src/website-limits';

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
  assert.deepEqual(cleanPage({ title: ' Über uns ', path: 'ueber-uns', body: 'x' }), { ok: true, value: { title: 'Über uns', path: 'ueber-uns', body: 'x', inMenu: true, heroDocumentId: null, heroText: '', parentId: null, seoTitle: '', seoDescription: '', language: null, translationOf: null } });
  const under = cleanPage({ title: 'a', parentId: 'AAAAAAAA-2222-3333-4444-555555555555' });
  assert.ok(under.ok && under.value.parentId === 'aaaaaaaa-2222-3333-4444-555555555555');
  assert.deepEqual(cleanPage({ title: 'a', parentId: '../x' }), { ok: false, error: 'website-parent-invalid' });
  assert.ok(cleanPage({ title: 'a', parentId: '' }).ok);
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

test('a menu entry that leads out of the site (the members\' page) carries an arrow, the others none', () => {
  const html = siteHtml({ lang: 'de', siteTitle: 's', pageTitle: 'Start', path: '', base: '', logo: null, bodyHtml: '',
    menu: [{ path: '', title: 'Start' }, { path: 'mitglieder', title: 'Mitglieder', away: true }] });
  assert.match(html, /<a href="\/mitglieder" class="away">Mitglieder<svg class="away-arrow" aria-hidden="true"/);
  assert.equal(html.match(/away-arrow/g)?.length, 1);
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

test('the designs: each its own, in the organization\'s color, none loading from elsewhere', () => {
  const b = { headerColor: '#123456' };
  const css = Object.fromEntries(SITE_TEMPLATES.map((t) => [t, siteCss(b, t)]));
  assert.equal(new Set(Object.values(css)).size, SITE_TEMPLATES.length);
  for (const t of SITE_TEMPLATES) {
    // Only fonts, from the site itself.
    assert.ok(!/@import/i.test(css[t]) && [...css[t].matchAll(/url\(([^)]*)\)/g)].every((m) => m[1].startsWith('_fonts/')), `${t} loads nothing from elsewhere`);
    assert.ok(css[t].includes('#123456'), `${t} takes the color`);
  }
  assert.ok(css.sporty.includes('border-bottom:6px solid #123456') && css.sporty.includes('text-transform:uppercase'));
  assert.ok(css.journal.includes('font-family:Georgia') && css.journal.includes('4px double'));
  assert.ok(css.dark.includes('background:#101317'));
  // A dark color is lightened for links on the dark page.
  assert.ok(css.dark.includes(`a{color:${tint('#123456', 0.45)}}`));
  assert.ok(css.sidebar.includes('@media (min-width:900px)') && css.sidebar.includes('position:fixed'));
  assert.ok(css.playful.includes('radial-gradient') && css.playful.includes('rotate(-1.2deg)'));
  // Bold: a deep bar in the color's dark shade, its light shade for what stands out on it.
  assert.ok(css.bold.includes(`header{background:${shade('#123456', 0.55)}`) && css.bold.includes(tint('#123456', 0.45)) && css.bold.includes('letter-spacing:.18em'));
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
  assert.equal(cleanFooter({ text: 'x'.repeat(3001) }), null);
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
  // Each network as its sign, named for screen readers and on hover.
  assert.ok(html.includes('<a href="https://instagram.com/fc" rel="noopener me" aria-label="Instagram" title="Instagram"><svg viewBox="0 0 24 24"'));
  for (const svg of html.match(/<svg[\s\S]*?<\/svg>/g) ?? []) assert.ok(!/\son[a-z]+=|<script|href=|url\(/i.test(svg), 'the signs load and run nothing');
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

test('tiles: [[tiles]] up to [[end]], one per ### heading, its first own picture on top, a link in the heading leads there', async () => {
  const pic = '11111111-2222-3333-4444-555555555555';
  assert.deepEqual(splitTiles(`Vorweg\n### [Kurse](/kurse)\n![x](doc:${pic})\nFür alle\n### Training\nDienstags`), {
    intro: 'Vorweg',
    tiles: [{ title: 'Kurse', href: '/kurse', picture: pic, text: 'Für alle' }, { title: 'Training', href: null, picture: null, text: 'Dienstags' }],
  });
  const html = await pageBodyHtml(`[[tiles]]\n### [Kurse](/kurse)\n![x](doc:${pic})\nFür <alle>\n[[end]]\nDarunter`, ctx, []);
  assert.ok(html.startsWith(`<div class="tiles"><article class="tile linked"><img src="/images/${pic}"`));
  assert.ok(html.includes('<h3><a href="/kurse">Kurse</a></h3><p>Für &lt;alle&gt;</p>'));
  assert.ok(html.endsWith('<p>Darunter</p>'));
  // A picture without text: a logo, shown whole.
  assert.ok((await pageBodyHtml(`[[tiles]]\n### Partner\n![p](doc:${pic})`, ctx, [])).includes('<article class="tile logo">'));
  // A link that could run something leads nowhere; tiles left open end with the page.
  assert.ok((await pageBodyHtml('[[tiles]]\n### [x](javascript:void)', ctx, [])).includes('<article class="tile"><div class="tile-body"><h3>x</h3>'));
  assert.throws(() => registerWebsiteBlocks('x', [{ id: 'tiles', names: { en: '', de: '', fr: '', it: '' }, render: async () => '' }]));
});

test('subpages: the pages in the menu under a page, as tiles with their title picture and line', async () => {
  const row = (id: string, parent: string | null, extra: object = {}) => ({ id, parent_id: parent, path: id, title: id.toUpperCase(), body: '', in_menu: true, hero_document_id: null, hero_text: '', ...extra });
  const pages = [row('kurse', null), row('einsteiger', 'kurse', { hero_document_id: 'p1', hero_text: 'Der Start' }), row('versteckt', 'kurse', { in_menu: false }), row('andere', null)];
  const tiles = subpageTiles({ id: 'kurse' }, pages, '/b');
  assert.deepEqual(tiles, [{ title: 'EINSTEIGER', href: '/b/einsteiger', picture: 'p1', text: 'Der Start' }]);
  const html = await pageBodyHtml('[[subpages]]', ctx, [], { subpages: tiles });
  assert.ok(html.startsWith('<div class="tiles subpages"><article class="tile linked"><img src="/images/p1"'));
  assert.equal(await pageBodyHtml('[[subpages]]', ctx, []), '');
});

test('the menu: pages under another in its submenu, one level; the current part open', () => {
  const p = (id: string, parentId: string | null, inMenu = true) => ({ id, path: id === 'home' ? '' : id, title: id, inMenu, parentId });
  const menu = siteMenu([p('home', null), p('kurse', null), p('a', 'kurse'), p('b', 'a'), p('c', 'home'), p('d', 'weg'), p('e', 'kurse', false)], 'home');
  assert.deepEqual(menu.map((m) => [m.path, m.children.map((c) => c.path)]), [['', []], ['kurse', ['a']], ['b', []], ['c', []], ['d', []]]);
  const html = siteHtml({ lang: 'de', siteTitle: 's', pageTitle: 'a', path: 'a', base: '', logo: null, bodyHtml: '', menu });
  assert.ok(html.includes('<li class="has-sub open"><a href="/kurse">kurse</a><ul><li><a href="/a" aria-current="page">a</a></li></ul></li>'));
  assert.ok(siteCss({}, 'classic').includes('nav li:hover>ul,nav li:focus-within>ul{display:flex}'));
});

test('where a page may stand: one level, never the home page', () => {
  const pages = [{ id: 'h', path: '', parentId: null }, { id: 'k', path: 'kurse', parentId: null }, { id: 'a', path: 'a', parentId: 'k' }];
  assert.equal(parentProblem({ id: null, path: 'neu' }, 'k', pages), null);
  assert.equal(parentProblem({ id: 'k', path: 'kurse' }, null, pages), null);
  assert.equal(parentProblem({ id: null, path: 'neu' }, 'a', pages), 'website-parent-invalid');
  assert.equal(parentProblem({ id: null, path: 'neu' }, 'h', pages), 'website-parent-invalid');
  assert.equal(parentProblem({ id: 'k', path: 'kurse' }, 'k', pages), 'website-parent-invalid');
  assert.equal(parentProblem({ id: 'h', path: '' }, 'k', pages), 'website-parent-invalid');
  assert.equal(parentProblem({ id: 'k', path: 'kurse' }, 'x', pages), 'website-parent-invalid');
  // A page with pages under it stays on its own.
  assert.equal(parentProblem({ id: 'k', path: 'kurse' }, 'z', [...pages, { id: 'z', path: 'z', parentId: null }]), 'website-parent-invalid');
});

test('a block\'s line may have parameters; the contact form reads its questions from them and writes them back', () => {
  const line = '[[contact title="Kursanmeldung: Nacht" when="Sept./Okt. 2027" choice="Trainingstag*: 29.09.2027 | 30.09.2027 | 01.10.2027" multi="Ausrüstung: Maske, Flossen | Anzug" text="Ich nehme selber mit" check="PADI-Zertifizierung*" nonsense="x"]]';
  const [part] = pageParts(line);
  assert.ok(part.kind === 'block' && part.id === 'contact');
  const spec = contactSpec(part.kind === 'block' ? part.params : []);
  assert.deepEqual(spec, {
    title: 'Kursanmeldung: Nacht', when: 'Sept./Okt. 2027',
    fields: [
      { type: 'choice', label: 'Trainingstag', required: true, options: ['29.09.2027', '30.09.2027', '01.10.2027'] },
      { type: 'multi', label: 'Ausrüstung', required: false, options: ['Maske, Flossen', 'Anzug'] },
      { type: 'text', label: 'Ich nehme selber mit', required: false, options: [] },
      { type: 'check', label: 'PADI-Zertifizierung', required: true, options: [] },
    ],
  });
  // Written back and read again: the same form; quotes in a value cannot end it.
  assert.deepEqual(contactSpec((pageParts(blockLine('contact', contactParams(spec)))[0] as { params: [string, string][] }).params), spec);
  assert.equal(blockLine('contact', [['title', 'Der "Kurs"'], ['when', '']]), '[[contact title="Der \u201dKurs\u201d"]]');
  // A plain block keeps no parameters; a broken line is text.
  assert.deepEqual(pageParts('[[events]]'), [{ kind: 'block', id: 'events', params: [] }]);
  assert.equal(pageParts('[[contact title="offen]]')[0].kind, 'text');
});

test('a contact form with questions: its fields escaped, the message optional, each form of a page on its own', async () => {
  const token = contactToken('o');
  const spec = contactSpec([['title', 'Kurs <A>'], ['choice', 'Tag*: Mo | Di'], ['multi', 'Was: a | b'], ['check', 'Zertifikat*'], ['text', 'Bemerkung zur Anreise']]);
  const html = contactFormHtml('de', '', 'kurse', '', token, spec, 1);
  assert.ok(html.includes('id="contact-1"') && html.includes('<input type="hidden" name="form" value="1">'));
  assert.ok(html.includes('<h3>Kurs &lt;A&gt;</h3>'));
  assert.ok(html.includes('<legend>Tag *</legend><label class="check"><input type="radio" name="f1" value="Mo" required>'));
  assert.ok(html.includes('<input type="checkbox" name="f2" value="a">'));
  assert.ok(html.includes('<input type="checkbox" name="f3" value="ja" required>'));
  assert.ok(html.includes('<input name="f4" maxlength="500">'));
  assert.ok(html.includes('Bemerkungen<textarea name="message" rows="3"'));
  assert.ok(!/<script/i.test(html));
  // The state after sending is the form's own.
  const page = await pageBodyHtml('[[contact]]\n[[contact title="Zwei"]]', { ...ctx, db: { execute: async () => ({ rows: [{ contact_email: 'a@b.ch' }] }) }, query: { contact: 'sent', form: '1' } } as unknown as WebsiteBlockContext, websiteBlocksFor({ website: true }));
  assert.ok(page.includes('<form class="contact" id="contact"') && page.includes('<div class="contact-done" id="contact-1"><h3>Zwei</h3>'));
});

test('the answers are checked against the page\'s own questions and go into the mail', () => {
  const spec = contactSpec([['title', 'Kurs'], ['when', 'Okt.'], ['choice', 'Tag*: Mo | Di'], ['multi', 'Was: a | b'], ['check', 'Zertifikat*'], ['text', 'Anreise']]);
  const form = { name: 'Anna', email: 'anna@example.ch', f1: 'Di', f2: ['b', 'a'], f3: 'ja', f4: 'Zug' };
  assert.deepEqual(contactAnswers(form, spec), [{ label: 'Tag', answer: 'Di' }, { label: 'Was', answer: 'a, b' }, { label: 'Zertifikat', answer: 'ja' }, { label: 'Anreise', answer: 'Zug' }]);
  assert.equal(contactAnswers({ ...form, f1: 'Fr' }, spec), null, 'an answer not offered');
  assert.equal(contactAnswers({ ...form, f1: ['Mo', 'Di'] }, spec), null, 'two for one');
  assert.equal(contactAnswers({ ...form, f3: undefined }, spec), null, 'a required tick');
  assert.equal(contactAnswers({ ...form, f1: '' }, spec), null, 'a required choice');
  const mail = siteContactMail(form, 'info@club.ch', 'Club', 'club.sites.example.ch', spec)!;
  assert.equal(mail.subject, '[Club] Kurs: Anna');
  assert.ok(mail.text!.startsWith('Kurs\nOkt.\n\nName: Anna\nE-Mail: anna@example.ch\n\nTag: Di\nWas: a, b\nZertifikat: ja\nAnreise: Zug\n'));
  // Without questions the message is required, as before; with them it may stay empty.
  assert.equal(siteContactMail({ name: 'Anna', email: 'anna@example.ch' }, 'x@y.ch', 'C', 'u'), null);
  assert.ok(siteContactMail(form, 'x@y.ch', 'C', 'u', spec));
});

test('sections: a band with its color and a picture behind it, a box, buttons in a row; [[end]] ends the innermost', async () => {
  const tree = pageTree('[[band color="dark" align="center"]]\n![Halle](doc:11111111-2222-3333-4444-555555555555)\n## Mitmachen\n[[button text="Mitglied werden" link="/mitmachen"]]\n[[button text="Kontakt" link="kontakt" style="outline"]]\n[[end]]\nDanach');
  assert.equal(tree.length, 2);
  const band = tree[0];
  assert.ok(band.kind === 'band');
  assert.deepEqual(band.options, { color: 'dark', center: true });
  assert.equal(band.picture, '11111111-2222-3333-4444-555555555555');
  assert.deepEqual(band.children.map((c) => c.kind), ['text', 'buttons']);
  assert.deepEqual(tree[1], { kind: 'text', markdown: 'Danach' });
  const html = await pageBodyHtml('[[band color="dark" align="center"]]\n![Halle](doc:11111111-2222-3333-4444-555555555555)\n## Mitmachen\n[[button text="Mitglied werden" link="/mitmachen"]]\n[[button text="Kontakt" link="kontakt" style="outline"]]\n[[end]]\nDanach', { ...ctx, base: '/api/v1/public/site' }, []);
  assert.ok(html.startsWith('<section class="band band-dark center picture"><img class="band-picture" src="/api/v1/public/site/images/11111111-2222-3333-4444-555555555555"'));
  assert.ok(html.includes('<p class="buttons"><a class="button" href="/api/v1/public/site/mitmachen">Mitglied werden</a><a class="button outline" href="/api/v1/public/site/kontakt">Kontakt</a></p>'));
  assert.ok(html.endsWith('</div></section>\n<p>Danach</p>'));
  // A box in two columns: [[end]] ends the box first, then the columns; a band ends the band before it.
  const nested = pageTree('[[columns]]\n[[box]]\nWichtig\n[[end]]\nLinks\n[[next]]\nRechts\n[[end]]\n[[band]]\nEins\n[[band color="light"]]\nZwei');
  assert.deepEqual(nested.map((n) => n.kind), ['columns', 'band', 'band']);
  assert.ok(nested[0].kind === 'columns' && nested[0].columns.length === 2 && nested[0].columns[0][0].kind === 'box');
  assert.ok(nested[2].kind === 'band' && nested[2].options.color === 'light');
  // Unknown values: the organization's color; a button without text or link is left out; a bad link draws no button.
  assert.deepEqual(pageTree('[[band color="pink"]]')[0], { kind: 'band', options: { color: 'accent', center: false }, picture: null, children: [] });
  assert.deepEqual(pageTree('[[button text="Nur Text"]]'), []);
  assert.equal(await pageBodyHtml('[[button text="Böse" link="javascript:alert(1)"]]', ctx, []), '');
  // Tiles still gather their text; a section line ends them.
  assert.deepEqual(pageTree('[[tiles]]\n### A\n[[box]]\nB').map((n) => n.kind), ['tiles', 'box']);
});

test('a button leads to a page of the site, a place on the page, another website or an address', () => {
  assert.equal(buttonHref('/kontakt', ''), '/kontakt');
  assert.equal(buttonHref('kontakt', '/api/v1/public/site'), '/api/v1/public/site/kontakt');
  assert.equal(buttonHref('', ''), '/');
  assert.equal(buttonHref('#termine', ''), '#termine');
  assert.equal(buttonHref('https://example.ch/x?a=1', ''), 'https://example.ch/x?a=1');
  assert.equal(buttonHref('mailto:info@example.ch', ''), 'mailto:info@example.ch');
  assert.equal(buttonHref('javascript:alert(1)', ''), null);
  assert.equal(buttonHref('//evil.example', ''), null);
  assert.equal(buttonHref('a b', ''), null);
});

test('typefaces: the site\'s own, else the organization\'s, else its design\'s; files only of those the site has, from the site itself', () => {
  assert.deepEqual(siteFonts('classic', null, null), { text: null, heading: null });
  assert.deepEqual(siteFonts('elegant', null, null), { text: 'source-sans-3', heading: 'source-serif-4' });
  assert.deepEqual(siteFonts('elegant', 'lato', null), { text: 'lato', heading: 'source-serif-4' });
  assert.equal(fontsCss(null, null), '');
  const css = fontsCss('lato', 'montserrat');
  assert.equal((css.match(/@font-face/g) ?? []).length, 6);
  assert.ok(css.includes('src:url(_fonts/lato-400i.woff2)') && css.includes('font-style:italic'));
  assert.ok(css.includes('body,input,textarea,select,button{font-family:"Lato"') && css.includes('h1,h2,h3,h4,.brand{font-family:"Montserrat"'));
  // The site's own choice comes after the design's.
  const all = siteCss({ headerColor: '#123456' }, 'journal', '', { text: 'inter', heading: null });
  assert.ok(all.lastIndexOf('font-family:"Inter"') > all.indexOf('font-family:Georgia'));
  assert.deepEqual(siteFontFile('source-serif-4-700.woff2'), { pkg: '@fontsource/source-serif-4', path: 'files/source-serif-4-latin-700-normal.woff2' });
  assert.deepEqual(siteFontFile('inter-400i.woff2'), { pkg: '@fontsource/inter', path: 'files/inter-latin-400-italic.woff2' });
  // The organization's typeface (Organization settings) for the text where the site picks none; titles keep the design's.
  assert.equal(orgSiteFont('source-sans'), 'source-sans-3');
  assert.equal(orgSiteFont('system'), null);
  assert.equal(orgSiteFont(undefined), null);
  assert.deepEqual(siteFonts('classic', null, null, 'inter'), { text: 'inter', heading: null });
  assert.deepEqual(siteFonts('elegant', null, null, 'lato'), { text: 'lato', heading: 'source-serif-4' });
  assert.deepEqual(siteFonts('elegant', 'montserrat', null, 'lato'), { text: 'montserrat', heading: 'source-serif-4' });
  assert.ok(siteCss({ font: 'inter' }, 'classic').includes('body,input,textarea,select,button{font-family:"Inter"'));
  assert.ok(siteCss({ font: 'inter' }, 'classic', '', { text: 'lato', heading: null }).includes('font-family:"Lato"'));
  // The members' page loads the same files from the site itself.
  assert.ok(siteFontFaces(['lato', 'lato', null], '/_fonts/').every((f) => f.includes('url(/_fonts/lato-')));
  assert.equal(siteFontFaces(['lato'], '/_fonts/').length, 3);
  assert.equal(siteFontFile('comic-sans-400.woff2'), null);
  assert.equal(siteFontFile('../../etc/passwd'), null);
  assert.equal(siteFontFile('lato-300.woff2'), null);
  // A design whose page is a card: bands span the card.
  assert.ok(siteCss({}, 'classic').includes('main .band{margin-left:-20px') && !siteCss({}, 'modern').includes('main .band{margin-left:-20px'));
});

test('an old address: path and query, no host, decoded, in small letters, no slash at the end; not the home page', () => {
  assert.equal(oldAddress('https://www.meinverein.ch/Verein/Vorstand.html'), '/verein/vorstand.html');
  assert.equal(oldAddress('verein/vorstand/'), '/verein/vorstand');
  assert.equal(oldAddress('/index.php?id=12#oben'), '/index.php?id=12');
  assert.equal(oldAddress('/%C3%BCber-uns'), '/über-uns');
  assert.equal(oldAddress('/?page_id=7'), '/?page_id=7');
  assert.equal(oldAddress('/'), null);
  assert.equal(oldAddress('https://www.meinverein.ch'), null);
  assert.equal(oldAddress('/a b'), null);
  assert.equal(oldAddress('/%E0%A4%A'), null);
  assert.equal(redirectTarget('/Vorstand/'), '/vorstand');
  assert.equal(redirectTarget('/'), '/');
  assert.equal(redirectTarget('mitglieder'), '/mitglieder');
  assert.equal(redirectTarget('https://verband.ch/clubs?x=1'), 'https://verband.ch/clubs?x=1');
  assert.equal(redirectTarget('/a/b'), null);
  assert.equal(redirectTarget('javascript:alert(1)'), null);
});

test('redirects as written: a line each, apart by spaces or ->, comments and empty lines skipped, problems by line', () => {
  const { redirects, problems } = parseRedirects('# vom alten Auftritt\n/verein/vorstand.html  /vorstand\n\n/kontakt.php -> /\nnur-eine-spalte\n/verein/vorstand.html /andere\n/x /a/b');
  assert.deepEqual(redirects, [{ from: '/verein/vorstand.html', to: '/vorstand' }, { from: '/kontakt.php', to: '/' }]);
  assert.deepEqual(problems, [{ line: 5, error: 'website-redirect-from' }, { line: 6, error: 'website-redirect-twice' }, { line: 7, error: 'website-redirect-to' }]);
  assert.deepEqual(parseRedirects(redirectsText(redirects)).redirects, redirects);
  assert.equal(parseRedirects(Array.from({ length: MAX_REDIRECTS + 1 }, (_, i) => `/a${i} /`).join('\n')).problems[0].error, 'website-redirect-too-many');
  assert.deepEqual(readRedirects([{ from: '/a', to: '/b' }, { from: 'x' }, 'nonsense', { from: '/', to: '/b' }]), [{ from: '/a', to: '/b' }]);
  assert.deepEqual(readRedirects(null), []);
});

test('a request that is no page: its redirect by path and query, else by path; an old start page file the folder\'s or home', () => {
  const r = [{ from: '/index.php?id=12', to: '/vorstand' }, { from: '/verein/vorstand.html', to: '/vorstand' }, { from: '/verein', to: '/ueber-uns' }, { from: '/alt', to: 'https://verband.ch' }];
  assert.equal(findRedirect(r, 'index.php', 'id=12'), '/vorstand');
  assert.equal(findRedirect(r, 'Verein/Vorstand.html', 'utm=x'), '/vorstand');
  assert.equal(findRedirect(r, 'alt'), 'https://verband.ch');
  assert.equal(findRedirect(r, 'index.html'), '/');
  assert.equal(findRedirect(r, 'index.php', 'id=99'), '/');
  assert.equal(findRedirect(r, 'verein/index.htm'), '/ueber-uns');
  assert.equal(findRedirect(r, 'anderes/index.html'), null);
  assert.equal(findRedirect(r, 'nichts'), null);
});

test('links that lead nowhere: to no page, members\' page, picture, file or redirect', () => {
  const body = '[Vorstand](/vorstand) [Alt](/verein/kontakt.html?x=1) [Weg](/weg) ![Bild](doc:11111111-2222-3333-4444-555555555555) [Extern](https://x.ch) [Mail](mailto:a@b.ch) [Oben](#top) [Mitglieder](/mitglieder) [Datei](/files/abc)\n[[button text="Los" link="kontakt"]]\n[[tiles]]\n### [Kachel](/kachel)';
  assert.deepEqual(pageLinks(body), ['vorstand', 'verein/kontakt.html', 'weg', 'mitglieder', 'files/abc', 'kachel', 'kontakt']);
  const pages = [{ id: 'h', path: '', body }, { id: 'v', path: 'vorstand', body: '[Start](/)' }, { id: 'k', path: 'kontakt', body: '' }];
  assert.deepEqual(deadLinks(pages, [{ from: '/verein/kontakt.html', to: '/kontakt' }]), [{ pageId: 'h', link: '/weg' }, { pageId: 'h', link: '/kachel' }]);
});

test('a page\'s own title and description for search engines', async () => {
  const ok = cleanPage({ title: 'Vorstand', path: 'vorstand', seoTitle: '  Unser Vorstand \n 2027 ', seoDescription: 'Wer den Verein führt.' });
  assert.ok(ok.ok && ok.value.seoTitle === 'Unser Vorstand 2027' && ok.value.seoDescription === 'Wer den Verein führt.');
  assert.deepEqual(cleanPage({ title: 'X', path: 'x', seoTitle: 'a'.repeat(71) }), { ok: false, error: 'website-text-too-long' });
  const html = siteHtml({ lang: 'de', siteTitle: 'FC', pageTitle: 'Vorstand', headTitle: 'Unser Vorstand', path: 'vorstand', menu: [], base: '', logo: null, bodyHtml: '', meta: { description: 'D', url: 'https://fc.ch/vorstand', image: null } });
  assert.ok(html.includes('<title>Unser Vorstand</title>') && html.includes('<meta property="og:title" content="Unser Vorstand">'));
  assert.ok(siteHtml({ lang: 'de', siteTitle: 'FC', pageTitle: 'Vorstand', path: 'vorstand', menu: [], base: '', logo: null, bodyHtml: '' }).includes('<title>Vorstand – FC</title>'));
});

test('a page may be in another language and translate a page of the main one', () => {
  const of = '11111111-2222-3333-4444-555555555555';
  const fr = cleanPage({ title: 'Equipe', path: 'equipe', language: 'fr', translationOf: of });
  assert.ok(fr.ok && fr.value.language === 'fr' && fr.value.translationOf === of);
  // The main language's page translates nothing; a language the site cannot have is the main one.
  const main = cleanPage({ title: 'Team', path: 'team', translationOf: of, language: 'pt' });
  assert.ok(main.ok && main.value.language === null && main.value.translationOf === null);
  assert.equal(sitePath(null, 'team'), 'team');
  assert.equal(sitePath('fr', 'equipe'), 'fr/equipe');
  assert.equal(sitePath('fr', ''), 'fr');
  assert.deepEqual(splitSitePath('fr/equipe'), { language: 'fr', path: 'equipe' });
  assert.deepEqual(splitSitePath('fr'), { language: 'fr', path: '' });
  assert.equal(splitSitePath('frauen'), null);
  assert.equal(cleanSitePath('/fr/equipe/'), 'fr/equipe');
  assert.equal(cleanSitePath('fr/a/b'), null);
  assert.deepEqual(parseRedirects('/fr/notre-equipe.html /fr/equipe').redirects, [{ from: '/fr/notre-equipe.html', to: '/fr/equipe' }]);
});

test('a site in several languages: links to each in the menu, hreflang, its own home', () => {
  const shell = { lang: 'fr', siteTitle: 'Verein', pageTitle: 'Equipe', path: 'fr/equipe', homePath: 'fr', base: '', logo: null, bodyHtml: '<p>x</p>',
    menu: [{ path: 'fr', title: 'Accueil' }, { path: 'fr/equipe', title: 'Equipe' }],
    languages: [{ language: 'de', path: 'team', current: false }, { language: 'fr', path: 'fr/equipe', current: true }],
    alternates: [{ language: 'de', url: 'https://x.ch/team' }, { language: 'fr', url: 'https://x.ch/fr/equipe' }],
    meta: { description: '', url: 'https://x.ch/fr/equipe', image: null } };
  const html = siteHtml(shell);
  assert.match(html, /<html lang="fr">/);
  assert.match(html, /<a href="\/team" lang="de" hreflang="de" title="Deutsch">DE<\/a>/);
  assert.match(html, /<a href="\/fr\/equipe" lang="fr" hreflang="fr" title="Français" aria-current="true">FR<\/a>/);
  // One entry of the bar, so a narrow window never takes them apart.
  assert.match(html, /<li class="langs"><a [^>]*>DE<\/a><a [^>]*>FR<\/a><\/li>/);
  assert.match(html, /<link rel="alternate" hreflang="de" href="https:\/\/x.ch\/team">/);
  assert.match(html, /class="brand" href="\/fr"/);
  // A site in one language has none of it.
  assert.doesNotMatch(siteHtml({ ...shell, languages: [], alternates: [] }), /hreflang/);
});

test('links within the site start where the site stands; a teaser is no logo', () => {
  const dev = '/api/v1/public/site';
  assert.match(pageTextHtml('[Team](/team) [Weg](https://x.ch/)', dev), /href="\/api\/v1\/public\/site\/team".*href="https:\/\/x.ch\/"/);
  assert.match(pageTextHtml('[Team](/team)', ''), /href="\/team"/);
  const picture = '11111111-2222-3333-4444-555555555555';
  assert.match(tilesHtml([{ title: 'Themen', href: '/themen', picture, text: '' }], dev, (id) => id), /class="tile linked"><img.*href="\/api\/v1\/public\/site\/themen"/);
  assert.match(tilesHtml([{ title: 'Sponsor', href: 'https://sponsor.example', picture, text: '' }], dev, (id) => id), /class="tile linked logo"/);
});

test('a home page that opens with a band keeps its title for who does not see the page', () => {
  const shell = { lang: 'de', siteTitle: 'Verein', pageTitle: 'Startseite', path: '', menu: [], base: '', logo: null };
  assert.match(siteHtml({ ...shell, bodyHtml: '<section class="band band-dark">x</section>' }), /<h1 class="sr">Startseite<\/h1>/);
  assert.match(siteHtml({ ...shell, bodyHtml: '<p>x</p>' }), /<h1>Startseite<\/h1>/);
});

test('in development a website is reached at its short address', () => {
  assert.equal(devSiteAddress('verein.localhost:8001', '/', 'localhost'), '/api/v1/public/site/');
  assert.equal(devSiteAddress('verein.localhost:8001', '/fr/equipe?x=1', 'localhost'), '/api/v1/public/site/fr/equipe?x=1');
  assert.equal(devSiteAddress('verein.localhost:8001', '/api/v1/public/site/', 'localhost'), null);
  assert.equal(devSiteAddress('localhost:8001', '/', 'localhost'), null);
  assert.equal(devSiteAddress('verein.apensum.ch', '/', 'apensum.ch'), null);
});

test('how many pages a website holds is the installation\'s to say', () => {
  assert.equal(maxWebsitePages(undefined), 40);
  assert.equal(maxWebsitePages('1000'), 1000);
  assert.equal(maxWebsitePages('0'), 40);
  assert.equal(maxWebsitePages('viele'), 40);
  assert.equal(maxWebsitePages('999999'), 5000);
});

test('a footer in columns with partners\' logos', () => {
  const pic = '00000000-0000-0000-0000-000000000001';
  const footer = cleanFooter({ text: 'Weg 1\n\n[[next]]\n\n**Verein**\n\n- [Teams](/teams)', logos: { title: 'Partner', gray: true, items: [{ name: 'A <b>', link: 'https://a.example', picture: pic }, { name: 'B', link: 'javascript:x', picture: 'x' }, {}] } })!;
  assert.deepEqual(footer.logos, { title: 'Partner', gray: true, items: [{ name: 'A <b>', link: 'https://a.example', picture: pic }, { name: 'B', link: null, picture: null }] });
  const html = footerHtml(footer, 'FC', '/x', 'de');
  assert.ok(html.includes('<div class="footer-columns"><div class="footer-text"><p>Weg 1</p></div><div class="footer-text"><p><strong>Verein</strong></p>'), html);
  assert.ok(html.includes(`<img src="/x/images/${pic}" alt="A &lt;b&gt;"`) && html.includes('<li><span>B</span></li>') && !html.includes('javascript'), html);
  assert.deepEqual(mergeFooter({ text: '', links: {}, imprint: null }, footer).logos, footer.logos);
});

test('a submenu in groups: each under its title, the pages without one first', () => {
  assert.deepEqual(menuGroups([{ n: 1, group: 'A' }, { n: 2 }, { n: 3, group: 'B' }, { n: 4, group: 'A' }]).map((g) => [g.title, ...g.pages.map((p) => p.n)]), [['', 2], ['A', 1, 4], ['B', 3]]);
  const page = (group?: string) => siteHtml({ lang: 'de', siteTitle: 'FC', pageTitle: 'p', path: '', base: '', logo: null, bodyHtml: '', menu: [{ path: 'teams', title: 'Teams', children: [{ path: 'd1', title: 'D1', ...(group ? { group } : {}) }] }] });
  assert.ok(page('Da<men').includes('<ul class="groups mid"><li class="group"><span>Da&lt;men</span><ul><li><a href="/d1">D1</a></li></ul></li></ul>'));
  assert.ok(page().includes('<ul><li><a href="/d1">D1</a></li></ul>'));
});

test('a linked tile leads there from anywhere on it: nothing positions the title\'s link, whose ::after covers the tile', () => {
  const css = siteCss(null, 'modern');
  assert.ok(css.includes('.tile h3 a::after{content:"";position:absolute;inset:0}'));
  assert.ok(css.includes('.tile-body>:not(h3) a{position:relative;z-index:1}'));
  assert.ok(!/\.tile(-body)?( h3)? a\{[^}]*position:/.test(css));
});

test('SITES_NOINDEX=on: every answer of the websites says so to search engines, nothing else does', () => {
  for (const url of ['/api/v1/public/site', '/api/v1/public/site/', '/api/v1/public/site?x=1', '/api/v1/public/site/images/1', '/api/v1/public/site/robots.txt']) {
    assert.equal(siteRobotsTag(url, 'on'), 'noindex, nofollow');
    assert.equal(siteRobotsTag(url, ''), null);
  }
  assert.equal(siteRobotsTag('/api/v1/public/site-ask?domain=x', 'on'), null);
  assert.equal(siteRobotsTag('/api/v1/health', 'on'), null);
});
