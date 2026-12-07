import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { registerModuleRoles, registerPermissionObjects } from '@apensum/shared/permissions';
import { isAssignableInviteRole, rolesForModules, withKnownDefaults } from '../../apps/api/src/roles.controller';

test('owner is reserved; every other system role is assignable via invite', () => {
  assert.equal(isAssignableInviteRole('owner'), false);
  assert.equal(isAssignableInviteRole('admin'), true);
  assert.equal(isAssignableInviteRole('manager'), true);
  assert.equal(isAssignableInviteRole('member'), true);
  assert.equal(isAssignableInviteRole('guest'), true);
  assert.equal(isAssignableInviteRole('billing_admin'), true);
});

import { checkAdminLock, checkPermissionIds, checkRoleName, effectiveOrgRoles, sanitizeTranslations } from '../../apps/api/src/roles.controller';

test('effectiveOrgRoles: an org copy replaces the global role; other orgs are ignored', () => {
  const rows = [
    { id: 'g-admin', organization_id: null, name: 'admin' },
    { id: 'g-manager', organization_id: null, name: 'manager' },
    { id: 'o-manager', organization_id: 'org-1', name: 'manager' },
    { id: 'o-lead', organization_id: 'org-1', name: 'Team lead' },
    { id: 'x-lead', organization_id: 'org-2', name: 'Other org role' },
  ];
  assert.deepEqual(
    effectiveOrgRoles(rows, 'org-1').map((r) => `${r.id}:${r.scope}`),
    ['g-admin:global', 'o-manager:override', 'o-lead:custom'],
  );
});

test('checkPermissionIds accepts catalogue ids only', () => {
  assert.equal(checkPermissionIds(['nav.time:edit:own', 'section.admin.roles:edit:all']), null);
  assert.equal(checkPermissionIds(['nav.time:edit:everyone']), 'unknown-permission');
  assert.equal(checkPermissionIds(['nav.admin:edit:own']), 'unknown-permission'); // org-wide page: only `all`
  assert.equal(checkPermissionIds('nav.time:edit:own'), 'invalid-permissions');
});

test('the admin role keeps Admin settings', () => {
  assert.equal(checkAdminLock('admin', ['nav.admin:edit:all']), null);
  assert.equal(checkAdminLock('admin', ['nav.admin:see:all']), 'admin-role-locked');
  assert.equal(checkAdminLock('manager', []), null);
});

test('checkRoleName: required, at most 64 characters, unique ignoring case', () => {
  assert.equal(checkRoleName('Team lead', ['admin', 'manager']), null);
  assert.equal(checkRoleName('  ', []), 'name-required');
  assert.equal(checkRoleName('x'.repeat(65), []), 'name-too-long');
  assert.equal(checkRoleName('Manager', ['admin', 'manager']), 'name-taken');
});

test('sanitizeTranslations keeps non-empty strings', () => {
  assert.deepEqual(sanitizeTranslations({ de: ' Teamleitung ', fr: '', it: 3 }), { de: 'Teamleitung' });
  assert.deepEqual(sanitizeTranslations(['de']), {});
});


test("a module's role is offered only where its module is on; the core's roles always", () => {
  registerPermissionObjects([{ id: 'nav.roletestapi', kind: 'nav', scopes: ['all'], caption: 'x' }]);
  registerModuleRoles('roletestapi', 'roletestapi', ['nav.roletestapi'], [{ name: 'roletestapi', appointedBy: 'admin', grants: ['nav.roletestapi:edit:all'] }]);
  const list = [{ name: 'member' }, { name: 'roletestapi' }, { name: 'finance' }];
  assert.deepEqual(rolesForModules(list, { roletestapi: true }).map((r) => r.name), ['member', 'roletestapi', 'finance']);
  assert.deepEqual(rolesForModules(list, { roletestapi: false }).map((r) => r.name), ['member', 'finance']);
  assert.deepEqual(rolesForModules(list, {}).map((r) => r.name), ['member', 'finance']);
});

test("a copy remembers the defaults it has seen, beside its other settings", () => {
  assert.deepEqual(withKnownDefaults({ x: 1, knownDefaults: ['z'] }, ['b', 'a', 'b']), { x: 1, knownDefaults: ['a', 'b'] });
  assert.deepEqual(withKnownDefaults(null, []), { knownDefaults: [] });
});

import { allPermissionIds } from '@apensum/shared/permissions';
import { defaultRoleTemplates, roleMatchesTemplate, roleTemplateNamed } from '../../apps/api/src/role-templates';
import { OrgRolesController, RolesController } from '../../apps/api/src/roles.controller';
import { role_permissions, roles } from '../../apps/api/src/db/schema';
import type { DbService } from '../../apps/api/src/db.service';
import type { AuditService } from '../../apps/api/src/audit.service';
import type { VersionsService } from '../../apps/api/src/versions.service';
import type { AuthenticatedRequest } from '../../apps/api/src/jwt.guard';

function sqlText(query: any): string {
  return (query?.queryChunks ?? []).map((c: any) => (Array.isArray(c?.value) ? c.value.join('') : '?')).join('');
}
function sqlParams(query: any): any[] {
  return (query?.queryChunks ?? []).filter((c: any) => !Array.isArray(c?.value));
}

test('defaultRoleTemplates loads Git templates and roleMatchesTemplate compares grants cleanly', async () => {
  const templates = defaultRoleTemplates();
  assert.ok(templates.some((t) => t.name === 'owner'));
  assert.ok(templates.some((t) => t.name === 'admin'));
  const member = roleTemplateNamed('member');
  assert.ok(member);
  assert.ok(roleMatchesTemplate({ description: member.description, translations: member.translations }, member.grants, member));
  // Permissions absent from active catalogue (disabled/uninstalled plugins) are ignored
  const partialCatalogue = new Set(member.grants.slice(0, 2));
  assert.equal(
    roleMatchesTemplate(
      { description: member.description, translations: member.translations },
      [...partialCatalogue],
      member,
      partialCatalogue,
    ),
    true,
  );
  // Altered description or extra permission marks the role as an override
  assert.equal(
    roleMatchesTemplate({ description: 'Edited', translations: member.translations }, member.grants, member),
    false,
  );
  assert.equal(
    roleMatchesTemplate({ description: member.description, translations: member.translations }, [...member.grants, 'nav.admin:edit:all'], member),
    false,
  );

  const list = await new RolesController().list();
  assert.equal(list.some((r) => r.name === 'owner'), false);
  assert.equal(list.some((r) => r.name === 'admin'), true);
});

test('OrgRolesController updates, answers newDefaults, resets from Git template, and removes custom roles', async () => {
  const orgId = '11111111-1111-1111-1111-111111111111';
  const req = { user: { kind: 'local', sub: 'owner-1' } } as unknown as AuthenticatedRequest;
  const tplMember = roleTemplateNamed('member')!;

  const roleRows: Array<{
    id: string;
    organization_id: string;
    name: string;
    description: string | null;
    is_system_role: boolean;
    settings: Record<string, unknown>;
    translations: Record<string, string>;
  }> = [
    {
      id: 'role-member',
      organization_id: orgId,
      name: 'member',
      description: 'Old description',
      is_system_role: true,
      settings: { knownDefaults: tplMember.grants.slice(0, 1) },
      translations: {},
    },
    {
      id: 'role-custom',
      organization_id: orgId,
      name: 'Team Lead',
      description: 'Custom',
      is_system_role: false,
      settings: {},
      translations: {},
    },
  ];
  const grants = new Map<string, string[]>([
    ['role-member', tplMember.grants.slice(0, 1)],
    ['role-custom', ['nav.time:edit:own']],
  ]);
  const inUseRoles = new Set<string>([]);
  const targetRoleId = (id: string) => id;
  let currentSelectTable: unknown = null;
  let lookupRoleId: string | null = null;

  const extractEqRoleId = (expr: any): string | null => {
    const chunks = expr?.queryChunks ?? [];
    for (const c of chunks) {
      if (typeof c === 'string' && (c === 'role-member' || c === 'role-custom')) return c;
      if (c && typeof c === 'object' && 'value' in c && typeof c.value === 'string') return c.value;
      if (c && typeof c === 'object' && 'queryChunks' in c) {
        const inner = extractEqRoleId(c);
        if (inner) return inner;
      }
    }
    return null;
  };

  const fakeTx: any = {
    execute: async (q: any) => {
      const text = sqlText(q);
      const params = sqlParams(q);
      if (text.includes('JOIN membership_roles')) return { rows: [{ name: 'owner' }] };
      if (text.includes('INSERT INTO role_permissions')) {
        const roleId = String(params[0]);
        const perm = String(params[1]);
        const list = grants.get(roleId) ?? [];
        if (!list.includes(perm)) grants.set(roleId, [...list, perm]);
        return { rows: [] };
      }
      if (text.includes('UNION ALL SELECT 1 FROM organization_invitations')) {
        const roleId = String(params[0]);
        return { rows: inUseRoles.has(roleId) ? [{ 1: 1 }] : [] };
      }
      return { rows: [] };
    },
    select: () => ({
      from: (tbl: unknown) => {
        currentSelectTable = tbl;
        return {
          where: async (expr: any) => {
            lookupRoleId = extractEqRoleId(expr);
            if (currentSelectTable === roles) {
              if (lookupRoleId) return roleRows.filter((r) => r.id === targetRoleId(lookupRoleId!));
              return roleRows;
            }
            if (currentSelectTable === role_permissions && lookupRoleId) {
              return (grants.get(lookupRoleId) ?? []).map((permission_id) => ({ role_id: lookupRoleId, permission_id }));
            }
            return [];
          },
        };
      },
    }),
    update: () => ({
      set: (patch: Record<string, unknown>) => ({
        where: async (expr: any) => {
          const rid = extractEqRoleId(expr);
          const row = roleRows.find((r) => r.id === rid);
          if (row) Object.assign(row, patch);
        },
      }),
    }),
    delete: (tbl: unknown) => ({
      where: async (expr: any) => {
        const rid = extractEqRoleId(expr);
        if (tbl === role_permissions && rid) grants.set(rid, []);
        if (tbl === roles && rid) {
          const idx = roleRows.findIndex((r) => r.id === rid);
          if (idx >= 0) roleRows.splice(idx, 1);
        }
      },
    }),
    insert: (tbl: unknown) => ({
      values: async (vals: Array<{ role_id: string; permission_id: string }>) => {
        if (tbl === role_permissions) {
          for (const v of vals) {
            const list = grants.get(v.role_id) ?? [];
            if (!list.includes(v.permission_id)) grants.set(v.role_id, [...list, v.permission_id]);
          }
        }
      },
    }),
  };

  const dbService = { getDb: () => fakeTx, withOrg: (_o: string, fn: (t: any) => any) => fn(fakeTx) } as unknown as DbService;
  const audit = { record: async () => {} } as unknown as AuditService;
  const versions = { record: async () => {} } as unknown as VersionsService;
  const ctrl = new OrgRolesController(dbService, audit, versions);

  // Reject global scope edits and system role renames
  assert.deepEqual(await ctrl.update(orgId, 'role-member', { scope: 'global' }, req), { ok: false, error: 'forbidden' });
  assert.deepEqual(await ctrl.update(orgId, 'role-member', { name: 'renamed' }, req), { ok: false, error: 'system-role-name-locked' });

  // Custom role updates cleanly
  assert.deepEqual(
    await ctrl.update(orgId, 'role-custom', { name: 'Squad Lead', description: 'Leads squad', permissions: ['nav.time:see:own'] }, req),
    { ok: true, id: 'role-custom' },
  );
  assert.equal(roleRows.find((r) => r.id === 'role-custom')?.name, 'Squad Lead');
  assert.deepEqual(grants.get('role-custom'), ['nav.time:see:own']);

  // Answer unseen template defaults (take)
  const catalogue = new Set(allPermissionIds());
  const activeDefaults = tplMember.grants.filter((g) => catalogue.has(g));
  const unseenGrant = activeDefaults.find((g) => !(grants.get('role-member') ?? []).includes(g))!;
  const answered = await ctrl.answerNewDefaults(orgId, 'role-member', { take: true, ids: [unseenGrant] }, req);
  assert.deepEqual(answered, { ok: true, taken: [unseenGrant] });
  assert.ok((grants.get('role-member') ?? []).includes(unseenGrant));

  // Reset restores Git template description, translations, and all template grants
  assert.deepEqual(await ctrl.reset(orgId, 'role-member', req), { ok: true, id: 'role-member' });
  const resetRow = roleRows.find((r) => r.id === 'role-member')!;
  assert.equal(roleMatchesTemplate(resetRow, grants.get('role-member') ?? [], tplMember), true);

  // System role cannot be deleted; custom role deleted when not in use
  assert.deepEqual(await ctrl.remove(orgId, 'role-member', req), { ok: false, error: 'use-reset' });
  inUseRoles.add('role-custom');
  assert.deepEqual(await ctrl.remove(orgId, 'role-custom', req), { ok: false, error: 'role-in-use' });
  inUseRoles.delete('role-custom');
  assert.deepEqual(await ctrl.remove(orgId, 'role-custom', req), { ok: true });
  assert.equal(roleRows.some((r) => r.id === 'role-custom'), false);
});
