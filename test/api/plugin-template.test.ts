import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { namespaceMismatch, PLUGIN_API_VERSION } from '@worktime3/shared/pluginApi';
import { pluginNames } from '../../apps/api/src/plugins';

const REPO = join(__dirname, '../..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)]));
}

/** `node scripts/plugins.mjs new <id>` into a folder of its own (APENSUM_PLUGINS_DIR). */
function scaffold(id: string, dir: string) {
  return spawnSync(process.execPath, [join(REPO, 'scripts/plugins.mjs'), 'new', id], { env: { ...process.env, APENSUM_PLUGINS_DIR: dir }, encoding: 'utf8' });
}

test('a new plugin is the template with its own names, the current plugin API and names the loader accepts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'apensum-new-plugin-'));
  try {
    const r = scaffold('fleet', dir);
    assert.equal(r.status, 0, r.stderr);
    const made = files(join(dir, 'fleet')).map((f) => relative(join(dir, 'fleet'), f)).sort();
    assert.ok(made.includes('web/Fleet.tsx') && made.includes('changelog/001-fleet.sql') && made.includes('.gitignore'), made.join(', '));
    for (const f of files(join(dir, 'fleet'))) assert.doesNotMatch(readFileSync(f, 'utf8'), /__(id|Id|ID|API)__/, f);
    const manifest = JSON.parse(readFileSync(join(dir, 'fleet/package.json'), 'utf8')).apensum;
    assert.equal(manifest.id, 'fleet');
    assert.equal(manifest.apensumApi, PLUGIN_API_VERSION);
    // The names its API part declares (table of the history, the job's name) are the plugin's.
    const api = readFileSync(join(dir, 'fleet/api/index.ts'), 'utf8') + readFileSync(join(dir, 'fleet/api/items.jobs.ts'), 'utf8');
    assert.match(api, /table: 'fleet\.items'/);
    assert.match(api, /name: 'fleet\.count'/);
    assert.equal(namespaceMismatch('fleet', pluginNames(manifest, { id: 'fleet', historySources: [{ table: 'fleet.items', fields: [], access: async () => true }] }), undefined), null);
    // Once there, the id is taken.
    assert.notEqual(scaffold('fleet', dir).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an id must be short lowercase letters and digits, and not the core\'s', () => {
  const dir = mkdtempSync(join(tmpdir(), 'apensum-new-plugin-'));
  try {
    for (const id of ['Fleet', 'a', 'fleet-x', 'customers', 'workTime']) assert.notEqual(scaffold(id, dir).status, 0, id);
    assert.deepEqual(readdirSync(dir), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
