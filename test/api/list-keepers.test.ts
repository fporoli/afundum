import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearListKeepers, listKeeperGroups, listKeeperNames, registerListKeepers } from '../../apps/api/src/list-keepers';
import { inventoryPdf, inventoryLang } from '../../apps/api/src/list-inventory-pdf';
import type { Db } from '../../apps/api/src/db.service';

/** A database that answers the modules' query (modulesOf) with these modules chosen, each licensed. */
function dbWith(modules: Record<string, boolean>): Db {
  return { execute: async () => ({ rows: [{ modules, licenses: Object.keys(modules) }] }) } as unknown as Db;
}

test('keepers: only modules that are on are asked; refs are <module>:<id>; a failing module is left out', async (t) => {
  // The core's modules stand in for a plugin's (modulesOf knows only registered modules).
  clearListKeepers();
  t.after(clearListKeepers);
  registerListKeepers('news', {
    people: async (_db, q) => ({ group: q.language === 'de' ? 'Mitgliederverzeichnis' : 'Member register', people: [{ id: 'p1', name: 'Ueli S', hint: 'Aktiv' }] }),
    names: async (_db, q) => new Map(q.ids.filter((id) => id === 'p1').map((id) => [id, 'Ueli S'])),
  });
  registerListKeepers('lists', {
    people: async () => { throw new Error('down'); },
    names: async () => { throw new Error('down'); },
  });
  registerListKeepers('library', {
    people: async () => ({ group: 'Off', people: [{ id: 'x', name: 'X' }] }),
    names: async () => new Map([['x', 'X']]),
  });
  const errors = t.mock.method(console, 'error', () => {});
  const db = dbWith({ news: true, lists: true, library: false });
  assert.deepEqual(await listKeeperGroups(db, { orgId: 'o', callerId: 'u', language: 'de' }),
    [{ group: 'Mitgliederverzeichnis', people: [{ ref: 'news:p1', name: 'Ueli S', hint: 'Aktiv' }] }]);
  const names = await listKeeperNames(db, 'o', ['news:p1', 'news:p2', 'library:x', 'lists:y', 'nonsense']);
  assert.deepEqual([...names], [['news:p1', 'Ueli S']]);
  assert.ok(errors.mock.callCount() >= 2);
});

test('inventory PDF: a PDF in the reader\'s language, also for an empty list', async () => {
  assert.equal(inventoryLang('de-CH'), 'de');
  assert.equal(inventoryLang('es'), 'en');
  const list = {
    name: 'Material', categories: ['Bälle', 'Fest'], functions: { stock: true, numbering: true },
    fields: [{ key: 'v', label: 'Wert (CHF)', type: 'number' as const, perPiece: true }],
  };
  const entries = [
    { number: 'M-0001', title: 'Fussbälle', category: 'Bälle', quantity: 12, place: 'Materialraum', values: { v: 35 } },
    { number: 'M-0002', title: 'Grill', category: null, quantity: 1, place: null, values: {} },
  ];
  const pdf = await inventoryPdf({ organization: 'FC Social', list, entries, today: '2026-12-13', lastCount: null, country: 'CH' }, 'de');
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  const empty = await inventoryPdf({ organization: 'FC Social', list, entries: [], today: '2026-12-13', lastCount: '2026-03-01' }, 'fr');
  assert.equal(empty.subarray(0, 5).toString(), '%PDF-');
});
