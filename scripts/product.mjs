#!/usr/bin/env node
// A product built on this core (docs/dev/PRODUCT.md): its own files replace the core's before a build.
//
//   node scripts/product.mjs apply <dir>   # copy the product's files over the core's (the previous product's are undone first)
//   node scripts/product.mjs restore       # back to the core's own files
//   node scripts/product.mjs status        # which product is applied, from where
//   node scripts/product.mjs check <dir>   # is <dir> a product folder this core can build? (nothing is changed)
//
// A product folder holds only the files below (README.md and dot files aside); any other file is refused, so a typo or a
// file the core no longer takes is noticed. product.ts must export what the core's exports, PRODUCT with the same keys.
// In a git checkout the replaced files are marked skip-worktree: `git status` and `git commit -a` leave them out, so core
// changes made in a product's checkout of the core can be committed as they are. `.product-applied` (ignored) records
// what was done, for restore.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

/** Product file (or folder, with a trailing /) -> the core's file it replaces. */
export const PRODUCT_FILES = [
  ['product.ts', 'packages/shared/src/product.ts'],
  ['ProductMark.tsx', 'apps/web/src/ProductMark.tsx'],
  ['public/favicon.svg', 'apps/web/public/favicon.svg'],
  ['public/manifest.webmanifest', 'apps/web/public/manifest.webmanifest'],
  ['public/icons/', 'apps/web/public/icons/'],
  ['simulation/life.cjs', 'test/simulation/life.cjs'],
];
const REQUIRED = 'product.ts';
const RECORD = '.product-applied';

const toPosix = (p) => p.split(sep).join('/');

/** The core file a product file replaces, or null. */
export function coreFileOf(productFile) {
  for (const [from, to] of PRODUCT_FILES) {
    if (from.endsWith('/') ? productFile.startsWith(from) && productFile.length > from.length : productFile === from) {
      return from.endsWith('/') ? to + productFile.slice(from.length) : to;
    }
  }
  return null;
}

function walk(dir, base = dir) {
  return readdirSync(dir).flatMap((name) => {
    if (name.startsWith('.')) return [];
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full, base) : [toPosix(relative(base, full))];
  });
}

const exportsOf = (src) => [...src.matchAll(/^export\s+(?:const|function|type|interface)\s+(\w+)/gm)].map((m) => m[1]).sort();
function productKeys(src) {
  const block = src.match(/export const PRODUCT = \{([\s\S]*?)\n\}/);
  return block ? [...block[1].matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]).sort() : null;
}

/** What is wrong with a product folder for the core at `root` (empty: nothing); the files it replaces otherwise. */
export function checkProduct(root, dir) {
  const problems = [];
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return { problems: [`${dir} is not a folder`], files: [] };
  const files = walk(dir).filter((f) => f !== 'README.md');
  const mapped = [];
  for (const f of files) {
    const to = coreFileOf(f);
    if (to) mapped.push([f, to]);
    else problems.push(`${f}: not a file a product may have (scripts/product.mjs PRODUCT_FILES)`);
  }
  if (!files.includes(REQUIRED)) problems.push(`${REQUIRED} is missing`);
  else {
    const own = readFileSync(join(dir, REQUIRED), 'utf8');
    const core = readFileSync(join(root, 'packages/shared/src/product.ts'), 'utf8');
    if (exportsOf(own).join() !== exportsOf(core).join()) {
      problems.push(`product.ts exports ${exportsOf(own).join(', ')}; the core's ${exportsOf(core).join(', ')}`);
    }
    const ownKeys = productKeys(own);
    const coreKeys = productKeys(core);
    if (!ownKeys) problems.push('product.ts has no `export const PRODUCT = { ... }`');
    else if (coreKeys && ownKeys.join() !== coreKeys.join()) {
      problems.push(`PRODUCT has ${ownKeys.join(', ')}; the core's ${coreKeys.join(', ')}`);
    }
    if (!/^ {2}slug: '[a-z][a-z0-9-]*',/m.test(own)) problems.push("PRODUCT.slug is not a lowercase name in quotes ('apensum')");
  }
  return { problems, files: mapped };
}

const gitIn = (root, ...args) => {
  try { return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; }
};
const tracked = (root, path) => gitIn(root, 'ls-files', '--error-unmatch', '--', path) !== null;

export function readRecord(root) {
  const file = join(root, RECORD);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}

/** Puts the core's own files back (a no-op when no product is applied). */
export function restoreProduct(root) {
  const record = readRecord(root);
  if (!record) return null;
  for (const path of record.replaced) {
    if (tracked(root, path)) {
      gitIn(root, 'update-index', '--no-skip-worktree', '--', path);
      if (gitIn(root, 'checkout', '--', path) === null) throw new Error(`could not restore ${path} from git`);
    } else if (record.original?.[path] !== undefined) {
      writeFileSync(join(root, path), Buffer.from(record.original[path], 'base64'));
    } else {
      rmSync(join(root, path), { force: true });
    }
  }
  rmSync(join(root, RECORD), { force: true });
  return record;
}

/** Copies the product's files over the core's; returns the core files replaced. */
export function applyProduct(root, dir) {
  const { problems, files } = checkProduct(root, dir);
  if (problems.length) throw new Error(`${dir} is not a product folder for this core:\n  ${problems.join('\n  ')}`);
  restoreProduct(root);
  const inGit = gitIn(root, 'rev-parse', '--is-inside-work-tree')?.trim() === 'true';
  const original = {};
  for (const [from, to] of files) {
    const target = join(root, to);
    if (inGit && tracked(root, to)) gitIn(root, 'update-index', '--skip-worktree', '--', to);
    // Outside git (a build context without .git) the core's file is kept here, so restore can put it back.
    else if (existsSync(target)) original[to] = readFileSync(target).toString('base64');
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(dir, from), target);
  }
  const replaced = files.map(([, to]) => to);
  writeFileSync(join(root, RECORD), `${JSON.stringify({ from: resolve(dir), replaced, original }, null, 2)}\n`);
  return replaced;
}

function main() {
  const root = resolve(dirname(new URL(import.meta.url).pathname), '..');
  const [cmd, dir] = process.argv.slice(2);
  try {
    if (cmd === 'apply' && dir) {
      const replaced = applyProduct(root, resolve(dir));
      console.log(`Product from ${dir}: ${replaced.join(', ')}`);
    } else if (cmd === 'check' && dir) {
      const { problems, files } = checkProduct(root, resolve(dir));
      if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
      console.log(`${dir}: a product folder (${files.map(([f]) => f).join(', ')})`);
    } else if (cmd === 'restore') {
      const record = restoreProduct(root);
      console.log(record ? `The core's own files again (${record.replaced.length} restored).` : 'No product applied.');
    } else if (cmd === 'status') {
      const record = readRecord(root);
      console.log(record ? `Product from ${record.from}: ${record.replaced.join(', ')}` : "No product applied: the core's own.");
    } else {
      console.error('usage: node scripts/product.mjs apply <dir> | restore | status | check <dir>');
      process.exit(2);
    }
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) main();
