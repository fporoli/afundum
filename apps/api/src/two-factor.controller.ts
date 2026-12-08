import { Body, Controller, Get, Param, Post, Put, Req } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { OPERATOR_ORG_ID } from '@apensum/shared/operator';
import { parseTwoFactorPolicy, TWO_FACTOR_POLICIES, type TwoFactorPolicy } from '@apensum/shared/twoFactor';
import { callerUserId, can } from './access';
import { AuditService } from './audit.service';
import { issueSession, TWO_FACTOR_ATTEMPTS_PER_HOUR } from './auth.controller';
import { DbService, type Db } from './db.service';
import { TwoFactorSetup, type AuthenticatedRequest } from './jwt.guard';
import { HourlyLimiter } from './password-reset';
import { newRecoveryCodes, newTotpSecret, openSecret, otpauthUri, recoveryHash, sealSecret, verifyTotp } from './totp';
import { twoFactorKey, twoFactorOff, twoFactorRequiredAnywhere, twoFactorRow, useSecondFactor } from './two-factor';
import { VersionsService } from './versions.service';
import { PRODUCT } from '@apensum/shared/product';

/**
 * Two-step login: one's own (Settings: set up, confirm, recovery codes, turn off) and an organization's
 * rule (Organization settings -> Security). An account's second step is its own: no organization's
 * rights turn it on, off or reset it; a lost phone takes a recovery code, else the operator CLI
 * (`twofactor reset`). Password accounts only; SSO keeps its identity provider's second step.
 * The setup endpoints also take a setup-only token (`TwoFactorSetup`), for someone an organization
 * requires it of who has not set it up yet.
 */
@Controller()
export class TwoFactorController {
  constructor(
    private readonly dbService: DbService,
    private readonly versions: VersionsService,
    private readonly audit: AuditService,
  ) {}

  private readonly attempts = new HourlyLimiter(TWO_FACTOR_ATTEMPTS_PER_HOUR);

  /** The caller when they sign in with a password of their own (local token), else null. */
  private async me(db: Db, req: AuthenticatedRequest): Promise<{ id: string; email: string; display_name: string } | null> {
    if (req.user?.kind !== 'local') return null;
    const id = await callerUserId(db, req.user);
    if (!id) return null;
    const rows = await db.execute(
      sql`SELECT u.id, u.email::text AS email, u.display_name FROM users u
          WHERE u.id = ${id} AND u.status = 'active'
            AND u.login ? 'password'`,
    );
    return (rows.rows[0] as { id: string; email: string; display_name: string } | undefined) ?? null;
  }

  @TwoFactorSetup()
  @Get('users/me/two-factor')
  async status(@Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true };
    if (twoFactorOff()) return { ok: true, available: false, instanceOff: true };
    const me = await this.me(db, req);
    if (!me) return { ok: true, available: false };
    const row = await twoFactorRow(db, me.id);
    return {
      ok: true,
      available: true,
      enabled: row?.enabled === true,
      required: await twoFactorRequiredAnywhere(db, me.id),
      recoveryCodesLeft: row?.enabled ? row.recovery_hashes.length : 0,
    };
  }

  /** A new secret for the authenticator app (QR code); it counts once a code confirms it (`enable`). */
  @TwoFactorSetup()
  @Post('users/me/two-factor/setup')
  async setup(@Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true };
    if (twoFactorOff()) return { ok: false, error: 'two-factor-off' };
    const me = await this.me(db, req);
    if (!me) return { ok: false, error: 'two-factor-unavailable' };
    const had = await twoFactorRow(db, me.id);
    if (had?.enabled) return { ok: false, error: 'two-factor-enabled' };
    const secret = newTotpSecret();
    // One for the person: on the row of the address that has one begun, else this one.
    await db.execute(
      sql`UPDATE users SET login = login || jsonb_build_object('twoFactor',
            jsonb_build_object('secret', ${sealSecret(secret, twoFactorKey())}::text, 'enabled', false, 'recovery', '[]'::jsonb, 'lastStep', 0))
          WHERE id = ${had?.owner ?? me.id}::uuid`,
    );
    return { ok: true, secret, uri: otpauthUri(`${PRODUCT.name}`, me.email, secret) };
  }

  /** Confirms the setup with a code from the app: on, ten recovery codes (shown once) and a full session. */
  @TwoFactorSetup()
  @Post('users/me/two-factor/enable')
  async enable(@Body() body: { code?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true };
    const me = await this.me(db, req);
    if (!me) return { ok: false, error: 'two-factor-unavailable' };
    if (!this.attempts.allow(me.id, Date.now())) return { ok: false, error: 'too-many-attempts' }; // real time: rate limit and TOTP codes
    const row = await twoFactorRow(db, me.id);
    if (!row) return { ok: false, error: 'two-factor-not-set-up' };
    if (row.enabled) return { ok: false, error: 'two-factor-enabled' };
    const step = typeof body?.code === 'string' ? verifyTotp(openSecret(row.secret_enc, twoFactorKey()), body.code, Date.now(), 0) : null; // real time: rate limit and TOTP codes
    if (step === null) return { ok: false, error: 'two-factor-invalid' };
    const codes = newRecoveryCodes();
    await db.execute(
      sql`UPDATE users SET login = login || jsonb_build_object('twoFactor', (login->'twoFactor') || jsonb_build_object(
            'enabled', true, 'lastStep', ${step}::bigint, 'recovery', ${JSON.stringify(codes.map((c) => recoveryHash(row.owner, c)))}::jsonb))
          WHERE id = ${row.owner}::uuid AND NOT COALESCE((login->'twoFactor'->>'enabled')::boolean, false)`,
    );
    void this.versions.record('users', me.id, 'update_delta', me.id, { twoFactor: 'enabled' }).catch(() => {});
    return { ok: true, recoveryCodes: codes, session: await issueSession(db, me) };
  }

  /** Turns it off (with a code), unless an organization requires it. */
  @Post('users/me/two-factor/disable')
  async disable(@Body() body: { code?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true };
    const me = await this.me(db, req);
    if (!me) return { ok: false, error: 'two-factor-unavailable' };
    if (await twoFactorRequiredAnywhere(db, me.id)) return { ok: false, error: 'two-factor-required' };
    if (!this.attempts.allow(me.id, Date.now())) return { ok: false, error: 'too-many-attempts' }; // real time: rate limit and TOTP codes
    if (!(await useSecondFactor(db, me.id, body?.code))) return { ok: false, error: 'two-factor-invalid' };
    await db.execute(sql`UPDATE users s SET login = s.login - 'twoFactor' FROM users u WHERE u.id = ${me.id}::uuid AND s.email = u.email AND s.login ? 'twoFactor'`);
    void this.versions.record('users', me.id, 'update_delta', me.id, { twoFactor: 'disabled' }).catch(() => {});
    return { ok: true };
  }

  /** Ten new recovery codes (with a code); the old ones stop working. */
  @Post('users/me/two-factor/recovery-codes')
  async recoveryCodes(@Body() body: { code?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true };
    const me = await this.me(db, req);
    if (!me) return { ok: false, error: 'two-factor-unavailable' };
    if (!this.attempts.allow(me.id, Date.now())) return { ok: false, error: 'too-many-attempts' }; // real time: rate limit and TOTP codes
    if (!(await useSecondFactor(db, me.id, body?.code))) return { ok: false, error: 'two-factor-invalid' };
    const owner = (await twoFactorRow(db, me.id))?.owner ?? me.id;
    const codes = newRecoveryCodes();
    await db.execute(
      sql`UPDATE users SET login = jsonb_set(login, '{twoFactor,recovery}', ${JSON.stringify(codes.map((c) => recoveryHash(owner, c)))}::jsonb)
          WHERE id = ${owner}::uuid AND COALESCE((login->'twoFactor'->>'enabled')::boolean, false)`,
    );
    return { ok: true, recoveryCodes: codes };
  }

  /** The organization's rule: whoever sees Organization settings reads it, whoever edits them sets it. */
  @Get('organizations/:orgId/two-factor-policy')
  async policy(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true, policy: 'off' };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await can(db, orgId, callerId, 'nav.orgSettings', 'see'))) return { ok: false, error: 'forbidden', policy: 'off' };
    const rows = await db.execute(sql`SELECT settings->>'twoFactor' AS policy FROM organizations WHERE id = ${orgId}`);
    return {
      ok: true,
      policy: parseTwoFactorPolicy((rows.rows[0] as { policy?: unknown } | undefined)?.policy),
      canEdit: await can(db, orgId, callerId, 'nav.orgSettings', 'edit'),
    };
  }

  @Put('organizations/:orgId/two-factor-policy')
  async setPolicy(@Param('orgId') orgId: string, @Body() body: { policy?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || orgId === OPERATOR_ORG_ID || !(await can(db, orgId, callerId, 'nav.orgSettings', 'edit'))) return { ok: false, error: 'forbidden' };
    if (!(TWO_FACTOR_POLICIES as readonly unknown[]).includes(body?.policy)) return { ok: false, error: 'invalid-policy' };
    const policy = body.policy as TwoFactorPolicy;
    await db.execute(
      sql`UPDATE organizations SET settings = jsonb_set(COALESCE(settings, '{}'::jsonb), '{twoFactor}', to_jsonb(${policy}::text)) WHERE id = ${orgId}`,
    );
    void this.versions.record('organizations', orgId, 'update_delta', callerId, { settings: { twoFactor: policy } }).catch(() => {});
    void this.audit.record(orgId, callerId, 'two-factor.policy', 'organization', orgId, { policy }).catch(() => {});
    return { ok: true, policy };
  }
}
