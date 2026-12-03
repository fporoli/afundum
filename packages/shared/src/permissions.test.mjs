import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BASICDATA_FORM } from './fields.ts';
import {
  NAV_OBJECTS, PERMISSION_OBJECTS, PLUGIN_SECTION_OBJECTS, SECTION_OBJECTS, allPermissionIds, parsePermissionId, permissionObject, registerPermissionObjects,
} from './permissions.ts';

test('object ids are unique and well-formed', () => {
  const ids = PERMISSION_OBJECTS.map((o) => o.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const o of PERMISSION_OBJECTS) assert.match(o.id, o.kind === 'nav' ? /^nav\.\w+$/ : /^section\.\w+\.\w+$/);
});

test('every catalogue id parses and fits permissions.id (varchar 64)', () => {
  for (const id of allPermissionIds()) {
    assert.ok(parsePermissionId(id), id);
    assert.ok(id.length <= 64, id);
  }
});

test('basic-data sections match the form groups, and their parents are navbar entries', () => {
  const navIds = new Set(NAV_OBJECTS.map((o) => o.id));
  const groups = BASICDATA_FORM.groups.map((g) => `section.basicdata.${g.key}`);
  assert.deepEqual(SECTION_OBJECTS.map((o) => o.id).sort(), groups.sort());
  for (const o of SECTION_OBJECTS) assert.ok(o.id.startsWith('section.basicdata.'), o.id);
  for (const o of SECTION_OBJECTS) {
    assert.ok(navIds.has(o.parent.own) && navIds.has(o.parent.others), o.id);
  }
});

test('a plugin adds its objects to the catalogue; a clash with an existing object is refused', () => {
  const object = { id: 'nav.pluginTest', kind: 'nav', scopes: ['own', 'all'], caption: 'nav.pluginTest' };
  registerPermissionObjects([object]);
  registerPermissionObjects([object]); // the same again: no-op
  assert.equal(PERMISSION_OBJECTS.filter((o) => o.id === 'nav.pluginTest').length, 1);
  assert.ok(NAV_OBJECTS.some((o) => o.id === 'nav.pluginTest'));
  assert.ok(allPermissionIds().includes('nav.pluginTest:edit:all'));
  assert.equal(permissionObject('nav.pluginTest')?.caption, 'nav.pluginTest');
  assert.throws(() => registerPermissionObjects([{ ...object, scopes: ['all'] }]), /already defined/);
  assert.throws(() => registerPermissionObjects([{ id: 'nav.time', kind: 'nav', scopes: ['all'], caption: 'x' }]), /already defined/);
  assert.throws(() => registerPermissionObjects([{ id: 'nav.bad', kind: 'nav', scopes: ['everyone'], caption: 'x' }]), /scopes/);
  assert.throws(() => registerPermissionObjects([{ id: 'section.plugin.x', kind: 'section', scopes: ['all'], caption: 'x' }]), /parent/);
  registerPermissionObjects([{ id: 'section.pluginTest.notes', kind: 'section', scopes: ['all'], caption: 'x', parent: { own: 'nav.pluginTest', others: 'nav.pluginTest' } }]);
  assert.ok(PLUGIN_SECTION_OBJECTS.some((o) => o.id === 'section.pluginTest.notes'));
});

test("a plugin's object may give the owner its own grant on all; nothing else does", async () => {
  const { registerPermissionObjects, ownerPermissions, OWNER_PERMISSIONS } = await import('./permissions.ts');
  assert.deepEqual(ownerPermissions().slice(0, OWNER_PERMISSIONS.length), [...OWNER_PERMISSIONS]);
  registerPermissionObjects([{ id: 'section.ownertest.register', kind: 'section', scopes: ['all'], caption: 'x', parent: { own: 'nav.admin', others: 'nav.admin' }, owner: ['see', 'edit'] }]);
  assert.ok(ownerPermissions().includes('section.ownertest.register:see:all'));
  assert.ok(ownerPermissions().includes('section.ownertest.register:edit:all'));
  assert.throws(() => registerPermissionObjects([{ id: 'section.ownertest.bad', kind: 'section', scopes: ['own'], caption: 'x', parent: { own: 'nav.admin', others: 'nav.admin' }, owner: ['see'] }]), /scope all/);
  assert.throws(() => registerPermissionObjects([{ id: 'section.ownertest.bad2', kind: 'section', scopes: ['all'], caption: 'x', parent: { own: 'nav.admin', others: 'nav.admin' }, owner: ['delete'] }]), /owner must be/);
});

test("a module's role holds its module's grants and a few of the core's; an admin hands it out only when it reaches no one", async () => {
  const { registerPermissionObjects, registerModuleRoles, MODULE_ROLES, moduleOfRole, ownerAppoints } = await import('./permissions.ts');
  registerPermissionObjects([
    { id: 'nav.roletest', kind: 'nav', scopes: ['all'], caption: 'x' },
    { id: 'nav.roletestPeople', kind: 'nav', scopes: ['own', 'reports', 'all'], caption: 'x' },
  ]);
  const own = ['nav.roletest', 'nav.roletestPeople'];
  registerModuleRoles('roletest', 'roletest', own, [{ name: 'roletest', appointedBy: 'admin', grants: ['nav.roletest:edit:all', 'nav.customers:see:all'] }]);
  registerModuleRoles('roletest', 'roletest', own, [{ name: 'roletest', appointedBy: 'admin', grants: ['nav.customers:see:all', 'nav.roletest:edit:all'] }]); // again: no-op
  assert.equal(MODULE_ROLES.filter((r) => r.name === 'roletest').length, 1);
  assert.equal(moduleOfRole('roletest'), 'roletest');
  assert.equal(ownerAppoints('roletest'), false);
  registerModuleRoles('roletest', 'roletest', own, [{ name: 'roletest_people', appointedBy: 'owner', grants: ['nav.roletestPeople:edit:own'] }]);
  assert.equal(ownerAppoints('roletest_people'), true);
  const bad = (role, re) => assert.throws(() => registerModuleRoles('roletest', 'roletest', own, [role]), re);
  bad({ name: 'roletest_x', appointedBy: 'admin', grants: ['nav.roletestPeople:see:all'] }, /only an owner/);
  bad({ name: 'roletest_x', appointedBy: 'owner', grants: ['nav.users:see:all'] }, /neither the plugin's/);
  bad({ name: 'roletest_x', appointedBy: 'owner', grants: ['nav.roletest:see:own'] }, /not in the catalogue/);
  bad({ name: 'other', appointedBy: 'owner', grants: ['nav.roletest:see:all'] }, /starts with the plugin's id/);
  bad({ name: 'roletest', appointedBy: 'owner', grants: ['nav.roletest:see:all'] }, /already defined/);
  bad({ name: 'roletest_x', appointedBy: 'hr', grants: ['nav.roletest:see:all'] }, /appointedBy/);
  bad({ name: 'roletest_x', appointedBy: 'owner', grants: [] }, /grants are required/);
  assert.throws(() => registerModuleRoles('admin', undefined, [], [{ name: 'admin', appointedBy: 'owner', grants: ['nav.customers:see:all'] }]), /core's/);
});

test("a role's copy is told only of default grants it has neither held nor been shown", async () => {
  const { newDefaults } = await import('./permissions.ts');
  assert.deepEqual(newDefaults(['a', 'b', 'c', 'd'], ['a'], ['b']), ['c', 'd']);
  assert.deepEqual(newDefaults(['a', 'b'], [], undefined), []);
  assert.deepEqual(newDefaults(['b', 'a', 'a'], [], []), ['a', 'b']);
});
