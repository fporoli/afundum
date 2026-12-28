import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

// scripts/audit-deps.mjs (CI): high and critical advisories block, unless accepted with a last day.
test('audit-deps: high and critical block, lower ones do not, an accepted one until its last day', async () => {
  const { judge } = await import(pathToFileURL(join(__dirname, '../../scripts/audit-deps.mjs')).href);
  const via = (id: string, severity: string) => ({ source: 1, name: 'x', severity, title: 't', url: `https://github.com/advisories/${id}` });
  const report = { vulnerabilities: {
    x: { via: [via('GHSA-a', 'high'), via('GHSA-b', 'moderate')] },
    // Depends on x: only its name, and the same advisory again.
    y: { via: ['x', via('GHSA-a', 'high')] },
    z: { via: [via('GHSA-c', 'critical')] },
  } };
  const ids = (l: { id: string }[]) => l.map((a) => a.id).sort();
  assert.deepEqual(ids(judge(report, {}, '2026-12-28').blocking), ['GHSA-a', 'GHSA-c']);
  assert.deepEqual(ids(judge(report, {}, '2026-12-28').other), ['GHSA-b']);
  const accepted = { 'GHSA-a': { until: '2027-01-31', why: 'no fix yet' } };
  assert.deepEqual(ids(judge(report, accepted, '2027-01-31').blocking), ['GHSA-c']);
  assert.deepEqual(ids(judge(report, accepted, '2027-02-01').blocking), ['GHSA-a', 'GHSA-c']);
  assert.deepEqual(judge({ vulnerabilities: {} }, {}, '2026-12-28'), { blocking: [], other: [] });
});
