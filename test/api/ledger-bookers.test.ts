import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import type { Db } from '../../apps/api/src/db.service';
import { accountUsedByModules, bookerChart, clearLedgerRegistry, ledgerParties, registerLedgerBooker } from '../../apps/api/src/ledger.service';

/** A database whose organization has these modules on (the settings' `modules`). */
function dbWith(modules: Record<string, boolean>): Db {
  const dialect = new PgDialect();
  return {
    async execute(q: SQL) {
      const text = dialect.sqlToQuery(q).sql;
      if (/settings/.test(text)) return { rows: [{ modules, licenses: Object.keys(modules), lapsed: null }] };
      return { rows: [] };
    },
  } as unknown as Db;
}

// `events` stands for a module that books (a core module, so no manifest is needed here).
test('a booking module counts for the books only while it is on: its parties, its use of an account, its chart', async () => {
  clearLedgerRegistry();
  registerLedgerBooker('events', {
    objects: ['nav.club'],
    parties: { table: 'club.persons', list: async () => [{ id: 'p1', name: 'Hofer Lea', address: null }] },
    accountUsed: async (_db, _org, id) => id === 'item',
    chart: (country) => ({ id: country === 'DE' ? 'club-de' : 'club', chart: { groups: [], accounts: [] } }),
  });
  const off = dbWith({ events: false });
  assert.deepEqual(await ledgerParties(off, 'org'), []);
  assert.equal(await accountUsedByModules(off, 'org', 'item'), false);
  assert.equal(await bookerChart(off, 'org', 'CH'), null);
  const on = dbWith({ events: true });
  assert.deepEqual(await ledgerParties(on, 'org'), [{ table: 'club.persons', id: 'p1', name: 'Hofer Lea', address: null }]);
  assert.equal(await accountUsedByModules(on, 'org', 'item'), true);
  assert.equal((await bookerChart(on, 'org', 'CH'))?.id, 'club');
  assert.equal((await bookerChart(on, 'org', 'DE'))?.id, 'club-de', 'the chart of the country');
  clearLedgerRegistry();
});
