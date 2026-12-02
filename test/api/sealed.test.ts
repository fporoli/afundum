import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { AzureKeyStore, LocalKeyStore, keyStoreFrom } from '../../apps/api/src/key-store';
import { isSealed, openValue, readValue, sealValue, sealingAvailable, useKeyStores } from '../../apps/api/src/sealed';
import { parseMasterKey } from '../../apps/api/src/document-crypto';

const ORG = '11111111-1111-1111-1111-111111111111';
const OTHER = '22222222-2222-2222-2222-222222222222';
const master = parseMasterKey(randomBytes(32).toString('base64'));
const local = new LocalKeyStore(master, [master]);

test('a sealed value opens only for its organization, table and record', async (t) => {
  useKeyStores({ current: local, local });
  t.after(() => useKeyStores(null));
  const where = { table: 'hr.reviews', id: 'aaaaaaaa-0000-0000-0000-000000000001' };
  const sealed = await sealValue(ORG, where, { goals: ['ship it'], rating: 3 });
  assert.ok(sealed && isSealed(sealed));
  assert.equal(sealed.ks, 'local');
  assert.ok(!JSON.stringify(sealed).includes('ship it'));
  assert.deepEqual(await openValue(ORG, where, sealed), { goals: ['ship it'], rating: 3 });
  useKeyStores({ current: local, local }); // the cache forgotten: unwrapped again
  await assert.rejects(openValue(ORG, { ...where, id: 'aaaaaaaa-0000-0000-0000-000000000002' }, sealed));
  await assert.rejects(openValue(OTHER, where, sealed));
  // A plain value from before reads as it is.
  assert.deepEqual(await readValue(ORG, where, { goals: [] }), { goals: [] });
});

test('without a key store nothing is sealed', async (t) => {
  useKeyStores({ current: null, local: null });
  t.after(() => useKeyStores(null));
  assert.equal(sealingAvailable(), false);
  assert.equal(await sealValue(ORG, { table: 't', id: 'x' }, 'text'), null);
});

test('the store comes from the settings: a key vault, else DOCUMENTS_KEY, else none', () => {
  const key = randomBytes(32).toString('base64');
  assert.equal(keyStoreFrom({ DOCUMENTS_KEY: key })?.kind, 'local');
  assert.equal(keyStoreFrom({}), null);
  assert.equal(keyStoreFrom({ DOCUMENTS_KEY: key, KEY_VAULT_URL: 'https://apensum-test-keys.vault.azure.net', KEY_VAULT_TENANT_ID: 't', KEY_VAULT_CLIENT_ID: 'c', KEY_VAULT_CLIENT_SECRET: 's' })?.kind, 'azure');
  // A vault address that is no Azure vault, or missing credentials: the local store, with a warning.
  assert.equal(keyStoreFrom({ DOCUMENTS_KEY: key, KEY_VAULT_URL: 'https://evil.example.com', KEY_VAULT_TENANT_ID: 't', KEY_VAULT_CLIENT_ID: 'c', KEY_VAULT_CLIENT_SECRET: 's' })?.kind, 'local');
});

test('Azure: the organization\'s key is made on first use, wraps and unwraps in the vault, and is deleted', async () => {
  const calls: string[] = [];
  let keyExists = false;
  const fakeFetch = (async (url: string, init?: { method?: string; body?: string }) => {
    const u = String(url);
    calls.push(`${init?.method ?? 'GET'} ${u.replace(/\?.*$/, '').replace('https://apensum-test-keys.vault.azure.net', '')}`);
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
    if (u.startsWith('https://login.microsoftonline.com/')) return json(200, { access_token: 'tok', expires_in: 3600 });
    if (u.includes('/create')) { keyExists = true; return json(200, { key: { kid: 'x' } }); }
    if (u.includes('/wrapkey')) return keyExists ? json(200, { kid: `https://v/keys/org-${ORG}/0123456789abcdef0123456789abcdef`, value: Buffer.from('wrapped').toString('base64url') }) : json(404, { error: { code: 'KeyNotFound' } });
    if (u.includes('/unwrapkey')) return json(200, { value: Buffer.from('recordkey').toString('base64url') });
    if (init?.method === 'DELETE') return json(200, {});
    return json(404, {});
  }) as unknown as typeof fetch;
  const store = new AzureKeyStore({ url: 'https://apensum-test-keys.vault.azure.net', tenantId: 't', clientId: 'c', clientSecret: 's' }, fakeFetch);
  const w = await store.wrap(ORG, Buffer.from('recordkey'));
  assert.equal(w.keyVersion, '0123456789abcdef0123456789abcdef');
  assert.deepEqual(calls.filter((c) => !c.includes('login.')), [
    `POST /keys/org-${ORG}/wrapkey`, `POST /keys/org-${ORG}/create`, `POST /keys/org-${ORG}/wrapkey`,
  ]);
  assert.equal((await store.unwrap(ORG, w.wrapped, w.keyVersion)).toString(), 'recordkey');
  await assert.rejects(store.unwrap(ORG, w.wrapped, '../other'));
  await assert.rejects(store.wrap('not-an-org', Buffer.from('k')));
  assert.equal(await store.deleteKey(ORG), true);
  // One sign-in for all of it.
  assert.equal(calls.filter((c) => c.includes('login.')).length, 1);
});

test('a local wrap opens only with the master key that made it (rotation keeps the previous one)', async () => {
  const next = parseMasterKey(randomBytes(32).toString('base64'));
  const w = await local.wrap(ORG, Buffer.from('k'));
  const rotated = new LocalKeyStore(next, [next, master]);
  assert.equal((await rotated.unwrap(ORG, w.wrapped, w.keyVersion)).toString(), 'k');
  await assert.rejects(new LocalKeyStore(next, [next]).unwrap(ORG, w.wrapped, w.keyVersion));
  await assert.rejects(local.unwrap(OTHER, w.wrapped, w.keyVersion));
});
