import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { checkOwnDomain, instanceDomain, ownDomainsOn, websiteAddress, type DnsLookups } from '../../apps/api/src/own-domain';

const prod = { NODE_ENV: 'production', SITES_DOMAIN: 'sites.example.ch', SITES_OWN_DOMAINS: 'on', DOMAIN: 'example.ch', APP_BASE_URL: 'https://app.example.ch', PUBLIC_API_URL: 'https://api.example.ch/api/v1' } as NodeJS.ProcessEnv;

test('own domains only where switched on (development: always)', () => {
  assert.equal(ownDomainsOn(prod), true);
  assert.equal(ownDomainsOn({ ...prod, SITES_OWN_DOMAINS: '' }), false);
  assert.equal(ownDomainsOn({ NODE_ENV: 'production' } as NodeJS.ProcessEnv), false, 'no websites, no own domains');
  assert.equal(ownDomainsOn({} as NodeJS.ProcessEnv), true, 'development');
});

test('the address: the own domain once verified, else the subdomain', () => {
  assert.equal(websiteAddress('fc', 'www.fc.ch', prod), 'https://www.fc.ch/');
  assert.equal(websiteAddress('fc', null, prod), 'https://fc.sites.example.ch/');
  assert.equal(websiteAddress('fc', 'www.fc.ch', { ...prod, SITES_OWN_DOMAINS: '' }), 'https://fc.sites.example.ch/');
  assert.equal(websiteAddress('fc', 'www.fc.ch', { API_PORT: '8001' } as NodeJS.ProcessEnv), 'http://www.fc.ch:8001/api/v1/public/site/');
});

test('the instance’s own domains are no website’s', () => {
  assert.equal(instanceDomain('www.example.ch', prod), true);
  assert.equal(instanceDomain('www.fc.sites.example.ch', prod), true);
  assert.equal(instanceDomain('www.fc.ch', prod), false);
});

function fakeDns(records: { txt?: Record<string, string[][]>; cname?: Record<string, string[]>; a?: Record<string, string[]>; validated?: Record<string, 'ok' | 'servfail' | 'unknown'> }): DnsLookups {
  const get = <T>(m: Record<string, T[]> | undefined, n: string) => (m?.[n] ? Promise.resolve(m[n]) : Promise.reject(Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' })));
  return { txt: (n) => get(records.txt, n), cname: (n) => get(records.cname, n), a: (n) => get(records.a, n), validated: async (n) => records.validated?.[n] ?? 'ok' };
}

test('DNS: the TXT record with the token and a CNAME to the site (or the same addresses)', async () => {
  const txt = { '_site-verify.www.fc.ch': [['site-verify=tok']] };
  assert.deepEqual(await checkOwnDomain('www.fc.ch', 'tok', 'fc.sites.example.ch', fakeDns({ txt, cname: { 'www.fc.ch': ['fc.sites.example.ch.'] } }), prod), { txt: true, points: true, secure: true });
  assert.deepEqual(await checkOwnDomain('www.fc.ch', 'tok', 'fc.sites.example.ch', fakeDns({ txt, a: { 'www.fc.ch': ['1.2.3.4'], 'fc.sites.example.ch': ['1.2.3.4'] } }), prod), { txt: true, points: true, secure: true });
  assert.deepEqual(await checkOwnDomain('www.fc.ch', 'tok', 'fc.sites.example.ch', fakeDns({ txt, a: { 'www.fc.ch': ['9.9.9.9'], 'fc.sites.example.ch': ['1.2.3.4'] } }), prod), { txt: true, points: false, secure: true });
  assert.deepEqual(await checkOwnDomain('www.fc.ch', 'tok', 'fc.sites.example.ch', fakeDns({ txt: { '_site-verify.www.fc.ch': [['site-verify=other']] }, cname: { 'www.fc.ch': ['fc.sites.example.ch'] } }), prod), { txt: false, points: true, secure: true });
  assert.deepEqual(await checkOwnDomain('www.fc.ch', 'tok', 'fc.sites.example.ch', fakeDns({}), prod), { txt: false, points: false, secure: true }, 'nothing there: no error');
  assert.deepEqual(await checkOwnDomain('www.fc.ch', 'tok', 'fc.sites.example.ch', fakeDns({ txt: { '_site-verify.www.fc.ch': [['site-verify=', 'tok']] }, cname: { 'www.fc.ch': ['other.sites.example.ch'] }, a: { 'www.fc.ch': ['1.2.3.4'], 'fc.sites.example.ch': ['5.6.7.8'] } }), prod), { txt: true, points: false, secure: true }, 'split TXT joined; another site is not this one');
});

test('DNS: a domain a validating resolver refuses (broken DNSSEC) is not secure; one out of reach does not hold it back', async () => {
  const ok = { txt: { '_site-verify.www.fc.ch': [['site-verify=tok']] }, cname: { 'www.fc.ch': ['fc.sites.example.ch'] } };
  assert.deepEqual(await checkOwnDomain('www.fc.ch', 'tok', 'fc.sites.example.ch', fakeDns({ ...ok, validated: { 'www.fc.ch': 'servfail' } }), prod), { txt: true, points: true, secure: false });
  assert.deepEqual(await checkOwnDomain('www.fc.ch', 'tok', 'fc.sites.example.ch', fakeDns({ ...ok, validated: { 'www.fc.ch': 'unknown' } }), prod), { txt: true, points: true, secure: true });
  const throwing: DnsLookups = { ...fakeDns(ok), validated: () => Promise.reject(new Error('down')) };
  assert.deepEqual(await checkOwnDomain('www.fc.ch', 'tok', 'fc.sites.example.ch', throwing, prod), { txt: true, points: true, secure: true });
});
