import { constants, createCipheriv, createDecipheriv, createPublicKey, hkdfSync, publicEncrypt, randomBytes, type KeyObject } from 'node:crypto';
import { currentMasterKey, masterKeys, type MasterKey } from './document-crypto';

/**
 * Where the organizations' keys live (sealed fields, sealed.ts; docs/dev/ACCESS.md "Sealed fields"): one key per
 * organization, never in the database. A record's own key is wrapped by its organization's key; only the API, after a
 * module's access check, has it unwrapped.
 *
 * - Azure Key Vault (KEY_VAULT_URL, KEY_VAULT_TENANT_ID, KEY_VAULT_CLIENT_ID, KEY_VAULT_CLIENT_SECRET): an RSA 2048 key
 *   `org-<orgId>` per organization (and `org-<orgId>-p-<personId>` per person, for documents), made on first use.
 *   Wrapping needs only the public half, so the API wraps itself with it (RSA-OAEP-256, the public key fetched from the
 *   vault and kept ten minutes): storing costs no call. Unwrapping happens in the vault, which logs each; the private
 *   key never leaves it. Deleting a key makes what it wrapped unreadable, in backups too.
 * - Without a vault, the instance's DOCUMENTS_KEY: an AES-256 key per organization derived from it (HKDF), so a
 *   database dump alone is still unreadable (dev, local, and servers until their vault is set up).
 * - Neither: nothing is sealed (`available` false); modules then store plain values, as files stay plain without
 *   DOCUMENTS_KEY.
 */
export interface KeyStore {
  /** `azure` or `local`; written into every wrap, so a record names the store that can open it. */
  readonly kind: 'azure' | 'local';
  /**
   * `person`: a key of that person in the organization (their documents, documents.service.ts) instead of the
   * organization's; deleting it shreds what was wrapped for them alone.
   */
  wrap(orgId: string, recordKey: Buffer, person?: string): Promise<{ wrapped: string; keyVersion: string }>;
  unwrap(orgId: string, wrapped: string, keyVersion: string, person?: string): Promise<Buffer>;
  /** Deletes the organization's key, or a person's (crypto-shredding). The local store derives its keys and cannot. */
  deleteKey(orgId: string, person?: string): Promise<boolean>;
}

const ORG = /^[0-9a-f-]{36}$/i;
const b64url = (b: Buffer) => b.toString('base64url');

/** What a key belongs to: the organization (`org:<id>`, as before persons existed) or one person in it. */
function scope(orgId: string, person?: string): string {
  if (!ORG.test(orgId) || (person !== undefined && !ORG.test(person))) throw new Error('key-store: bad organization or person');
  return person ? `org:${orgId}:person:${person}` : `org:${orgId}`;
}

/** The organization's (or a person's) AES-256 key derived from a master key (the local store). */
function derivedKey(master: MasterKey, scoped: string): Buffer {
  return Buffer.from(hkdfSync('sha256', master.key, Buffer.from('apensum-sealed'), Buffer.from(scoped), 32));
}

export class LocalKeyStore implements KeyStore {
  readonly kind = 'local' as const;
  constructor(private readonly current: MasterKey, private readonly all: readonly MasterKey[]) {}

  async wrap(orgId: string, recordKey: Buffer, person?: string) {
    const scoped = scope(orgId, person);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', derivedKey(this.current, scoped), iv);
    cipher.setAAD(Buffer.from(scoped));
    const ct = Buffer.concat([cipher.update(recordKey), cipher.final()]);
    return { wrapped: b64url(Buffer.concat([iv, cipher.getAuthTag(), ct])), keyVersion: this.current.id };
  }

  async unwrap(orgId: string, wrapped: string, keyVersion: string, person?: string) {
    const scoped = scope(orgId, person);
    const master = this.all.find((k) => k.id === keyVersion);
    if (!master) throw new Error(`key-store: master key ${keyVersion} is not configured (DOCUMENTS_KEY / DOCUMENTS_KEY_PREVIOUS)`);
    const raw = Buffer.from(wrapped, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', derivedKey(master, scoped), raw.subarray(0, 12));
    decipher.setAAD(Buffer.from(scoped));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
  }

  async deleteKey(): Promise<boolean> {
    return false;
  }
}

type Fetch = typeof fetch;

export class AzureKeyStore implements KeyStore {
  readonly kind = 'azure' as const;
  private token: { value: string; until: number } | null = null;
  private readonly made = new Set<string>();
  // Public halves of the keys, to wrap with here (real time: a cache of ten minutes, dropped when a key is deleted).
  private readonly publicKeys = new Map<string, { key: KeyObject; version: string; at: number }>();

  constructor(
    private readonly cfg: { url: string; tenantId: string; clientId: string; clientSecret: string },
    private readonly fetchFn: Fetch = fetch,
  ) {}

  private async accessToken(): Promise<string> {
    const now = Date.now(); // real time: an access token's expiry
    if (this.token && this.token.until > now + 60_000) return this.token.value;
    const res = await this.fetchFn(`https://login.microsoftonline.com/${encodeURIComponent(this.cfg.tenantId)}/oauth2/v2.0/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret, scope: 'https://vault.azure.net/.default' }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`key-store: Azure sign-in failed (${res.status})`);
    const data = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) throw new Error('key-store: Azure sign-in gave no token');
    this.token = { value: data.access_token, until: now + (data.expires_in ?? 3000) * 1000 };
    return data.access_token;
  }

  private async call(path: string, method: string, body?: unknown): Promise<{ status: number; data: Record<string, unknown> }> {
    const res = await this.fetchFn(`${this.cfg.url.replace(/\/+$/, '')}${path}${path.includes('?') ? '&' : '?'}api-version=7.4`, {
      method,
      headers: { Authorization: `Bearer ${await this.accessToken()}`, 'Content-Type': 'application/json' },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, data };
  }

  /** `org-<orgId>`, or `org-<orgId>-p-<personId>` for a person's key. */
  private keyName(orgId: string, person?: string): string {
    scope(orgId, person);
    return person ? `org-${orgId.toLowerCase()}-p-${person.toLowerCase()}` : `org-${orgId.toLowerCase()}`;
  }

  private async ensureKey(name: string): Promise<void> {
    if (this.made.has(name)) return;
    const created = await this.call(`/keys/${name}/create`, 'POST', { kty: 'RSA', key_size: 2048, key_ops: ['wrapKey', 'unwrapKey'] });
    if (created.status >= 300) throw new Error(`key-store: creating a key failed (${created.status})`);
    this.made.add(name);
  }

  /** The key's public half and version, from the vault (made there on first use), kept ten minutes. */
  private async publicKey(name: string): Promise<{ key: KeyObject; version: string }> {
    const now = Date.now(); // real time: a cache
    const cached = this.publicKeys.get(name);
    if (cached && now - cached.at < 600_000) return cached;
    let res = await this.call(`/keys/${name}`, 'GET');
    if (res.status === 404) {
      // The first value sealed with this key: it is made now.
      await this.ensureKey(name);
      res = await this.call(`/keys/${name}`, 'GET');
    }
    const jwk = res.data.key as { kid?: unknown; kty?: unknown; n?: unknown; e?: unknown } | undefined;
    if (res.status >= 300 || !jwk || typeof jwk.kid !== 'string' || typeof jwk.n !== 'string' || typeof jwk.e !== 'string') throw new Error(`key-store: reading the key failed (${res.status})`);
    const version = jwk.kid.split('/').pop() ?? '';
    if (!/^[0-9a-f]{32}$/i.test(version)) throw new Error('key-store: bad key version');
    const entry = { key: createPublicKey({ key: { kty: 'RSA', n: jwk.n, e: jwk.e }, format: 'jwk' }), version, at: now };
    this.made.add(name);
    this.publicKeys.set(name, entry);
    return entry;
  }

  /** RSA-OAEP-256 with the key's public half, here: the vault's `unwrapkey` opens it. */
  async wrap(orgId: string, recordKey: Buffer, person?: string) {
    const { key, version } = await this.publicKey(this.keyName(orgId, person));
    const wrapped = publicEncrypt({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, recordKey);
    return { wrapped: b64url(wrapped), keyVersion: version };
  }

  async unwrap(orgId: string, wrapped: string, keyVersion: string, person?: string) {
    if (!/^[0-9a-f]{32}$/i.test(keyVersion)) throw new Error('key-store: bad key version');
    const res = await this.call(`/keys/${this.keyName(orgId, person)}/${keyVersion}/unwrapkey`, 'POST', { alg: 'RSA-OAEP-256', value: wrapped });
    if (res.status >= 300 || typeof res.data.value !== 'string') throw new Error(`key-store: unwrapping failed (${res.status})`);
    return Buffer.from(res.data.value, 'base64url');
  }

  async deleteKey(orgId: string, person?: string): Promise<boolean> {
    const name = this.keyName(orgId, person);
    const res = await this.call(`/keys/${name}`, 'DELETE');
    this.made.delete(name);
    this.publicKeys.delete(name);
    return res.status < 300 || res.status === 404;
  }
}

/** The instance's key store from its settings: Azure Key Vault, else DOCUMENTS_KEY, else none. */
export function keyStoreFrom(env: NodeJS.ProcessEnv = process.env): KeyStore | null {
  const url = (env.KEY_VAULT_URL ?? '').trim();
  if (url) {
    const tenantId = (env.KEY_VAULT_TENANT_ID ?? '').trim();
    const clientId = (env.KEY_VAULT_CLIENT_ID ?? '').trim();
    const clientSecret = env.KEY_VAULT_CLIENT_SECRET ?? '';
    if (/^https:\/\/[a-z0-9-]+\.vault\.azure\.net\/?$/i.test(url) && tenantId && clientId && clientSecret) return new AzureKeyStore({ url, tenantId, clientId, clientSecret });
    console.warn('WARNING: KEY_VAULT_URL is set but not usable (needs https://<name>.vault.azure.net and KEY_VAULT_TENANT_ID, KEY_VAULT_CLIENT_ID, KEY_VAULT_CLIENT_SECRET)');
  }
  const master = currentMasterKey(env);
  return master ? new LocalKeyStore(master, masterKeys(env)) : null;
}

/** Each kind of store that can open what was sealed: the vault and DOCUMENTS_KEY (a vault set up later still opens older local wraps). */
export function keyStoresFrom(env: NodeJS.ProcessEnv = process.env): { current: KeyStore | null; local: KeyStore | null } {
  const master = currentMasterKey(env);
  return { current: keyStoreFrom(env), local: master ? new LocalKeyStore(master, masterKeys(env)) : null };
}
