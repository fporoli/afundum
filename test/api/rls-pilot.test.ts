import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { eq, sql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { clock } from '../../apps/api/src/clock';
import { DbService, runAsSystem, runInOrg } from '../../apps/api/src/db.service';
import {
  audit_logs,
  balance_adjustments,
  customer_contacts,
  customer_documents,
  customer_notes,
  exchange_rates,
  field_config,
  org_holidays,
  organization_ai_keys,
  organization_esign_keys,
  personnel_documents,
  report_runs,
  report_schedules,
  roles,
  saved_reports,
  scim_tokens,
  static_data,
  vacation_entitlements,
  vault_groups,
  vault_object_escrow,
  vault_object_group_keys,
  vault_object_keys,
  work_times,
} from '../../apps/api/src/db/schema';
import { WorkTimeController } from '../../apps/api/src/work-time.controller';
import type { WorkTimeService } from '../../apps/api/src/work-time.service';
import type { VersionsService } from '../../apps/api/src/versions.service';
import type { WorkTimeModelService } from '../../apps/api/src/work-time-model.service';
import type { AuthenticatedRequest } from '../../apps/api/src/jwt.guard';

test('DbService.withOrg scopes a transaction to app_tenant and app.org_id', async () => {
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
  assert.equal(executed[0].sql, 'SET LOCAL ROLE app_tenant');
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
  // The same day as the check-in (the business clock): checking out of another day's session is refused.
  const out = await clock.at(new Date('2026-12-07T16:00:00.000Z'), () => controller.checkOut({}, req));
  assert.equal(out.ok, true);
  assert.deepEqual(calls, ['system', 'org:org-a']);
});

test('PostgreSQL RLS enforces organization isolation across pilot, Batch 1, and Batch 2 tables', { skip: !process.env.DATABASE_URL && 'DATABASE_URL not set' }, async (t) => {
  const service = new DbService();
  const db = service.getDb();
  assert.ok(db, 'Database client initialized');

  // Verify the RLS migrations have been applied on this database before running SQL assertions.
  const roleCheck = await db.execute(sql`SELECT 1 FROM pg_roles WHERE rolname = 'app_tenant'`);
  if (!roleCheck.rows.length) {
    t.skip('app_tenant role missing (database not migrated with 164-rls-pilot)');
    return;
  }

  const orgA = randomUUID();
  const orgB = randomUUID();
  const userId = randomUUID();
  const custA = randomUUID();
  const custB = randomUUID();
  const docCustA = randomUUID();
  const docCustB = randomUUID();
  const docPersA = randomUUID();
  const docPersB = randomUUID();
  const vgA = randomUUID();
  const vgB = randomUUID();
  const objA = randomUUID();
  const objB = randomUUID();
  const objBlk = randomUUID();
  const repA = randomUUID();
  const repB = randomUUID();
  const repBlkB = randomUUID();

  try {
    await service.withSystem(async (sys) => {
      await sys.execute(sql`INSERT INTO users (id, email, display_name) VALUES (${userId}::uuid, ${`rls-${userId}@example.test`}, 'RLS Test')`);
      await sys.execute(sql`INSERT INTO organizations (id, slug, name, type, created_by_user_id) VALUES
        (${orgA}::uuid, ${`rls-a-${orgA.slice(0, 8)}`}, 'RLS Org A', 'team', ${userId}::uuid),
        (${orgB}::uuid, ${`rls-b-${orgB.slice(0, 8)}`}, 'RLS Org B', 'team', ${userId}::uuid)`);
      await sys.execute(sql`INSERT INTO customers (id, organization_id, name) VALUES
        (${custA}::uuid, ${orgA}::uuid, 'Customer A'),
        (${custB}::uuid, ${orgB}::uuid, 'Customer B')`);
      await sys.execute(sql`INSERT INTO documents (id, organization_id, file_name, mime_type, size_bytes, storage_path) VALUES
        (${docCustA}::uuid, ${orgA}::uuid, 'cust-a.pdf', 'application/pdf', 10, 'test/cust-a'),
        (${docCustB}::uuid, ${orgB}::uuid, 'cust-b.pdf', 'application/pdf', 10, 'test/cust-b'),
        (${docPersA}::uuid, ${orgA}::uuid, 'pers-a.pdf', 'application/pdf', 10, 'test/pers-a'),
        (${docPersB}::uuid, ${orgB}::uuid, 'pers-b.pdf', 'application/pdf', 10, 'test/pers-b')`);
      await sys.execute(sql`INSERT INTO work_times (organization_id, user_id, check_in, check_out) VALUES
        (${orgA}::uuid, ${userId}::uuid, '2026-12-01T08:00:00Z', '2026-12-01T12:00:00Z'),
        (${orgB}::uuid, ${userId}::uuid, '2026-12-02T08:00:00Z', '2026-12-02T12:00:00Z')`);
      await sys.execute(sql`INSERT INTO customer_notes (organization_id, customer_id, kind, happened_on, subject) VALUES
        (${orgA}::uuid, ${custA}::uuid, 'note', '2026-12-01', 'Note A'),
        (${orgB}::uuid, ${custB}::uuid, 'note', '2026-12-02', 'Note B')`);
      await sys.execute(sql`INSERT INTO customer_documents (organization_id, customer_id, document_id, title) VALUES
        (${orgA}::uuid, ${custA}::uuid, ${docCustA}::uuid, 'Doc A'),
        (${orgB}::uuid, ${custB}::uuid, ${docCustB}::uuid, 'Doc B')`);
      await sys.execute(sql`INSERT INTO customer_contacts (organization_id, customer_id, name) VALUES
        (${orgA}::uuid, ${custA}::uuid, 'Contact A'),
        (${orgB}::uuid, ${custB}::uuid, 'Contact B')`);
      await sys.execute(sql`INSERT INTO personnel_documents (organization_id, user_id, document_id, title, category) VALUES
        (${orgA}::uuid, ${userId}::uuid, ${docPersA}::uuid, 'Contract A', 'contract'),
        (${orgB}::uuid, ${userId}::uuid, ${docPersB}::uuid, 'Contract B', 'contract')`);
      await sys.execute(sql`INSERT INTO organization_ai_keys (organization_id, sealed_key, key_id, key_hint) VALUES
        (${orgA}::uuid, 'sealed-a', 'k-a', '1111'),
        (${orgB}::uuid, 'sealed-b', 'k-b', '2222')`);
      await sys.execute(sql`INSERT INTO organization_esign_keys (organization_id, provider, webhook_secret, sealed_secret, key_id) VALUES
        (${orgA}::uuid, 'skribble', 'sec-a', 'seal-a', 'k-a'),
        (${orgB}::uuid, 'skribble', 'sec-b', 'seal-b', 'k-b')`);
      await sys.execute(sql`INSERT INTO scim_tokens (organization_id, name, token_hash, token_prefix) VALUES
        (${orgA}::uuid, 'Token A', ${`hash-a-${orgA}`}, 'prefA'),
        (${orgB}::uuid, 'Token B', ${`hash-b-${orgB}`}, 'prefB')`);
      await sys.execute(sql`INSERT INTO audit_logs (organization_id, actor_user_id, action, target_type, target_id) VALUES
        (${orgA}::uuid, ${userId}::uuid, 'rls.test.a', 'test', '1'),
        (${orgB}::uuid, ${userId}::uuid, 'rls.test.b', 'test', '2')`);
      await sys.execute(sql`INSERT INTO vault_groups (id, organization_id, public_key, sealed_private_key) VALUES
        (${vgA}::uuid, ${orgA}::uuid, 'pk-a', 'spk-a'),
        (${vgB}::uuid, ${orgB}::uuid, 'pk-b', 'spk-b')`);
      await sys.execute(sql`INSERT INTO vault_object_keys (organization_id, object_kind, object_id, user_id, wrapped_key) VALUES
        (${orgA}::uuid, 'hr.document', ${objA}::uuid, ${userId}::uuid, 'wk-a'),
        (${orgB}::uuid, 'hr.document', ${objB}::uuid, ${userId}::uuid, 'wk-b')`);
      await sys.execute(sql`INSERT INTO vault_object_group_keys (organization_id, object_kind, object_id, group_id, wrapped_key) VALUES
        (${orgA}::uuid, 'hr.document', ${objA}::uuid, ${vgA}::uuid, 'wgk-a'),
        (${orgB}::uuid, 'hr.document', ${objB}::uuid, ${vgB}::uuid, 'wgk-b')`);
      await sys.execute(sql`INSERT INTO vault_object_escrow (organization_id, object_kind, object_id, sealed_key, key_id) VALUES
        (${orgA}::uuid, 'hr.document', ${objA}::uuid, 'esk-a', 'k-a'),
        (${orgB}::uuid, 'hr.document', ${objB}::uuid, 'esk-b', 'k-b')`);
      await sys.execute(sql`INSERT INTO balance_adjustments (organization_id, user_id, balance, kind, effective_date, amount) VALUES
        (${orgA}::uuid, ${userId}::uuid, 'overtime', 'opening', '2026-01-01', 1.00),
        (${orgB}::uuid, ${userId}::uuid, 'overtime', 'opening', '2026-01-01', 2.00)`);
      await sys.execute(sql`INSERT INTO vacation_entitlements (organization_id, user_id, year, days) VALUES
        (${orgA}::uuid, ${userId}::uuid, 2025, 25.00),
        (${orgB}::uuid, ${userId}::uuid, 2025, 30.00)`);
      await sys.execute(sql`INSERT INTO saved_reports (id, organization_id, owner_user_id, name, report_id) VALUES
        (${repA}::uuid, ${orgA}::uuid, ${userId}::uuid, 'Report A', 'hours'),
        (${repB}::uuid, ${orgB}::uuid, ${userId}::uuid, 'Report B', 'hours'),
        (${repBlkB}::uuid, ${orgB}::uuid, ${userId}::uuid, 'Report Blk', 'hours')`);
      await sys.execute(sql`INSERT INTO report_schedules (organization_id, saved_report_id, frequency, weekday, time_zone, next_run_at) VALUES
        (${orgA}::uuid, ${repA}::uuid, 'weekly', 1, 'Europe/Zurich', '2026-12-08T06:00:00Z'),
        (${orgB}::uuid, ${repB}::uuid, 'weekly', 2, 'Europe/Zurich', '2026-12-09T06:00:00Z')`);
      await sys.execute(sql`INSERT INTO report_runs (organization_id, user_id, title, period_from, period_to) VALUES
        (${orgA}::uuid, ${userId}::uuid, 'Run A', '2026-01-01', '2026-01-31'),
        (${orgB}::uuid, ${userId}::uuid, 'Run B', '2026-01-01', '2026-01-31')`);
      await sys.execute(sql`INSERT INTO org_holidays (organization_id, date, name) VALUES
        (${orgA}::uuid, '2026-12-25', 'Holiday A'),
        (${orgB}::uuid, '2026-12-25', 'Holiday B')`);
      await sys.execute(sql`INSERT INTO exchange_rates (organization_id, currency, target_currency, valid_from, rate) VALUES
        (${orgA}::uuid, 'EUR', 'CHF', '2026-01-01', 0.94),
        (${orgB}::uuid, 'EUR', 'CHF', '2026-01-01', 0.95)`);
      await sys.execute(sql`INSERT INTO field_config (organization_id, form_id, field_key, is_custom, config) VALUES
        (${orgA}::uuid, 'basicdata', 'middleName', false, '{"hidden":true}'::jsonb),
        (${orgB}::uuid, 'basicdata', 'middleName', false, '{"hidden":false}'::jsonb)`);
      await sys.execute(sql`INSERT INTO static_data (organization_id, entity, enum_name, "values") VALUES
        (${orgA}::uuid, 'rls_test', 'sample', '{"a":"A"}'::jsonb),
        (${orgB}::uuid, 'rls_test', 'sample', '{"b":"B"}'::jsonb)`);
      await sys.execute(sql`INSERT INTO roles (organization_id, name, description, is_system_role) VALUES
        (${orgA}::uuid, 'rls_test_role', 'Role A', false),
        (${orgB}::uuid, 'rls_test_role', 'Role B', false)`);
    });

    // Inside withOrg(orgA), queries WITHOUT an org filter see ONLY orgA rows (not orgB).
    await service.withOrg(orgA, async (tx) => {
      const onlyOrgA = (rows: { organization_id: string }[], label: string) => {
        assert.ok(rows.length >= 1, `${label}: expected at least 1 orgA row`);
        assert.ok(rows.every((r) => r.organization_id === orgA), `${label}: leaked another org`);
      };

      const wtRows = await tx.select({ organization_id: work_times.organization_id }).from(work_times).where(eq(work_times.user_id, userId));
      assert.deepEqual(wtRows.map((r) => r.organization_id), [orgA]);

      onlyOrgA(await tx.select({ organization_id: customer_notes.organization_id }).from(customer_notes), 'customer_notes');
      onlyOrgA(await tx.select({ organization_id: customer_documents.organization_id }).from(customer_documents), 'customer_documents');
      onlyOrgA(await tx.select({ organization_id: customer_contacts.organization_id }).from(customer_contacts), 'customer_contacts');
      onlyOrgA(await tx.select({ organization_id: personnel_documents.organization_id }).from(personnel_documents), 'personnel_documents');
      onlyOrgA(await tx.select({ organization_id: organization_ai_keys.organization_id }).from(organization_ai_keys), 'organization_ai_keys');
      onlyOrgA(await tx.select({ organization_id: organization_esign_keys.organization_id }).from(organization_esign_keys), 'organization_esign_keys');
      onlyOrgA(await tx.select({ organization_id: scim_tokens.organization_id }).from(scim_tokens), 'scim_tokens');
      onlyOrgA(await tx.select({ organization_id: audit_logs.organization_id }).from(audit_logs), 'audit_logs');
      onlyOrgA(await tx.select({ organization_id: vault_groups.organization_id }).from(vault_groups), 'vault_groups');
      onlyOrgA(await tx.select({ organization_id: vault_object_keys.organization_id }).from(vault_object_keys), 'vault_object_keys');
      onlyOrgA(await tx.select({ organization_id: vault_object_group_keys.organization_id }).from(vault_object_group_keys), 'vault_object_group_keys');
      onlyOrgA(await tx.select({ organization_id: vault_object_escrow.organization_id }).from(vault_object_escrow), 'vault_object_escrow');
      onlyOrgA(await tx.select({ organization_id: balance_adjustments.organization_id }).from(balance_adjustments), 'balance_adjustments');
      onlyOrgA(await tx.select({ organization_id: vacation_entitlements.organization_id }).from(vacation_entitlements), 'vacation_entitlements');
      onlyOrgA(await tx.select({ organization_id: saved_reports.organization_id }).from(saved_reports), 'saved_reports');
      onlyOrgA(await tx.select({ organization_id: report_schedules.organization_id }).from(report_schedules), 'report_schedules');
      onlyOrgA(await tx.select({ organization_id: report_runs.organization_id }).from(report_runs), 'report_runs');
      onlyOrgA(await tx.select({ organization_id: org_holidays.organization_id }).from(org_holidays), 'org_holidays');
      onlyOrgA(await tx.select({ organization_id: exchange_rates.organization_id }).from(exchange_rates), 'exchange_rates');
      onlyOrgA(await tx.select({ organization_id: field_config.organization_id }).from(field_config), 'field_config');
      onlyOrgA(await tx.select({ organization_id: static_data.organization_id }).from(static_data), 'static_data');
      onlyOrgA(await tx.select({ organization_id: roles.organization_id }).from(roles), 'roles');
    });

    // Direct cross-org INSERTs are blocked by the WITH CHECK policy (Postgres SQLSTATE 42501).
    const crossInserts = [
      sql`INSERT INTO work_times (organization_id, user_id, check_in) VALUES (${orgB}::uuid, ${userId}::uuid, '2026-12-03T08:00:00Z')`,
      sql`INSERT INTO customer_notes (organization_id, customer_id, kind, happened_on, subject) VALUES (${orgB}::uuid, ${custB}::uuid, 'note', '2026-12-03', 'Blocked')`,
      sql`INSERT INTO customer_documents (organization_id, customer_id, document_id, title) VALUES (${orgB}::uuid, ${custB}::uuid, ${docPersB}::uuid, 'Blocked')`,
      sql`INSERT INTO customer_contacts (organization_id, customer_id, name) VALUES (${orgB}::uuid, ${custB}::uuid, 'Blocked')`,
      sql`INSERT INTO personnel_documents (organization_id, user_id, document_id, title, category) VALUES (${orgB}::uuid, ${userId}::uuid, ${docCustB}::uuid, 'Blocked', 'other')`,
      sql`INSERT INTO organization_ai_keys (organization_id, sealed_key, key_id) VALUES (${orgB}::uuid, 'x', 'y')`,
      sql`INSERT INTO organization_esign_keys (organization_id, provider, webhook_secret, sealed_secret, key_id) VALUES (${orgB}::uuid, 'skribble', 's', 'k', 'i')`,
      sql`INSERT INTO scim_tokens (organization_id, name, token_hash, token_prefix) VALUES (${orgB}::uuid, 'Blocked', ${`blk-${orgB}`}, 'blk')`,
      sql`INSERT INTO audit_logs (organization_id, action, target_type, target_id) VALUES (${orgB}::uuid, 'blocked', 'test', '3')`,
      sql`INSERT INTO vault_groups (organization_id, public_key, sealed_private_key) VALUES (${orgB}::uuid, 'pk-blk', 'spk-blk')`,
      sql`INSERT INTO vault_object_keys (organization_id, object_kind, object_id, user_id, wrapped_key) VALUES (${orgB}::uuid, 'hr.document', ${objBlk}::uuid, ${userId}::uuid, 'wk-blk')`,
      sql`INSERT INTO vault_object_group_keys (organization_id, object_kind, object_id, group_id, wrapped_key) VALUES (${orgB}::uuid, 'hr.document', ${objBlk}::uuid, ${vgB}::uuid, 'wgk-blk')`,
      sql`INSERT INTO vault_object_escrow (organization_id, object_kind, object_id, sealed_key, key_id) VALUES (${orgB}::uuid, 'hr.document', ${objBlk}::uuid, 'esk-blk', 'k-blk')`,
      sql`INSERT INTO balance_adjustments (organization_id, user_id, balance, kind, effective_date, amount) VALUES (${orgB}::uuid, ${userId}::uuid, 'overtime', 'opening', '2026-01-02', 3.00)`,
      sql`INSERT INTO vacation_entitlements (organization_id, user_id, year, days) VALUES (${orgB}::uuid, ${userId}::uuid, 2026, 20.00)`,
      sql`INSERT INTO saved_reports (organization_id, owner_user_id, name, report_id) VALUES (${orgB}::uuid, ${userId}::uuid, 'Blocked Report', 'hours')`,
      sql`INSERT INTO report_schedules (organization_id, saved_report_id, frequency, weekday, time_zone, next_run_at) VALUES (${orgB}::uuid, ${repBlkB}::uuid, 'weekly', 3, 'Europe/Zurich', '2026-12-10T06:00:00Z')`,
      sql`INSERT INTO report_runs (organization_id, user_id, title, period_from, period_to) VALUES (${orgB}::uuid, ${userId}::uuid, 'Blocked Run', '2026-01-01', '2026-01-31')`,
      sql`INSERT INTO org_holidays (organization_id, date, name) VALUES (${orgB}::uuid, '2026-12-26', 'Blocked Holiday')`,
      sql`INSERT INTO exchange_rates (organization_id, currency, target_currency, valid_from, rate) VALUES (${orgB}::uuid, 'USD', 'CHF', '2026-01-01', 0.88)`,
      sql`INSERT INTO field_config (organization_id, form_id, field_key, is_custom, config) VALUES (${orgB}::uuid, 'basicdata', 'blockedField', false, '{}'::jsonb)`,
      sql`INSERT INTO static_data (organization_id, entity, enum_name, "values") VALUES (${orgB}::uuid, 'rls_test', 'blocked', '{}'::jsonb)`,
      sql`INSERT INTO roles (organization_id, name, is_system_role) VALUES (${orgB}::uuid, 'rls_blocked_role', false)`,
    ];
    for (const stmt of crossInserts) {
      await assert.rejects(
        () => service.withOrg(orgA, (tx) => tx.execute(stmt)),
        (err: any) => err?.cause?.code === '42501',
      );
    }

    // Inside withSystem, both orgA and orgB work_times rows are visible (e.g. cross-org open session check).
    await service.withSystem(async (sys) => {
      const both = await sys.select({ organization_id: work_times.organization_id }).from(work_times).where(eq(work_times.user_id, userId));
      assert.equal(both.length, 2);
    });
  } finally {
    await service.withSystem(async (sys) => {
      await sys.execute(sql`DELETE FROM roles WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM static_data WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM field_config WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM exchange_rates WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM org_holidays WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM report_runs WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM report_schedules WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM saved_reports WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM vacation_entitlements WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM balance_adjustments WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM vault_object_escrow WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM vault_object_group_keys WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM vault_object_keys WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM vault_groups WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM audit_logs WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM scim_tokens WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM organization_esign_keys WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM organization_ai_keys WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM personnel_documents WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM customer_documents WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM customer_contacts WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM customer_notes WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM work_times WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM documents WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM customers WHERE organization_id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM organizations WHERE id IN (${orgA}::uuid, ${orgB}::uuid)`);
      await sys.execute(sql`DELETE FROM users WHERE id = ${userId}::uuid`);
    });
    await service.getPool()?.end();
  }
});
