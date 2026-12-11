import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AuthController, termsUrl } from '../../apps/api/src/auth.controller';

// The terms a registration accepts (TERMS_URL, the hosted production only).

test('the terms come from TERMS_URL only, and only an https address counts', () => {
  assert.equal(termsUrl({}), null);
  assert.equal(termsUrl({ TERMS_URL: ' https://example.ch/de/agb/ ' }), 'https://example.ch/de/agb/');
  assert.equal(termsUrl({ TERMS_URL: 'http://example.ch/agb' }), null);
  assert.equal(termsUrl({ TERMS_URL: 'javascript:alert(1)' }), null);
  assert.equal(termsUrl({ TERMS_URL: 'https://example.ch/"><script>' }), null);
});

test('with terms, nobody registers without accepting them, and nothing is written', async () => {
  const saved = process.env.TERMS_URL;
  const touched: string[] = [];
  const db = new Proxy({}, { get: (_t, key) => { touched.push(String(key)); return () => { throw new Error('no database'); }; } });
  const auth = new AuthController({ getDb: () => db } as never, { record: async () => {} } as never);
  const body = { email: 'new@example.ch', displayName: 'New', password: 'a-long-password' };
  try {
    process.env.TERMS_URL = 'https://example.ch/de/agb/';
    assert.deepEqual(await auth.register(body), { ok: false, error: 'terms-required' });
    assert.deepEqual(await auth.register({ ...body, acceptTerms: 'yes' }), { ok: false, error: 'terms-required' });
    assert.deepEqual(touched, []);
    assert.deepEqual(auth.terms(), { url: 'https://example.ch/de/agb/' });
    delete process.env.TERMS_URL;
    assert.deepEqual(auth.terms(), { url: null });
  } finally {
    if (saved === undefined) delete process.env.TERMS_URL;
    else process.env.TERMS_URL = saved;
  }
});
