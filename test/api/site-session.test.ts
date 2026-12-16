import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cookieOf, readSiteSession, readSiteTicket, SITE_SESSION_MS, SITE_TICKET_MS, siteCookieHeader, siteReturnPath, siteSessionValue, siteTicket, UsedTickets } from '../../apps/api/src/site-session';
import { footerHtml, membersOnlyPage, websiteBlocksFor, type WebsiteBlockContext } from '../../apps/api/src/website';

const U = '11111111-2222-3333-4444-555555555555';

test('a ticket is for one site, a short while, and cannot be changed', () => {
  const t = siteTicket(U, 'social', 1000);
  assert.deepEqual({ ...readSiteTicket(t, 'social', 1000)!, nonce: 'n' }, { userId: U, site: 'social', nonce: 'n', expires: 1000 + SITE_TICKET_MS });
  assert.equal(readSiteTicket(t, 'other', 1000), null);
  assert.equal(readSiteTicket(t, 'social', 1000 + SITE_TICKET_MS + 1), null);
  const [payload, mac] = t.split('.');
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url').toString()), u: 'someone-else' })).toString('base64url');
  assert.equal(readSiteTicket(`${forged}.${mac}`, 'social', 1000), null);
  assert.equal(readSiteTicket(undefined, 'social', 1000), null);
  // A ticket is no session, nor the other way round.
  assert.equal(readSiteSession(t, 'social', 1000), null);
  assert.equal(readSiteTicket(siteSessionValue(U, 'social', 'pv', 1000), 'social', 1000), null);
});

test('a ticket is taken once', () => {
  const used = new UsedTickets();
  const t = readSiteTicket(siteTicket(U, 'social', 0), 'social', 0)!;
  assert.equal(used.take(t, 0), true);
  assert.equal(used.take(t, 1), false);
  assert.equal(used.take(readSiteTicket(siteTicket(U, 'social', 0), 'social', 0)!, 1), true);
});

test('the site\'s cookie carries the person, the site and the password stamp, for twelve hours', () => {
  const v = siteSessionValue(U, 'social', 'stamp', 0);
  assert.deepEqual(readSiteSession(v, 'social', 10), { userId: U, site: 'social', pv: 'stamp', expires: SITE_SESSION_MS });
  assert.equal(readSiteSession(v, 'other', 10), null);
  assert.equal(readSiteSession(v, 'social', SITE_SESSION_MS + 1), null);
  assert.equal(readSiteSession(`${v}x`, 'social', 10), null);
  assert.equal(cookieOf(`a=1; site_session=${v}; b=2`, 'site_session'), v);
  assert.equal(cookieOf('a=1', 'site_session'), undefined);
  assert.equal(cookieOf(undefined, 'site_session'), undefined);
  assert.equal(siteCookieHeader('x', { path: '/', secure: true, maxAgeSec: 60 }), 'site_session=x; Path=/; Max-Age=60; HttpOnly; SameSite=Lax; Secure');
  assert.equal(siteCookieHeader('', { path: '/api/v1/public/site', secure: false, maxAgeSec: 0 }), 'site_session=; Path=/api/v1/public/site; Max-Age=0; HttpOnly; SameSite=Lax');
});

test('the way back is one of the site\'s paths only', () => {
  assert.equal(siteReturnPath('kurse'), 'kurse');
  assert.equal(siteReturnPath('//evil.example'), '');
  assert.equal(siteReturnPath('https://evil.example'), '');
  assert.equal(siteReturnPath(undefined), '');
});

test('a site only for members asks to sign in and names who is signed in', () => {
  const page = membersOnlyPage('de', 'Verein <Social>', 'https://app.example.ch/#/site-login/social?to=kurse');
  assert.equal(page.title, 'Nur für Mitglieder');
  assert.match(page.bodyHtml, /Mitglieder von Verein &lt;Social&gt;/);
  assert.match(page.bodyHtml, /<a class="button" href="https:\/\/app\.example\.ch\/#\/site-login\/social\?to=kurse">Anmelden<\/a>/);
  const footer = footerHtml(null, 'Social', '', 'de', [], { userId: U, name: 'Anna <A>' });
  assert.match(footer, /Angemeldet als Anna &lt;A&gt; · <a href="\/_logout">Abmelden<\/a>/);
  assert.doesNotMatch(footerHtml(null, 'Social', '', 'de', []), /_logout/);
});

test('the directory shows nothing without a member signed in', async () => {
  const block = websiteBlocksFor({ website: true }).find((b) => b.id === 'directory');
  assert.ok(block);
  const ctx = { db: null, orgId: 'o', lang: 'de', base: '', path: '', query: {}, viewer: null } as unknown as WebsiteBlockContext;
  assert.equal(await block.render(ctx), '');
});
