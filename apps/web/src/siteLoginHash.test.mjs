import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSiteLoginHash, rememberSiteLogin, SITE_LOGIN_MAX_MS, takeSiteLogin } from './siteLoginHash.ts';

function memory() {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

test('a members-only website sends its name and the page to come back to', () => {
  assert.deepEqual(parseSiteLoginHash('#/site-login/social?to=kurse', 5), { site: 'social', to: 'kurse', at: 5 });
  assert.deepEqual(parseSiteLoginHash('#/site-login/social', 5), { site: 'social', to: '', at: 5 });
  // Only a page's path comes back, never another address.
  assert.equal(parseSiteLoginHash('#/site-login/social?to=https://evil.example', 5).to, '');
  assert.equal(parseSiteLoginHash('#/site-login/social?to=../x', 5).to, '');
  assert.equal(parseSiteLoginHash('#/site-login/So', 5), null);
  assert.equal(parseSiteLoginHash('#/website', 5), null);
});

test('the request is taken once and forgotten when old', () => {
  const store = memory();
  rememberSiteLogin({ site: 'social', to: 'kurse', at: 1000 }, store);
  assert.deepEqual(takeSiteLogin(store, 2000), { site: 'social', to: 'kurse', at: 1000 });
  assert.equal(takeSiteLogin(store, 2000), null);
  rememberSiteLogin({ site: 'social', to: '', at: 1000 }, store);
  assert.equal(takeSiteLogin(store, 1000 + SITE_LOGIN_MAX_MS + 1), null);
  store.setItem('worktime.siteLogin', '{"site":"x y","to":"","at":1}');
  assert.equal(takeSiteLogin(store, 2), null);
});
