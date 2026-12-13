import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanEntry, cleanFields, cleanListSettings, cleanValue, LIST_TEMPLATES, mayAddEntries, mayChangeEntry, mayChangeList, maySeeList, newFieldKey } from './lists.ts';

const books = { fields: [
  { key: 'author', label: 'Autor', type: 'text', required: true },
  { key: 'year', label: 'Jahr', type: 'number' },
  { key: 'state', label: 'Zustand', type: 'choice', options: ['neu', 'gut'] },
  { key: 'read', label: 'Gelesen', type: 'checkbox' },
  { key: 'until', label: 'Bis', type: 'date' },
  { key: 'url', label: 'Link', type: 'link' },
], categories: ['Roman', 'Sachbuch'] };

test('a list\'s settings: a name is needed; unknown icon and who adds fall back; fields and categories are checked', () => {
  assert.deepEqual(cleanListSettings({ name: '  ' }), { ok: false, error: 'name-required' });
  const ok = cleanListSettings({ name: ' Bücher ', icon: 'nope', entriesBy: 'x', categories: ['Roman', 'roman', 'Sachbuch'], functions: { check: true, other: 1 } });
  assert.equal(ok.ok, true);
  assert.equal(ok.value.name, 'Bücher');
  assert.equal(ok.value.icon, 'checklist');
  assert.equal(ok.value.entriesBy, 'viewers');
  assert.deepEqual(ok.value.categories, ['Roman', 'Sachbuch']);
  assert.deepEqual(ok.value.functions, { check: true });
  assert.deepEqual(cleanListSettings({ name: 'x', fields: [{ key: 'a', label: 'A', type: 'text' }, { key: 'a', label: 'B', type: 'text' }] }), { ok: false, error: 'invalid-list-fields' });
  assert.deepEqual(cleanListSettings({ name: 'x', categories: [''] }), { ok: false, error: 'invalid-list-categories' });
});

test('fields: a key, a label and a known type; a choice needs its options', () => {
  assert.deepEqual(cleanFields([{ key: 'f1', label: 'Menge', type: 'number', required: true }]), [{ key: 'f1', label: 'Menge', type: 'number', required: true }]);
  assert.equal(cleanFields([{ key: 'f1', label: 'X', type: 'choice' }]), null);
  assert.equal(cleanFields([{ key: '1x', label: 'X', type: 'text' }]), null);
  assert.equal(cleanFields([{ key: 'f1', label: 'X', type: 'html' }]), null);
  assert.equal(newFieldKey([{ key: 'f1' }, { key: 'f3' }]), 'f2');
});

test('values: each type keeps what fits and refuses the rest; empty is no value', () => {
  const f = (type, extra = {}) => ({ key: 'k', label: 'K', type, ...extra });
  assert.equal(cleanValue(f('number'), '12.5'), 12.5);
  assert.equal(cleanValue(f('number'), 'zwölf'), null);
  assert.equal(cleanValue(f('date'), '2026-12-13'), '2026-12-13');
  assert.equal(cleanValue(f('date'), '13.12.2026'), null);
  assert.equal(cleanValue(f('checkbox'), true), true);
  assert.equal(cleanValue(f('checkbox'), false), undefined);
  assert.equal(cleanValue(f('choice', { options: ['a'] }), 'b'), null);
  assert.equal(cleanValue(f('link'), 'https://example.org/x'), 'https://example.org/x');
  assert.equal(cleanValue(f('link'), 'javascript:alert(1)'), null);
  assert.equal(cleanValue(f('text'), '   '), undefined);
  assert.equal(cleanValue(f('text'), ''), undefined);
});

test('an entry: a title, a known category, its fields\' values; a required field must be there', () => {
  assert.deepEqual(cleanEntry(books, { title: '' }), { ok: false, error: 'list-title-required' });
  assert.deepEqual(cleanEntry(books, { title: 'Momo' }), { ok: false, error: 'list-value-required', field: 'author' });
  assert.deepEqual(cleanEntry(books, { title: 'Momo', category: 'Krimi', values: { author: 'Ende' } }), { ok: false, error: 'invalid-list-category' });
  assert.deepEqual(cleanEntry(books, { title: 'Momo', values: { author: 'Ende', year: 'x' } }), { ok: false, error: 'invalid-list-value', field: 'year' });
  const ok = cleanEntry(books, { title: ' Momo ', category: 'Roman', values: { author: 'Michael Ende', year: 1973, read: false, other: 'dropped' } });
  assert.deepEqual(ok, { ok: true, value: { title: 'Momo', body: '', category: 'Roman', values: { author: 'Michael Ende', year: 1973 }, status: null } });
});

test('who sees and changes: a private list only its owner; a shared one its audience and who manages lists', () => {
  const member = { see: true, use: true, manage: false };
  const guest = { see: true, use: false, manage: false };
  const admin = { see: true, use: true, manage: true };
  const priv = { ownerUserId: 'u1', departmentIds: [], entriesBy: 'viewers' };
  const shared = { ownerUserId: null, departmentIds: ['d1'], entriesBy: 'viewers' };
  const closed = { ...shared, entriesBy: 'managers' };
  assert.equal(maySeeList(member, priv, 'u1', true), true);
  assert.equal(maySeeList(admin, priv, 'u2', true), false, 'not even who manages lists sees a private one');
  assert.equal(maySeeList(member, shared, 'u2', false), false);
  assert.equal(maySeeList(admin, shared, 'u2', false), true);
  assert.equal(mayAddEntries(member, shared, 'u2', true), true);
  assert.equal(mayAddEntries(guest, shared, 'u2', true), false, 'a guest only sees');
  assert.equal(mayAddEntries(member, closed, 'u2', true), false);
  assert.equal(mayAddEntries(admin, closed, 'u2', false), true);
  assert.equal(mayChangeList(member, shared, 'u2'), false);
  assert.equal(mayChangeList(member, priv, 'u1'), true);
  assert.equal(mayChangeEntry(member, shared, 'u2', true, 'u2'), true, 'its author');
  assert.equal(mayChangeEntry(member, shared, 'u2', true, 'u3'), false);
  assert.equal(mayChangeEntry(member, closed, 'u2', true, 'u2'), false, 'no longer adding, no longer changing');
});

test('every template is a valid list', () => {
  for (const tpl of LIST_TEMPLATES) {
    const r = cleanListSettings({ name: tpl.id, icon: tpl.icon, fields: tpl.fields, categories: tpl.categories.length ? tpl.categories : [], functions: tpl.functions, entriesBy: tpl.entriesBy });
    assert.equal(r.ok, true, tpl.id);
    assert.equal(r.value.icon, tpl.icon);
  }
});

test('functions: statuses, expiry and contact are checked (no lending: that is HR\'s)', async () => {
  const { cleanFunctions } = await import('./lists.ts');
  assert.deepEqual(cleanFunctions({ contact: true, lending: true, statuses: ['frei', 'Frei', 'weg'], expiryDays: 30, x: 1 }), { contact: true, statuses: ['frei', 'weg'], expiryDays: 30 });
  assert.equal(cleanFunctions({ expiryDays: 0 }), null);
  assert.equal(cleanFunctions({ expiryDays: 1.5 }), null);
  assert.equal(cleanFunctions({ statuses: [''] }), null);
  assert.deepEqual(cleanFunctions({ statuses: [] }), {});
  assert.deepEqual(cleanListSettings({ name: 'x', functions: { expiryDays: 999 } }), { ok: false, error: 'invalid-list-functions' });
});

test('an entry takes one of the list\'s statuses, the first when none is given', () => {
  const market = { fields: [], categories: [], functions: { statuses: ['frei', 'reserviert'] } };
  assert.equal(cleanEntry(market, { title: 'Velo' }).value.status, 'frei');
  assert.equal(cleanEntry(market, { title: 'Velo', status: 'reserviert' }).value.status, 'reserviert');
  assert.deepEqual(cleanEntry(market, { title: 'Velo', status: 'weg' }), { ok: false, error: 'invalid-list-status' });
  assert.equal(cleanEntry({ fields: [], categories: [] }, { title: 'Velo', status: 'frei' }).value.status, null);
});

test('interest follows the list and the entry', async () => {
  const { mayShowInterest } = await import('./lists.ts');
  const member = { see: true, use: true, manage: false };
  const guest = { see: true, use: false, manage: false };
  const market = { ownerUserId: null, departmentIds: [], entriesBy: 'viewers', functions: { contact: true } };
  assert.equal(mayShowInterest(member, market, 'u1', true, 'u2'), true);
  assert.equal(mayShowInterest(member, market, 'u1', true, 'u1'), false, 'not on one\'s own entry');
  assert.equal(mayShowInterest(member, market, 'u1', true, null), false, 'not without an author');
  assert.equal(mayShowInterest(guest, market, 'u1', true, 'u2'), false);
  assert.equal(mayShowInterest(member, { ...market, functions: {} }, 'u1', true, 'u2'), false);
});

