import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { PRODUCT } from '@worktime3/shared/product';

// The core names the product only through packages/shared/src/product.ts (PRODUCT, {{product}} in texts), so the same
// core serves every product built on it: afundum, and apensum with its own product.ts (docs/dev/PRODUCT.md). The
// product's own files are the exceptions.
const ROOT = join(__dirname, '../..');
const SCANNED = ['apps/api/src', 'apps/web/src', 'packages/shared/src', 'plugins/notes/api', 'plugins/notes/web', 'scripts/monitor-lib.mjs', 'scripts/event-reply.mjs', 'infra/postgres/seeds'];
const OWN = new Set(['packages/shared/src/product.ts', 'apps/web/src/ProductMark.tsx']);

function files(path: string): string[] {
  const full = join(ROOT, path);
  if (!statSync(full).isDirectory()) return [path];
  return readdirSync(full).flatMap((f) => (f === 'node_modules' || f === 'dist' ? [] : files(join(path, f))));
}

test('the core names the product only through product.ts', () => {
  const name = new RegExp(`\\b${PRODUCT.name}\\b|${PRODUCT.domain.replace(/\./g, '\\.')}`, 'i');
  const found: string[] = [];
  for (const path of SCANNED.flatMap(files)) {
    if (OWN.has(path) || !/\.(ts|tsx|mjs|sql)$/.test(path)) continue;
    readFileSync(join(ROOT, path), 'utf8').split('\n').forEach((line, i) => {
      if (name.test(line)) found.push(`${relative(ROOT, join(ROOT, path))}:${i + 1}: ${line.trim().slice(0, 120)}`);
    });
  }
  assert.deepEqual(found, []);
});
