import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { demoPassword, withAvatarUrls } from '../../apps/api/src/demo-switch';
import { existingDemoAccounts, isValidEmail, isValidPassword, parseDemoAccounts, registrationRoleNames, slugBase } from '../../apps/api/src/auth.controller';

test('rejects malformed emails', () => {
  assert.equal(isValidEmail('admin@acme.example'), true);
  assert.equal(isValidEmail('  User@Example.CH  '), true);
  assert.equal(isValidEmail('not-an-email'), false);
  assert.equal(isValidEmail('missing@tld'), false);
  assert.equal(isValidEmail(''), false);
  assert.equal(isValidEmail(undefined), false);
});

test('requires minimum password length', () => {
  assert.equal(isValidPassword('dev12345'), true);
  assert.equal(isValidPassword('short'), false);
  assert.equal(isValidPassword(''), false);
  assert.equal(isValidPassword(undefined), false);
});

test('derives a clean workspace slug from email', () => {
  assert.equal(slugBase('Ada.Admin@Acme.example'), 'ada-admin');
  assert.equal(slugBase('uli.user@acme.example'), 'uli-user');
});

test('parseDemoAccounts reads JSON-string entries in key order and skips malformed ones', () => {
  const values = {
    '02': '{"name":"Marta (Manager)","user":"marta@acme.com","password":"marta"}',
    '01': '{"name":"Admin (Acme)","user":"admin@acme.com","password":"admin"}',
    '03': 'not json',
    '04': '{"name":"No user","password":"x"}',
    '05': { name: 'Object entry', user: 'obj@acme.com', password: 'obj' },
  };
  assert.deepEqual(parseDemoAccounts(values), [
    { name: 'Admin (Acme)', user: 'admin@acme.com', password: 'admin' },
    { name: 'Marta (Manager)', user: 'marta@acme.com', password: 'marta' },
    { name: 'Object entry', user: 'obj@acme.com', password: 'obj' },
  ]);
  assert.deepEqual(parseDemoAccounts(undefined), []);
  assert.deepEqual(parseDemoAccounts([]), []);
});

test('parseDemoAccounts keeps a well-formed group and the organization to open', () => {
  const values = {
    '01': '{"name":"Admin (Globx)","user":"admin@acme.com","password":"admin","group":"sme","org":"globx"}',
    '02': '{"name":"Odd","user":"odd@acme.com","password":"odd","group":"<b>","org":""}',
  };
  assert.deepEqual(parseDemoAccounts(values), [
    { name: 'Admin (Globx)', user: 'admin@acme.com', password: 'admin', group: 'sme', org: 'globx' },
    { name: 'Odd', user: 'odd@acme.com', password: 'odd' },
  ]);
});

test('whoever registers is owner, admin and HR of their own workspace', () => {
  assert.deepEqual(registrationRoleNames(), ['owner', 'admin', 'hr']);
});

test('demoPassword is the demo seed convention: the local part of the address', () => {
  assert.equal(demoPassword('ueli@acme.com'), 'ueli');
  assert.equal(demoPassword('no-at-sign'), 'no-at-sign');
});

test("the demo switcher gets each person's picture as a browser loads it", () => {
  const person = { name: 'Alice A', user: 'alice@acme.com', password: 'alice', roles: [], department: null, manager: null };
  const [upload, seeded, none] = withAvatarUrls([
    { ...person, avatarUrl: 'doc:0b1c2d3e-4f50-4617-8899-aabbccddeeff' },
    { ...person, avatarUrl: 'data:image/svg+xml,<svg/>' },
    { ...person, avatarUrl: null },
  ], 'https://apidemo.example/api/v1');
  assert.equal(upload.avatarUrl, 'https://apidemo.example/api/v1/public/avatars/0b1c2d3e-4f50-4617-8899-aabbccddeeff');
  assert.equal(seeded.avatarUrl, 'data:image/svg+xml,<svg/>');
  assert.equal(none.avatarUrl, null);
});

test('only listed demo accounts whose person is on the instance count (production lists nobody)', async () => {
  const listed = { '01': '{"name":"Admin (Acme)","user":"admin@acme.com","password":"admin"}', '02': '{"name":"Lea","user":"Lea@assess.com","password":"lea"}' };
  const dbWith = (present: string[]) => {
    let call = 0;
    return { execute: async () => (call++ === 0 ? { rows: [{ values: listed }] } : { rows: present.map((email) => ({ email })) }) } as never;
  };
  assert.deepEqual((await existingDemoAccounts(dbWith(['lea@assess.com']))).map((a) => a.user), ['Lea@assess.com']);
  assert.deepEqual(await existingDemoAccounts(dbWith([])), []);
  const none = { execute: async () => ({ rows: [] }) } as never;
  assert.deepEqual(await existingDemoAccounts(none), []);
});
