import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DOCUMENT_AAD,
  createGroupKeys,
  createObjectKey,
  createUserKeys,
  decryptBytes,
  encryptBytes,
  groupAad,
  openGroupAccessKey,
  openGroupPrivateKey,
  unlockPrivateKey,
  unwrapObjectKey,
  wrapObjectKey,
} from '@apensum/shared/vault';
import { confidentialKeyId, confidentialPerson, isConfidentialKeyId, keysMatch, parseConfidentialKeys } from '../../apps/api/src/vault-groups.service';

// Confidential documents (docs/VAULT.md "Confidential documents"): what the browsers do, run here with the same code,
// and the server's checks of what they send.
const ORG = '00000000-0000-0000-0000-0000000000a0';
const DEPT = '00000000-0000-0000-0000-0000000000d1';
const [UMA, ULLA, ADAM] = [1, 2, 3].map((n) => `00000000-0000-0000-0000-00000000000${n}`);
const enc = new TextEncoder();

test('a document encrypted for the person and the department key opens for the person, HR and the leader, not with another group\'s seal', async () => {
  const [uma, ulla, adam] = await Promise.all(['uma-pass-123456', 'ulla-pass-123456', 'adam-pass-123456'].map((p) => createUserKeys(p, 100_000)));
  // Ulla (HR) makes the department's group key in her browser, then hands its access key to Adam (the leader).
  const group = await createGroupKeys(ulla.publicKey, groupAad(ORG, DEPT));
  const ullaPriv = await unlockPrivateKey(ulla, 'ulla-pass-123456');
  const access = await openGroupAccessKey(group.wrappedKey, ullaPriv);
  const forAdam = await wrapObjectKey(access, adam.publicKey);

  // Uma uploads a doctor's note: encrypted for herself and the group.
  const docKey = await createObjectKey();
  const file = await encryptBytes(docKey, enc.encode('%PDF doctor\'s note'), DOCUMENT_AAD);
  const forUma = await wrapObjectKey(docKey, uma.publicKey);
  const forGroup = await wrapObjectKey(docKey, group.publicKey);

  const umaKey = await unwrapObjectKey(forUma, await unlockPrivateKey(uma, 'uma-pass-123456'));
  assert.equal(new TextDecoder().decode(await decryptBytes(umaKey, file, DOCUMENT_AAD)), '%PDF doctor\'s note');

  for (const [wrapped, priv] of [[group.wrappedKey, ullaPriv], [forAdam, await unlockPrivateKey(adam, 'adam-pass-123456')]] as const) {
    const groupPriv = await openGroupPrivateKey(group.sealedPrivateKey, await openGroupAccessKey(wrapped, priv), groupAad(ORG, DEPT));
    const key = await unwrapObjectKey(forGroup, groupPriv);
    assert.equal(new TextDecoder().decode(await decryptBytes(key, file, DOCUMENT_AAD)), '%PDF doctor\'s note');
  }
  // The sealed private key is bound to its group: moved to the organization's group it does not open.
  await assert.rejects(openGroupPrivateKey(group.sealedPrivateKey, access, groupAad(ORG, null)));
});

test('the vault field of an upload is parsed strictly', () => {
  const k = 'QUJD';
  assert.deepEqual(parseConfidentialKeys(JSON.stringify({ users: { [UMA]: k }, groups: { [DEPT]: k } })), { users: { [UMA]: k }, groups: { [DEPT]: k } });
  assert.equal(parseConfidentialKeys('not json'), null);
  assert.equal(parseConfidentialKeys({ users: {}, groups: {} }), null, 'nobody could open it');
  assert.equal(parseConfidentialKeys({ users: { 'x': k } }), null, 'not an id');
  assert.equal(parseConfidentialKeys({ users: { [UMA]: 'no spaces allowed' } }), null);
});

test('the keys must be exactly for the recipients: nobody left out, nobody slipped in', () => {
  const recipients = { users: [{ userId: UMA, publicKey: 'p' }], groups: [{ groupId: DEPT, publicKey: 'g' }] };
  assert.equal(keysMatch(recipients, { users: { [UMA]: 'a' }, groups: { [DEPT]: 'b' } }), true);
  assert.equal(keysMatch(recipients, { users: {}, groups: { [DEPT]: 'b' } }), false);
  assert.equal(keysMatch(recipients, { users: { [UMA]: 'a', [ADAM]: 'c' }, groups: { [DEPT]: 'b' } }), false);
  assert.equal(keysMatch(recipients, { users: { [UMA]: 'a' }, groups: {} }), false);
});

test('a confidential key_id names the person it is for', () => {
  assert.equal(isConfidentialKeyId(confidentialKeyId(ORG, UMA)), true);
  assert.equal(confidentialPerson(confidentialKeyId(ORG, UMA)), UMA);
  assert.equal(confidentialPerson(confidentialKeyId(ORG, null)), null);
  assert.equal(isConfidentialKeyId(`ks:local:abc:${ORG}:${UMA}`), false);
  assert.equal(isConfidentialKeyId(null), false);
});

test('the server refuses to read a confidential document and sends it as stored, marked for the browser', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'confidential-'));
  process.env.DOCUMENTS_DIR = dir;
  const { DocumentsService } = await import('../../apps/api/src/documents.service');
  mkdirSync(join(dir, ORG), { recursive: true });
  writeFileSync(join(dir, ORG, 'note.pdf'), Buffer.from('ciphertext'));
  const doc = { id: '00000000-0000-0000-0000-0000000000f1', file_name: 'note.pdf', mime_type: 'application/pdf', storage_path: join(ORG, 'note.pdf'), encrypted_key: 'e2e', key_id: confidentialKeyId(ORG, ULLA) };
  const service = new DocumentsService();
  await assert.rejects(service.read(doc), /confidential-document/);
  const headers: Record<string, string> = {};
  let body: Buffer | null = null;
  const res = { set: (h: Record<string, string>) => Object.assign(headers, h), send: (b: Buffer) => { body = b; }, status: () => res, json: () => res } as never;
  await service.send(res, doc);
  assert.equal(headers['X-Document-Encryption'], 'e2e');
  assert.equal(headers['X-Document-Id'], doc.id);
  assert.equal(String(body), 'ciphertext');
});

test('a confidential document\'s lock names the key the caller opens it with: own first, then department, then organization', async () => {
  const { VaultGroupsService } = await import('../../apps/api/src/vault-groups.service');
  const [D1, D2, D3, D4, PLAIN] = [1, 2, 3, 4, 5].map((n) => `00000000-0000-0000-0000-0000000001${n}0`);
  const G_DEPT = '00000000-0000-0000-0000-0000000002d0';
  const G_ORG = '00000000-0000-0000-0000-0000000002f0';
  // The queries in order: the confidential documents, the caller's own keys, the group keys of the groups they hold.
  const answers = [
    [{ id: D1 }, { id: D2 }, { id: D3 }, { id: D4 }],
    [{ object_id: D1 }],
    [{ object_id: D2, group_id: G_ORG }, { object_id: D2, group_id: G_DEPT }, { object_id: D3, group_id: G_ORG }, { object_id: D1, group_id: G_DEPT }],
  ];
  let call = 0;
  const db = { execute: async () => ({ rows: answers[call++] }) };
  const svc = new VaultGroupsService();
  (svc as unknown as { myGroups: () => Promise<unknown[]> }).myGroups = async () => [{ id: G_DEPT, department_id: DEPT }, { id: G_ORG, department_id: null }];
  const locks = await svc.documentLocks(db as never, ORG, [D1, D2, D3, D4, PLAIN, null, 'nope'], ULLA);
  assert.deepEqual(locks, { [D1]: 'own', [D2]: 'department', [D3]: 'org', [D4]: 'none' });
  assert.deepEqual(await svc.documentLocks(db as never, ORG, [null, 'nope'], ULLA), {}, 'no query without an id');
});
