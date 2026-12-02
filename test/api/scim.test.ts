import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SCIM_CORE_USER_SCHEMA, SCIM_ENTERPRISE_USER_SCHEMA, generateScimToken, hashScimToken, parseScimFilter,
  parseScimPatchBody, parseScimUserBody, toScimUser,
} from '../../apps/api/src/scim';
import { ScimController } from '../../apps/api/src/scim.controller';
import { PRODUCT } from '@worktime3/shared/product';

test('SCIM tokens: random aps_scim_ token hashes cleanly and uniquely', () => {
  const a = generateScimToken();
  const b = generateScimToken();
  assert.ok(a.token.startsWith('aps_scim_'));
  assert.notEqual(a.token, b.token);
  assert.equal(a.hash, hashScimToken(a.token));
  assert.equal(a.prefix, a.token.slice(0, 16));
});

test('SCIM user body and enterprise extension parsing', () => {
  const parsed = parseScimUserBody({
    schemas: [SCIM_CORE_USER_SCHEMA, SCIM_ENTERPRISE_USER_SCHEMA],
    userName: 'Anna.Muster@Example.CH',
    externalId: 'aad-obj-123',
    name: { givenName: 'Anna', familyName: 'Muster' },
    active: true,
    [SCIM_ENTERPRISE_USER_SCHEMA]: { department: 'Treuhand', manager: { value: 'aad-mgr-1' } },
  });
  assert.deepEqual(parsed, {
    email: 'anna.muster@example.ch',
    firstName: 'Anna',
    lastName: 'Muster',
    displayName: 'Anna Muster',
    active: true,
    externalId: 'aad-obj-123',
    department: 'Treuhand',
    managerValue: 'aad-mgr-1',
  });
});

test('SCIM PATCH Operations handle Entra ID deactivation and enterprise attributes', () => {
  const delta = parseScimPatchBody({
    Operations: [
      { op: 'Replace', path: 'active', value: false },
      { op: 'replace', path: 'name.familyName', value: 'Meier' },
      { op: 'add', path: `${SCIM_ENTERPRISE_USER_SCHEMA}:department`, value: 'HR' },
      { op: 'replace', path: `${SCIM_ENTERPRISE_USER_SCHEMA}:manager.value`, value: 'mgr-2' },
    ],
  });
  assert.deepEqual(delta, {
    active: false,
    lastName: 'Meier',
    department: 'HR',
    managerValue: 'mgr-2',
  });
});

test('SCIM filter parser accepts supported equality filters and rejects complex expressions', () => {
  assert.deepEqual(parseScimFilter('userName eq "Ueli@Acme.com"'), { field: 'email', value: 'ueli@acme.com' });
  assert.deepEqual(parseScimFilter('externalId eq "ext-42"'), { field: 'externalId', value: 'ext-42' });
  assert.equal(parseScimFilter('displayName co "Anna"'), null);
});

test('toScimUser formats core and enterprise attributes cleanly', () => {
  const scim = toScimUser({
    userId: '11111111-1111-1111-1111-111111111111',
    email: 'anna@example.ch',
    displayName: 'Anna Muster',
    firstName: 'Anna',
    lastName: 'Muster',
    active: true,
    externalId: 'ext-1',
    departmentName: 'Beratung',
    managerUserId: '22222222-2222-2222-2222-222222222222',
    managerDisplayName: 'Marta A',
  }, `https://api.${PRODUCT.siteHost}/api/v1/organizations/org-1/scim/v2`);
  assert.equal(scim.id, '11111111-1111-1111-1111-111111111111');
  assert.equal(scim.active, true);
  assert.deepEqual((scim[SCIM_ENTERPRISE_USER_SCHEMA] as { department: string }).department, 'Beratung');
});

test('ScimController rejects unauthenticated or revoked SCIM bearer tokens with 401 SCIM error', async () => {
  const db = { execute: async () => ({ rows: [] }) };
  const ctrl = new ScimController({ getDb: () => db } as never, {} as never, {} as never);
  let statusCode = 0;
  let contentType = '';
  let payload: unknown;
  const res = {
    status(c: number) { statusCode = c; return this; },
    set(k: string, v: string) { if (k.toLowerCase() === 'content-type') contentType = v; return this; },
    json(b: unknown) { payload = b; return this; },
  };
  await ctrl.listUsers('11111111-1111-1111-1111-111111111111', { headers: {} } as never, res as never);
  assert.equal(statusCode, 401);
  assert.match(contentType, /application\/scim\+json/);
  assert.equal((payload as { status: string }).status, '401');
});
