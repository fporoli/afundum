import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { restoreTotals } from './backupRestore.ts';

test('the sums of a preview and of a restore', () => {
  const preview = { tables: [{ table: 'projects', rows: 1, already: 0 }, { table: 'subprojects', rows: 3, already: 1 }], links: [{ table: 'project_times', column: 'project_id', rows: 40 }] };
  assert.deepEqual(restoreTotals(preview), { missing: 3, inserted: 0, skipped: 0, links: 40 });
  const done = { tables: [{ table: 'lists', rows: 1, already: 0, inserted: 1, skipped: 0 }, { table: 'list_entries', rows: 4, already: 1, inserted: 2, skipped: 1 }], links: [] };
  assert.deepEqual(restoreTotals(done), { missing: 4, inserted: 3, skipped: 1, links: 0 });
});
