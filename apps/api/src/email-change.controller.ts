import { Body, Controller, Param, Post, Put, Req } from '@nestjs/common';
import { and, eq, ne, sql } from 'drizzle-orm';
import * as bcrypt from 'bcryptjs';
import { ownerAppoints } from '@apensum/shared/permissions';
import { DbService, type Db } from './db.service';
import { AuditService } from './audit.service';
import { VersionsService } from './versions.service';
import { callerUserId, isOrgOwner, reachesAll } from './access';
import { Public, type AuthenticatedRequest } from './jwt.guard';
import { purposeKey } from './jwt';
import { sendMail } from './mailer';
import { forgetSessions } from './session-state';
import { organizations, organization_memberships, users } from './db/schema';
import { isValidEmail, isValidPassword } from './auth.controller';
import { setPassword } from './logins';
import { clock } from './clock';
import { copyState } from './backup-copy';
import {
  addressStamp,
  emailChangeLink,
  emailChangeMail,
  emailChangeNotice,
  mintEmailChangeToken,
  planEmailChange,
  readEmailChangeToken,
} from './email-change';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const key = () => purposeKey('email-change');
const nowSec = () => Math.floor(Date.now() / 1000); // real time: links expire in real time

/**
 * A person's e-mail address, changed by their organization (`nav.users` edit on everyone: admin and HR by default;
 * docs/dev/ACCESS.md "Logins"). The address is unique in the organization and is the row's login, so the change takes
 * effect only when the new address confirms it (`email-change.ts`); the old address is told.
 */
@Controller()
export class EmailChangeController {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly versions: VersionsService,
  ) {}

  @Put('organizations/:orgId/users/:userId/email')
  async request(
    @Param('orgId') orgId: string,
    @Param('userId') userId: string,
    @Body() body: { email?: unknown },
    @Req() req: AuthenticatedRequest,
  ) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };
    if (!UUID.test(orgId) || !UUID.test(userId)) return { ok: false, error: 'user-not-found' };
    if (!(await reachesAll(db, orgId, callerId, 'nav.users', 'edit'))) return { ok: false, error: 'forbidden' };
    // One's own address is not changed by oneself through this.
    if (userId === callerId) return { ok: false, error: 'email-change-own' };

    const [row] = await db
      .select({ id: users.id, email: users.email, name: users.display_name, locale: users.locale, login: users.login })
      .from(users)
      .innerJoin(organization_memberships, and(eq(organization_memberships.user_id, users.id), eq(organization_memberships.organization_id, orgId)))
      .where(and(eq(users.id, userId), eq(users.organization_id, orgId)));
    if (!row) return { ok: false, error: 'user-not-found' };

    // Owners, admins and HR are the owners' (as their roles are): an admin could otherwise take over an owner's account.
    const held = (await db.execute(sql`
      SELECT r.name FROM organization_memberships m
      JOIN membership_roles mr ON mr.membership_id = m.id JOIN roles r ON r.id = mr.role_id
      WHERE m.organization_id = ${orgId}::uuid AND m.user_id = ${userId}::uuid`)).rows as { name: string }[];
    if (held.some((r) => ownerAppoints(String(r.name))) && !(await isOrgOwner(db, orgId, callerId))) return { ok: false, error: 'owner-required' };

    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!isValidEmail(email)) return { ok: false, error: 'invalid-email' };
    if (email === String(row.email).toLowerCase()) return { ok: false, error: 'email-unchanged' };
    if (await this.takenIn(db, orgId, email, userId)) return { ok: false, error: 'email-taken' };

    // The second step is the address's, on one of its rows: held here while the old address has other rows, it would
    // leave them without it.
    const login = row.login as Record<string, unknown> | null;
    if (login && typeof login === 'object' && 'twoFactor' in login) {
      const others = await db.select({ id: users.id }).from(users).where(and(eq(users.email, row.email), ne(users.id, userId))).limit(1);
      if (others.length) return { ok: false, error: 'email-change-two-factor' };
    }

    const [org] = await db.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, orgId));
    const locale = row.locale ?? 'de';
    const name = row.name || row.email;
    const token = mintEmailChangeToken(key(), userId, row.email, email, nowSec());
    const link = emailChangeLink(process.env.APP_BASE_URL ?? 'http://localhost:3001', token, locale);
    try {
      await sendMail({ to: email, ...emailChangeMail(locale, name, org?.name ?? '', link), organizationId: orgId, personalLink: true }, 10_000);
    } catch {
      return { ok: false, error: 'email-change-mail-failed' };
    }
    void sendMail({ to: row.email, ...emailChangeNotice(locale, name, org?.name ?? '', email), organizationId: orgId }).catch(() => {});
    void this.audit.record(orgId, callerId, 'user.emailChangeRequested', 'user', userId).catch(() => {});
    return { ok: true, email };
  }

  /** Public: what the confirmation page shows (the new address, whether a password is set there). */
  @Public()
  @Post('auth/email-change/check')
  async check(@Body() body: { token?: unknown }) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const found = await this.claimed(db, body?.token);
    if ('error' in found) return { ok: false, error: found.error };
    return { ok: true, email: found.claim.email, needsPassword: found.plan.needsPassword };
  }

  /** Public: the link's confirmation. The address changes, the row's sessions end, and the person signs in anew. */
  @Public()
  @Post('auth/email-change/confirm')
  async confirm(@Body() body: { token?: unknown; password?: unknown }) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    if (await copyState(db)) return { ok: false, error: 'copy-login-only' };
    const found = await this.claimed(db, body?.token);
    if ('error' in found) return { ok: false, error: found.error };
    const { claim, row, plan } = found;
    if (plan.needsPassword && !isValidPassword(body?.password)) return { ok: false, error: 'password-too-short' };
    const hash = plan.needsPassword ? await bcrypt.hash(body.password as string, 10) : null;
    try {
      const changed = await db.transaction(async (tx) => {
        const done = await tx
          .update(users)
          .set({ email: claim.email, email_verified_at: clock.now().toISOString(), login: plan.login })
          .where(and(eq(users.id, row.id), eq(users.email, row.email)))
          .returning({ id: users.id });
        if (!done.length) return false;
        // The address's password, on every row of it (the link proved the address).
        if (hash) await setPassword(tx as unknown as Db, row.id, hash);
        return true;
      });
      if (!changed) return { ok: false, error: 'email-change-link-invalid' };
    } catch {
      // The address was taken in the organization meanwhile (users_organization_email_key).
      return { ok: false, error: 'email-taken' };
    }
    forgetSessions(row.id);
    void this.versions.record('users', row.id, 'update_delta', row.id, { email: claim.email, email_verified: true }).catch(() => {});
    if (row.organization_id) void this.audit.record(row.organization_id, row.id, 'user.emailChanged', 'user', row.id).catch(() => {});
    return { ok: true, email: claim.email };
  }

  /** The token's row while it still has the address the token was made for, and its login after the change. */
  private async claimed(db: Db, token: unknown) {
    const claim = readEmailChangeToken(key(), token, nowSec());
    if (!claim || !UUID.test(claim.userId) || !isValidEmail(claim.email)) return { error: 'email-change-link-invalid' as const };
    const [row] = await db
      .select({ id: users.id, email: users.email, status: users.status, organization_id: users.organization_id, login: users.login })
      .from(users)
      .where(eq(users.id, claim.userId));
    if (!row || addressStamp(row.email) !== claim.stamp) return { error: 'email-change-link-invalid' as const };
    if (row.status !== 'active') return { error: 'account-inactive' as const };
    if (row.organization_id && (await this.takenIn(db, row.organization_id, claim.email, row.id))) return { error: 'email-taken' as const };
    // The new address's rows in other organizations decide the password (planEmailChange).
    const others = await db.select({ login: users.login }).from(users).where(and(eq(users.email, claim.email), ne(users.id, row.id)));
    return { claim, row, plan: planEmailChange(row.login, others.map((o) => o.login)) };
  }

  /** Whether another person of the organization has the address (it is unique there; members of a club's register are not users). */
  private async takenIn(db: Db, orgId: string, email: string, exceptUserId: string): Promise<boolean> {
    const rows = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.organization_id, orgId), eq(users.email, email), ne(users.id, exceptUserId)))
      .limit(1);
    return rows.length > 0;
  }
}
