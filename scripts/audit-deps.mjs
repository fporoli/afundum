// Known vulnerabilities in the dependencies of package-lock.json (npm run audit:deps; ci.yml): fails from "high",
// names the lower ones. One that has no fix yet, or that cannot reach us, is accepted in ACCEPTED with the reason and
// a last day; after that day it fails again. When npm's advisory service does not answer, the check only warns: an
// outage there must not stop a release.
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/** advisory id (GHSA-…) → { until: 'YYYY-MM-DD', why } */
export const ACCEPTED = {};

const BLOCKING = new Set(['high', 'critical']);

/** The advisories of `npm audit --json` (each once), those that block and those that do not. Pure, for the tests. */
export function judge(report, accepted, today) {
  const found = new Map();
  for (const [name, v] of Object.entries(report.vulnerabilities ?? {})) {
    for (const a of v.via ?? []) {
      if (typeof a !== 'object') continue; // the name of another package listed on its own
      const id = String(a.url ?? '').split('/').pop() || String(a.source);
      found.set(id, { id, name: a.name ?? name, severity: a.severity, title: a.title });
    }
  }
  const blocking = [];
  const other = [];
  for (const a of found.values()) {
    const ok = accepted[a.id];
    if (BLOCKING.has(a.severity) && !(ok && today <= ok.until)) blocking.push(a);
    else other.push({ ...a, why: ok?.why });
  }
  return { blocking, other };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const run = spawnSync('npm', ['audit', '--json', '--package-lock-only'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, shell: process.platform === 'win32' });
  let report = null;
  try { report = JSON.parse(run.stdout); } catch { /* no answer */ }
  if (!report?.metadata?.vulnerabilities) {
    console.log(`::warning::audit-deps: npm's advisory service did not answer, not checked (${report?.message ?? report?.error?.summary ?? run.stderr?.trim().split('\n')[0] ?? run.error})`);
    process.exit(0);
  }
  // real time: advisories and their last days are the world's, not the app's clock
  const { blocking, other } = judge(report, ACCEPTED, new Date().toISOString().slice(0, 10));
  const line = (a) => `  ${a.severity}  ${a.name}: ${a.title} (${a.id})${a.why ? `, accepted: ${a.why}` : ''}`;
  if (other.length) console.log(`audit-deps: not blocking\n${other.map(line).join('\n')}`);
  if (blocking.length) {
    console.error(`audit-deps: update these dependencies (npm audit), or accept one with its reason in scripts/audit-deps.mjs\n${blocking.map(line).join('\n')}`);
    process.exit(1);
  }
  console.log('audit-deps: no known high or critical vulnerability');
}
