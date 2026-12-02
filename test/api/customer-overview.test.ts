import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { CustomersController } from '../../apps/api/src/customers.controller';
import type { DbService } from '../../apps/api/src/db.service';
import type { AuthenticatedRequest } from '../../apps/api/src/jwt.guard';
import type { VersionsService } from '../../apps/api/src/versions.service';

// A customer's overview (its dashboard): for whoever sees customers (nav.customers), not for whoever only picks a
// project's customer (nav.management edit); its projects and subprojects with the hours booked on them, summed.

const ORG = '00000000-0000-4000-8000-000000000001';
const CUSTOMER = '00000000-0000-4000-8000-0000000000c1';
const P1 = '00000000-0000-4000-8000-0000000000a1';
const S1 = '00000000-0000-4000-8000-0000000000b1';
const ROLES: Record<string, string[]> = {
  '00000000-0000-4000-8000-00000000000a': ['nav.customers:see:all', 'nav.customers:edit:all'],
  '00000000-0000-4000-8000-00000000000b': ['nav.management:edit:all'],
};

function sqlText(query: any): string {
  return (query.queryChunks ?? []).map((c: any) => (Array.isArray(c?.value) ? c.value.join('') : '?')).join('');
}
function sqlParams(query: any): any[] {
  return (query.queryChunks ?? []).filter((c: any) => !Array.isArray(c?.value) && !c?.queryChunks);
}

function controller() {
  const db: any = {
    execute: async (q: unknown) => {
      const text = sqlText(q);
      const params = sqlParams(q);
      if (text.includes('JOIN role_permissions')) {
        return { rows: (ROLES[params[1]] ?? ROLES[params[0]] ?? []).map((permission_id) => ({ name: 'r', permission_id, modules: null, licenses: null })) };
      }
      // One customer (143: with its number, category and the person it deals with, joined by name).
      if (text.includes('WHERE c.id =')) {
        return { rows: params.includes(CUSTOMER) ? [{ id: CUSTOMER, name: 'KESB Bern', street: null, house_number: null, zip: '3000', city: 'Bern', country: 'CH', email: null, phone: null, language: 'de', active: true,
          number: 7, category: 'customer', website: null, vat_number: null, register_number: null, owner_user_id: null, owner_name: null, notes: null }] : [] };
      }
      if (text.includes('FROM customer_contacts')) return { rows: [{ id: 'k1', customer_id: CUSTOMER, name: 'Anna Meier', role: null, email: null, phone: null }] };
      if (text.includes('FROM projects p')) return { rows: [{ id: P1, name: 'KESB Bern', type: 'customer', reference: null, contact_name: 'Anna Meier', owner_name: 'Ulla' }] };
      if (text.includes('FROM subprojects s')) return { rows: [{ id: S1, project_id: P1, name: 'KES 2026-114', reference: 'KES 2026-114', contact_name: null }] };
      if (text.includes('FROM project_times pt')) {
        return { rows: [
          { project_id: P1, subproject_id: S1, month: '90', year: '600', total: '720' },
          { project_id: P1, subproject_id: null, month: '0', year: '30', total: '60.4' },
        ] };
      }
      return { rows: [] };
    },
  };
  return new CustomersController({ getDb: () => db } as unknown as DbService, { record: async () => {} } as unknown as VersionsService);
}
const as = (sub: string) => ({ user: { kind: 'local', sub } }) as unknown as AuthenticatedRequest;

test('customer overview: only for whoever sees customers', async () => {
  const c = controller();
  assert.deepEqual(await c.overview(ORG, CUSTOMER, as('00000000-0000-4000-8000-00000000000b')), { ok: false, error: 'forbidden' });
  assert.deepEqual(await c.overview(ORG, CUSTOMER, as('00000000-0000-4000-8000-00000000000c')), { ok: false, error: 'forbidden' });
  // Whoever only picks customers for projects still lists them, without the overview.
  const list = await c.list(ORG, as('00000000-0000-4000-8000-00000000000b'));
  assert.equal(list.overview, false);
});

test('customer overview: projects, subprojects and their hours summed (no one per person)', async () => {
  const c = controller();
  const r = await c.overview(ORG, CUSTOMER, as('00000000-0000-4000-8000-00000000000a'));
  assert.equal(r.ok, true);
  if (!('projects' in r) || !r.projects) throw new Error('no projects');
  assert.equal(r.customer?.name, 'KESB Bern');
  assert.equal(r.customer?.number, 7);
  assert.equal(r.customer?.contacts.length, 1);
  assert.equal(r.editable, true);
  assert.deepEqual(r.projects[0].minutes, { month: 90, year: 630, total: 780 });
  assert.deepEqual(r.projects[0].subprojects[0].minutes, { month: 90, year: 600, total: 720 });
  assert.deepEqual(r.minutes, { month: 90, year: 630, total: 780 });
  assert.ok(!JSON.stringify(r).includes('user_id'));
  assert.deepEqual(await c.overview(ORG, '00000000-0000-4000-8000-0000000000c9', as('00000000-0000-4000-8000-00000000000a')), { ok: false, error: 'not-found' });
  assert.deepEqual(await c.overview(ORG, 'nope', as('00000000-0000-4000-8000-00000000000a')), { ok: false, error: 'not-found' });
});
