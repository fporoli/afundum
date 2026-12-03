import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
// @ts-expect-error a plain .mjs script without types
import { applyProduct, checkProduct, coreFileOf, readRecord, restoreProduct } from '../../scripts/product.mjs';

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
