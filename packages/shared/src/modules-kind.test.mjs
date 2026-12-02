import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODULES, modulesForKind } from './modules.ts';

const plugin = (id, licensed = false) => ({ id, caption: `modules.${id}`, defaultEnabled: !licensed, objects: [], ...(licensed ? { licensed: true } : {}) });
const catalogue = [...MODULES, plugin('billing', true), plugin('expenses'), plugin('notes'), plugin('roster', true)];

test('a club switches off time recording, customers, flows, reports and the add-ons, and keeps news, notes, the shift plan', () => {
  const club = modulesForKind('club', catalogue);
  for (const off of ['workTime', 'absences', 'projectTime', 'customers', 'flows', 'reports', 'billing', 'expenses']) assert.equal(club[off], false, off);
  for (const on of ['news', 'events', 'notes', 'roster']) assert.equal(club[on], true, on);
});

test("a company switches the core's parts on and leaves the add-ons as they are", () => {
  const company = modulesForKind('company', catalogue);
  for (const on of ['workTime', 'absences', 'projectTime', 'customers', 'flows', 'reports', 'news']) assert.equal(company[on], true, on);
  for (const left of ['billing', 'expenses', 'notes', 'roster']) assert.equal(left in company, false, left);
});

test('only modules of the catalogue are set', () => {
  assert.deepEqual(Object.keys(modulesForKind('club', [plugin('news')])), ['news']);
});

test('becoming a club remembers the modules; becoming a company again brings them back', async () => {
  const { switchKind } = await import('./modules.ts');
  const before = { workTime: true, absences: true, projectTime: true, customers: true, flows: true, reports: true, news: true, events: false, billing: true, expenses: true, notes: true, roster: true };
  const club = switchKind('club', { kind: 'company', modules: before, before: null }, catalogue, ['billing', 'roster']);
  assert.equal(club.modules.billing, false);
  assert.equal(club.modules.workTime, false);
  assert.equal(club.modules.roster, true);
  assert.deepEqual(club.before, before);
  // Setting "club" again keeps what was remembered.
  assert.deepEqual(switchKind('club', { kind: 'club', modules: club.modules, before: club.before }, catalogue, ['billing', 'roster']).before, before);
  const company = switchKind('company', { kind: 'club', modules: club.modules, before: club.before }, catalogue, ['billing', 'roster']);
  assert.deepEqual(company.modules, before);
  assert.equal(company.before, null);
});

test('a licensed module goes on only with its license', async () => {
  const { switchKind } = await import('./modules.ts');
  // The shift plan (licensed) without a license stays off for a club, as billing remembered on.
  const club = switchKind('club', { kind: 'company', modules: { roster: false }, before: null }, catalogue, []);
  assert.equal(club.modules.roster, undefined);
  const company = switchKind('company', { kind: 'club', modules: {}, before: { billing: true } }, catalogue, []);
  assert.equal(company.modules.billing, undefined);
});
