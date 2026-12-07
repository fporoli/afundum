import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { DbService, OrgScopedPool, orgScope } from '../../apps/api/src/db.service';
import { orgIdOfRoute } from '../../apps/api/src/org-scope.interceptor';

const ORG = '11111111-1111-4111-8111-111111111111';

test('the organization of a route: its :orgId, or the :id of organizations/:id; none elsewhere', () => {
  assert.equal(orgIdOfRoute('/api/v1/organizations/:orgId/customers', { orgId: ORG }), ORG);
  assert.equal(orgIdOfRoute('/api/v1/organizations/:id/branding', { id: ORG }), ORG);
  assert.equal(orgIdOfRoute('/api/v1/organizations/:id', { id: ORG }), ORG);
  // Not an organization's id: a record's own route, a malformed id.
  assert.equal(orgIdOfRoute('/api/v1/news/:id', { id: ORG }), null);
  assert.equal(orgIdOfRoute('/api/v1/organizations/:orgId/customers', { orgId: 'nope' }), null);
  assert.equal(orgIdOfRoute('/api/v1/work-time/check-out', {}), null);
});

function fakePool() {
  const log: string[] = [];
  const client = {
    query: async (q: unknown, values?: unknown[]) => {
      const text = typeof q === 'string' ? q : (q as { text: string }).text;
      log.push(values?.length ? `${text} [${values.join(',')}]` : text);
      return { rows: [], command: 'SELECT', rowCount: 0, fields: [] };
    },
    release: (err?: unknown) => { log.push(err ? 'release(error)' : 'release'); },
  };
  return { log, pool: { connect: async () => { client.release = (err?: unknown) => { log.push(err ? 'release(error)' : 'release'); }; return client; } } };
}

test('each query of an organization runs as app_tenant for it, and the connection is reset before it goes back', async () => {
  const { log, pool } = fakePool();
  const scoped = new OrgScopedPool(pool as never, ORG);
  await scoped.query('SELECT 1');
  await new Promise((r) => setImmediate(r));
  assert.match(log[0], /set_config\('role', 'app_tenant', false\), set_config\('app\.org_id', \$1, false\) \[11111111/);
  assert.equal(log[1], 'SELECT 1');
  assert.match(log[2], /set_config\('role', 'none', false\), set_config\('app\.org_id', '', false\)/);
  assert.equal(log[3], 'release');
});

test('getDb is the organization\'s inside its scope and the owner\'s outside it and in withSystem', async () => {
  const service = new DbService();
  const owner = { transaction: async () => undefined } as never;
  (service as unknown as { db: unknown; pool: unknown }).db = owner;
  (service as unknown as { pool: unknown }).pool = fakePool().pool;
  assert.equal(service.getDb(), owner);
  await orgScope.run({ orgId: ORG }, async () => {
    const scoped = service.getDb();
    assert.notEqual(scoped, owner);
    assert.equal(service.getDb(), scoped, 'one client per scope');
    assert.equal(await service.withSystem(async (db) => db), owner);
    await service.withSystem(async () => assert.equal(service.getDb(), owner));
  });
});
