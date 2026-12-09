import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanAlbum, cleanContactEmail, cleanPage, ownHostLabels, siteAddress, sitesDomain } from '../../apps/api/src/website.controller';
import { siteContactMail } from '../../apps/api/src/public-site.controller';
import { DEFAULT_FRAME, fillFrame, frameProblem } from '@apensum/shared/website';
import { contactFormHtml, contactToken, contactTokenAge, pageBodyHtml, pageTextHtml, registerWebsiteBlocks, siteCss, siteHtml, shade, tint, websiteBlocksFor, type WebsiteBlockContext } from '../../apps/api/src/website';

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
