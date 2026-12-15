import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { CustomersController } from '../../apps/api/src/customers.controller';
import type { DbService } from '../../apps/api/src/db.service';
import type { AuthenticatedRequest } from '../../apps/api/src/jwt.guard';
import type { VersionsService } from '../../apps/api/src/versions.service';

// Customers from a file (docs/dev/FEATURES.md "Customers"): only for whoever edits customers; every row checked, a
// check answers what would happen, an import with a refused row writes nothing, else all rows in one go.

const ORG = '00000000-0000-4000-8000-000000000001';
const EDITOR = '00000000-0000-4000-8000-00000000000a';
const READER = '00000000-0000-4000-8000-00000000000b';
const ROLES: Record<string, string[]> = { [EDITOR]: ['nav.customers:see:all', 'nav.customers:edit:all'], [READER]: ['nav.customers:see:all'] };
const row = (id: string, number: number, name: string) => ({ id, name, street: 'Weg', house_number: '1', zip: '8000', city: 'Zürich', country: 'CH', email: null, phone: null,
  language: 'de', active: true, number, category: 'customer', website: null, vat_number: null, register_number: null, owner_user_id: null, owner_name: null, notes: null });
const EXISTING = [row('c1', 1, 'Muster AG'), row('c2', 2, 'Meier'), row('c3', 3, 'meier')];

function sqlText(query: any): string {
  return (query.queryChunks ?? []).map((c: any) => (Array.isArray(c?.value) ? c.value.join('') : '?')).join('');
}
function sqlParams(query: any): any[] {
  return (query.queryChunks ?? []).filter((c: any) => !Array.isArray(c?.value) && !c?.queryChunks);
}

function controller() {
  const writes: string[] = [];
  const db: any = {
    execute: async (q: unknown) => {
      const text = sqlText(q);
      const params = sqlParams(q);
      if (text.includes('JOIN role_permissions')) {
        return { rows: (ROLES[params[1]] ?? ROLES[params[0]] ?? []).map((permission_id) => ({ name: 'r', permission_id, modules: null, licenses: null })) };
      }
      if (text.includes('UPDATE customers')) { writes.push('update'); return { rows: [] }; }
      if (text.includes('INSERT INTO customers')) { writes.push('insert'); return { rows: [{ id: `new${writes.length}` }] }; }
      if (text.includes('WHERE c.organization_id =')) return { rows: EXISTING };
      return { rows: [] };
    },
  };
  return { writes, c: new CustomersController({ getDb: () => db } as unknown as DbService, { record: async () => {} } as unknown as VersionsService) };
}
const as = (sub: string) => ({ user: { kind: 'local', sub } }) as unknown as AuthenticatedRequest;

test('customer import: only for whoever edits customers, never empty', async () => {
  const { c } = controller();
  const records = [{ row: 1, values: { name: 'Neu GmbH' } }];
  assert.deepEqual(await c.importCustomers(ORG, as(READER), { records, dryRun: true }), { ok: false, error: 'forbidden' });
  assert.deepEqual(await c.importCustomers(ORG, as(EDITOR), { records: [] }), { ok: false, error: 'import-empty' });
});

test('customer import: a check names what is new, changed and refused, and writes nothing', async () => {
  const { c, writes } = controller();
  const r = await c.importCustomers(ORG, as(EDITOR), { dryRun: true, records: [
    { row: 1, values: { number: 1, city: 'Bern' } },          // changes Muster AG (its name stays)
    { row: 2, values: { name: 'MUSTER ag', zip: '3000' } },   // the same customer again
    { row: 3, values: { name: 'Neu GmbH', number: 40 } },     // new, with its number
    { row: 4, values: { name: 'meier' } },                    // two customers of that name
    { row: 5, values: { name: 'X', email: 'nope' } },
    { row: 6, values: { name: 'Y', language: 'es' } },
  ] });
  assert.equal(r.ok, true);
  assert.deepEqual({ ...(r as any), rows: undefined }, { ok: true, dryRun: true, created: 1, updated: 1, refused: 4, rows: undefined });
  assert.deepEqual((r as any).rows, [
    { row: 2, error: 'duplicate-row', column: 'name' },
    { row: 4, error: 'customer-ambiguous', column: 'name' },
    { row: 5, error: 'invalid-email', column: 'email' },
    { row: 6, error: 'invalid-language', column: 'language' },
  ]);
  assert.deepEqual(writes, []);
});

test('customer import: a refused row writes nothing, else every row is written', async () => {
  const bad = controller();
  assert.deepEqual(await bad.c.importCustomers(ORG, as(EDITOR), { records: [{ row: 1, values: { name: '' } }, { row: 2, values: { name: 'Ok' } }] }), { ok: false, error: 'import-rows' });
  assert.deepEqual(bad.writes, []);
  const good = controller();
  assert.deepEqual(await good.c.importCustomers(ORG, as(EDITOR), { records: [{ row: 1, values: { number: 2, phone: '044' } }, { row: 2, values: { name: 'Neu GmbH' } }] }), { ok: true, created: 1, updated: 1 });
  assert.deepEqual(good.writes, ['update', 'insert']);
});
