#!/usr/bin/env node
// A product built on this core (docs/dev/PRODUCT.md): its own files replace the core's before a build.
//
//   node scripts/product.mjs apply <dir>   # copy the product's files over the core's (the previous product's are undone first)
//   node scripts/product.mjs restore       # back to the core's own files
//   node scripts/product.mjs status        # which product is applied, from where
//   node scripts/product.mjs check <dir>   # is <dir> a product folder this core can build? (nothing is changed)
//   node scripts/product.mjs workflows <dir> <core commit> [<core repository>]
//                                          # a product's callers of the core's workflows, into <dir> (.github/workflows)
//
// A product folder holds only the files below (dot files aside); any other file is refused, so a typo or a
// file the core no longer takes is noticed. product.ts must export what the core's exports, PRODUCT with the same keys.
// In a git checkout the replaced files are marked skip-worktree: `git status` and `git commit -a` leave them out, so core
// changes made in a product's checkout of the core can be committed as they are. `.product-applied` (ignored) records
// what was done, for restore.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Product file (or folder, with a trailing /) -> the core's file it replaces. */
export const PRODUCT_FILES = [
  ['product.ts', 'packages/shared/src/product.ts'],
  // The product's front page: in its images too, where a plugin may read it (apensum's chatbot searches it).
  ['README.md', 'README.md'],
  ['ProductMark.tsx', 'apps/web/src/ProductMark.tsx'],
  ['public/favicon.svg', 'apps/web/public/favicon.svg'],
  ['public/manifest.webmanifest', 'apps/web/public/manifest.webmanifest'],
  ['public/icons/', 'apps/web/public/icons/'],
  ['simulation/life.cjs', 'test/simulation/life.cjs'],
  // The product's website texts, for a plugin that answers from them (apensum's sitechat): a path of the product's own.
  ['site/i18n/', 'product/site/i18n/'],
  // The product's showcase organizations, loaded by the VPS action `showcase` (docs/dev/PRODUCT.md "Showcase seeds").
  ['seeds/', 'infra/postgres/seeds/showcase/'],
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
  const files = walk(dir);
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

// --- A product's workflows: one caller per core workflow that takes workflow_call ----------------------------------

const LEVEL = { none: 0, read: 1, write: 2 };

/** Top-level sections of a workflow (`name`, `on`, `jobs`, ...) as text, in order. */
function sections(text) {
  const out = [];
  for (const line of text.split('\n')) {
    const key = /^([a-z-]+):/.exec(line)?.[1];
    if (key) out.push({ key, lines: [line] });
    else if (out.length) out.at(-1).lines.push(line);
  }
  return out;
}

/** The permissions a workflow asks for, top level and its jobs' together (a caller must grant them all). */
function permissionsOf(text) {
  const perms = {};
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^( *)permissions:\s*$/.exec(lines[i]);
    if (!m) continue;
    for (let j = i + 1; j < lines.length; j++) {
      const p = new RegExp(`^${m[1]}  ([a-z-]+): (read|write|none)\\b`).exec(lines[j]);
      if (!p) { if (/^\s*(#.*)?$/.test(lines[j])) continue; break; }
      if ((LEVEL[p[2]] ?? 0) >= (LEVEL[perms[p[1]]] ?? -1)) perms[p[1]] = p[2];
    }
  }
  return Object.keys(perms).length ? perms : { contents: 'read' };
}

/** The workflow_call inputs (name and type), core_ref and core_repository aside. */
function callInputs(text) {
  const at = text.indexOf('\n  workflow_call:\n');
  if (at < 0) return null;
  const inputs = [];
  for (const line of text.slice(at + 1).split('\n').slice(2)) {
    if (!/^ {6}/.test(line)) { if (/^\s*#/.test(line)) continue; break; }
    const m = /^ {6}([a-z_]+): \{.*type: (string|boolean|number)/.exec(line);
    if (m && !m[1].startsWith('core_')) inputs.push({ name: m[1], type: m[2] });
  }
  return inputs;
}

/**
 * What a run started by the product's scheduler (the GitHub App named by the variable SCHEDULER_BOT, which starts
 * backups and the monitor from outside GitHub, whose own schedules drop most runs: docs/OPERATIONS.md "Schedules
 * from outside GitHub") may do in each workflow; in every other workflow, or with other inputs, its run is skipped.
 * The app may start any workflow, so this is what keeps a leaked key from restoring or destroying an instance.
 */
export const SCHEDULER_MAY = { 'backup.yml': "(inputs.action == 'backup' || inputs.action == 'verify')", 'monitor.yml': 'true' };

/**
 * The caller of one core workflow for a product's repository (docs/dev/PRODUCT.md "A product's repository"): the
 * core's name, run-name and triggers (workflow_call aside), the permissions it needs, and one job that calls it at
 * `ref` with every input and the product's secrets. null for a workflow a product doesn't call.
 */
export function callerWorkflow(file, text, ref, repository = 'fporoli/afundum') {
  text = text.replace(/\r\n/g, '\n');
  const inputs = callInputs(text);
  if (!inputs) return null;
  const out = [
    `# Calls ${repository}'s ${file} at the core commit this repository builds (core.json). Generated by the core's`,
    `# \`node scripts/product.mjs workflows\` (docs/dev/PRODUCT.md "A product's repository"): change the core's, not this.`,
  ];
  for (const s of sections(text)) {
    if (s.key === 'name' || s.key === 'run-name') out.push(...s.lines.filter((l) => l.trim() && !/^\s*#/.test(l)));
    if (s.key === 'on') {
      let skip = false;
      for (const line of s.lines) {
        if (/^ {2}\S/.test(line)) skip = line.startsWith('  workflow_call:');
        if (!skip && line.trim() && !/^\s*#/.test(line)) out.push(line);
      }
    }
  }
  out.push('permissions:', ...Object.entries(permissionsOf(text)).map(([k, v]) => `  ${k}: ${v}`));
  out.push('jobs:', '  core:');
  const may = SCHEDULER_MAY[file] ?? 'false';
  if (may !== 'true') {
    // triggering_actor, not actor: a re-run of an earlier run by the scheduler is the scheduler's too.
    out.push(`    if: \${{ vars.SCHEDULER_BOT == '' || github.triggering_actor != vars.SCHEDULER_BOT${may === 'false' ? '' : ` || ${may}`} }}`);
  }
  out.push(`    uses: ${repository}/.github/workflows/${file}@${ref}`, '    with:', `      core_ref: ${ref}`);
  for (const { name, type } of inputs) out.push(`      ${name}: \${{ inputs.${name}${type === 'boolean' ? ' || false' : ''} }}`);
  out.push('    secrets: inherit', '');
  return out.join('\n');
}

/** Writes the callers of the core's workflows into `outDir` (a product's .github/workflows); returns their names. */
export function writeCallers(root, outDir, ref, repository) {
  if (!/^[0-9a-f]{40}$/.test(ref)) throw new Error(`the core's commit must be a full commit id, not "${ref}"`);
  const dir = join(root, '.github/workflows');
  const written = [];
  mkdirSync(outDir, { recursive: true });
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.yml')).sort()) {
    const caller = callerWorkflow(file, readFileSync(join(dir, file), 'utf8'), ref, repository);
    if (!caller) continue;
    writeFileSync(join(outDir, file), caller);
    written.push(file);
  }
  return written;
}

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const [cmd, dir, ref, repository] = process.argv.slice(2);
  try {
    if (cmd === 'workflows' && dir && ref) {
      console.log(`Callers at ${ref.slice(0, 7)}: ${writeCallers(root, resolve(dir), ref, repository).join(', ')}`);
    } else if (cmd === 'apply' && dir) {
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
      console.error('usage: node scripts/product.mjs apply <dir> | restore | status | check <dir> | workflows <dir> <core commit> [<core repository>]');
      process.exit(2);
    }
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}

// Real paths: the script may be reached through a symlink (macOS's temporary folder is one).
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) main();
