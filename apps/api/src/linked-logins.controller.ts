import { Body, Controller, Delete, Get, Param, Post, Put, Req } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { sql } from 'drizzle-orm';
import { OPERATOR_ORG_ID } from '@worktime3/shared/operator';
import { callerUserId, can } from './access';
import { AuditService } from './audit.service';
import { TWO_FACTOR_ATTEMPTS_PER_HOUR } from './auth.controller';
import { DbService, type Db } from './db.service';
import type { AuthenticatedRequest } from './jwt.guard';
import { purposeKey, ssoPublicConfig, verifySsoIdToken } from './jwt';
import { dexConnectorOf, linkedLoginsAllowed, linkedLoginsOf, linkedMail } from './linked-logins';
import { sendMail } from './mailer';
import { HourlyLimiter, mintResetToken, passwordStamp, readResetToken } from './password-reset';
import { forgetSessions } from './session-state';
import { twoFactorOff, twoFactorRow, useSecondFactor } from './two-factor';
import { VersionsService } from './versions.service';

/** How long the ticket of a link lasts (password checked, then the round trip to Google or Microsoft). */
export const LINK_TICKET_SEC = 10 * 60;
const linkKey = () => purposeKey('sso-link');

export interface LoginRow {
  id: string;
  connector: string | null;
  email: string | null;
  linked: boolean;
  lastSignInAt: string | null;
}

/**
 * Linked logins (linked-logins.ts): one's own in Security (list, link, unlink) and an organization's rule
 * (Organization settings -> Security). Linking takes the password (and the second step) again: a ticket bound to
 * the password, then the provider's ID token of the login to link. The audit log and history say that a login was
 * linked or removed, never which address.
 */
@Controller()
export class LinkedLoginsController {
  constructor(
    private readonly dbService: DbService,
    private readonly versions: VersionsService,
    private readonly audit: AuditService,
  ) {}

  private readonly attempts = new HourlyLimiter(TWO_FACTOR_ATTEMPTS_PER_HOUR);

  /** The caller of a full local session (not a two-step setup token), else null. */
  private async me(db: Db, req: AuthenticatedRequest): Promise<string | null> {
    if (req.user?.kind !== 'local' || req.user.scope) return null;
    return callerUserId(db, req.user);
  }

  private async passwordHash(db: Db, userId: string): Promise<string | null> {
    const rows = await db.execute(sql`SELECT password_hash FROM user_identities WHERE user_id = ${userId}::uuid AND provider = 'password' LIMIT 1`);
    return (rows.rows[0] as { password_hash: string | null } | undefined)?.password_hash ?? null;
  }

  /** One's SSO logins: the own address's and the linked ones, whether linking is on offer, and why not. */
  @Get('users/me/logins')
  async list(@Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true, logins: [] };
    const me = await this.me(db, req);
    if (!me) return { ok: false, error: 'forbidden', logins: [] };
    const rows = (await db.execute(sql`
      SELECT id, metadata, last_sign_in_at FROM user_identities WHERE user_id = ${me}::uuid AND provider = 'oidc'
      ORDER BY last_sign_in_at DESC NULLS LAST, id`)).rows as { id: string; metadata: Record<string, unknown> | null; last_sign_in_at: string | null }[];
    const logins: LoginRow[] = rows.map((r) => ({
      id: r.id,
      connector: typeof r.metadata?.connector === 'string' ? r.metadata.connector : null,
      email: typeof r.metadata?.email === 'string' ? r.metadata.email : null,
      linked: r.metadata?.linked === true,
      lastSignInAt: r.last_sign_in_at ? new Date(r.last_sign_in_at).toISOString() : null,
    }));
    return {
      ok: true,
      sso: !!ssoPublicConfig(),
      hasPassword: (await this.passwordHash(db, me)) !== null,
      twoFactor: !twoFactorOff() && (await twoFactorRow(db, me))?.enabled === true,
      allowed: await linkedLoginsAllowed(db, me),
      logins,
    };
  }

  /** Step 1 of a link: the password (and the second step's code) again, for a short ticket bound to the password. */
  @Post('users/me/logins/link-start')
  async linkStart(@Body() body: { password?: unknown; code?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true };
    const me = await this.me(db, req);
    if (!me) return { ok: false, error: 'forbidden' };
    if (!ssoPublicConfig()) return { ok: false, error: 'sso-off' };
    if (!(await linkedLoginsAllowed(db, me))) return { ok: false, error: 'linked-logins-off' };
    const hash = await this.passwordHash(db, me);
    if (!hash) return { ok: false, error: 'password-required' };
    if (!this.attempts.allow(me, Date.now())) return { ok: false, error: 'too-many-attempts' }; // real time: rate limit
    if (typeof body?.password !== 'string' || body.password.length > 200 || !(await bcrypt.compare(body.password, hash))) {
      return { ok: false, error: 'invalid-credentials' };
    }
    if (!twoFactorOff() && (await twoFactorRow(db, me))?.enabled && !(await useSecondFactor(db, me, body?.code))) {
      return { ok: false, error: 'two-factor-invalid' };
    }
    return { ok: true, ticket: mintResetToken(linkKey(), me, hash, Math.floor(Date.now() / 1000), LINK_TICKET_SEC) }; // real time: tokens
  }

  /** Step 2: the ID token of the login to link (back from the provider) with the ticket of step 1. */
  @Post('users/me/logins/link')
  async link(@Body() body: { ticket?: unknown; idToken?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true };
    const me = await this.me(db, req);
    if (!me) return { ok: false, error: 'forbidden' };
    const ticket = readResetToken(linkKey(), body?.ticket, Math.floor(Date.now() / 1000)); // real time: tokens
    if (!ticket || ticket.userId !== me || ticket.stamp !== passwordStamp(await this.passwordHash(db, me))) return { ok: false, error: 'link-expired' };
    if (!(await linkedLoginsAllowed(db, me))) return { ok: false, error: 'linked-logins-off' };
    const principal = typeof body?.idToken === 'string' ? await verifySsoIdToken(body.idToken) : null;
    if (!principal) return { ok: false, error: 'sso-invalid' };
    if (principal.emailVerified !== true || typeof principal.email !== 'string') return { ok: false, error: 'email-not-verified' };
    const email = principal.email.trim().toLowerCase();
    const taken = (await db.execute(sql`SELECT user_id FROM user_identities WHERE provider = 'oidc' AND provider_user_id = ${principal.sub}`)).rows[0] as { user_id: string } | undefined;
    if (taken) return taken.user_id === me ? { ok: true, already: true } : { ok: false, error: 'login-taken' };
    const own = (await db.execute(sql`SELECT lower(email::text) AS email FROM users WHERE id = ${me}::uuid`)).rows[0] as { email: string } | undefined;
    // Whoever signed in there holds that address; an account of it (if any) keeps its password, not this login.
    const linked = own?.email !== email;
    await db.execute(sql`
      INSERT INTO user_identities (user_id, provider, provider_user_id, metadata)
      VALUES (${me}::uuid, 'oidc', ${principal.sub}, ${JSON.stringify({ email, connector: dexConnectorOf(principal.sub), ...(linked ? { linked: true } : {}) })}::jsonb)
      ON CONFLICT (provider, provider_user_id) DO NOTHING`);
    void this.versions.record('users', me, 'update_delta', me, { login: 'linked' }).catch(() => {});
    // The account's own address hears of it (best effort): a link it did not make is seen at once.
    const [acct] = (await db.execute(sql`SELECT email::text AS email, display_name, locale FROM users WHERE id = ${me}::uuid`)).rows as { email: string; display_name: string | null; locale: string | null }[];
    if (acct) void sendMail({ to: acct.email, ...linkedMail(acct.locale, acct.display_name || acct.email, dexConnectorOf(principal.sub)) }).catch(() => {});
    return { ok: true };
  }

  /** Removes one of one's SSO logins (never the last way in); sessions through it end. */
  @Delete('users/me/logins/:id')
  async unlink(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true };
    const me = await this.me(db, req);
    if (!me) return { ok: false, error: 'forbidden' };
    if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: 'unknown-login' };
    const ways = (await db.execute(sql`SELECT id, provider FROM user_identities WHERE user_id = ${me}::uuid`)).rows as { id: string; provider: string }[];
    const login = ways.find((w) => w.id === id && w.provider === 'oidc');
    if (!login) return { ok: false, error: 'unknown-login' };
    if (ways.length <= 1) return { ok: false, error: 'last-login' };
    await db.execute(sql`DELETE FROM user_identities WHERE id = ${id}::uuid AND user_id = ${me}::uuid`);
    forgetSessions(me);
    void this.versions.record('users', me, 'update_delta', me, { login: 'removed' }).catch(() => {});
    return { ok: true };
  }

  /** The organization's rule: whoever sees Organization settings reads it, whoever edits them sets it. */
  @Get('organizations/:orgId/linked-logins')
  async policy(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true, policy: 'off' };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await can(db, orgId, callerId, 'nav.orgSettings', 'see'))) return { ok: false, error: 'forbidden', policy: 'off' };
    const rows = await db.execute(sql`SELECT settings->>'linkedLogins' AS "linkedLogins", settings->>'kind' AS kind FROM organizations WHERE id = ${orgId}::uuid`);
    const settings = rows.rows[0] as { linkedLogins: string | null; kind: string | null } | undefined;
    return {
      ok: true,
      policy: orgId === OPERATOR_ORG_ID ? 'off' : linkedLoginsOf(settings),
      sso: !!ssoPublicConfig(),
      canEdit: orgId !== OPERATOR_ORG_ID && (await can(db, orgId, callerId, 'nav.orgSettings', 'edit')),
    };
  }

  /** Sets the rule; switched off, the members' linked logins are removed (their sessions through them end). */
  @Put('organizations/:orgId/linked-logins')
  async setPolicy(@Param('orgId') orgId: string, @Body() body: { policy?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || orgId === OPERATOR_ORG_ID || !(await can(db, orgId, callerId, 'nav.orgSettings', 'edit'))) return { ok: false, error: 'forbidden' };
    if (body?.policy !== 'on' && body?.policy !== 'off') return { ok: false, error: 'invalid-policy' };
    const policy = body.policy;
    await db.execute(sql`
      UPDATE organizations SET settings = jsonb_set(COALESCE(settings, '{}'::jsonb), '{linkedLogins}', to_jsonb(${policy}::text)) WHERE id = ${orgId}::uuid`);
    let removed = 0;
    if (policy === 'off') {
      const gone = (await db.execute(sql`
        DELETE FROM user_identities i USING organization_memberships m
        WHERE m.organization_id = ${orgId}::uuid AND m.status = 'active' AND i.user_id = m.user_id
          AND i.provider = 'oidc' AND i.metadata->>'linked' = 'true'
        RETURNING i.user_id`)).rows as { user_id: string }[];
      removed = gone.length;
      for (const u of new Set(gone.map((g) => g.user_id))) forgetSessions(u);
    }
    void this.versions.record('organizations', orgId, 'update_delta', callerId, { settings: { linkedLogins: policy } }).catch(() => {});
    void this.audit.record(orgId, callerId, 'linked-logins.policy', 'organization', orgId, { policy, removed }).catch(() => {});
    return { ok: true, policy, removed };
  }
}
