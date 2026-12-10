import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEMO_RESET_MINUTE_UTC, demoResetWarning, inDemoResetWindow, lastDemoReset, nextDemoReset, demoResetCountdown } from './demoReset.ts';

const at = (iso) => Date.parse(iso);

test('the next reset is every two hours at minute 7 UTC, across midnight', () => {
  assert.equal(new Date(nextDemoReset(at('2026-11-20T14:00:00Z'), 2)).toISOString(), '2026-11-20T14:07:00.000Z');
  assert.equal(new Date(nextDemoReset(at('2026-11-20T14:07:00Z'), 2)).toISOString(), '2026-11-20T16:07:00.000Z');
  assert.equal(new Date(nextDemoReset(at('2026-11-20T23:30:00Z'), 2)).toISOString(), '2026-11-21T00:07:00.000Z');
  assert.equal(new Date(lastDemoReset(at('2026-11-20T15:00:00Z'), 2)).toISOString(), '2026-11-20T14:07:00.000Z');
});

test('the warning shows in the last ten minutes, the waiting page only around a scheduled time', () => {
  assert.equal(demoResetWarning(at('2026-11-20T13:50:00Z'), 2), null);
  assert.equal(demoResetWarning(at('2026-11-20T14:00:30Z'), 2).minutes, 7);
  assert.ok(inDemoResetWindow(at('2026-11-20T14:06:30Z'), 2));
  assert.ok(inDemoResetWindow(at('2026-11-20T14:30:00Z'), 2), 'the reset may take a while');
  assert.ok(!inDemoResetWindow(at('2026-11-20T15:00:00Z'), 2));
});

test('the minute matches the reset timer on the server', () => {
  const remote = readFileSync(new URL('../../../infra/vps/remote.sh', import.meta.url), 'utf8');
  const minute = /^DEMO_RESET_MINUTE=(\d+)$/m.exec(remote);
  assert.ok(minute, 'remote.sh sets DEMO_RESET_MINUTE');
  assert.equal(Number(minute[1]), DEMO_RESET_MINUTE_UTC);
  assert.match(remote, /date -u \+%H\) % \$\{DEMO_RESET_EVERY_HOURS/, 'the reset goes by the hour in UTC');
  const compose = readFileSync(new URL('../../../.github/workflows/vps.yml', import.meta.url), 'utf8');
  assert.match(compose, /DEMO_RESET_EVERY_HOURS/, 'vps.yml passes DEMO_RESET_EVERY_HOURS to the server');
});

test('the app bar counts down hours and minutes to the reset', () => {
  const at = Date.UTC(2026, 10, 26, 0, 7);
  assert.deepEqual(demoResetCountdown(at - (112 * 60 + 30) * 1000, at), { hours: '1', minutes: '52' });
  assert.deepEqual(demoResetCountdown(at - 5 * 60_000, at), { hours: '0', minutes: '05' });
  assert.deepEqual(demoResetCountdown(at + 60_000, at), { hours: '0', minutes: '00' });
});

test('where only the shared demo organizations start over, only they are warned; elsewhere everything is', async () => {
  const { demoResetConcerns, inSharedDemo, setInSharedDemo, onSharedDemoChange } = await import('./demoReset.ts');
  assert.equal(demoResetConcerns(false, false), true);
  assert.equal(demoResetConcerns(true, false), false);
  assert.equal(demoResetConcerns(true, true), true);
  let heard = 0;
  const stop = onSharedDemoChange(() => { heard++; });
  setInSharedDemo(true);
  setInSharedDemo(true);
  assert.equal(inSharedDemo(), true);
  setInSharedDemo(false);
  stop();
  setInSharedDemo(true);
  assert.equal(heard, 2);
});
