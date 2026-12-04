import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { encryptDocument, parseMasterKey } from '../../apps/api/src/document-crypto';
import { decryptStored, encryptStored, forgetDocumentKeys, isKeyStoreId } from '../../apps/api/src/document-keys';
import { LocalKeyStore, type KeyStore } from '../../apps/api/src/key-store';
import { shredPerson, useKeyStores } from '../../apps/api/src/sealed';

const master = parseMasterKey(randomBytes(32).toString('base64'));
const local = new LocalKeyStore(master, [master]);
const ORG = '11111111-1111-1111-1111-111111111111';
const OTHER = '22222222-2222-2222-2222-222222222222';
const UMA = '33333333-3333-3333-3333-333333333333';
const UELI = '44444444-4444-4444-4444-444444444444';

test('a person\'s document is wrapped by their key and round-trips; an organization\'s by its key', async (t) => {
  useKeyStores({ current: local, local });
  t.after(() => useKeyStores(null));
  const plain = Buffer.from('Timesheet March: 168 h');
  const mine = await encryptStored(plain, ORG, UMA);
  assert.ok(!mine.file.includes(plain));
  assert.equal(mine.keyId, `ks:local:${master.id}:${ORG}:${UMA}`);
  assert.ok(isKeyStoreId(mine.keyId));
  forgetDocumentKeys();
  assert.deepEqual(await decryptStored(mine.file, mine.encryptedKey, mine.keyId), plain);
  const org = await encryptStored(plain, ORG, null);
  assert.equal(org.keyId, `ks:local:${master.id}:${ORG}`);
  forgetDocumentKeys();
  assert.deepEqual(await decryptStored(org.file, org.encryptedKey, org.keyId), plain);
});

test('a wrapped key does not open for another person or organization', async (t) => {
  useKeyStores({ current: local, local });
  t.after(() => useKeyStores(null));
  const doc = await encryptStored(Buffer.from('receipt'), ORG, UMA);
  forgetDocumentKeys();
  await assert.rejects(decryptStored(doc.file, doc.encryptedKey, doc.keyId!.replace(UMA, UELI)));
  await assert.rejects(decryptStored(doc.file, doc.encryptedKey, doc.keyId!.replace(ORG, OTHER)));
  await assert.rejects(decryptStored(doc.file, doc.encryptedKey, doc.keyId!.replace(`:${UMA}`, '')));
});

test('documents stored with DOCUMENTS_KEY before stay readable, and plain ones stay plain', async (t) => {
  useKeyStores({ current: local, local });
  t.after(() => useKeyStores(null));
  const plain = Buffer.from('old doctor\'s note');
  const old = encryptDocument(plain, master);
  assert.ok(!isKeyStoreId(old.keyId));
  const prev = process.env.DOCUMENTS_KEY;
  process.env.DOCUMENTS_KEY = master.key.toString('base64');
  t.after(() => { if (prev === undefined) delete process.env.DOCUMENTS_KEY; else process.env.DOCUMENTS_KEY = prev; });
  assert.deepEqual(await decryptStored(old.file, old.encryptedKey, old.keyId), plain);
  assert.deepEqual(await decryptStored(plain, null, null), plain);
});

test('shredding a person deletes their key in the store, and their documents no longer open', async (t) => {
  const deleted: string[] = [];
  const keys = new Map<string, Buffer>();
  const vault: KeyStore = {
    kind: 'azure',
    async wrap(orgId, recordKey, person) { const w = randomBytes(16).toString('base64url'); keys.set(`${orgId}/${person ?? ''}/${w}`, recordKey); return { wrapped: w, keyVersion: 'a'.repeat(32) }; },
    async unwrap(orgId, wrapped, _v, person) { const k = keys.get(`${orgId}/${person ?? ''}/${wrapped}`); if (!k) throw new Error('gone'); return k; },
    async deleteKey(orgId, person) { deleted.push(`${orgId}/${person ?? ''}`); for (const k of [...keys.keys()]) if (k.startsWith(`${orgId}/${person ?? ''}/`)) keys.delete(k); return true; },
  };
  useKeyStores({ current: vault, local });
  t.after(() => useKeyStores(null));
  const doc = await encryptStored(Buffer.from('year statement'), ORG, UMA);
  assert.match(doc.keyId!, /^ks:azure:a{32}:/);
  assert.equal(await shredPerson(ORG, UMA), true);
  assert.deepEqual(deleted, [`${ORG}/${UMA}`]);
  forgetDocumentKeys();
  await assert.rejects(decryptStored(doc.file, doc.encryptedKey, doc.keyId));
});
