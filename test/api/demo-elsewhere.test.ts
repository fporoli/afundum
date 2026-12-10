import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoElsewhere, forgetDemoElsewhere } from '../../apps/api/src/demo.controller';

const env = { DEMO_INSTANCE_WEB: 'https://appdemo.example/', DEMO_INSTANCE_API: 'https://apidemo.example/api/v1' };
const answer = (body: unknown, ok = true) => (async () => ({ ok, json: async () => body })) as unknown as typeof fetch;

test('another instance\'s demo accounts come without their passwords, by its web app', async () => {
  forgetDemoElsewhere();
  let asked = '';
  const fetcher = (async (url: string) => { asked = url; return { ok: true, json: async () => ({ accounts: [
    { name: 'Admin (Globx)', user: 'admin@acme.com', password: 'admin', group: 'sme', org: 'globx' },
    { name: 'Broken' },
  ] }) }; }) as unknown as typeof fetch;
  const r = await demoElsewhere(env, 1_000, fetcher);
  assert.equal(asked, 'https://apidemo.example/api/v1/auth/demo-accounts');
  assert.deepEqual(r, { url: 'https://appdemo.example', accounts: [{ name: 'Admin (Globx)', user: 'admin@acme.com', group: 'sme', org: 'globx' }] });
  // Kept for ten minutes.
  assert.deepEqual(await demoElsewhere(env, 2_000, answer({ accounts: [] })), r);
});

test('no other instance without both addresses, or when it does not answer', async () => {
  forgetDemoElsewhere();
  assert.equal(await demoElsewhere({}, 1_000, answer({ accounts: [] })), null);
  assert.equal(await demoElsewhere({ DEMO_INSTANCE_WEB: 'https://appdemo.example' }, 1_000, answer({ accounts: [] })), null);
  assert.equal(await demoElsewhere(env, 1_000, answer(null, false)), null);
  forgetDemoElsewhere();
  assert.equal(await demoElsewhere(env, 1_000, (async () => { throw new Error('down'); }) as unknown as typeof fetch), null);
});
