import { Body, Controller, Delete, Get, Param, Post, Put, Req } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { sql } from 'drizzle-orm';
import { OPERATOR_ORG_ID } from '@apensum/shared/operator';
import { callerUserId, can } from './access';
import { AuditService } from './audit.service';
import { TWO_FACTOR_ATTEMPTS_PER_HOUR } from './auth.controller';
import { DbService, type Db } from './db.service';
import type { AuthenticatedRequest } from './jwt.guard';
import { purposeKey, ssoPublicConfig, verifySsoIdToken } from './jwt';
import { dexConnectorOf, linkedLoginsAllowed, linkedLoginsOf, linkedMail } from './linked-logins';
import { sendMail } from './mailer';
import { HourlyLimiter, mintResetToken, passwordStamp, readResetToken } from './password-reset';
import { addSso, loginOf, passwordHashOf, removeSso, ssoMatch } from './logins';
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
    return (await passwordHashOf(db, userId)) ?? null;
  }

  /** One's SSO logins: the own address's and the linked ones, whether linking is on offer, and why not. */
  @Get('users/me/logins')
  async list(@Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true, logins: [] };
    const me = await this.me(db, req);
    if (!me) return { ok: false, error: 'forbidden', logins: [] };
    const sso = [...((await loginOf(db, me))?.sso ?? [])]
      .sort((a, b) => (b.lastSignInAt ?? '').localeCompare(a.lastSignInAt ?? '') || a.id.localeCompare(b.id));
    const logins: LoginRow[] = sso.map((r) => ({
      id: r.id,
      connector: r.connector ?? null,
      email: r.email ?? null,
      linked: r.linked === true,
      lastSignInAt: r.lastSignInAt ? new Date(r.lastSignInAt).toISOString() : null,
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
    const own = (await db.execute(sql`SELECT lower(email::text) AS email FROM users WHERE id = ${me}::uuid`)).rows[0] as { email: string } | undefined;
    // One login opens one person: rows of another address that have it already keep it (the person's own rows may).
    const holders = (await db.execute(sql`SELECT id, lower(email::text) AS email FROM users WHERE ${ssoMatch(principal.sub)}`)).rows as { id: string; email: string }[];
    if (holders.some((h) => h.id === me)) return { ok: true, already: true };
    if (holders.some((h) => h.email !== own?.email)) return { ok: false, error: 'login-taken' };
    // Whoever signed in there holds that address; an account of it (if any) keeps its password, not this login.
    const linked = own?.email !== email;
    await addSso(db, me, { sub: principal.sub, email, connector: dexConnectorOf(principal.sub), ...(linked ? { linked: true } : {}) });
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
    const mine = await loginOf(db, me);
    const sso = mine?.sso ?? [];
    if (!sso.some((w) => w.id === id)) return { ok: false, error: 'unknown-login' };
    if (sso.length + (mine?.password ? 1 : 0) <= 1) return { ok: false, error: 'last-login' };
    await removeSso(db, me, (w) => w.id !== id);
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
      const holders = (await db.execute(sql`
        SELECT u.id FROM users u JOIN organization_memberships m ON m.user_id = u.id
        WHERE m.organization_id = ${orgId}::uuid AND m.status = 'active' AND (u.login->'sso') @> '[{"linked": true}]'::jsonb`)).rows as { id: string }[];
      for (const h of holders) {
        removed += await removeSso(db, h.id, (w) => !w.linked);
        forgetSessions(h.id);
      }
    }
    void this.versions.record('organizations', orgId, 'update_delta', callerId, { settings: { linkedLogins: policy } }).catch(() => {});
    void this.audit.record(orgId, callerId, 'linked-logins.policy', 'organization', orgId, { policy, removed }).catch(() => {});
    return { ok: true, policy, removed };
  }
}
