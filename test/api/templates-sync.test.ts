import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { MODULE_GRANTS, registerModuleGrants, registerPermissionObjects } from '@apensum/shared/permissions';
import { defaultRoleTemplates, templateGrantsToAdd, type RoleTemplate } from '../../apps/api/src/role-templates';
import { defaultStaticDataTemplates, registerStaticDataTemplates, templateForCountry } from '../../apps/api/src/static-data-templates';

registerPermissionObjects([{ id: 'nav.tplsync', kind: 'nav', scopes: ['all', 'own'], caption: 'nav.tplsync' }]);

test('a plugin grants its own objects to the core roles, never owner nor a foreign object', () => {
  registerModuleGrants('tplsync', ['nav.tplsync'], { hr: ['nav.tplsync:edit:all'], member: ['nav.tplsync:see:own'] });
  assert.deepEqual(MODULE_GRANTS.hr.filter((g) => g.startsWith('nav.tplsync')), ['nav.tplsync:edit:all']);
  // The core's role templates carry them (the Roles page, a new organization, the sync).
  assert.ok(defaultRoleTemplates().find((r) => r.name === 'hr')?.grants.includes('nav.tplsync:edit:all'));
  assert.throws(() => registerModuleGrants('tplsync', ['nav.tplsync'], { owner: ['nav.tplsync:see:all'] }), /other than owner/);
  assert.throws(() => registerModuleGrants('tplsync', ['nav.tplsync'], { tplsync_x: ['nav.tplsync:see:all'] }), /core's roles/);
  assert.throws(() => registerModuleGrants('tplsync', ['nav.tplsync'], { hr: ['nav.customers:see:all'] }), /not one of the plugin's/);
  assert.throws(() => registerModuleGrants('tplsync', ['nav.tplsync'], { hr: ['nav.tplsync:see:reports'] }), /not in the catalogue/);
});

test('a role nobody changed gets what its template gained; a changed one is only offered it', () => {
  const tpl: RoleTemplate = { name: 'hr', description: null, is_system_role: true, settings: {}, translations: {}, grants: ['a:see:all', 'b:see:all', 'c:see:all'] };
  const catalogue = new Set(['a:see:all', 'b:see:all', 'c:see:all', 'x:see:all']);
  // As the template last was (knownDefaults): the new grant c is added.
  assert.deepEqual(templateGrantsToAdd(['a:see:all', 'b:see:all'], ['a:see:all', 'b:see:all'], tpl, catalogue), ['c:see:all']);
  // Known defaults outside the catalogue (a plugin no longer installed) do not count as a change.
  assert.deepEqual(templateGrantsToAdd(['a:see:all', 'b:see:all'], ['a:see:all', 'b:see:all', 'gone:see:all'], tpl, catalogue), ['c:see:all']);
  // An owner took b away, or gave x: left alone (the Roles page offers c).
  assert.equal(templateGrantsToAdd(['a:see:all'], ['a:see:all', 'b:see:all'], tpl, catalogue), null);
  assert.equal(templateGrantsToAdd(['a:see:all', 'b:see:all', 'x:see:all'], ['a:see:all', 'b:see:all'], tpl, catalogue), null);
  // A seed's role (no knownDefaults): the template beside its own grants.
  assert.deepEqual(templateGrantsToAdd([], undefined, tpl, catalogue), ['a:see:all', 'b:see:all', 'c:see:all']);
  assert.deepEqual(templateGrantsToAdd(['x:see:all', 'a:see:all'], undefined, tpl, catalogue), ['b:see:all', 'c:see:all']);
  // Up to date: nothing.
  assert.deepEqual(templateGrantsToAdd(tpl.grants, tpl.grants, tpl, catalogue), []);
});

test("a plugin's static data lists join the core's, under its own entity only", () => {
  const before = defaultStaticDataTemplates().length;
  registerStaticDataTemplates('tplsync', ['tplsync'], [{ entity: 'tplsync', enum_name: 'kind', values: { a: {} }, translation: { en: { a: 'A' } } }]);
  const after = defaultStaticDataTemplates();
  assert.equal(after.length, before + 1);
  assert.deepEqual(after.find((t) => t.entity === 'tplsync')?.values, { a: {} });
  assert.throws(() => registerStaticDataTemplates('tplsync2', ['tplsync2'], [{ entity: 'users', enum_name: 'genders', values: {} }]), /entity users is not tplsync2/);
  assert.throws(() => registerStaticDataTemplates('tplsync2', ['tplsync', 'tplsync2'], [{ entity: 'tplsync', enum_name: 'kind', values: {} }]), /exists already/);
  assert.throws(() => registerStaticDataTemplates('tplsync2', ['tplsync2'], { entity: 'tplsync2' }), /must hold a list/);
});

test('a list with values per country: the country\'s own, else the default\'s, with the same keys', () => {
  const tpl = { entity: 'demo', enum_name: 'rate', values: { '2000-01-01': '0.70' }, translation: {}, description: {}, dialog_width: null, countries: { DE: { '2000-01-01': '0.30' } } };
  assert.deepEqual(templateForCountry(tpl, 'DE').values, { '2000-01-01': '0.30' });
  assert.equal(templateForCountry(tpl, 'CH'), tpl);
  for (const t of defaultStaticDataTemplates()) {
    for (const v of Object.values(t.countries ?? {})) assert.deepEqual(Object.keys(v).sort(), Object.keys(t.values).sort(), `${t.entity}/${t.enum_name}`);
  }
});
