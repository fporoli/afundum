import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { membersPageAddress, membersPageModules, registerMembersPage } from '../../apps/api/src/members-page';
import { membersPathLanguage, RESERVED_PAGE_PATHS } from '@apensum/shared/website';
import { cleanPage } from '../../apps/api/src/website.controller';

test('members\' page: at the site\'s address in its language behind the proxy, the app\'s public.html without it', () => {
  const env = { SITES_DOMAIN: 'sites.example.ch', SITES_OWN_DOMAINS: 'on', APP_BASE_URL: 'https://app.example.ch/' } as NodeJS.ProcessEnv;
  assert.equal(membersPageAddress({ name: 'fc', ownDomain: null, language: 'de' }, env), 'https://fc.sites.example.ch/mitglieder');
  assert.equal(membersPageAddress({ name: 'fc', ownDomain: 'www.fc.example', language: 'fr' }, env), 'https://www.fc.example/membres');
  assert.equal(membersPageAddress({ name: 'fc', ownDomain: null, language: 'it' }, { APP_BASE_URL: 'http://localhost:3001' } as NodeJS.ProcessEnv), 'http://localhost:3001/public.html?site=fc&lang=it');
});

test('members\' page: its paths in every language, the modules that have one, paths no page may take', () => {
  assert.equal(membersPathLanguage('/mitglieder'), 'de');
  assert.equal(membersPathLanguage('/soci/'), 'it');
  assert.equal(membersPathLanguage('members'), 'en');
  assert.equal(membersPathLanguage('/ueber-uns'), null);
  registerMembersPage('testclub');
  assert.deepEqual(membersPageModules({ testclub: true, other: true }), ['testclub']);
  assert.deepEqual(membersPageModules({ testclub: false }), []);
  for (const path of ['mitglieder', 'membres', 'soci', 'members', 'assets']) assert.ok(RESERVED_PAGE_PATHS.includes(path));
  assert.deepEqual(cleanPage({ title: 'Mitglieder', path: 'mitglieder' }), { ok: false, error: 'website-path-reserved' });
});
