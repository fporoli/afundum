import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanPage, ownHostLabels, siteAddress, sitesDomain } from '../../apps/api/src/website.controller';
import { visitorLang } from '../../apps/api/src/public-site.controller';
import { pageBodyHtml, pageTextHtml, registerWebsiteBlocks, siteCss, siteHtml, shade, tint, websiteBlocksFor, type WebsiteBlockContext } from '../../apps/api/src/website';

const ctx = { db: null, orgId: 'o', slug: 'social', lang: 'de', appUrl: 'https://app.example.ch', base: '', timeZone: 'Europe/Zurich', today: '2026-12-09' } as unknown as WebsiteBlockContext;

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

test('the visitor\'s language', () => {
  assert.equal(visitorLang('fr-CH,fr;q=0.9,en;q=0.8'), 'fr');
  assert.equal(visitorLang('es-ES,en;q=0.5'), 'en');
  assert.equal(visitorLang(undefined), 'de');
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
  assert.ok(html.includes('<link rel="stylesheet" href="/style.css?t=classic">'));
  assert.ok(html.includes('<h1>Über uns</h1>'));
  assert.ok(!/<script/i.test(html));
  // In development the paths start at the API's.
  assert.ok(siteHtml({ lang: 'de', siteTitle: 's', pageTitle: 'p', path: '', base: '/api/v1/public/site', logo: null, bodyHtml: '', menu: [] }).includes('href="/api/v1/public/site/style.css?t=classic"'));
});

test('a title picture carries the page\'s title and its line, escaped', () => {
  const html = siteHtml({ lang: 'de', siteTitle: 's', pageTitle: 'Über <uns>', path: 'x', base: '', logo: null, bodyHtml: '', menu: [], template: 'modern',
    hero: { src: '/images/11111111-2222-3333-4444-555555555555', text: 'Seit 1920 <b>' } });
  assert.ok(html.includes('<section class="hero"><img src="/images/11111111-2222-3333-4444-555555555555" alt="">'));
  assert.ok(html.includes('<h1>Über &lt;uns&gt;</h1><p>Seit 1920 &lt;b&gt;</p>'));
  assert.equal(html.match(/<h1>/g)?.length, 1);
  assert.ok(html.includes('style.css?t=modern'));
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
