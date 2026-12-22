import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
// @ts-expect-error a plain .mjs script without types
import { applyProduct, callerWorkflow, checkProduct, coreFileOf, readRecord, restoreProduct } from '../../scripts/product.mjs';

// scripts/product.mjs puts a product's own files over the core's before a build (docs/dev/PRODUCT.md).
const CORE_PRODUCT = readFileSync(join(__dirname, '../../packages/shared/src/product.ts'), 'utf8');
const OTHER = CORE_PRODUCT.replace(/slug: '[^']*'/, "slug: 'other'").replace(/name: '[^']*'/, "name: 'Other'");

function put(root: string, path: string, text: string) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

/** A core with the files a product replaces; in git when asked. */
function core(git: boolean) {
  const root = mkdtempSync(join(tmpdir(), 'core-'));
  put(root, 'packages/shared/src/product.ts', CORE_PRODUCT);
  put(root, 'apps/web/public/manifest.webmanifest', '{"name":"core"}');
  put(root, 'apps/web/public/icons/icon-192.png', 'core icon');
  if (git) {
    const g = (...a: string[]) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8' });
    g('init', '-q');
    g('add', '.');
    g('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'core');
  }
  return root;
}

function product(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'product-'));
  for (const [path, text] of Object.entries(files)) put(dir, path, text);
  return dir;
}

test('a product file names the core file it replaces; anything else is not one', () => {
  assert.equal(coreFileOf('product.ts'), 'packages/shared/src/product.ts');
  assert.equal(coreFileOf('public/icons/icon-512.png'), 'apps/web/public/icons/icon-512.png');
  assert.equal(coreFileOf('public/icons/'), null);
  assert.equal(coreFileOf('apps/api/src/main.ts'), null);
  assert.equal(coreFileOf('Product.ts'), null);
  assert.equal(coreFileOf('site/i18n/de.mjs'), 'product/site/i18n/de.mjs');
  assert.equal(coreFileOf('README.md'), 'README.md');
});

test('a product folder needs product.ts with the core\'s exports and keys, and nothing the core does not take', () => {
  const root = core(false);
  assert.deepEqual(checkProduct(root, product({ 'product.ts': OTHER, 'README.md': 'x', '.gitkeep': '' })).problems, []);
  const bad = checkProduct(root, product({ 'web.ts': 'x' })).problems;
  assert.match(bad.join('\n'), /web\.ts: not a file a product may have/);
  assert.match(bad.join('\n'), /product\.ts is missing/);
  const old = OTHER.replace(/export function withProduct[\s\S]*$/, '').replace(/^ {2}feedUidHost:.*\n/m, '');
  assert.match(checkProduct(root, product({ 'product.ts': old })).problems.join('\n'), /exports [\s\S]*PRODUCT has/);
});

test('in git: applied, git sees nothing to commit; restored, the core\'s own again', () => {
  const root = core(true);
  const dir = product({ 'product.ts': OTHER, 'public/manifest.webmanifest': '{"name":"Other"}', 'public/icons/extra.png': 'new' });
  applyProduct(root, dir);
  assert.match(readFileSync(join(root, 'packages/shared/src/product.ts'), 'utf8'), /slug: 'other'/);
  assert.equal(readFileSync(join(root, 'apps/web/public/manifest.webmanifest'), 'utf8'), '{"name":"Other"}');
  assert.equal(readRecord(root).replaced.length, 3);
  const status = execFileSync('git', ['-C', root, 'status', '--porcelain'], { encoding: 'utf8' });
  assert.deepEqual(status.split('\n').filter(Boolean).sort(), ['?? .product-applied', '?? apps/web/public/icons/extra.png']);
  restoreProduct(root);
  assert.equal(readFileSync(join(root, 'packages/shared/src/product.ts'), 'utf8'), CORE_PRODUCT);
  assert.equal(readFileSync(join(root, 'apps/web/public/manifest.webmanifest'), 'utf8'), '{"name":"core"}');
  assert.ok(!existsSync(join(root, 'apps/web/public/icons/extra.png')));
  assert.equal(execFileSync('git', ['-C', root, 'status', '--porcelain'], { encoding: 'utf8' }), '');
});

test('outside git (a build context) the core\'s files are kept for restore; a second product replaces the first', () => {
  const root = core(false);
  applyProduct(root, product({ 'product.ts': OTHER, 'public/manifest.webmanifest': '{"name":"Other"}' }));
  applyProduct(root, product({ 'product.ts': OTHER.replace("slug: 'other'", "slug: 'third'") }));
  assert.equal(readFileSync(join(root, 'apps/web/public/manifest.webmanifest'), 'utf8'), '{"name":"core"}', 'the first product\'s manifest is gone');
  assert.match(readFileSync(join(root, 'packages/shared/src/product.ts'), 'utf8'), /slug: 'third'/);
  restoreProduct(root);
  assert.equal(readFileSync(join(root, 'packages/shared/src/product.ts'), 'utf8'), CORE_PRODUCT);
  assert.equal(readRecord(root), null);
});

test('a folder that is no product is refused and nothing changes', () => {
  const root = core(false);
  assert.throws(() => applyProduct(root, product({ 'product.ts': OTHER, 'main.ts': 'x' })), /not a product folder/);
  assert.equal(readFileSync(join(root, 'packages/shared/src/product.ts'), 'utf8'), CORE_PRODUCT);
});

const WORKFLOWS = join(__dirname, '../../.github/workflows');
const REF = 'a'.repeat(40);

test('a product calls every core workflow but its website\'s, with the same triggers, inputs and run name', () => {
  for (const file of readdirSync(WORKFLOWS).filter((f) => f.endsWith('.yml'))) {
    const text = readFileSync(join(WORKFLOWS, file), 'utf8');
    const caller = callerWorkflow(file, text, REF);
    if (file === 'site.yml') { assert.equal(caller, null, 'the website is each product\'s own'); continue; }
    assert.ok(caller, `${file} takes workflow_call`);
    assert.match(text, /\n {6}core_ref: \{[^\n]*type: string/, `${file}: core_ref`);
    assert.match(caller, new RegExp(`uses: fporoli/afundum/\\.github/workflows/${file.replace('.', '\\.')}@${REF}\n {4}with:\n {6}core_ref: ${REF}\n`));
    assert.doesNotMatch(caller, /workflow_call|concurrency/, `${file}: no workflow_call, no concurrency of its own`);
    assert.match(caller, /secrets: inherit/);
    const runName = /^run-name: .*$/m.exec(text)?.[0];
    if (runName) assert.ok(caller.includes(runName), `${file}: the same run-name (demo-reset finds deploys by it)`);
    // Every dispatch input is passed on.
    const dispatch = text.slice(text.indexOf('workflow_dispatch:'), text.indexOf('workflow_call:'));
    for (const [, name] of dispatch.matchAll(/^ {6}([a-z_]+):/gm)) assert.match(caller, new RegExp(`\n {6}${name}: \\$\\{\\{ inputs\\.${name}`), `${file}: ${name}`);
  }
});

test('a product caller is generated from Windows line endings', () => {
  const text = readFileSync(join(WORKFLOWS, 'ci.yml'), 'utf8').replace(/\r?\n/g, '\r\n');
  const caller = callerWorkflow('ci.yml', text, REF);
  assert.ok(caller);
  assert.match(caller, /on:\n  push:\n/);
});

test('a run of the product\'s scheduler may only back up, verify and monitor', () => {
  const callerOf = (file: string) => callerWorkflow(file, readFileSync(join(WORKFLOWS, file), 'utf8'), REF);
  assert.match(callerOf('backup.yml'),
    /\n {2}core:\n {4}if: \$\{\{ vars\.SCHEDULER_BOT == '' \|\| github\.triggering_actor != vars\.SCHEDULER_BOT \|\| \(inputs\.action == 'backup' \|\| inputs\.action == 'verify'\) \}\}\n {4}uses: /);
  assert.doesNotMatch(callerOf('monitor.yml'), /\n {4}if: /, 'the monitor: whoever starts it');
  for (const file of ['vps.yml', 'demo-reset.yml', 'azure.yml', 'azure-deploy.yml', 'build-push.yml', 'test-simulation.yml', 'ci.yml']) {
    assert.match(callerOf(file), /\n {4}if: \$\{\{ vars\.SCHEDULER_BOT == '' \|\| github\.triggering_actor != vars\.SCHEDULER_BOT \}\}\n/, `${file}: never the scheduler`);
  }
});

test('the caller grants what the called workflow\'s jobs ask for', () => {
  const build = callerWorkflow('build-push.yml', readFileSync(join(WORKFLOWS, 'build-push.yml'), 'utf8'), REF);
  assert.match(build, /permissions:\n {2}contents: read\n {2}packages: write\n/);
  assert.match(build, /include_azure_images: \$\{\{ inputs\.include_azure_images \|\| false \}\}/, 'a push has no inputs: booleans default to false');
  const ci = callerWorkflow('ci.yml', readFileSync(join(WORKFLOWS, 'ci.yml'), 'utf8'), REF);
  assert.match(ci, /permissions:\n {2}contents: read\n/);
  assert.match(ci, /on:\n {2}push:\n {4}branches: \[main\]\n {2}pull_request:\n/);
});
