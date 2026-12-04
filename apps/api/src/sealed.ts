import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { keyStoresFrom, type KeyStore } from './key-store';

/**
 * Sealed fields (docs/dev/ACCESS.md "Sealed fields", the review plan's step 3): a module stores a record's sensitive
 * values as one envelope, encrypted with a key of its own (AES-256-GCM) that is wrapped by the organization's key in
 * the key store (key-store.ts). The envelope is bound to organization, table and record id, so one copied into another
 * row does not open. A database dump holds ciphertext and wrapped keys only. Modules open it only after their access
 * check; unwrapped record keys stay in memory for at most a minute.
 */
export interface Sealed {
  /** Format. */
  v: 1;
  /** The store that wrapped the record key. */
  ks: 'azure' | 'local';
  /** The organization key's version that wrapped it. */
  kv: string;
  /** The record key, wrapped. */
  wk: string;
  iv: string;
  ct: string;
}

let stores: { current: KeyStore | null; local: KeyStore | null } | null = null;
const getStores = () => (stores ??= keyStoresFrom());

/** The instance's key stores (documents' keys use them too, document-keys.ts). */
export function keyStores(): { current: KeyStore | null; local: KeyStore | null } {
  return getStores();
}

/** For tests: the stores to use (null: read them from the environment again). */
export function useKeyStores(next: { current: KeyStore | null; local: KeyStore | null } | null): void {
  stores = next;
  keys.clear();
}

/** Whether values are sealed on this instance (a key vault or DOCUMENTS_KEY). */
export function sealingAvailable(): boolean {
  return getStores().current !== null;
}

/** Whether a stored value is an envelope (else a plain value from before, or from an instance without sealing). */
export function isSealed(value: unknown): value is Sealed {
  const s = value as Partial<Sealed> | null;
  return !!s && s.v === 1 && (s.ks === 'azure' || s.ks === 'local') && typeof s.wk === 'string' && typeof s.iv === 'string' && typeof s.ct === 'string';
}

const KEY_TTL_MS = 60_000;
const keys = new Map<string, { key: Buffer; at: number }>();

const aad = (orgId: string, where: { table: string; id: string }) => Buffer.from(`${orgId}|${where.table}|${where.id}`);

/** Seals a value (anything JSON) for one record; null when this instance seals nothing. */
export async function sealValue(orgId: string, where: { table: string; id: string }, value: unknown): Promise<Sealed | null> {
  const store = getStores().current;
  if (!store) return null;
  const recordKey = randomBytes(32);
  const { wrapped, keyVersion } = await store.wrap(orgId, recordKey);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', recordKey, iv);
  cipher.setAAD(aad(orgId, where));
  const ct = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(value ?? null), 'utf8')), cipher.final(), cipher.getAuthTag()]);
  keys.set(wrapped, { key: recordKey, at: Date.now() }); // real time: a cache
  return { v: 1, ks: store.kind, kv: keyVersion, wk: wrapped, iv: iv.toString('base64url'), ct: ct.toString('base64url') };
}

/** Opens a record's envelope (after the module's access check). Throws when it does not open (another row, a lost key). */
export async function openValue<T = unknown>(orgId: string, where: { table: string; id: string }, sealed: Sealed): Promise<T> {
  const now = Date.now(); // real time: a cache
  let recordKey = keys.get(sealed.wk);
  if (!recordKey || now - recordKey.at > KEY_TTL_MS) {
    const { current, local } = getStores();
    const store = sealed.ks === 'azure' ? (current?.kind === 'azure' ? current : null) : local;
    if (!store) throw new Error(`sealed: no ${sealed.ks} key store on this instance`);
    recordKey = { key: await store.unwrap(orgId, sealed.wk, sealed.kv), at: now };
    keys.set(sealed.wk, recordKey);
    if (keys.size > 5000) for (const [k, v] of keys) if (now - v.at > KEY_TTL_MS) keys.delete(k);
  }
  const raw = Buffer.from(sealed.ct, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', recordKey.key, Buffer.from(sealed.iv, 'base64url'));
  decipher.setAAD(aad(orgId, where));
  decipher.setAuthTag(raw.subarray(raw.length - 16));
  const plain = Buffer.concat([decipher.update(raw.subarray(0, raw.length - 16)), decipher.final()]);
  return JSON.parse(plain.toString('utf8')) as T;
}

/** A stored value as the module wrote it: opened when sealed, else as it is (plain from before). */
export async function readValue<T = unknown>(orgId: string, where: { table: string; id: string }, stored: unknown): Promise<T> {
  return isSealed(stored) ? openValue<T>(orgId, where, stored) : (stored as T);
}

/**
 * Deletes an organization's key: every value sealed for it becomes unreadable, in backups too (Azure only).
 * The keys of its people (their documents) go with `shredPerson` each.
 */
export async function shredOrganization(orgId: string): Promise<boolean> {
  const store = getStores().current;
  return store ? store.deleteKey(orgId) : false;
}

/** Deletes a person's key in an organization: the documents stored for them become unreadable, in backups too (Azure only). */
export async function shredPerson(orgId: string, personId: string): Promise<boolean> {
  const store = getStores().current;
  return store ? store.deleteKey(orgId, personId) : false;
}
