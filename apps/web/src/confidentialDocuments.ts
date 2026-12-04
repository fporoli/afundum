// Confidential documents (docs/VAULT.md "Confidential documents"): a doctor's note or a personnel file upload the
// uploader marks confidential is encrypted here, before it leaves the browser, for the person it is about and a group
// key (their department's: leader and HR; or HR's). Opening one decrypts it here; the server only ever has ciphertext.
// After each unlock this browser also hands keys on that only it can: new groups, new group members (a new leader, a
// new HR person), and documents to the person they are about once that person has set up encryption.
import {
  DOCUMENT_AAD,
  createGroupKeys,
  createObjectKey,
  decryptBytes,
  encryptBytes,
  groupAad,
  openGroupPrivateKey,
  unwrapObjectKey,
  wrapObjectKey,
} from '@apensum/shared/vault';
import { KeyringError, groupKeyOf, myPublicKey, onKeyringUnlocked, rememberGroupKey, requestUnlock, unwrapForMe } from './vaultKeyring';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

type Headers = () => Promise<Record<string, string>>;

async function call(orgId: string, headers: Headers, path: string, method = 'GET', body?: unknown) {
  const res = await fetch(`${API}/organizations/${orgId}/vault/confidential/${path}`, {
    method,
    headers: { ...(await headers()), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (data?.ok === false || !res.ok) throw new KeyringError(data?.error ?? 'error');
  return data;
}

interface GroupRef { groupId: string; departmentId: string | null; sealedPrivateKey: string; accessKey: string }

async function openGroup(orgId: string, g: GroupRef): Promise<CryptoKey> {
  const cached = groupKeyOf(g.groupId);
  if (cached) return cached;
  const access = await unwrapForMe(g.accessKey);
  const key = await openGroupPrivateKey(g.sealedPrivateKey, access, groupAad(orgId, g.departmentId));
  rememberGroupKey(g.groupId, key);
  return key;
}

/** A confidential document's key, through the caller's own copy or a group's. */
async function documentKey(orgId: string, headers: Headers, documentId: string): Promise<CryptoKey> {
  const info = await call(orgId, headers, `documents/${encodeURIComponent(documentId)}/key`);
  if (typeof info.wrappedKey === 'string') return unwrapForMe(info.wrappedKey);
  return unwrapObjectKey(info.group.wrappedKey, await openGroup(orgId, info.group));
}

/**
 * A downloaded document's content: as it came, or, for a confidential one (`X-Document-Encryption: e2e`), decrypted
 * here. While the keys are locked it asks to unlock and throws `KeyringError('locked')`.
 */
export async function documentBlob(res: Response, orgId: string, headers: Headers): Promise<Blob> {
  if (res.headers.get('X-Document-Encryption') !== 'e2e') return res.blob();
  const documentId = res.headers.get('X-Document-Id') ?? '';
  const type = (res.headers.get('Content-Type') ?? 'application/octet-stream').split(';')[0];
  const bytes = new Uint8Array(await res.arrayBuffer());
  let key: CryptoKey;
  try {
    key = await documentKey(orgId, headers, documentId);
  } catch (e) {
    if (e instanceof KeyringError && e.message === 'locked') requestUnlock();
    throw e;
  }
  return new Blob([await decryptBytes(key, bytes, DOCUMENT_AAD)], { type });
}

/** Who a confidential document is for: the person (when they see it), and their department's key or HR's. */
export interface ConfidentialRule { forPerson: boolean; group: 'department' | 'org' }

/** Encrypts a file for a confidential upload: the encrypted file, and the `vault` field (its key for each recipient). */
export async function encryptConfidential(orgId: string, headers: Headers, file: File, personId: string, rule: ConfidentialRule): Promise<{ file: File; vault: string }> {
  const r = await call(orgId, headers, `recipients?person=${encodeURIComponent(personId)}&forPerson=${rule.forPerson ? '1' : '0'}&group=${rule.group}`);
  const key = await createObjectKey();
  const sealed = await encryptBytes(key, new Uint8Array(await file.arrayBuffer()), DOCUMENT_AAD);
  const users: Record<string, string> = {};
  const groups: Record<string, string> = {};
  for (const u of r.users as { userId: string; publicKey: string }[]) users[u.userId] = await wrapObjectKey(key, u.publicKey);
  for (const g of r.groups as { groupId: string; publicKey: string }[]) groups[g.groupId] = await wrapObjectKey(key, g.publicKey);
  return { file: new File([sealed], file.name, { type: file.type || 'application/octet-stream' }), vault: JSON.stringify({ users, groups }) };
}

/** The hand-overs only this unlocked browser can do (two rounds: a group made in the first gets its members in the second). */
export async function handOverConfidentialKeys(orgId: string, headers: Headers): Promise<void> {
  for (let round = 0; round < 2; round++) {
    const p = await call(orgId, headers, 'pending');
    let made = 0;
    const me = myPublicKey();
    for (const c of p.create as { departmentId: string | null }[]) {
      if (!me) break;
      const rec = await createGroupKeys(me, groupAad(orgId, c.departmentId));
      await call(orgId, headers, 'groups', 'POST', { departmentId: c.departmentId, ...rec }).then(() => { made++; }, () => {});
    }
    for (const m of p.members as (GroupRef & { userId: string; publicKey: string })[]) {
      const access = await unwrapForMe(m.accessKey);
      await call(orgId, headers, `groups/${m.groupId}/members/${m.userId}`, 'PUT', { wrappedKey: await wrapObjectKey(access, m.publicKey) }).catch(() => {});
    }
    for (const d of p.documents as { documentId: string; userId: string; publicKey: string; group: GroupRef & { wrappedKey: string } }[]) {
      const key = await unwrapObjectKey(d.group.wrappedKey, await openGroup(orgId, d.group));
      await call(orgId, headers, `documents/${d.documentId}/keys/${d.userId}`, 'PUT', { wrappedKey: await wrapObjectKey(key, d.publicKey) }).catch(() => {});
    }
    if (!made) break;
  }
}

onKeyringUnlocked(handOverConfidentialKeys);
