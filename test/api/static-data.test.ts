import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { StaticDataController, resolveEffectiveStaticData } from '../../apps/api/src/static-data.controller';
import type { DbService } from '../../apps/api/src/db.service';
import type { VersionsService } from '../../apps/api/src/versions.service';
import type { AuthenticatedRequest } from '../../apps/api/src/types';

function sqlText(query: any): string {
  return (query.queryChunks ?? []).map((c: any) => (Array.isArray(c?.value) ? c.value.join('') : '?')).join('');
}

function setupStaticData(opts: {
  roles?: string[];
  operator?: boolean;
  existingRow?: { id: string; organization_id: string | null } | null;
  insertError?: unknown;
}) {
  const inserted: any[] = [];
  const updated: any[] = [];
  const deleted: number[] = [];

  const selectResult = opts.existingRow ? [opts.existingRow] : [];
  const selectChain: any = {
    from: () => selectChain,
    where: () => selectChain,
    orderBy: () => Promise.resolve(selectResult),
    then: (resolve: (v: any) => void, reject?: (e: unknown) => void) => Promise.resolve(selectResult).then(resolve, reject),
  };

  const db = {
    execute: async (q: unknown) => {
      const text = sqlText(q);
      // Role names (isOrgMember) and their permissions (can()): admin holds Admin settings.
      if (text.includes('JOIN membership_roles')) {
        return { rows: (opts.roles ?? []).map((name) => ({ name, permission_id: name === 'admin' ? 'nav.admin:edit:all' : null })) };
      }
      if (text.includes('is_operator')) return { rows: [{ is_operator: !!opts.operator }] };
      return { rows: [] };
    },
    select: () => selectChain,
    insert: () => ({
      values: (v: any) => ({
        returning: async () => {
          if (opts.insertError) throw opts.insertError;
          inserted.push(v);
          return [{ id: 'sd-new' }];
        },
      }),
    }),
    update: () => ({
      set: (patch: any) => ({
        where: async () => {
          updated.push(patch);
        },
      }),
    }),
    delete: () => ({
      where: async () => {
        deleted.push(1);
      },
    }),
  };

  const dbService = { getDb: () => db } as unknown as DbService;
  const versions = { record: async () => {} } as unknown as VersionsService;
  const controller = new StaticDataController(dbService, versions);
  const req = { user: { kind: 'local', sub: 'user-1' } } as unknown as AuthenticatedRequest;
  return { controller, req, inserted, updated, deleted };
}

test('resolveEffectiveStaticData inherits global rows and overrides them with org rows', () => {
  const globalLocales = { id: 'g1', organization_id: null, entity: 'users', enum_name: 'locales' };
  const globalCountries = { id: 'g2', organization_id: null, entity: 'users', enum_name: 'countries' };
  const orgLocales = { id: 'o1', organization_id: 'org-1', entity: 'users', enum_name: 'locales' };
  const orgCustom = { id: 'o2', organization_id: 'org-1', entity: 'projects', enum_name: 'project_type' };

  // Test both orders (org before global, global before org)
  for (const input of [
    [globalLocales, globalCountries, orgLocales, orgCustom],
    [orgLocales, orgCustom, globalLocales, globalCountries],
  ]) {
    const effective = resolveEffectiveStaticData(input, 'org-1');
    assert.deepEqual(
      effective.map((r) => r.id).sort(),
      ['g2', 'o1', 'o2'],
    );
  }
});

test('StaticDataController.create always makes an org row and handles duplicates', async () => {
  const orgAdmin = setupStaticData({ roles: ['admin'], operator: false });
  assert.deepEqual(
    await orgAdmin.controller.create('org-1', { entity: 'projects', enumName: 'project_type', values: { a: 'A' } }, orgAdmin.req),
    { ok: true, id: 'sd-new' },
  );
  assert.equal(orgAdmin.inserted[0].organization_id, 'org-1');

  // A scope in the body is ignored: no one creates rows for all organizations through the API.
  const operatorAdmin = setupStaticData({ roles: ['admin'], operator: true });
  await operatorAdmin.controller.create('org-1', { scope: 'global', entity: 'users', enumName: 'locales', values: {} } as never, operatorAdmin.req);
  assert.equal(operatorAdmin.inserted[0].organization_id, 'org-1');

  // An operator without org admin rights may not create org rows either.
  const operatorOnly = setupStaticData({ roles: [], operator: true });
  assert.deepEqual(
    await operatorOnly.controller.create('org-1', { entity: 'users', enumName: 'locales', values: {} }, operatorOnly.req),
    { ok: false, error: 'forbidden' },
  );
  assert.equal(operatorOnly.inserted.length, 0);

  const dup = setupStaticData({ roles: ['admin'], insertError: { code: '23505' } });
  assert.deepEqual(
    await dup.controller.create('org-1', { entity: 'projects', enumName: 'project_type', values: {} }, dup.req),
    { ok: false, error: 'duplicate-enum' },
  );
});

test('StaticDataController.update and remove enforce org vs global ownership', async () => {
  // Admins edit and delete only their own org's rows
  const own = setupStaticData({ roles: ['admin'], existingRow: { id: 'o1', organization_id: 'org-1', entity: 'projects', enum_name: 'custom' } as any });
  assert.deepEqual(await own.controller.update('org-1', 'o1', { values: { a: 'A' } }, own.req), { ok: true });
  assert.deepEqual(await own.controller.remove('org-1', 'o1', own.req), { ok: true });

  const adminOtherOrg = setupStaticData({ roles: ['admin'], operator: false, existingRow: { id: 'o9', organization_id: 'org-9' } });
  assert.deepEqual(await adminOtherOrg.controller.update('org-1', 'o9', { values: {} }, adminOtherOrg.req), {
    ok: false,
    error: 'forbidden',
  });
  assert.deepEqual(await adminOtherOrg.controller.remove('org-1', 'o9', adminOtherOrg.req), { ok: false, error: 'forbidden' });

  // Missing row returns not-found
  const missing = setupStaticData({ roles: ['admin'], existingRow: null });
  assert.deepEqual(await missing.controller.update('org-1', 'missing', { values: {} }, missing.req), {
    ok: false,
    error: 'not-found',
  });
});

test('diffStaticDataTemplates detects missing lists and new keys while respecting seen/dismissed keys', async () => {
  const { diffStaticDataTemplates, defaultStaticDataTemplates } = await import('../../apps/api/src/static-data-templates');
  assert.ok(defaultStaticDataTemplates().length >= 9); // the core's lists; a plugin's join at its start

  const templates = [
    {
      entity: 'absences',
      enum_name: 'absence_type',
      values: { vacation: {}, parental_leave: { unpaid: false } },
      translation: { en: { vacation: 'Vacation', parental_leave: 'Parental leave' } },
      description: { en: 'Absence types' },
      dialog_width: 800,
    },
    {
      entity: 'sales',
      enum_name: 'segment',
      values: { end_user: {} },
      translation: { en: { end_user: 'End user' } },
      description: {},
      dialog_width: null,
    },
  ];
  const orgRows = [{ entity: 'absences', enum_name: 'absence_type', values: { vacation: { custom: true } } }];
  const pending = diffStaticDataTemplates(templates, orgRows, new Set());
  assert.equal(pending.length, 2);
  assert.deepEqual(pending[0].keys, ['parental_leave']);
  assert.equal(pending[0].isNewList, false);
  assert.equal(pending[1].isNewList, true);

  const afterDismiss = diffStaticDataTemplates(templates, orgRows, new Set(['absences/absence_type:parental_leave', 'sales/segment:end_user']));
  assert.deepEqual(afterDismiss, []);
});

test('OperatorStaticDataController exposes Git templates read-only', async () => {
  const { OperatorStaticDataController } = await import('../../apps/api/src/operator-static-data.controller');
  const db = {
    execute: async (q: unknown) => (sqlText(q).includes('is_operator') ? { rows: [{ is_operator: true }] } : { rows: [] }),
  };
  const op = new OperatorStaticDataController({ getDb: () => db } as unknown as DbService);
  const req = { user: { kind: 'local', sub: 'op-1' } } as unknown as AuthenticatedRequest;
  const rows: any[] = await op.list(req);
  assert.ok(rows.length >= 9);
  assert.equal(rows[0].readonly, true);
  assert.deepEqual(await op.create(req), { ok: false, error: 'git-managed-read-only' });
  assert.deepEqual(await op.update('id-1', req), { ok: false, error: 'git-managed-read-only' });
  assert.deepEqual(await op.remove('id-1', req), { ok: false, error: 'git-managed-read-only' });
});

test("residence permits are the country pack's list, with 'other'; a country without a pack has none", async () => {
  const { packStaticRows } = await import('../../apps/api/src/static-data.controller');
  const [ch] = packStaticRows('CH');
  assert.equal(ch.id, 'pack:CH:users:residence_permits');
  assert.equal(ch.organization_id, null);
  assert.ok('C' in ch.values && 'other' in ch.values);
  for (const l of ['en', 'de', 'fr', 'it']) assert.equal(Object.keys(ch.translation[l]).length, Object.keys(ch.values).length, l);
  assert.deepEqual(packStaticRows('US'), []);
});

test('a club starts with its functions (users/job_functions), translated; a company with a company\'s', async () => {
  const { kindStaticRows } = await import('../../apps/api/src/static-data.controller');
  const [club] = kindStaticRows('club');
  assert.equal(club.organization_id, null);
  assert.equal(club.entity, 'users');
  assert.equal(club.enum_name, 'job_functions');
  assert.equal(club.translation.de.treasurer, 'Kassier');
  assert.equal(club.translation.fr.president, 'Président');
  assert.deepEqual(Object.keys(club.values), Object.keys(club.translation.it));
  const [company] = kindStaticRows('company');
  assert.equal(company.id, 'kind:company:users:job_functions');
  assert.equal(company.translation.de.ceo, 'Geschäftsführer');
  assert.ok(!('treasurer' in company.values));
  assert.equal(kindStaticRows(null)[0].id, 'kind:company:users:job_functions');
});
