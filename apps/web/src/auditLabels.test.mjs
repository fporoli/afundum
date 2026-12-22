// Every action the API writes to the audit log has a label in all four languages (AuditLog.tsx `actionLabel`):
// the core's in the dictionaries, a plugin's in its own texts. Actions are read from the code: the third argument of
// `audit.record(...)`, or of a controller's `this.log(...)` that wraps it; one built at run time names its values here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DICTIONARIES } from './dictionaries.ts';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const LANGS = ['en', 'de', 'fr', 'it'];

/** The values of the actions built at run time (`workflow.${outcome}`), by their pattern as written. */
const DYNAMIC = {
  'workflow.${outcome}': ['approved', 'rejected'],
  'esign.request.${nextStatus}': ['pending', 'signed', 'declined', 'cancelled', 'expired'],
  'club.outlay.${action}': ['approve', 'reject', 'pay', 'unpay', 'withdraw', 'delete'],
  'hr.checklist.${kind}': ['onboarding', 'offboarding'],
  'hr.review.${r.status}': ['self', 'manager', 'employee', 'hr'],
  'hr.review.alarm.${kind}': ['bulk', 'night'],
  'hrplus.case.feedback.${rating}': ['helpful', 'wrong'],
  'whistle.status.${status}': ['received', 'in_progress', 'closed'],
};
/** Written by SQL rather than the service (operator.controller.ts, cli/operator.ts). */
const BY_SQL = ['license.grant', 'license.revoke', 'operator.grant', 'operator.revoke', 'role.grant'];

function files(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' || name === 'dist' ? [] : files(path);
    return path.endsWith('.ts') && !path.endsWith('.test.ts') ? [path] : [];
  });
}

/** The third argument of each call (`name(`) in a source, as written. */
function thirdArgs(src, name) {
  const out = [];
  for (let i = src.indexOf(name); i >= 0; i = src.indexOf(name, i + 1)) {
    let depth = 0, arg = 0, start = -1, quote = null;
    for (let j = i + name.length; j < src.length; j++) {
      const c = src[j];
      if (quote) { if (c === quote && src[j - 1] !== '\\') quote = null; continue; }
      if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
      if (c === '(' || c === '[' || c === '{') depth++;
      else if (c === ')' || c === ']' || c === '}') { if (depth === 0) { if (arg === 2) out.push(src.slice(start, j)); break; } depth--; }
      else if (c === ',' && depth === 0) { if (arg === 2) { out.push(src.slice(start, j)); break; } arg++; if (arg === 2) start = j + 1; }
    }
  }
  return out;
}

/** The actions an argument can be: its string literals, a pattern's values. */
function actionsOf(arg) {
  return [...arg.matchAll(/'([^']+)'|`([^`]+)`/g)].flatMap((m) => {
    const s = m[1] ?? m[2];
    if (!s.includes('${')) return [s];
    assert.ok(DYNAMIC[s], `an action built at run time needs its values in DYNAMIC: ${s}`);
    return DYNAMIC[s].map((v) => s.replace(/\$\{[^}]+\}/, v));
  });
}

function actionsIn(dir) {
  const found = new Set();
  for (const f of files(dir)) {
    const src = readFileSync(f, 'utf8');
    const calls = [...thirdArgs(src, 'audit.record('), ...(/private log\(/.test(src) ? thirdArgs(src, 'this.log(') : [])];
    for (const arg of calls) for (const a of actionsOf(arg)) found.add(a);
  }
  return found;
}

/** A plugin's texts: the exported object with the four languages in its web/texts.ts. */
async function pluginTexts(id) {
  const path = join(ROOT, 'plugins', id, 'web', 'texts.ts');
  if (!existsSync(path)) return null;
  const mod = await import(pathToFileURL(path));
  return Object.values(mod).find((v) => v && typeof v === 'object' && LANGS.every((l) => v[l] && typeof v[l] === 'object')) ?? null;
}

const missing = (texts, actions) => [...actions].flatMap((a) => LANGS.filter((l) => !texts?.[l]?.[`audit.action.${a}`]).map((l) => `${l}: ${a}`));

test('every action of the core has a label in all four languages', () => {
  const actions = actionsIn(join(ROOT, 'apps', 'api', 'src'));
  for (const a of BY_SQL) actions.add(a);
  assert.ok(actions.size > 50, `read the core's actions (${actions.size})`);
  assert.deepEqual(missing(DICTIONARIES, actions), []);
});

test('every action of a plugin has a label in its own texts, in all four languages', async () => {
  const dir = join(ROOT, 'plugins');
  for (const id of existsSync(dir) ? readdirSync(dir) : []) {
    const actions = actionsIn(join(dir, id, 'api'));
    if (!actions.size) continue;
    // The core's labels count too: a plugin may write one of the core's actions.
    const texts = await pluginTexts(id);
    const merged = Object.fromEntries(LANGS.map((l) => [l, { ...DICTIONARIES[l], ...(texts?.[l] ?? {}) }]));
    assert.deepEqual(missing(merged, actions), [], `plugin ${id}`);
  }
});
