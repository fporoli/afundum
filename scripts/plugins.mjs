#!/usr/bin/env node
// Builds and tests the plugins under plugins/<id> (docs/PLUGINS.md). Plugins are not npm
// workspaces: they have no dependencies of their own and resolve everything (React, Nest, the
// core's contracts) from the repository's node_modules, so a private plugin cloned into the folder
// changes neither package-lock.json nor `npm ci`.
//
//   node scripts/plugins.mjs list    the installed plugins
//   node scripts/plugins.mjs build   compiles each plugin's api/ to dist/api (after the API build,
//                                    whose declarations it compiles against)
//   node scripts/plugins.mjs test    runs each plugin's test/*.test.ts (tsx, like test/api) and
//                                    test/*.test.mjs (node --test)
//   node scripts/plugins.mjs stage-changelogs [dest]
//                                    copies each plugin's changelog/ to <dest>/<id>/changelog
//                                    (default infra/liquibase/plugins), so the migrate image carries
//                                    them; the Azure and VPS workflows run it before building it
//   node scripts/plugins.mjs new <id>
//                                    makes plugins/<id> from scripts/plugin-template: a working example
//                                    (page, permission, module, history, a background job, tests) to
//                                    replace with the plugin's own; docs/PLUGINS.md "A new plugin"
//   node scripts/plugins.mjs stage-seeds [dest]
//                                    copies each plugin's seed.sql to <dest>/<id>.sql (default
//                                    infra/postgres/seeds/plugins) for the VPS and Azure seeders,
//                                    which run them after seed.sql in the same transaction
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { inPluginOrder, pluginApiMismatch, PLUGIN_API_VERSION } from '../packages/shared/src/pluginApi.ts';
import { MODULES } from '../packages/shared/src/modules.ts';
import { PERMISSION_OBJECTS } from '../packages/shared/src/permissions.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = process.env.APENSUM_PLUGINS_DIR?.trim() || join(root, 'plugins');
const command = process.argv[2] ?? 'list';

function plugins() {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() || e.isSymbolicLink())
    .map((e) => join(dir, e.name))
    .filter((p) => existsSync(join(p, 'package.json')))
    .map((p) => ({ dir: p, manifest: JSON.parse(readFileSync(join(p, 'package.json'), 'utf8')).apensum }))
    .filter((p) => p.manifest);
}

/** The plugins in their order (a plugin after those it requires); a missing required one stops every command. */
function ordered() {
  try {
    return inPluginOrder(plugins());
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}

function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', env: { ...process.env, NODE_PATH: join(root, 'apps/api/node_modules') } });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

/** Every file under `from`, as paths relative to it. */
function filesUnder(from, rel = '') {
  return readdirSync(join(from, rel), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? filesUnder(from, join(rel, e.name)) : [join(rel, e.name)]);
}

/** The id's problem as a new plugin's, or null: a short lowercase name nobody uses yet. */
function newPluginIdError(id, taken) {
  if (!id) return 'usage: node scripts/plugins.mjs new <id>';
  if (!/^[a-z][a-z0-9]{1,29}$/.test(id)) return `"${id}": an id is 2 to 30 lowercase letters and digits, starting with a letter`;
  if (taken.has(id)) return `"${id}" is taken (a module, a permission object or a plugin of that name exists)`;
  return null;
}

/** plugins/<id> from the template: its files with the id's names (`__id__`, `__Id__`, `__ID__`) and the plugin API. */
function newPlugin(id) {
  const target = join(dir, id ?? '');
  const taken = new Set([
    ...MODULES.map((m) => m.id),
    ...PERMISSION_OBJECTS.map((o) => o.id.replace(/^(nav|section)\./, '').split('.')[0]),
    ...(existsSync(dir) ? readdirSync(dir) : []),
  ]);
  const error = newPluginIdError(id, taken) ?? (existsSync(target) ? `${target} exists already` : null);
  if (error) {
    console.error(error);
    process.exit(2);
  }
  const pascal = id[0].toUpperCase() + id.slice(1);
  const names = (text) => text.replaceAll('__API__', String(PLUGIN_API_VERSION)).replaceAll('__ID__', id.toUpperCase())
    .replaceAll('__Id__', pascal).replaceAll('__id__', id);
  const template = join(root, 'scripts/plugin-template');
  for (const rel of filesUnder(template).filter((f) => f.endsWith('.tmpl'))) {
    const out = join(target, names(rel.replace(/\.tmpl$/, '').replace(/^gitignore$/, '.gitignore')));
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, names(readFileSync(join(template, rel), 'utf8')));
  }
  console.log(`plugins/${id} made. Next: npm run build --workspace=@apensum/api, node scripts/plugins.mjs build, node scripts/plugins.mjs test,`);
  console.log('npm run dev:migrate, then switch the module on under Organization settings -> Modules (plugins/' + id + '/README.md).');
}

if (command === 'new') {
  newPlugin(process.argv[3]);
  process.exit(0);
}

const list = ordered();
for (const p of list) {
  const mismatch = pluginApiMismatch(p.manifest.id, p.manifest.apensumApi);
  if (mismatch && command !== 'list') {
    console.error(mismatch);
    process.exit(1);
  }
}
if (command === 'list') {
  for (const p of list) console.log(`${p.manifest.id}\t${p.dir}`);
} else if (command === 'build') {
  for (const p of list) {
    if (!p.manifest.api) continue;
    console.log(`plugin ${p.manifest.id}: building api`);
    run(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', join(p.dir, 'tsconfig.api.json')], root);
  }
} else if (command === 'test') {
  /** A tsconfig for a plugin's tests: its own, with the core's API sources and the shared package included. */
  function testTsconfig(dir) {
    const own = join(dir, 'tsconfig.json');
    const tmp = mkdtempSync(join(tmpdir(), 'plugin-tsconfig-'));
    const file = join(tmp, 'tsconfig.json');
    // A tsconfig's include is relative to the file that sets it, so the plugin's own include is repeated from here.
    writeFileSync(file, JSON.stringify({
      extends: own,
      include: [join(dir, 'api/**/*.ts'), join(dir, 'shared/**/*.ts'), join(dir, 'test/**/*.ts'), join(root, 'apps/api/src/**/*.ts'), join(root, 'packages/shared/src/**/*.ts')],
    }));
    return file;
  }

  for (const p of list) {
    const testDir = join(p.dir, 'test');
    if (!existsSync(testDir)) continue;
    const files = readdirSync(testDir);
    const ts = files.filter((f) => f.endsWith('.test.ts')).map((f) => join(testDir, f));
    const mjs = files.filter((f) => f.endsWith('.test.mjs')).map((f) => join(testDir, f));
    console.log(`plugin ${p.manifest.id}: ${ts.length + mjs.length} test files`);
    // tsx takes compiler options (decorators) from the tsconfig it is given, not from the file's folder, and only for
    // the files that tsconfig includes: the plugin's tsconfig, extended to the core's sources the tests load through
    // the contract (`source` condition), so a parameter decorator there (`@Optional()`) compiles as in the API.
    const tsconfig = existsSync(join(p.dir, 'tsconfig.json')) ? ['--tsconfig', testTsconfig(p.dir)] : [];
    if (ts.length) run(process.execPath, [join(root, 'node_modules/tsx/dist/cli.mjs'), ...tsconfig, '--conditions=source', '--test', ...ts], join(root, 'apps/api'));
    if (mjs.length) run(process.execPath, ['--conditions=source', '--test', ...mjs], root);
  }
} else if (command === 'stage-changelogs') {
  const dest = resolve(process.argv[3] ?? join(root, 'infra/liquibase/plugins'));
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(dest)) if (entry !== '.gitkeep') rmSync(join(dest, entry), { recursive: true, force: true });
  for (const p of list) {
    const changelog = join(p.dir, 'changelog');
    if (!existsSync(join(changelog, 'db.changelog-master.xml'))) continue;
    cpSync(changelog, join(dest, p.manifest.id, 'changelog'), { recursive: true });
    console.log(`plugin ${p.manifest.id}: changelog staged in ${join(dest, p.manifest.id)}`);
  }
  // The order to run them in (apensum-migrate.sh reads it; the folders alone would run by name).
  writeFileSync(join(dest, 'ORDER'), list.filter((p) => existsSync(join(p.dir, 'changelog/db.changelog-master.xml'))).map((p) => p.manifest.id).join('\n') + '\n');
} else if (command === 'stage-seeds') {
  const dest = resolve(process.argv[3] ?? join(root, 'infra/postgres/seeds/plugins'));
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(dest)) if (entry !== '.gitkeep') rmSync(join(dest, entry), { recursive: true, force: true });
  for (const p of list) {
    const seed = join(p.dir, 'seed.sql');
    if (!existsSync(seed)) continue;
    cpSync(seed, join(dest, `${p.manifest.id}.sql`));
    console.log(`plugin ${p.manifest.id}: seed staged in ${join(dest, `${p.manifest.id}.sql`)}`);
  }
  // The order to load them in (remote.sh reads it).
  writeFileSync(join(dest, 'ORDER'), list.filter((p) => existsSync(join(p.dir, 'seed.sql'))).map((p) => p.manifest.id).join('\n') + '\n');
} else {
  console.error(`Unknown command "${command}" (list, build, test, new, stage-changelogs or stage-seeds).`);
  process.exit(2);
}
