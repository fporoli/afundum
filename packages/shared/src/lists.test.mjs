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
  assert.deepEqual(ok, { ok: true, value: { title: 'Momo', body: '', category: 'Roman', values: { author: 'Michael Ende', year: 1973 }, status: null, quantity: null, place: null, keeperUserId: null, keeperRef: null, keeperName: null } });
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


test('stock: a quantity, one of the list\'s places, a keeper (a person or a name); only in a list with stock', () => {
  const inv = { fields: [], categories: [], functions: { stock: true, places: ['Materialraum', 'Clubhaus'] } };
  const ok = cleanEntry(inv, { title: 'Bälle', quantity: '12', place: 'Clubhaus', keeperName: ' Hans ' });
  assert.equal(ok.value.quantity, 12);
  assert.equal(ok.value.place, 'Clubhaus');
  assert.equal(ok.value.keeperName, 'Hans');
  assert.deepEqual(cleanEntry(inv, { title: 'x', quantity: -1 }), { ok: false, error: 'invalid-list-quantity' });
  assert.deepEqual(cleanEntry(inv, { title: 'x', place: 'Keller' }), { ok: false, error: 'invalid-list-place' });
  assert.deepEqual(cleanEntry(inv, { title: 'x', keeperUserId: 'nope' }), { ok: false, error: 'invalid-list-keeper' });
  const plain = cleanEntry({ fields: [], categories: [] }, { title: 'x', quantity: 5, place: 'Clubhaus' });
  assert.equal(plain.value.quantity, null);
  assert.equal(plain.value.place, null);
});

test('settings: places, numbering with a prefix, a number field per piece', async () => {
  const { cleanFunctions } = await import('./lists.ts');
  const ok = cleanListSettings({ name: 'Inventar', functions: { stock: true, places: ['Clubhaus', 'clubhaus', 'Halle'], numbering: true, numberPrefix: 'INV-' },
    fields: [{ key: 'v', label: 'Wert', type: 'number', perPiece: true }, { key: 't', label: 'Notiz', type: 'text', perPiece: true }] });
  assert.deepEqual(ok.value.functions, { stock: true, places: ['Clubhaus', 'Halle'], numbering: true, numberPrefix: 'INV-' });
  assert.deepEqual(cleanFunctions({ places: ['Halle'] }), {}, 'places only with stock');
  assert.equal(ok.value.fields[0].perPiece, true);
  assert.equal(ok.value.fields[1].perPiece, undefined, 'only a number is per piece');
  assert.equal(cleanFunctions({ numbering: true, numberPrefix: 'A-VERY-LONG-PREFIX' }), null);
  assert.deepEqual(cleanFunctions({ numberPrefix: 'X' }), {}, 'a prefix needs numbering');
});

test('an entry\'s number with and without a prefix', async () => {
  const { entryNumber } = await import('./lists.ts');
  assert.equal(entryNumber({ numbering: true, numberPrefix: 'INV-' }, 42), 'INV-0042');
  assert.equal(entryNumber({ numbering: true }, 42), '42');
  assert.equal(entryNumber({}, 42), '');
  assert.equal(entryNumber({ numbering: true }, null), '');
});

test('totals by category: entries, pieces, number fields (per piece times the quantity)', async () => {
  const { listTotals } = await import('./lists.ts');
  const list = { fields: [{ key: 'v', label: 'Wert', type: 'number', perPiece: true }, { key: 'p', label: 'Preis total', type: 'number' }], categories: ['Bälle', 'Fest'], functions: { stock: true } };
  const rows = listTotals(list, [
    { category: 'Bälle', quantity: 12, values: { v: 25, p: 300 } },
    { category: 'Bälle', quantity: 3, values: { v: 10 } },
    { category: null, quantity: 1, values: { p: 99.5 } },
  ]);
  assert.deepEqual(rows.map((r) => r.category), ['Bälle', null, null]);
  assert.deepEqual(rows[0], { category: 'Bälle', entries: 2, quantity: 15, sums: { v: 330, p: 300 } });
  assert.deepEqual(rows[2], { category: null, total: true, entries: 3, quantity: 16, sums: { v: 330, p: 399.5 } });
  const noStock = listTotals({ ...list, functions: {} }, [{ category: 'Fest', quantity: 4, values: { v: 7 } }]);
  assert.deepEqual(noStock[0].sums, { v: 7, p: 0 }, 'without stock a value counts once');
});

test('import: numbers and days as spreadsheets write them, categories and places by name, new ones collected', async () => {
  const { importEntries, importNumber, importDay, guessImportTarget } = await import('./lists.ts');
  assert.equal(importNumber("1'234.50"), 1234.5);
  assert.equal(importNumber('1 234,5'), 1234.5);
  assert.equal(importNumber('1.234,5'), 1234.5);
  assert.equal(importNumber('1,234.5'), 1234.5);
  assert.equal(importNumber('abc'), null);
  assert.equal(importDay('31.12.26'), '2026-12-31');
  assert.equal(importDay('2026-02-30'), null);
  const list = { fields: [{ key: 'v', label: 'Wert', type: 'number' }, { key: 'z', label: 'Zustand', type: 'choice', options: ['gut', 'defekt'] }, { key: 'k', label: 'Gekauft', type: 'date' }],
    categories: ['Bälle'], functions: { stock: true, places: ['Clubhaus'] } };
  assert.equal(guessImportTarget(' wert ', list, {}), 'f.v');
  assert.equal(guessImportTarget('Wert (CHF)', list, {}), 'f.v');
  assert.equal(guessImportTarget('Wert', { ...list, fields: [{ key: 'w', label: 'Wert (CHF)', type: 'number' }] }, {}), 'f.w');
  assert.equal(guessImportTarget('Anzahl', list, { quantity: ['Anzahl'] }), 'quantity');
  assert.equal(guessImportTarget('Anzahl', { ...list, functions: {} }, { quantity: ['Anzahl'] }), '');
  const r = importEntries(list, [['Ball', 'bälle', "1'200", 'GUT', '12', 'Halle', '1.3.2025'], ['', '', '', '', '', '', ''], ['Pavillon', 'Fest', '', '', 'x', 'clubhaus', '']],
    ['title', 'category', 'f.v', 'f.z', 'quantity', 'place', 'f.k']);
  assert.equal(r.entries.length, 2);
  assert.deepEqual(r.entries[0], { values: { v: 1200, z: 'gut', k: '2025-03-01' }, title: 'Ball', category: 'Bälle', quantity: 12, place: 'Halle' });
  assert.equal(r.entries[1].place, 'Clubhaus');
  assert.equal(r.entries[1].quantity, 'x', 'what is no number stays, so the API names the row');
  assert.deepEqual(r.newCategories, ['Fest']);
  assert.deepEqual(r.newPlaces, ['Halle']);
});

test('the stored stock: only what is set; a person as keeper wins over a name', async () => {
  const { stockOf } = await import('./lists.ts');
  assert.equal(stockOf({ quantity: null, place: null, keeperUserId: null, keeperName: null }), null);
  assert.deepEqual(stockOf({ quantity: 0, place: 'Halle', keeperUserId: null, keeperName: 'Hans' }), { quantity: 0, place: 'Halle', keeperName: 'Hans' });
  assert.deepEqual(stockOf({ quantity: null, place: null, keeperUserId: 'u1', keeperName: 'Hans' }), { keeperUserId: 'u1' });
  assert.deepEqual(stockOf({ quantity: 2, place: null, keeperUserId: null, keeperRef: 'club:p1', keeperName: 'Ueli S' }), { quantity: 2, keeperRef: 'club:p1', keeperName: 'Ueli S' });
});

test('a keeper a module knows: <module>:<uuid>, with the name as it was; anything else refused', () => {
  const inv = { fields: [], categories: [], functions: { stock: true } };
  const id = '11111111-2222-3333-4444-555555555555';
  const ok = cleanEntry(inv, { title: 'Grill', keeperRef: `Club:${id.toUpperCase()}`, keeperName: 'Familie Brunner' });
  assert.equal(ok.value.keeperRef, `club:${id}`);
  assert.equal(ok.value.keeperName, 'Familie Brunner');
  assert.equal(ok.value.keeperUserId, null);
  for (const bad of ['club', `:${id}`, 'club:nope', `club:${id}x`, `a b:${id}`]) {
    assert.deepEqual(cleanEntry(inv, { title: 'x', keeperRef: bad }), { ok: false, error: 'invalid-list-keeper' }, bad);
  }
});

test('the website: on with what it shows, only parts the list has; nothing unknown', async () => {
  const fields = [{ key: 'v', label: 'Wert', type: 'number' }, { key: 'z', label: 'Zustand', type: 'text' }];
  const on = (functions, f = fields) => cleanListSettings({ name: 'Material', fields: f, functions });
  let r = on({ website: true, websiteShows: ['text', 'photo', 'field:v', 'field:gone', 'quantity', 'number', 'status'] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.value.functions, { website: true, websiteShows: ['text', 'photo', 'field:v'] });
  r = on({ website: true, stock: true, numbering: true, statuses: ['frei'], websiteShows: ['quantity', 'place', 'number', 'status', 'quantity'] });
  assert.deepEqual(r.value.functions.websiteShows, ['quantity', 'place', 'number', 'status']);
  r = on({ website: true, websiteShows: ['field:z'] }, [{ key: 'v', label: 'Wert', type: 'number' }]);
  assert.deepEqual(r.value.functions, { website: true });
  assert.deepEqual(on({ websiteShows: ['text'] }).value.functions, {});
  assert.equal(on({ website: true, websiteShows: ['keeper'] }).ok, false);
  assert.equal(on({ website: true, websiteShows: 'text' }).ok, false);
});
