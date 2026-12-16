import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanPagePath, cleanSiteName, cleanTemplate, pageParts, pathFromTitle, siteNameOfHost, siteUrl } from './website.ts';

test('a website\'s name is a plain subdomain, never one of the instance\'s own', () => {
  assert.equal(cleanSiteName(' FC-Muster '), 'fc-muster');
  assert.equal(cleanSiteName('ab'), null);
  assert.equal(cleanSiteName('-fc'), null);
  assert.equal(cleanSiteName('fc--muster'), null);
  assert.equal(cleanSiteName('fc_muster'), null);
  assert.equal(cleanSiteName('app'), null);
  assert.equal(cleanSiteName('apidemo'), null);
  assert.equal(cleanSiteName('x'.repeat(41)), null);
  assert.equal(cleanSiteName(42), null);
});

test('the name comes from the host, one label below the domain', () => {
  assert.equal(siteNameOfHost('fc-muster.apensum.ch', 'apensum.ch'), 'fc-muster');
  assert.equal(siteNameOfHost('FC-Muster.Apensum.ch:443', 'apensum.ch'), 'fc-muster');
  assert.equal(siteNameOfHost('social.localhost:8001', 'localhost'), 'social');
  assert.equal(siteNameOfHost('a.b.apensum.ch', 'apensum.ch'), null);
  assert.equal(siteNameOfHost('apensum.ch', 'apensum.ch'), null);
  assert.equal(siteNameOfHost('fc.evil.ch', 'apensum.ch'), null);
  assert.equal(siteNameOfHost('fc.apensum.ch', ''), null);
  assert.equal(siteUrl('fc', 'apensum.ch'), 'https://fc.apensum.ch/');
});

test('page paths', () => {
  assert.equal(cleanPagePath(''), '');
  assert.equal(cleanPagePath('Ueber-uns'), 'ueber-uns');
  assert.equal(cleanPagePath('a/b'), null);
  assert.equal(cleanPagePath('a--b'), null);
  assert.equal(pathFromTitle('Über uns & Kontakt'), 'ueber-uns-kontakt');
  assert.equal(pathFromTitle('Événements 2026'), 'evenements-2026');
});

test('a page is cut at its blocks', () => {
  assert.deepEqual(pageParts('# Hallo\n\nWillkommen\n[[events]]\n\nMehr\n  [[club_join]]  \n'), [
    { kind: 'text', markdown: '# Hallo\n\nWillkommen' },
    { kind: 'block', id: 'events', params: [] },
    { kind: 'text', markdown: 'Mehr' },
    { kind: 'block', id: 'club_join', params: [] },
  ]);
  // A block's line may carry parameters, in order and repeatable.
  assert.deepEqual(pageParts('[[contact title="Kurs" choice="Tag*: Mo | Di" choice="Zeit: früh"]]'), [
    { kind: 'block', id: 'contact', params: [['title', 'Kurs'], ['choice', 'Tag*: Mo | Di'], ['choice', 'Zeit: früh']] },
  ]);
  // Inside a line it is text.
  assert.deepEqual(pageParts('see [[events]] below'), [{ kind: 'text', markdown: 'see [[events]] below' }]);
});

test('a design is one of the templates, else the classic one', () => {
  assert.equal(cleanTemplate('modern'), 'modern');
  assert.equal(cleanTemplate('friendly'), 'friendly');
  assert.equal(cleanTemplate('drupal'), 'classic');
  assert.equal(cleanTemplate(undefined), 'classic');
});

test('own domains: www. only, cleaned, its proof record', async () => {
  const { cleanOwnDomain, ownDomainRecord, plainHost } = await import('./website.ts');
  assert.equal(cleanOwnDomain(' https://WWW.FC-Beispiel.ch/kontakt '), 'www.fc-beispiel.ch');
  assert.equal(cleanOwnDomain('www.verein.co.uk.'), 'www.verein.co.uk');
  assert.equal(cleanOwnDomain(''), '');
  assert.equal(cleanOwnDomain('fc-beispiel.ch'), null, 'no bare domain');
  assert.equal(cleanOwnDomain('www.ch'), null);
  assert.equal(cleanOwnDomain('www.-bad.ch'), null);
  assert.equal(cleanOwnDomain('www.fc_x.ch'), null);
  assert.equal(cleanOwnDomain('www.fc.c1'), null);
  assert.equal(cleanOwnDomain(42), null);
  assert.deepEqual(ownDomainRecord('www.fc.ch', 'abc'), { name: '_site-verify.www.fc.ch', value: 'site-verify=abc' });
  assert.equal(plainHost('WWW.FC.CH.:443'), 'www.fc.ch');
});
