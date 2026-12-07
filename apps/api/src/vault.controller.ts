import { Body, Controller, Get, Param, Post, Put, Req } from '@nestjs/common';
import { isWrappedKey, validateUserKeyRecord } from '@apensum/shared/vault';
import { DbService, runInOrg, type Db } from './db.service';
import { callerUserId, can, isOrgMember } from './access';
import { VersionsService } from './versions.service';
import type { AuthenticatedRequest } from './jwt.guard';
import { modulesOf } from './modules-of';
import { PeopleService } from './people.service';
import { OrganizationsService } from './organizations.service';
import { VaultService, vaultObjectSource, type VaultObjectSource } from './vault.service';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Minutes without use after which the browser locks the keyring: the organization's (`settings.vault.idleMinutes`), else 30. */
export const DEFAULT_IDLE_MINUTES = 30;
export function idleMinutesOf(vault: unknown): number {
  const m = vault && typeof vault === 'object' ? (vault as { idleMinutes?: unknown }).idleMinutes : undefined;
  return typeof m === 'number' && Number.isInteger(m) && m >= 5 && m <= 480 ? m : DEFAULT_IDLE_MINUTES;
}

/**
 * The vault's keys (docs/VAULT.md): a person's own key pair, colleagues' public keys, and who holds which object's
 * key. The core stores them; whether someone may hold an object's key is the owning module's rule
 * (`ApiPlugin.vaultObjects`): only people who may see the object, handed over by someone who already holds it (the
 * first key is made by whoever may edit it). Every route checks the caller (handler-auth.test.ts).
 */
@Controller('organizations/:orgId/vault')
export class VaultController {
  // The defaults let a test build the controller with the database only.
  constructor(
    private readonly dbService: DbService,
    private readonly vault: VaultService = new VaultService(),
    private readonly people: PeopleService = new PeopleService(),
    private readonly orgs: OrganizationsService = new OrganizationsService(),
    private readonly versions?: VersionsService,
  ) {}

  // ---- the organization's setting ----------------------------------------------------------------

  /** The minutes without use before the keyring locks itself (Organization settings), for whoever sees those settings. */
  @Get('settings')
  async settings(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    return (await runInOrg(this.dbService, orgId, async (tx) => {
      const userId = await this.member(tx, orgId, req);
      if (!userId || !(await can(tx, orgId, userId, 'nav.orgSettings', 'see'))) return { ok: true, idleMinutes: DEFAULT_IDLE_MINUTES, editable: false };
      return {
        ok: true,
        idleMinutes: idleMinutesOf(await this.orgs.settingsOf(tx, orgId, 'vault')),
        editable: await can(tx, orgId, userId, 'nav.orgSettings', 'edit'),
      };
    })) ?? { ok: true, idleMinutes: DEFAULT_IDLE_MINUTES, editable: false };
  }

  @Put('settings')
  async saveSettings(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest, @Body() body: { idleMinutes?: unknown }) {
    const result = await runInOrg(this.dbService, orgId, async (tx) => {
      const userId = await this.member(tx, orgId, req);
      if (!userId || !(await can(tx, orgId, userId, 'nav.orgSettings', 'edit'))) return { ok: false as const, error: 'forbidden' };
      const m = body?.idleMinutes;
      if (typeof m !== 'number' || !Number.isInteger(m) || m < 5 || m > 480) return { ok: false as const, error: 'invalid-minutes' };
      const current = await this.orgs.settingsOf(tx, orgId, 'vault');
      const next = { ...(current && typeof current === 'object' ? current : {}), idleMinutes: m };
      await this.orgs.setSettingsOf(tx, orgId, 'vault', next);
      return { ok: true as const, userId, idleMinutes: m, next };
    });
    if (!result) return { ok: false, error: 'forbidden' };
    if (!result.ok) return result;
    void this.versions?.record('organizations', orgId, 'update_delta', result.userId, { settings: { vault: result.next } }).catch(() => {});
    return { ok: true, idleMinutes: result.idleMinutes };
  }

  /** The caller, a member of the organization; null otherwise. */
  private async member(db: Db, orgId: string, req: AuthenticatedRequest): Promise<string | null> {
    const userId = req.user ? await callerUserId(db, req.user) : null;
    if (!userId || !(await isOrgMember(db, orgId, userId))) return null;
    return userId;
  }

  /** The kind's source when its module is on in the organization; the object's access rule. */
  private async source(db: Db, orgId: string, kind: string, objectId: string): Promise<VaultObjectSource | null> {
    const s = vaultObjectSource(kind);
    if (!s || !UUID.test(objectId)) return null;
    if (s.module && (await modulesOf(db, orgId))[s.module] !== true) return null;
    return s;
  }

  private async may(db: Db, orgId: string, s: VaultObjectSource, objectId: string, userId: string, action: 'see' | 'edit'): Promise<boolean> {
    return (await s.access(db, { orgId, objectId, userId, action })) === true;
  }

  // ---- the caller's own key pair ----------------------------------------------------------------

  @Get('me')
  async myKeys(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    return (await runInOrg(this.dbService, orgId, async (tx) => {
      const userId = await this.member(tx, orgId, req);
      if (!userId) return { ok: true, keys: null, idleMinutes: DEFAULT_IDLE_MINUTES };
      const [keys, settings] = await Promise.all([this.vault.keyRecord(tx, userId), this.orgs.settingsOf(tx, orgId, 'vault')]);
      return { ok: true, keys, idleMinutes: idleMinutesOf(settings) };
    })) ?? { ok: true, keys: null, idleMinutes: DEFAULT_IDLE_MINUTES };
  }

  /** First setup: the browser made a key pair and sealed the private half under the passphrase. */
  @Put('me')
  async createMyKeys(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return (await runInOrg(this.dbService, orgId, async (tx) => {
      const userId = await this.member(tx, orgId, req);
      if (!userId) return { ok: false, error: 'forbidden' };
      const rec = validateUserKeyRecord(body);
      if (!rec) return { ok: false, error: 'invalid-keys' };
      return (await this.vault.createKeys(tx, userId, rec)) ? { ok: true } : { ok: false, error: 'keys-exist' };
    })) ?? { ok: false, error: 'forbidden' };
  }

  /** New passphrase: the same key pair, sealed again. The public key must not change, or every object key would break. */
  @Post('me/passphrase')
  async changeMyPassphrase(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return (await runInOrg(this.dbService, orgId, async (tx) => {
      const userId = await this.member(tx, orgId, req);
      if (!userId) return { ok: false, error: 'forbidden' };
      const rec = validateUserKeyRecord(body);
      if (!rec) return { ok: false, error: 'invalid-keys' };
      return (await this.vault.changePassphrase(tx, userId, rec)) ? { ok: true } : { ok: false, error: 'public-key-mismatch' };
    })) ?? { ok: false, error: 'forbidden' };
  }

  /** A colleague's public key, to hand them an object's key. Public keys are not secret; members only. */
  @Get('users/:userId')
  async publicKeyOf(@Param('orgId') orgId: string, @Param('userId') userId: string, @Req() req: AuthenticatedRequest) {
    return (await runInOrg(this.dbService, orgId, async (tx) => {
      const callerId = await this.member(tx, orgId, req);
      if (!callerId || !UUID.test(userId) || !(await isOrgMember(tx, orgId, userId))) return { ok: false };
      const rec = await this.vault.keyRecord(tx, userId);
      return rec ? { ok: true, publicKey: rec.publicKey } : { ok: false, error: 'no-keys' };
    })) ?? { ok: false };
  }

  // ---- an object's keys ---------------------------------------------------------------------------

  /** Who holds a key for the object, and the caller's own wrapped key. Empty for people who may not see the object. */
  @Get('objects/:kind/:objectId/keys')
  async objectKeys(@Param('orgId') orgId: string, @Param('kind') kind: string, @Param('objectId') objectId: string, @Req() req: AuthenticatedRequest) {
    const none = { ok: true, encrypted: false, mine: null, members: [] };
    return (await runInOrg(this.dbService, orgId, async (tx) => {
      const userId = await this.member(tx, orgId, req);
      if (!userId) return none;
      const s = await this.source(tx, orgId, kind, objectId);
      if (!s || !(await this.may(tx, orgId, s, objectId, userId, 'see'))) return none;
      // Level Standard: the server holds the key and hands it to whoever may see the object; there are no holders.
      const standard = (await this.vault.escrowed(tx, orgId, kind, [objectId])).get(objectId);
      if (standard) return { ok: true, encrypted: true, standard: true, key: standard, mine: null, members: [] };
      const keys = await this.vault.holders(tx, kind, objectId);
      // Their names (the core's), in name order.
      const names = await this.people.names(tx, orgId, keys.map((k) => k.userId));
      const rows = keys.map((k) => ({ ...k, name: names.get(k.userId) ?? '' })).sort((x, y) => x.name.localeCompare(y.name));
      return {
        ok: true,
        encrypted: rows.length > 0,
        mine: rows.find((r) => r.userId === userId)?.wrappedKey ?? null,
        members: rows.map((r) => ({ userId: r.userId, name: r.name })),
      };
    })) ?? none;
  }

  @Put('objects/:kind/:objectId/keys/:userId')
  async grantKey(
    @Param('orgId') orgId: string,
    @Param('kind') kind: string,
    @Param('objectId') objectId: string,
    @Param('userId') target: string,
    @Req() req: AuthenticatedRequest,
    @Body() body: { wrappedKey?: unknown },
  ) {
    return (await runInOrg(this.dbService, orgId, async (tx) => {
      const userId = await this.member(tx, orgId, req);
      if (!userId) return { ok: false, error: 'forbidden' };
      const s = await this.source(tx, orgId, kind, objectId);
      if (!s || !UUID.test(target) || (await s.access(tx, { orgId, objectId, userId, action: 'see' })) === null) return { ok: false, error: 'not-found' };
      if (!isWrappedKey(body?.wrappedKey)) return { ok: false, error: 'invalid-key' };
      // A Standard object has no holders: whoever may see it gets its key from the server.
      if ((await this.vault.escrowed(tx, orgId, kind, [objectId])).size) return { ok: false, error: 'standard-object' };
      const holders = new Set((await this.vault.holders(tx, kind, objectId)).map((k) => k.userId));
      if (holders.size === 0) {
        // Encrypting an object for the first time: whoever may edit it makes the first key, for themselves.
        if (target !== userId || !(await this.may(tx, orgId, s, objectId, userId, 'edit'))) return { ok: false, error: 'forbidden' };
      } else {
        if (!holders.has(userId)) return { ok: false, error: 'no-object-key' };
        // Someone's key is theirs: another holder may hand one to a person without it, never replace it (a wrong key
        // would lock them out; a key pair is never replaced, and a removed holder goes through the module's rotation).
        if (target !== userId && holders.has(target)) return { ok: false, error: 'already-holder' };
        if (!(await isOrgMember(tx, orgId, target)) || !(await this.may(tx, orgId, s, objectId, target, 'see'))) return { ok: false, error: 'forbidden' };
        if (!(await this.vault.keyRecord(tx, target))) return { ok: false, error: 'no-keys' };
      }
      await this.vault.grant(tx, orgId, kind, objectId, target, body.wrappedKey as string, userId);
      return { ok: true };
    })) ?? { ok: false, error: 'forbidden' };
  }

  /**
   * Whoever may open this object and whoever holds its key, with what they may do: holder, can be given the key (has
   * set up encryption), or not yet. A holder without the right is listed (to be removed); anyone else in the
   * organization is not. For the sharing dialog; names only.
   */
  @Get('objects/:kind/:objectId/candidates')
  async candidates(@Param('orgId') orgId: string, @Param('kind') kind: string, @Param('objectId') objectId: string, @Req() req: AuthenticatedRequest) {
    return (await runInOrg(this.dbService, orgId, async (tx) => {
      const userId = await this.member(tx, orgId, req);
      if (!userId) return { ok: true, candidates: [] };
      const s = await this.source(tx, orgId, kind, objectId);
      if (!s || !(await this.may(tx, orgId, s, objectId, userId, 'see'))) return { ok: true, candidates: [] };
      const members = await this.people.memberDetails(tx, orgId);
      const ids = members.map((m) => m.userId);
      const [withKeys, held] = await Promise.all([this.vault.withKeys(tx, ids), this.vault.holders(tx, kind, objectId)]);
      const holders = new Set(held.map((k) => k.userId));
      const candidates = [];
      for (const m of members) {
        const reach = await this.may(tx, orgId, s, objectId, m.userId, 'see');
        const holder = holders.has(m.userId);
        if (!holder && !reach) continue;
        candidates.push({ userId: m.userId, name: m.name, holder, hasKeys: withKeys.has(m.userId), canAccess: reach, me: m.userId === userId });
      }
      return { ok: true, candidates };
    })) ?? { ok: true, candidates: [] };
  }
}
