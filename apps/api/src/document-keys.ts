import { currentMasterKey, decryptDocument, decryptFile, encryptDocument, encryptFile, masterKeys } from './document-crypto';
import { keyStores } from './sealed';

/**
 * How a stored file's data key is kept (docs/dev/FEATURES.md "Documents", docs/dev/ACCESS.md "Sealed fields"):
 *
 * - In the key store (key-store.ts): wrapped by the key of the person the document is about, or by the organization's
 *   key when it is about nobody in particular. With Azure Key Vault every wrap and unwrap happens in the vault and is
 *   logged there; deleting a person's key (`shredPerson`) makes their documents unreadable, backups included.
 *   `key_id` then reads `ks:<store>:<key version>:<orgId>[:<personId>]` and `encrypted_key` holds the wrapped key.
 * - Before that (and on an instance without a key store but with DOCUMENTS_KEY, which cannot happen today since the
 *   local store is DOCUMENTS_KEY): wrapped by the instance's DOCUMENTS_KEY, `key_id` its fingerprint. Such files stay
 *   readable; they are not rewrapped.
 * - No key at all: the file is stored plain (`encrypted_key` null).
 *
 * Unwrapped data keys stay in memory for at most a minute, so a preview followed by a download asks the vault once.
 */
export interface StoredKey {
  file: Buffer;
  encryptedKey: string | null;
  keyId: string | null;
}

const PREFIX = 'ks:';
const ID = /^[0-9a-f-]{36}$/i;
const KEY_TTL_MS = 60_000;
const keys = new Map<string, { key: Buffer; at: number }>();

/** Whether a `key_id` names a key-store wrap (else a DOCUMENTS_KEY fingerprint). */
export function isKeyStoreId(keyId: string | null | undefined): boolean {
  return !!keyId && keyId.startsWith(PREFIX);
}

/** Encrypts a file for an organization and, when it is about one person, for that person. */
export async function encryptStored(plain: Buffer, orgId: string, person?: string | null): Promise<StoredKey> {
  const store = keyStores().current;
  if (store) {
    const owner = person && ID.test(person) ? person.toLowerCase() : undefined;
    const { file, dataKey } = encryptFile(plain);
    const { wrapped, keyVersion } = await store.wrap(orgId, dataKey, owner);
    keys.set(wrapped, { key: dataKey, at: Date.now() }); // real time: a cache
    return { file, encryptedKey: wrapped, keyId: `${PREFIX}${store.kind}:${keyVersion}:${orgId.toLowerCase()}${owner ? `:${owner}` : ''}` };
  }
  const master = currentMasterKey();
  if (!master) return { file: plain, encryptedKey: null, keyId: null };
  const sealed = encryptDocument(plain, master);
  return { file: sealed.file, encryptedKey: sealed.encryptedKey, keyId: sealed.keyId };
}

/** Decrypts a stored file as its row describes it; throws when the key is gone (shredded, not configured) or the file was altered. */
export async function decryptStored(file: Buffer, encryptedKey: string | null, keyId: string | null): Promise<Buffer> {
  if (!encryptedKey || !keyId) return file;
  if (!isKeyStoreId(keyId)) return decryptDocument(file, encryptedKey, keyId, masterKeys());
  const [kind, keyVersion, orgId, person] = keyId.slice(PREFIX.length).split(':');
  const now = Date.now(); // real time: a cache
  let dataKey = keys.get(encryptedKey);
  if (!dataKey || now - dataKey.at > KEY_TTL_MS) {
    const { current, local } = keyStores();
    const store = kind === 'azure' ? (current?.kind === 'azure' ? current : null) : kind === 'local' ? local : null;
    if (!store) throw new Error(`document: no ${kind} key store on this instance`);
    dataKey = { key: await store.unwrap(orgId, encryptedKey, keyVersion, person || undefined), at: now };
    keys.set(encryptedKey, dataKey);
    if (keys.size > 5000) for (const [k, v] of keys) if (now - v.at > KEY_TTL_MS) keys.delete(k);
  }
  return decryptFile(file, dataKey.key);
}

/** For tests: forgets the unwrapped keys. */
export function forgetDocumentKeys(): void {
  keys.clear();
}
