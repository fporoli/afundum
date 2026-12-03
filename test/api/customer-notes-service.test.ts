import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { PgDialect } from 'drizzle-orm/pg-core';
import { CustomersService } from '../../apps/api/src/customers.service';

const ORG = '00000000-0000-4000-8000-0000000000a0';
const CUSTOMER = '00000000-0000-4000-8000-0000000000c1';
const ME = '00000000-0000-4000-8000-000000000001';

function db(found: boolean) {
  const dialect = new PgDialect();
  const statements: { text: string; params: unknown[] }[] = [];
  return {
    statements,
    execute: async (q: any) => {
      const { sql: text, params } = dialect.sqlToQuery(q);
      statements.push({ text, params });
      return { rows: found ? [{ id: 'n1' }] : [] };
    },
  };
}

test('a module adds a history entry only to a customer of the organization, cut to the table\'s limits', async () => {
  const service = new CustomersService();
  const d = db(true);
  const id = await service.addNote(d as any, ORG, CUSTOMER, { kind: 'mail', happenedOn: '2026-12-03', subject: `  Offer\n${'x'.repeat(300)}`, body: 'y'.repeat(6000), authorUserId: ME });
  assert.equal(id, 'n1');
  const { text, params } = d.statements[0];
  assert.match(text, /FROM customers c WHERE c\.id = \$\d+::uuid AND c\.organization_id = \$\d+::uuid/);
  assert.equal((params.find((p) => typeof p === 'string' && p.startsWith('Offer')) as string).length, 200);
  assert.ok(params.some((p) => typeof p === 'string' && p.length === 5000));
  // Not the organization's customer: nothing is added.
  assert.equal(await service.addNote(db(false) as any, ORG, CUSTOMER, { kind: 'mail', happenedOn: '2026-12-03', subject: 'Offer', authorUserId: null }), null);
});

test('a history entry needs a known kind, a day and a subject', async () => {
  const service = new CustomersService();
  const d = db(true);
  assert.equal(await service.addNote(d as any, ORG, CUSTOMER, { kind: 'fax' as any, happenedOn: '2026-12-03', subject: 'x', authorUserId: null }), null);
  assert.equal(await service.addNote(d as any, ORG, CUSTOMER, { kind: 'mail', happenedOn: 'today', subject: 'x', authorUserId: null }), null);
  assert.equal(await service.addNote(d as any, ORG, CUSTOMER, { kind: 'mail', happenedOn: '2026-12-03', subject: '  ', authorUserId: null }), null);
  assert.equal(await service.addNote(d as any, ORG, 'not-a-uuid', { kind: 'mail', happenedOn: '2026-12-03', subject: 'x', authorUserId: null }), null);
  assert.equal(d.statements.length, 0);
});
