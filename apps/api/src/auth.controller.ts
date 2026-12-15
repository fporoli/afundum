import { Body, Controller, Get, Optional, Post, Req } from '@nestjs/common';
import { CoreEventsService } from './core-events.service';
import type { Request } from 'express';
import { clientIp } from './client-ip';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { DbService, type Db } from './db.service';
import { forgetSessions, mintSessionToken } from './session-state';
import { Public, type AuthenticatedRequest } from './jwt.guard';
import { purposeKey, ssoPublicConfig, TWO_FACTOR_SETUP_TOKEN_SEC, verifySsoIdToken } from './jwt';
import { sendMail } from './mailer';
import * as bcrypt from 'bcryptjs';
import { users, organizations, organization_memberships, organization_invitations, roles, membership_roles, static_data } from './db/schema';
import { callerUserId, invitationNeedsOwner, isOrgOwner, pickPrimaryRole } from './access';
import { VersionsService } from './versions.service';
import { NotificationsService } from './notifications.service';
import { noticeRegistration } from './registration-notice';
import { seatRefusal } from './seats';
import {
  HourlyLimiter, LOGIN_FAILS_PER_ACCOUNT, LOGIN_FAILS_PER_ACCOUNT_AND_IP, LOGIN_FAILS_PER_IP, mintResetToken, passwordStamp, readResetToken,
  REGISTRATIONS_PER_IP, RESET_LIMIT_PER_EMAIL, RESET_LIMIT_PER_IP, resetLink, resetMail,
  VERIFY_TTL_SEC,
  verifyLink,
  verifyMail,
} from './password-reset';
import { dexConnectorOf, linkedLoginsAllowed } from './linked-logins';
import { addSso, dropPassword, notePasswordSignIn, noteSsoSignIn, parseLogin, reachableRows, setPassword, ssoMatch, switchLogin } from './logins';
import { TWO_FACTOR_CHALLENGE_SEC, twoFactorChallengeKey, twoFactorOff, twoFactorRequired, twoFactorRow, useSecondFactor } from './two-factor';
import { clock, sqlNow } from './clock';
import { copyState } from './backup-copy';
import { seedDefaultExchangeRates } from './exchange-rates';
import { seedDefaultRoles } from './role-templates';
import { seedDefaultStaticData } from './static-data-templates';
import { countryOf } from '@apensum/shared/country';

/** Second-step attempts per account within an hour (in memory, per API process). */
export const TWO_FACTOR_ATTEMPTS_PER_HOUR = 10;

/**
 * Auth: the API keeps the accounts and issues every session (local HS256 tokens).
 * - Password reset mails a signed one-time link (password-reset.ts); only the link sets the password.
 * - Identities are only ever created for the caller: an SSO login from the ID token's verified e-mail, a
 *   password by registering or by accepting an invitation as a new account.
 * - SSO is optional, one identity provider per instance (SSO_PROVIDER `dex` or `keycloak`, jwt.ts): the web app
 *   signs in there and hands the ID token to `sso/exchange` once, for a session like a password login's.
 */

/**
 * Roles of a new registration in its own workspace: owner only governs, so admin and HR come as roles
 * of their own, which a larger company moves to other people.
 */
export function registrationRoleNames(): string[] {
  return ['owner', 'admin', 'hr'];
}

/**
 * `EMAIL_VERIFY=off` (test and demo only, never prod or preprod; docs/OPERATIONS.md): no address is proven by a link,
 * because the instance's mail goes to its Mailpit and would never reach the person: a registration or a new invited
 * account signs in at once, and accounts not proven yet may sign in.
 */
/**
 * The terms a registration accepts (`TERMS_URL`, the operator's hosted production only, e.g. its website's AGB page):
 * set, registering takes a tick on them, and the new organization keeps who accepted which terms when
 * (`organizations.settings.terms`). Unset (self-hosted, demo, test, dev): no terms. Only an https address counts.
 */
export function termsUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  const url = (env.TERMS_URL ?? '').trim();
  return /^https:\/\/[^\s"'<>]+$/.test(url) ? url : null;
}

export const emailVerifyOff = (): boolean => (process.env.EMAIL_VERIFY ?? '').trim().toLowerCase() === 'off';

export function isValidEmail(email: unknown): boolean {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function isValidPassword(password: unknown): boolean {
  return typeof password === 'string' && password.length >= 8;
}

export interface DemoAccount {
  name: string;
  user: string;
  password: string;
  /** The kind of organization it shows, grouping the demo start page's lists (e.g. `club`, `sme`, `assessment`, `crm`). */
  group?: string;
  /** The organization (slug) to open after signing in, for an address in several. */
  org?: string;
}

/**
 * Login-screen demo accounts from the global `static_data` row (entity `login`, enum
 * `demo_accounts`). Each value is a JSON string `{name, user, password, group?, org?}`; keys give the order.
 * Malformed entries are skipped rather than failing the login screen.
 */
export function parseDemoAccounts(values: unknown): DemoAccount[] {
  if (!values || typeof values !== 'object' || Array.isArray(values)) return [];
  const out: DemoAccount[] = [];
  for (const key of Object.keys(values).sort()) {
    const raw = (values as Record<string, unknown>)[key];
    let parsed: unknown = raw;
    if (typeof raw === 'string') {
      try {
        parsed = JSON.parse(raw);
      } catch {
        continue;
      }
    }
    if (!parsed || typeof parsed !== 'object') continue;
    const { name, user, password, group, org } = parsed as Record<string, unknown>;
    if (typeof name !== 'string' || typeof user !== 'string' || typeof password !== 'string') continue;
    if (!name.trim() || !user.trim()) continue;
    out.push({
      name: name.trim(), user: user.trim(), password,
      ...(typeof group === 'string' && /^[a-z][a-z0-9-]{0,30}$/.test(group) ? { group } : {}),
      ...(typeof org === 'string' && org.trim() ? { org: org.trim() } : {}),
    });
  }
  return out;
}

/**
 * The listed demo accounts whose person is on this instance (an active account with a password): the list itself is
 * also on instances without the seed (changeset 112 made it reference data, production included), where it names
 * nobody, so those list nothing and their start page goes to another instance's (demo.controller.ts).
 */
export async function existingDemoAccounts(db: Db): Promise<DemoAccount[]> {
  const res = await db.execute(sql`SELECT "values" FROM instance_settings WHERE key = 'login.demo_accounts' LIMIT 1`);
  const listed = parseDemoAccounts((res.rows[0] as { values?: unknown } | undefined)?.values);
  if (!listed.length) return [];
  const emails = [...new Set(listed.map((a) => a.user.toLowerCase()))];
  const present = new Set(((await db.execute(sql`SELECT DISTINCT lower(email) AS email FROM users
    WHERE status = 'active' AND login ? 'password' AND lower(email) IN (${sql.join(emails.map((e) => sql`${e}`), sql`, `)})`)).rows as { email: string }[]).map((r) => r.email));
  return listed.filter((a) => present.has(a.user.toLowerCase()));
}

/** Slug base for a workspace derived from an email local part. */
export function slugBase(email: string): string {
  return email
    .split('@')[0]
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export interface SessionMembership {
  organizationId: string;
  slug: string;
  name: string;
  /** Highest-privilege role, for the existing single-role UI gates. */
  role: string;
  /** Every role this membership currently holds — a membership can carry more than one. */
  roles: string[];
  status: string;
  /** The organization's country (its pack) and time zone: the web writes numbers and dates and counts days by them. */
  country: string;
  timeZone: string;
  /** The person's row in this organization: another than the session's is reached through `auth/switch`. */
  userId: string;
}

export interface Session {
  userId: string;
  email: string;
  displayName: string;
  /** Local API token (HS256), for password and SSO logins alike. */
  token: string;
  memberships: SessionMembership[];
  /** An organization requires a second step the person has not set up: `token` reaches only its setup. */
  twoFactorSetupRequired?: true;
}

/**
 * The session after a login (password and, when on, the second step): a full one, or a setup-only one
 * (30 minutes) when an organization requires a second step the person has not set up yet.
 */
export async function issueSession(db: Db, user: { id: string; email: string; display_name: string }, lk?: string): Promise<Session> {
  const setup = (await twoFactorRequired(db, user.id)) && !(await twoFactorRow(db, user.id))?.enabled;
  return {
    userId: user.id,
    email: user.email,
    displayName: user.display_name,
    token: setup ? await mintSessionToken(db, user.id, user.email, TWO_FACTOR_SETUP_TOKEN_SEC, 'two-factor-setup') : await mintSessionToken(db, user.id, user.email, undefined, undefined, lk),
    memberships: await membershipsOf(db, user.id, lk),
    ...(setup ? { twoFactorSetupRequired: true as const } : {}),
  };
}

/**
 * The organizations of a session: its row's and those of the person's other rows it may switch to (logins.ts
 * `reachableRows`), each with its row's id. Active rows only; the session's own row first.
 */
export async function membershipsOf(db: Db, userId: string, lk?: string): Promise<SessionMembership[]> {
  const rows = await db
    .select({
      userId: organization_memberships.user_id,
      organizationId: organization_memberships.organization_id,
      slug: organizations.slug,
      name: organizations.name,
      country: organizations.country,
      timeZone: organizations.time_zone,
      status: organization_memberships.status,
      roleName: roles.name,
    })
    .from(organization_memberships)
    .innerJoin(organizations, eq(organizations.id, organization_memberships.organization_id))
    .leftJoin(membership_roles, eq(membership_roles.membership_id, organization_memberships.id))
    .leftJoin(roles, eq(roles.id, membership_roles.role_id))
    .innerJoin(users, eq(users.id, organization_memberships.user_id))
    // A membership still `invited` (a move made it for someone's account elsewhere) waits for its invitation's acceptance.
    .where(and(
      sql`${organization_memberships.user_id} IN ${reachableRows(userId, lk)}`,
      sql`(${organization_memberships.user_id} = ${userId}::uuid OR ${users.status} = 'active')`,
      sql`${organization_memberships.status} <> 'invited'`,
    ))
    .orderBy(sql`${organization_memberships.user_id} <> ${userId}::uuid`, asc(organizations.slug));

  const byOrg = new Map<string, SessionMembership>();
  for (const row of rows) {
    let entry = byOrg.get(row.organizationId);
    if (!entry) {
      entry = { organizationId: row.organizationId, slug: row.slug, name: row.name, role: '', roles: [], status: row.status, country: countryOf(row.country), timeZone: row.timeZone, userId: row.userId };
      byOrg.set(row.organizationId, entry);
    }
    if (row.roleName && entry.userId === row.userId) entry.roles.push(row.roleName);
  }
  for (const entry of byOrg.values()) {
    entry.role = pickPrimaryRole(entry.roles) ?? 'member';
  }
  return [...byOrg.values()];
}

@Controller('auth')
export class AuthController {
  private readonly resetPerEmail = new HourlyLimiter(RESET_LIMIT_PER_EMAIL);
  private readonly resetPerIp = new HourlyLimiter(RESET_LIMIT_PER_IP);
  // Failed logins (in memory, per API process; see password-reset.ts for the limits) and registrations per address.
  private readonly loginFailsPerAccountAndIp = new HourlyLimiter(LOGIN_FAILS_PER_ACCOUNT_AND_IP);
  private readonly loginFailsPerIp = new HourlyLimiter(LOGIN_FAILS_PER_IP);
  private readonly loginFailsPerAccount = new HourlyLimiter(LOGIN_FAILS_PER_ACCOUNT);
  private readonly registrationsPerIp = new HourlyLimiter(REGISTRATIONS_PER_IP);

  constructor(
    private readonly db: DbService,
    private readonly versions: VersionsService,
    private readonly notifications?: NotificationsService,
    @Optional() private readonly events?: CoreEventsService,
  ) {}

  /**
   * Register: creates the user and a personal workspace org they are owner, admin and HR of.
   * Nobody becomes the instance's operator by registering, the first account included: the
   * operator CLI grants that (`operators grant`).
   */
  @Public()
  @Post('register')
  async register(@Body() body: { email: string; displayName: string; password: string; acceptTerms?: unknown }, @Req() req?: { headers?: Record<string, string | string[] | undefined>; socket?: { remoteAddress?: string } }) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    if (req && !this.registrationsPerIp.allow(clientIp(req), Date.now())) return { ok: false, error: 'too-many-attempts' }; // real time: rate limits, tokens, invitation expiry
    const email = (body.email ?? '').trim().toLowerCase();
    if (!isValidEmail(email)) return { ok: false, error: 'invalid-email' };
    if (!body.displayName?.trim()) return { ok: false, error: 'display-name-required' };
    if (!isValidPassword(body.password)) return { ok: false, error: 'password-too-short' };
    // The instance's terms, where it has some: accepted with a tick, kept with the organization.
    const terms = termsUrl();
    if (terms && body.acceptTerms !== true) return { ok: false, error: 'terms-required' };
    // The copy of one organization (backup-copy.ts): sign-in only with a ticket from the instance it came from.
    if (await copyState(db)) return { ok: false, error: 'copy-login-only' };
    // An address that has a person already signs in (and is invited to further organizations), it does not register.
    const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existing) return { ok: false, error: 'email-taken' };
    const passwordHash = await bcrypt.hash(body.password, 10);
    const { u: user, orgId, membershipId, slug } = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({ email, display_name: body.displayName.trim(), login: { password: { hash: passwordHash } }, ...(emailVerifyOff() ? { email_verified_at: clock.now().toISOString() } : {}) })
        .returning({ id: users.id, email: users.email, display_name: users.display_name });
      const uid = u.id;
      const base = slugBase(email) || 'workspace';
      let workspaceSlug = base;
      for (let attempt = 0; attempt < 25; attempt++) {
        const [taken] = await tx.select({ id: organizations.id }).from(organizations).where(eq(organizations.slug, workspaceSlug));
        if (!taken) break;
        workspaceSlug = `${base}-${attempt + 2}`;
      }
      const [org] = await tx
        .insert(organizations)
        .values({
          slug: workspaceSlug, name: `${body.displayName.trim()}'s workspace`, type: 'personal', created_by_user_id: uid,
          ...(terms ? { settings: { terms: { url: terms, acceptedAt: new Date().toISOString(), userId: uid } } } : {}), // real time: a contract's acceptance
        })
        .returning({ id: organizations.id });
      await tx.update(users).set({ organization_id: org.id }).where(eq(users.id, uid));
      const [membership] = await tx
        .insert(organization_memberships)
        .values({ organization_id: org.id, user_id: uid, status: 'active', joined_at: clock.now().toISOString() })
        .returning({ id: organization_memberships.id });
      const roleIds = await seedDefaultRoles(tx, org.id);
      await tx.insert(membership_roles).values(
        registrationRoleNames().map((name) => ({ membership_id: membership.id, role_id: roleIds.get(name)!, granted_at: clock.now().toISOString() })),
      );
      await seedDefaultExchangeRates(tx, org.id);
      await seedDefaultStaticData(tx, org.id);
      return { u, orgId: org.id, membershipId: membership.id, slug: workspaceSlug };
    });

    const userId = user.id;
    void this.versions.record('users', userId, 'insert', userId, user).catch(() => {});
    void this.versions.record('organizations', orgId, 'insert', userId, { id: orgId, slug, name: `${body.displayName.trim()}'s workspace`, type: 'personal', ...(terms ? { terms_accepted: terms } : {}) }).catch(() => {});
    void this.versions.record('organization_memberships', membershipId, 'insert', userId, { id: membershipId, organization_id: orgId, user_id: userId, status: 'active' }).catch(() => {});
    await this.events?.emit(db, { type: 'member.joined', organizationId: orgId, recordId: membershipId, userId, actorUserId: userId });

    // The instance's operators hear of every registration (registration is open), by mail and in the Admin organization.
    void noticeRegistration(db, this.notifications, { name: body.displayName.trim(), email, workspace: `${body.displayName.trim()}'s workspace`, orgId }).catch(() => {});
    // Without proving addresses (test and demo): signed in at once.
    if (emailVerifyOff()) return { ok: true, ...(await issueSession(db, user)) };
    // No session yet: the address is proven first, by the link mailed to it (which signs in). Until then the account
    // cannot sign in, so registering with someone else's address gets nobody in.
    void this.sendVerifyLink(db, userId, Date.now()).catch(() => {}); // real time: rate limits, tokens, invitation expiry
    return { ok: true, verify: true, email };
  }

  /** Mails the address-proving link of an account not proven yet (registration, a new invited account, resend). */
  private async sendVerifyLink(db: Db, userId: string, nowMs: number): Promise<void> {
    const [row] = await db
      .select({ email: users.email, name: users.display_name, locale: users.locale, verified: users.email_verified_at, login: users.login })
      .from(users)
      .where(eq(users.id, userId));
    const password = row ? parseLogin(row.login).password : undefined;
    if (!row || row.verified || !password) return;
    const token = mintResetToken(purposeKey('email-verify'), userId, password.hash, Math.floor(nowMs / 1000), VERIFY_TTL_SEC);
    const link = verifyLink(process.env.APP_BASE_URL ?? 'http://localhost:3001', token, row.locale ?? 'de');
    await sendMail({ to: row.email, ...verifyMail(row.locale ?? 'de', row.name ?? row.email, link) }, 10_000);
  }

  /** The registration link: proves the address (once, while the password is the one it was issued for) and signs in. */
  @Public()
  @Post('verify')
  async verifyEmail(@Body() body: { token?: string }) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const claim = readResetToken(purposeKey('email-verify'), body?.token, Math.floor(Date.now() / 1000)); // real time: rate limits, tokens, invitation expiry
    if (!claim) return { ok: false, error: 'verify-link-invalid' };
    const [found] = await db
      .select({ id: users.id, email: users.email, display_name: users.display_name, status: users.status, verified: users.email_verified_at, login: users.login })
      .from(users)
      .where(eq(users.id, claim.userId));
    const password = found ? parseLogin(found.login).password : undefined;
    const row = found && password ? { ...found, hash: password.hash } : null;
    if (!row || passwordStamp(row.hash) !== claim.stamp) return { ok: false, error: 'verify-link-invalid' };
    if (row.status !== 'active') return { ok: false, error: 'account-inactive' };
    // The link signs in once: proven already (opened before), it only says so and the person signs in with the password.
    if (row.verified) return { ok: true, signInRequired: true };
    const proven = await db.update(users).set({ email_verified_at: clock.now().toISOString() })
      .where(and(eq(users.id, row.id), isNull(users.email_verified_at))).returning({ id: users.id });
    if (!proven.length) return { ok: true, signInRequired: true };
    void this.versions.record('users', row.id, 'update_delta', row.id, { email_verified: true }).catch(() => {});
    if (!twoFactorOff() && (await twoFactorRow(db, row.id))?.enabled) return { ok: true, signInRequired: true };
    await this.signedIn(db, row.id);
    return { ok: true, ...(await issueSession(db, row)) };
  }

  /** The registration link again, for an account not proven yet. Always answers ok (no account enumeration). */
  @Public()
  @Post('verify/resend')
  async resendVerify(@Body() body: { email?: string }, @Req() req: Request) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const email = (body?.email ?? '').trim().toLowerCase();
    if (!isValidEmail(email)) return { ok: true };
    const now = Date.now(); // real time: rate limits, tokens, invitation expiry
    if (!this.resetPerIp.allow(clientIp(req), now) || !this.resetPerEmail.allow(email, now)) return { ok: true };
    const [row] = await db.select({ id: users.id }).from(users).where(and(eq(users.email, email), isNull(users.email_verified_at))).limit(1);
    if (row) void this.sendVerifyLink(db, row.id, now).catch(() => {});
    return { ok: true };
  }

  /** Demo accounts for the login screen and the demo start page (seeded databases only; otherwise empty). */
  @Public()
  @Get('demo-accounts')
  async demoAccounts() {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true, accounts: [] };
    return { ok: true, accounts: await existingDemoAccounts(db) };
  }

  /** Local login: verifies the password identity and returns the session. */
  @Public()
  @Post('login')
  async login(@Body() body: { email: string; password: string }, @Req() req?: { headers?: Record<string, string | string[] | undefined>; socket?: { remoteAddress?: string } }) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    // The copy of one organization (backup-copy.ts): sign-in only with a ticket from the instance it came from.
    if (await copyState(db)) return { ok: false, error: 'copy-login-only' };
    const email = (body.email ?? '').trim().toLowerCase();
    if (!isValidEmail(email) || typeof body.password !== 'string') return { ok: false, error: 'invalid-credentials' };
    // Too many failures from here, for this account, or for this account from anywhere: wait (before any password check).
    const ip = req ? clientIp(req) : 'unknown';
    const now = Date.now(); // real time: rate limits, tokens, invitation expiry
    if (this.loginFailsPerAccountAndIp.full(`${email}|${ip}`, now) || this.loginFailsPerIp.full(ip, now) || this.loginFailsPerAccount.full(email, now)) {
      return { ok: false, error: 'too-many-attempts' };
    }
    const failed = () => {
      this.loginFailsPerAccountAndIp.allow(`${email}|${ip}`, now);
      this.loginFailsPerIp.allow(ip, now);
      this.loginFailsPerAccount.allow(email, now);
      return { ok: false as const, error: 'invalid-credentials' };
    };
    // Every row of the address with a password (one per organization; the password is the address's, logins.ts):
    // the session starts on an active one, and the person switches to the others (membershipsOf).
    const rows = (await db
      .select({ id: users.id, email: users.email, display_name: users.display_name, status: users.status, verified: users.email_verified_at, login: users.login })
      .from(users)
      .where(and(eq(users.email, email), sql`${users.login} ? 'password'`))
      .orderBy(sql`${users.status} <> 'active'`, sql`${users.login}->'password'->>'lastSignInAt' DESC NULLS LAST`, asc(users.id)))
      .map((r) => ({ ...r, password_hash: parseLogin(r.login).password?.hash ?? null }));
    if (!rows.length) return failed();
    const row = rows[0];
    if (row.status !== 'active') return { ok: false, error: 'account-inactive' };
    const match = row.password_hash ? await bcrypt.compare(body.password, row.password_hash) : false;
    if (!match) return failed();
    // The address not proven yet (its registration link not opened): no sign-in (the page offers to send the link again).
    if (!row.verified && !emailVerifyOff()) return { ok: false, error: 'email-unconfirmed' };
    // Two-step login on: the password only earns a short token for the second step (bound to this password).
    if (!twoFactorOff() && (await twoFactorRow(db, row.id))?.enabled) {
      const challenge = mintResetToken(twoFactorChallengeKey(), row.id, row.password_hash, Math.floor(Date.now() / 1000), TWO_FACTOR_CHALLENGE_SEC); // real time: rate limits, tokens, invitation expiry
      return { ok: false, error: 'two-factor-code', challenge };
    }
    await this.signedIn(db, row.id);
    return { ok: true, ...(await issueSession(db, row)) };
  }

  /** Login, step 2 when two-step login is on: the code from the app (or a recovery code) and the step-1 token. */
  @Public()
  @Post('login/two-factor')
  async loginSecondStep(@Body() body: { challenge?: unknown; code?: unknown }) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    // The copy of one organization (backup-copy.ts): sign-in only with a ticket from the instance it came from.
    if (await copyState(db)) return { ok: false, error: 'copy-login-only' };
    const read = readResetToken(twoFactorChallengeKey(), body?.challenge, Math.floor(Date.now() / 1000)); // real time: rate limits, tokens, invitation expiry
    if (!read) return { ok: false, error: 'two-factor-expired' };
    if (!this.secondStepPerUser.allow(read.userId, Date.now())) return { ok: false, error: 'too-many-attempts' }; // real time: rate limits, tokens, invitation expiry
    const [found] = await db
      .select({ id: users.id, email: users.email, display_name: users.display_name, status: users.status, login: users.login })
      .from(users)
      .where(eq(users.id, read.userId));
    const row = found ? { ...found, password_hash: parseLogin(found.login).password?.hash ?? null } : null;
    // The password changed since step 1 (or the account went): start over.
    if (!row || row.status !== 'active' || passwordStamp(row.password_hash) !== read.stamp) return { ok: false, error: 'two-factor-expired' };
    const passed = await useSecondFactor(db, row.id, body?.code);
    if (!passed) return { ok: false, error: 'two-factor-invalid' };
    await this.signedIn(db, row.id);
    return { ok: true, ...(await issueSession(db, row)), ...(passed === 'recovery' ? { recoveryCodeUsed: true } : {}) };
  }

  private readonly secondStepPerUser = new HourlyLimiter(TWO_FACTOR_ATTEMPTS_PER_HOUR);

  private async signedIn(db: Db, userId: string) {
    await notePasswordSignIn(db, userId);
  }

  /**
   * Forgot password, step 1: mails a reset link to the address if it has a password login. Always
   * answers ok (no account enumeration) and sends in the background, so the timing tells nothing either.
   */
  @Public()
  @Post('reset')
  async requestReset(@Body() body: { email?: string }, @Req() req: Request) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    if (await copyState(db)) return { ok: true };
    const email = (body?.email ?? '').trim().toLowerCase();
    if (!isValidEmail(email)) return { ok: true };
    const now = Date.now(); // real time: rate limits, tokens, invitation expiry
    if (!this.resetPerIp.allow(clientIp(req), now) || !this.resetPerEmail.allow(email, now)) return { ok: true };
    void this.sendResetLink(db, email, now).catch(() => {});
    return { ok: true };
  }

  private async sendResetLink(db: Db, email: string, nowMs: number): Promise<void> {
    // One link for the address: the password is set on every row of it (logins.ts).
    const [found] = await db
      .select({ id: users.id, name: users.display_name, locale: users.locale, login: users.login })
      .from(users)
      .where(and(eq(users.email, email), sql`${users.login} ? 'password'`))
      .orderBy(sql`${users.status} <> 'active'`, asc(users.id))
      .limit(1);
    if (!found) return;
    const row = { ...found, hash: parseLogin(found.login).password?.hash ?? null };
    const token = mintResetToken(purposeKey('password-reset'), row.id, row.hash, Math.floor(nowMs / 1000));
    const link = resetLink(process.env.APP_BASE_URL ?? 'http://localhost:3001', token, row.locale);
    await sendMail({ to: email, ...resetMail(row.locale, row.name ?? email, link) }, 10_000);
  }

  /** Forgot password, step 2: the link's token sets the new password, once. */
  @Public()
  @Post('reset/confirm')
  async confirmReset(@Body() body: { token?: string; newPassword?: string }) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    // The copy of one organization (backup-copy.ts): sign-in only with a ticket from the instance it came from.
    if (await copyState(db)) return { ok: false, error: 'copy-login-only' };
    const claim = readResetToken(purposeKey('password-reset'), body?.token, Math.floor(Date.now() / 1000)); // real time: rate limits, tokens, invitation expiry
    if (!claim) return { ok: false, error: 'reset-link-invalid' };
    if (!isValidPassword(body.newPassword)) return { ok: false, error: 'password-too-short' };
    const [account] = await db.select({ email: users.email, login: users.login }).from(users).where(eq(users.id, claim.userId));
    const password = account ? parseLogin(account.login).password : undefined;
    if (!account || !password || passwordStamp(password.hash) !== claim.stamp) return { ok: false, error: 'reset-link-invalid' };
    const identity = { email: account.email };
    const passwordHash = await bcrypt.hash(body.newPassword as string, 10);
    // Only if the hash is still the one the link was issued for: two clicks cannot both succeed. Every row of the address.
    if (!(await setPassword(db, claim.userId, passwordHash, password.hash))) return { ok: false, error: 'reset-link-invalid' };
    // The link came by e-mail: the address is proven too.
    const rowsOfAddress = (await db.select({ id: users.id }).from(users).where(eq(users.email, account.email))).map((r) => r.id);
    await db.update(users).set({ email_verified_at: clock.now().toISOString() }).where(and(eq(users.id, claim.userId), isNull(users.email_verified_at)));
    // Every session of the old password ends now (session-state.ts), here at once, in other processes within seconds.
    for (const id of rowsOfAddress) forgetSessions(id);
    void this.versions.record('users', claim.userId, 'update_delta', claim.userId, { password: 'reset by e-mail link' }).catch(() => {});
    return { ok: true, email: identity.email };
  }

  /**
   * Accept an organization invitation: attaches the invited email to the org with the invited role.
   * The inviter knows the token, so it proves nothing about the address: an existing account confirms
   * with its own password, which is never changed here. A password is set only for a new account, or for
   * one that has no login at all and belongs to the inviting organization alone (created by its import).
   */
  @Public()
  @Post('invitations/accept')
  async acceptInvitation(@Body() body: { token: string; displayName: string; password: string }) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    // The copy of one organization (backup-copy.ts): sign-in only with a ticket from the instance it came from.
    if (await copyState(db)) return { ok: false, error: 'copy-login-only' };
    const token = (body.token ?? '').trim();
    if (!token) return { ok: false, error: 'token-required' };
    if (typeof body.password !== 'string' || !body.password) return { ok: false, error: 'password-too-short' };
    const [invitation] = await db
      .select({
        id: organization_invitations.id,
        organization_id: organization_invitations.organization_id,
        email: organization_invitations.email,
        role_id: organization_invitations.role_id,
        invited_by_user_id: organization_invitations.invited_by_user_id,
        status: organization_invitations.status,
        expires_at: organization_invitations.expires_at,
      })
      .from(organization_invitations)
      .where(eq(organization_invitations.token, token));
    if (!invitation) return { ok: false, error: 'invalid-token' };
    if (invitation.status !== 'pending') return { ok: false, error: 'invitation-not-pending' };
    if (new Date(invitation.expires_at).getTime() < Date.now()) { // real time: rate limits, tokens, invitation expiry
      await db.update(organization_invitations).set({ status: 'expired' }).where(eq(organization_invitations.token, token));
      void this.versions.record('organization_invitations', invitation.id, 'update_delta', null, { status: 'expired' }).catch(() => {});
      return { ok: false, error: 'invitation-expired' };
    }
    const email = invitation.email.toLowerCase();
    // The address's rows: the person in the inviting organization (e.g. made by its import, without a login) and in
    // others. Joining makes or takes the row of the inviting organization; the password stays the address's.
    const rowsOfAddress = (await db
      .select({ id: users.id, status: users.status, display_name: users.display_name, organization_id: users.organization_id, verified: users.email_verified_at, login: users.login })
      .from(users)
      .where(eq(users.email, email))
      .orderBy(asc(users.id)))
      .map((r) => ({ ...r, parsed: parseLogin(r.login) }));
    const inOrg = rowsOfAddress.find((r) => r.organization_id === invitation.organization_id) ?? null;
    const withPassword = rowsOfAddress.find((r) => r.parsed.password);
    const existingUser = inOrg ?? withPassword ?? rowsOfAddress[0] ?? null;
    let setsPassword = true;
    if (existingUser) {
      if (inOrg && inOrg.status !== 'active') return { ok: false, error: 'account-inactive' };
      if (withPassword) {
        const hash = withPassword.parsed.password?.hash;
        if (!hash || !(await bcrypt.compare(body.password, hash))) return { ok: false, error: 'invitation-password-mismatch' };
        setsPassword = false;
      } else if (rowsOfAddress.some((r) => r.parsed.sso?.length || r.organization_id !== invitation.organization_id)) {
        // The inviter knows the token: no password from it for an address that signs in by SSO only, nor for one that
        // is someone's in another organization (made by its import, without a login yet): the address's password would
        // open that row too.
        return { ok: false, error: 'invitation-account-exists' };
      }
    }
    if (!inOrg && !existingUser?.display_name && !body.displayName?.trim()) {
      return { ok: false, error: 'display-name-required' };
    }
    if (setsPassword && !isValidPassword(body.password)) return { ok: false, error: 'password-too-short' };
    // The inviter knows the token. Checked now, not when it was sent: they may be no owner any more.
    if (
      (await invitationNeedsOwner(db, invitation.organization_id, invitation.role_id, inOrg ? { id: inOrg.id, setsPassword } : null)) &&
      !(await isOrgOwner(db, invitation.organization_id, invitation.invited_by_user_id))
    ) {
      return { ok: false, error: 'invitation-needs-owner' };
    }
    // A hosted instance's free test is full (seats.ts): the organization orders more first (its owner is told how).
    const alreadyIn = inOrg
      ? (await db.select({ status: organization_memberships.status }).from(organization_memberships)
          .where(and(eq(organization_memberships.organization_id, invitation.organization_id), eq(organization_memberships.user_id, inOrg.id))))[0]?.status === 'active'
      : false;
    if (!alreadyIn) {
      const seats = await seatRefusal(db, invitation.organization_id, 1);
      if (seats) return seats;
    }
    const passwordHash = setsPassword ? await bcrypt.hash(body.password, 10) : null;
    const displayName = existingUser?.display_name || body.displayName.trim();

    const { userId, membershipId, wasNewUser } = await db.transaction(async (tx) => {
      let uid: string;
      if (!inOrg) {
        // The person's row in this organization: a new one, with the address's password (and proof) when it has one.
        const [created] = await tx
          .insert(users)
          .values({
            organization_id: invitation.organization_id,
            email,
            display_name: displayName,
            ...(withPassword ? { login: { password: { hash: withPassword.parsed.password?.hash ?? null } }, email_verified_at: withPassword.verified } : {}),
          })
          .returning({ id: users.id });
        uid = created.id;
      } else {
        uid = inOrg.id;
      }
      // Only where the address has no password yet: an existing one is never overwritten here.
      if (passwordHash) await setPassword(tx as unknown as Db, uid, passwordHash, null);
      const [membership] = await tx
        .insert(organization_memberships)
        .values({ organization_id: invitation.organization_id, user_id: uid, status: 'active', joined_at: clock.now().toISOString() })
        .onConflictDoUpdate({
          target: [organization_memberships.organization_id, organization_memberships.user_id],
          set: { status: 'active' },
        })
        .returning({ id: organization_memberships.id });
      await tx
        .insert(membership_roles)
        .values({ membership_id: membership.id, role_id: invitation.role_id, granted_at: clock.now().toISOString() })
        .onConflictDoNothing();
      // Owner only governs: invited as one and nothing else, they are an ordinary member as well.
      await tx.execute(sql`
        INSERT INTO membership_roles (membership_id, role_id, granted_at)
        SELECT ${membership.id}::uuid, member.id, ${sqlNow()}
        FROM (SELECT id FROM roles
              WHERE organization_id = ${invitation.organization_id} AND name = 'member'
              LIMIT 1) member
        WHERE EXISTS (SELECT 1 FROM roles WHERE id = ${invitation.role_id} AND name = 'owner')
          AND NOT EXISTS (SELECT 1 FROM membership_roles WHERE membership_id = ${membership.id} AND role_id <> ${invitation.role_id})
        ON CONFLICT DO NOTHING`);
      await tx.update(organization_invitations).set({ status: 'accepted' }).where(eq(organization_invitations.token, token));
      await this.events?.emit(tx as unknown as Db, { type: 'member.joined', organizationId: invitation.organization_id, recordId: membership.id, userId: uid, actorUserId: uid });
      return { userId: uid, membershipId: membership.id, wasNewUser: !inOrg };
    });

    if (wasNewUser) {
      void this.versions.record('users', userId, 'insert', userId, { id: userId, email, display_name: displayName }).catch(() => {});
    }
    void this.versions.record('organization_memberships', membershipId, 'update_delta', userId, { organization_id: invitation.organization_id, user_id: userId, status: 'active' }).catch(() => {});
    void this.versions.record('organization_invitations', invitation.id, 'update_delta', userId, { status: 'accepted' }).catch(() => {});

    // An account whose address is not proven (new, or created by an import without a login): the invitation's link proves
    // nothing (the inviter knows it), so it signs in through the link mailed to the address, as a registration does.
    if (passwordHash) {
      const [u] = await db.select({ verified: users.email_verified_at }).from(users).where(eq(users.id, userId));
      if (!u?.verified && emailVerifyOff()) {
        await db.update(users).set({ email_verified_at: clock.now().toISOString() }).where(eq(users.id, userId));
      } else if (!u?.verified) {
        void this.sendVerifyLink(db, userId, Date.now()).catch(() => {}); // real time: rate limits, tokens, invitation expiry
        return { ok: true, verify: true, email };
      }
    }
    // A person with two-step login: joined, but they sign in themselves (password and code).
    if (existingUser && !twoFactorOff() && (await twoFactorRow(db, userId))?.enabled) return { ok: true, signInRequired: true };
    return { ok: true, ...(await issueSession(db, { id: userId, email, display_name: displayName })) };
  }

  /** Public: the terms a registration accepts here (`termsUrl`), null where there are none. */
  @Public()
  @Get('terms')
  terms() {
    return { url: termsUrl() };
  }

  /** Public: whether this instance offers SSO, and where the login page sends people for it. */
  @Public()
  @Get('sso')
  ssoConfig() {
    const config = ssoPublicConfig();
    return config ? { enabled: true, ...config } : { enabled: false };
  }

  /**
   * Public: an SSO login. The ID token the web app got from the instance's identity provider (verified
   * against its keys, at most 10 minutes old) gives a session like a password login: the account linked to
   * its `sub`, else the one of its verified e-mail (created if there is none). Nothing in the body but the
   * token picks the account. The provider's own second step stands in for two-step login.
   */
  @Public()
  @Post('sso/exchange')
  async ssoExchange(@Body() body: { idToken?: unknown }) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    // The copy of one organization (backup-copy.ts): sign-in only with a ticket from the instance it came from.
    if (await copyState(db)) return { ok: false, error: 'copy-login-only' };
    if (!ssoPublicConfig()) return { ok: false, error: 'sso-off' };
    const principal = typeof body?.idToken === 'string' ? await verifySsoIdToken(body.idToken) : null;
    if (!principal) return { ok: false, error: 'sso-invalid' };
    const resolved = await this.resolveSsoUserId(db, principal);
    if (!resolved) return { ok: false, error: 'email-not-verified' };
    if (!resolved.length) return { ok: false, error: 'linked-logins-off' };
    // The own address's row first; the session names the login it came through (`lk`), so it may switch to every
    // row that login opens (logins.ts `reachableRows`).
    const { userId, entryId } = resolved[0];
    const [user] = await db
      .select({ id: users.id, email: users.email, display_name: users.display_name })
      .from(users)
      .where(eq(users.id, userId));
    if (!user) return { ok: false, error: 'sso-invalid' };
    return {
      ok: true,
      userId: user.id,
      email: user.email,
      displayName: user.display_name,
      token: await mintSessionToken(db, user.id, user.email, undefined, undefined, entryId),
      memberships: await membershipsOf(db, user.id, entryId),
    };
  }

  /**
   * Switches the session to the person's row in another organization (`membershipsOf` lists them): a session of that
   * row, as a login there would give (its organization may require a second step that is not set up yet).
   */
  @Post('switch')
  async switchOrganization(@Body() body: { organizationId?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const principal = req.user;
    const callerId = principal ? await callerUserId(db, principal) : null;
    if (!principal || !callerId || principal.scope) return { ok: false, error: 'forbidden' };
    const orgId = typeof body?.organizationId === 'string' && /^[0-9a-f-]{36}$/i.test(body.organizationId) ? body.organizationId : null;
    if (!orgId) return { ok: false, error: 'forbidden' };
    const target = (await membershipsOf(db, callerId, principal.lk)).find((m) => m.organizationId === orgId);
    if (!target) return { ok: false, error: 'forbidden' };
    const [user] = await db
      .select({ id: users.id, email: users.email, display_name: users.display_name, status: users.status, login: users.login })
      .from(users)
      .where(eq(users.id, target.userId));
    if (!user || user.status !== 'active') return { ok: false, error: 'account-inactive' };
    // Through an SSO login: that row's entry of the same login (a linked one while its organization allows linked
    // logins), else a row of the own address (logins.ts `switchLogin`).
    let lk: string | undefined;
    if (principal.lk) {
      const [from] = (await db.execute(sql`
        SELECT e->>'sub' AS sub, COALESCE(e->>'linked', 'false') = 'true' AS linked, u.email::text AS email
        FROM users u, jsonb_array_elements(u.login->'sso') e WHERE u.id = ${callerId}::uuid AND e->>'id' = ${principal.lk}`)).rows as { sub: string; linked: boolean; email: string }[];
      const to = from ? switchLogin(from, { email: user.email, login: user.login }) : null;
      if (!to) return { ok: false, error: 'forbidden' };
      if (to.checkLinked && !(await linkedLoginsAllowed(db, user.id))) return { ok: false, error: 'linked-logins-off' };
      lk = to.lk;
    }
    return { ok: true, ...(await issueSession(db, user, lk)) };
  }

  /**
   * The account of an SSO login: the one it is linked to, else the one of the token's verified e-mail
   * (created if there is none). Nothing in the request body picks the account. Null = no verified e-mail.
   * `entryId`: the row's entry of the login (logins.ts); `linked`: a linked one (linked-logins.ts). Own rows first.
   */
  private async resolveSsoUserId(
    db: Db,
    principal: { sub: string; email?: string; emailVerified?: boolean; name?: string },
  ): Promise<{ userId: string; entryId: string; linked: boolean }[] | null> {
    // The rows that have this login (logins.ts); a linked one only where its organization allows it.
    const found = (await db
      .select({ id: users.id, login: users.login })
      .from(users)
      .where(and(ssoMatch(principal.sub), eq(users.status, 'active')))
      .orderBy(asc(users.id)))
      .map((r) => ({ id: r.id, entry: parseLogin(r.login).sso?.find((e) => e.sub === principal.sub) }));
    if (found.length) {
      const open: { userId: string; entryId: string; linked: boolean }[] = [];
      for (const r of found) {
        if (!r.entry) continue;
        if (r.entry.linked && !(await linkedLoginsAllowed(db, r.id))) continue;
        await noteSsoSignIn(db, r.id, principal.sub);
        open.push({ userId: r.id, entryId: r.entry.id, linked: r.entry.linked === true });
      }
      return open.sort((a, b) => Number(a.linked) - Number(b.linked));
    }
    if (principal.emailVerified !== true || !isValidEmail(principal.email)) return null;
    const email = (principal.email as string).toLowerCase();
    let rows = await db.select({ id: users.id, verified: users.email_verified_at }).from(users).where(eq(users.email, email)).orderBy(asc(users.id));
    if (!rows.length) {
      // Nobody of this address yet: a person without an organization (an invitation or a registration adds one).
      rows = await db.insert(users).values({ email, display_name: principal.name?.trim().slice(0, 100) || email })
        .returning({ id: users.id, verified: users.email_verified_at });
      void this.versions.record('users', rows[0].id, 'insert', rows[0].id, { id: rows[0].id, email }).catch(() => {});
    }
    // The identity provider proved the address. Rows of it that were never proven (registered by someone who could not
    // open its mail) lose that password: only the address's owner signs in from now on.
    if (rows.some((r) => !r.verified)) {
      for (const id of await dropPassword(db, rows[0].id)) forgetSessions(id);
      await db.update(users).set({ email_verified_at: clock.now().toISOString() }).where(and(eq(users.email, email), isNull(users.email_verified_at)));
    }
    const out: { userId: string; entryId: string; linked: boolean }[] = [];
    for (const r of rows) {
      const entryId = await addSso(db, r.id, { sub: principal.sub, email, connector: dexConnectorOf(principal.sub), lastSignInAt: new Date().toISOString() }); // real time: the last sign-in
      if (entryId) out.push({ userId: r.id, entryId, linked: false });
    }
    return out;
  }

  @Public()
  @Get('azure/providers')
  providers() {
    return [{ type: 'azure_oidc', tenantHint: process.env.AZURE_TENANT_ID ?? null }];
  }
}

