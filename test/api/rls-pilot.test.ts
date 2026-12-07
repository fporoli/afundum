import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { eq, sql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { DbService, runAsSystem, runInOrg } from '../../apps/api/src/db.service';
import { customer_notes, work_times } from '../../apps/api/src/db/schema';
import { WorkTimeController } from '../../apps/api/src/work-time.controller';
import type { WorkTimeService } from '../../apps/api/src/work-time.service';
import type { VersionsService } from '../../apps/api/src/versions.service';
import type { WorkTimeModelService } from '../../apps/api/src/work-time-model.service';
import type { AuthenticatedRequest } from '../../apps/api/src/jwt.guard';

test('DbService.withOrg scopes a transaction to apensum_app and app.org_id', async () => {
  const dialect = new PgDialect();
  const executed: { sql: string; params: unknown[] }[] = [];
  const tx = {
    execute: async (q: any) => {
      executed.push(dialect.sqlToQuery(q));
      return { rows: [] };
    },
  };
  const service = new DbService();
  (service as any).db = {
    transaction: async (fn: (t: any) => Promise<unknown>) => fn(tx),
  };

  const result = await service.withOrg('11111111-1111-4111-8111-111111111111', async (t) => {
    assert.equal(t, tx);
    return 'ok';
  });
  assert.equal(result, 'ok');
  assert.equal(executed.length, 2);
  assert.equal(executed[0].sql, 'SET LOCAL ROLE apensum_app');
  assert.match(executed[1].sql, /set_config\('app\.org_id', \$1, true\)/);
  assert.deepEqual(executed[1].params, ['11111111-1111-4111-8111-111111111111']);
});

test('runInOrg and runAsSystem handle offline mode and mock DbServices', async () => {
  const offline = { getDb: () => null } as unknown as DbService;
  assert.equal(await runInOrg(offline, 'org', async () => 'x'), null);
  assert.equal(await runAsSystem(offline, async () => 'x'), null);

  const fakeDb = { marker: true };
  const mockOnlyGetDb = { getDb: () => fakeDb } as unknown as DbService;
  assert.equal(await runInOrg(mockOnlyGetDb, 'org', async (d) => d), fakeDb);
  assert.equal(await runAsSystem(mockOnlyGetDb, async (d) => d), fakeDb);
});

test('WorkTimeController routes cross-org lookups to withSystem and writes to withOrg', async () => {
  const calls: string[] = [];
  const fakeRow = {
    id: 'wt-1',
    user_id: 'u-1',
    organization_id: 'org-a',
    check_in: '2026-12-07T08:00:00.000Z',
    check_out: null,
    comment: null,
    home_office: false,
  };
  const fakeTx: any = {
    execute: async () => ({ rows: [] }),
    select: () => fakeTx,
    from: () => fakeTx,
    where: () => Object.assign(Promise.resolve([fakeRow]), { orderBy: () => ({ limit: async () => [] }) }),
    update: () => ({ set: () => ({ where: async () => {} }) }),
    insert: () => ({ values: () => ({ returning: async () => [{ id: 'wt-new' }] }) }),
  };
  const dbService = {
    getDb: () => fakeTx,
    withSystem: async (fn: (d: any) => Promise<any>) => {
      calls.push('system');
      return fn(fakeTx);
    },
    withOrg: async (orgId: string, fn: (t: any) => Promise<any>) => {
      calls.push(`org:${orgId}`);
      return fn(fakeTx);
    },
  } as unknown as DbService;

  const controller = new WorkTimeController(
    dbService,
    {} as WorkTimeService,
    { record: async () => {} } as unknown as VersionsService,
    { timeZone: async () => 'Europe/Zurich', settings: async () => ({ homeOffice: false }) } as unknown as WorkTimeModelService,
  );
  const req = { user: { kind: 'local', sub: 'u-1' }, headers: {} } as unknown as AuthenticatedRequest;
  const out = await controller.checkOut({}, req);
  assert.equal(out.ok, true);
  assert.deepEqual(calls, ['system', 'org:org-a']);
});

test('PostgreSQL RLS enforces organization isolation on work_times and customer_notes', { skip: !process.env.DATABASE_URL && 'DATABASE_URL not set' }, async (t) => {
  const service = new DbService();
  const db = service.getDb();
  assert.ok(db, 'Database client initialized');

  // Verify the RLS migration has been applied on this database before running SQL assertions.
  const roleCheck = await db.execute(sql`SELECT 1 FROM pg_roles WHERE rolname = 'apensum_app'`);
  if (!roleCheck.rows.length) {
    t.skip('apensum_app role missing (database not migrated with 164-rls-pilot)');
    return;
  }

  const orgA = randomUUID();
  const orgB = randomUUID();
  const userId = randomUUID();
  const custA = randomUUID();
  const custB = randomUUID();

  try {
    await service.withSystem(async (sys) => {
      await sys.execute(sql`INSERT INTO users (id, email, display_name) VALUES (${userId}::uuid, ${`rls-${userId}@example.test`}, 'RLS Test')`);
      await sys.execute(sql`INSERT INTO organizations (id, slug, name, type, created_by_user_id) VALUES
        (${orgA}::uuid, ${`rls-a-${orgA.slice(0, 8)}`}, 'RLS Org A', 'team', ${userId}::uuid),
        (${orgB}::uuid, ${`rls-b-${orgB.slice(0, 8)}`}, 'RLS Org B', 'team', ${userId}::uuid)`);
      await sys.execute(sql`INSERT INTO customers (id, organization_id, name) VALUES
        (${custA}::uuid, ${orgA}::uuid, 'Customer A'),
        (${custB}::uuid, ${orgB}::uuid, 'Customer B')`);
      await sys.execute(sql`INSERT INTO work_times (organization_id, user_id, check_in, check_out) VALUES
        (${orgA}::uuid, ${userId}::uuid, '2026-12-01T08:00:00Z', '2026-12-01T12:00:00Z'),
        (${orgB}::uuid, ${userId}::uuid, '2026-12-02T08:00:00Z', '2026-12-02T12:00:00Z')`);
      await sys.execute(sql`INSERT INTO customer_notes (organization_id, customer_id, kind, happened_on, subject) VALUES
        (${orgA}::uuid, ${custA}::uuid, 'note', '2026-12-01', 'Note A'),
        (${orgB}::uuid, ${custB}::uuid, 'note', '2026-12-02', 'Note B')`);
    });

    // Inside withOrg(orgA), queries WITHOUT an org filter see ONLY orgA rows (not orgB).
    await service.withOrg(orgA, async (tx) => {
      const wtRows = await tx
        .select({ organization_id: work_times.organization_id })
        .from(work_times)
        .where(eq(work_times.user_id, userId));
      assert.deepEqual(wtRows.map((r) => r.organization_id), [orgA]);

      const noteRows = await tx
        .select({ organization_id: customer_notes.organization_id, subject: customer_notes.subject })
        .from(customer_notes);
      assert.ok(noteRows.length >= 1);
      assert.ok(noteRows.every((r) => r.organization_id === orgA));
      assert.ok(!noteRows.some((r) => r.subject === 'Note B'));
    });

    // Direct cross-org INSERTs are blocked by the WITH CHECK policy (Postgres SQLSTATE 42501).
    await assert.rejects(
      () => service.withOrg(orgA, (tx) => tx.execute(sql`INSERT INTO work_times (organization_id, user_id, check_in) VALUES (${orgB}::uuid, ${userId}::uuid, '2026-12-03T08:00:00Z')`)),
      (err: any) => err?.cause?.code === '42501',
    );
    await assert.rejects(
      () => service.withOrg(orgA, (tx) => tx.execute(sql`INSERT INTO customer_notes (organization_id, customer_id, kind, happened_on, subject) VALUES (${orgB}::uuid, ${custB}::uuid, 'note', '2026-12-03', 'Blocked')`)),
      (err: any) => err?.cause?.code === '42501',
    );

    // Inside withSystem, both orgA and orgB work_times rows are visible (e.g. cross-org open session check).
    await service.withSystem(async (sys) => {
      const both = await sys
        .select({ organization_id: work_times.organization_id })
        .from(work_times)
        .where(eq(work_times.user_id, userId));
      assert.equal(both.length, 2);
    });
  } finally {
    await service.withSystem(async (sys) => {
      await sys.execute(sql`DELETE FROM customer_notes WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM work_times WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM customers WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM organizations WHERE id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM users WHERE id = ${userId}::uuid`);
    });
    await service.getPool()?.end();
  }
});
