import { countryCurrency, countryOf, countryTimeZone, isCountryCode } from '@apensum/shared/country';
import { isTimeZone } from '@apensum/shared/zones';
import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { followCountryStaticData } from './static-data-templates';
import { keepingFeed, withoutFeed } from './membership-settings';
import { grantFreePlans, lapsedLicenses, licensePlans, validLicenses } from './licenses';
import { CORE_LICENSE, seatLicenseIds, seatLimit, seatRefusal, seatState } from './seats';
import { randomUUID } from 'node:crypto';
import { alias } from 'drizzle-orm/pg-core';
import { and, asc, eq, sql } from 'drizzle-orm';
import { DbService, runInOrg, type Db } from './db.service';
import { seedDefaultExchangeRatesOnSetup } from './exchange-rates';
import { callerUserId, can, canManageRole, isOrgMember, notExited, reachesAll, roleNeedsOwner } from './access';
import type { AuthenticatedRequest } from './jwt.guard';
import { sendMail } from './mailer';
import { isValidEmail } from './auth.controller';
import { AuditService } from './audit.service';
import { VersionsService } from './versions.service';
import { parseBranding, validateBranding, type OrgBranding } from '@apensum/shared/branding';
import { normalizeHomeLayout, validateHomeLayout } from '@apensum/shared/homeLayout';
import { normalizeNavLayout, validateNavLayout } from '@apensum/shared/navLayout';
import { parseAddressForm } from '@apensum/shared/addressForm';
import { MODULES, licensedIn, modulesForKind, offeredIn, parseKind, readOnlyModules, resolveModules, switchKind, validateModules, type ModuleSettings } from '@apensum/shared/modules';
import { OPERATOR_ORG_ID } from '@apensum/shared/operator';
import {
  organizations,
  organization_memberships,
  organization_invitations,
  organization_domains,
  users,
  roles,
  membership_roles,
} from './db/schema';

import { appBaseUrl } from './app-url';
import { clock, sqlNow, sqlOrgZone, sqlToday } from './clock';
import { PRODUCT } from '@apensum/shared/product';

export { appBaseUrl };

export function buildInviteEmail(orgName: string, token: string): { subject: string; text: string } {
  const link = `${appBaseUrl()}/?invite=${encodeURIComponent(token)}`;
  return {
    subject: `You've been invited to ${orgName} on ${PRODUCT.name}`,
    text: `Hi,\n\nYou've been invited to join "${orgName}".\n\nAccept it here: ${link}\n\nOr paste this token on the Invited tab of the login screen: ${token}\n`,
  };
}


const ORG_COLUMNS = {
  id: organizations.id,
  country: organizations.country,
  time_zone: organizations.time_zone,
  slug: organizations.slug,
  name: organizations.name,
  type: organizations.type,
  avatar_url: organizations.avatar_url,
  settings: organizations.settings,
};

/**
 * Whether a role may be granted in organization `orgId`: a global role (`organization_id`
 * null) unless the organization has its own copy of it, or one of the organization's roles.
 */
/** Branding as written to the audit log and version history: the logo replaced by its size. */
export function brandingForLog(branding: OrgBranding): Record<string, unknown> {
  const { logo, ...rest } = branding;
  return logo ? { ...rest, logo: `<image, ${logo.length} chars>` } : rest;
}

/** A role may be granted only if it belongs to `orgId`. */
export function isRoleAssignableInOrg(role: { organization_id: string | null }, orgId: string): boolean {
  return role.organization_id === orgId;
}

@Controller('organizations')
export class OrgsController {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly versions: VersionsService,
  ) {}

  /** Why the caller may not give or take the role (grant, revoke, invite), or null. */
  private async refusal(db: Db, orgId: string, callerId: string, roleId: string): Promise<'forbidden' | 'owner-required' | null> {
    if (await canManageRole(db, orgId, callerId, roleId)) return null;
    return (await roleNeedsOwner(db, roleId)) ? 'owner-required' : 'forbidden';
  }

  /** The role exists and belongs to this organization. */
  private async roleAssignable(db: Db, orgId: string, roleId: string): Promise<boolean> {
    const [role] = await db
      .select({ organization_id: roles.organization_id })
      .from(roles)
      .where(eq(roles.id, roleId));
    if (!role) return false;
    return isRoleAssignableInOrg(role, orgId);
  }

  @Get(':id')
  async get(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return null;
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await isOrgMember(db, id, callerId))) return null;
    const [org] = await db.select(ORG_COLUMNS).from(organizations).where(eq(organizations.id, id));
    if (!org) return null;
    const { settings, country, ...rest } = org;
    const settingsObj = settings as Record<string, unknown> | null;
    const defaultCurrency = settingsObj?.defaultCurrency;
    return {
      ...rest,
      // Where it set none, its country's (the pack's currency).
      default_currency: typeof defaultCurrency === 'string' ? defaultCurrency : countryCurrency(country),
      // Its country picks the country pack (built-in holidays; docs/dev/COUNTRIES.md).
      country: countryOf(country),
    };
  }


  /** Look and feel (colors, logo) for every member; empty when not a member or not set. */
  @Get(':id/branding')
  async getBranding(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true, branding: {} };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await isOrgMember(db, id, callerId))) return { ok: true, branding: {} };
    const [org] = await db.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, id));
    const settings = (org?.settings ?? {}) as Record<string, unknown>;
    return { ok: true, branding: parseBranding(settings.branding) };
  }

  /**
   * Replaces the organization's branding (missing fields fall back to the app's defaults).
   * Same gate as the rest of Organization settings.
   */
  @Put(':id/branding')
  async setBranding(@Param('id') id: string, @Body() body: unknown, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };
    if (!(await can(db, id, callerId, 'nav.orgSettings', 'edit'))) return { ok: false, error: 'forbidden' };
    const result = validateBranding(body);
    if (!result.ok) return result;
    const { branding } = result;
    const settings =
      Object.keys(branding).length > 0
        ? sql`${organizations.settings} || ${JSON.stringify({ branding })}::jsonb`
        : sql`${organizations.settings} - 'branding'`;
    const updated = await db.update(organizations).set({ settings }).where(eq(organizations.id, id)).returning({ id: organizations.id });
    if (updated.length === 0) return { ok: false, error: 'not-found' };
    const logged = { settings: { branding: brandingForLog(branding) } };
    void this.audit.record(id, callerId, 'organization.branding', 'organization', id, logged).catch(() => {});
    void this.versions.record('organizations', id, 'update_delta', callerId, logged).catch(() => {});
    return { ok: true, branding };
  }

  @Get(':id/home-layout')
  async getHomeLayout(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true, layout: null };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await isOrgMember(db, id, callerId))) return { ok: true, layout: null };
    const [org] = await db.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, id));
    const settings = (org?.settings ?? {}) as Record<string, unknown>;
    return { ok: true, layout: settings.home ? normalizeHomeLayout(settings.home) : null };
  }

  @Put(':id/home-layout')
  async setHomeLayout(@Param('id') id: string, @Body() body: { layout?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };
    if (!(await can(db, id, callerId, 'nav.orgSettings', 'edit'))) return { ok: false, error: 'forbidden' };
    const checked = validateHomeLayout(body?.layout);
    if (!checked.ok) return checked;
    const settings = checked.layout
      ? sql`${organizations.settings} || ${JSON.stringify({ home: checked.layout })}::jsonb`
      : sql`${organizations.settings} - 'home'`;
    const updated = await db.update(organizations).set({ settings }).where(eq(organizations.id, id)).returning({ id: organizations.id });
    if (updated.length === 0) return { ok: false, error: 'not-found' };
    const logged = { settings: { home: checked.layout } };
    void this.audit.record(id, callerId, 'organization.homeLayout', 'organization', id, logged).catch(() => {});
    void this.versions.record('organizations', id, 'update_delta', callerId, logged).catch(() => {});
    return { ok: true, layout: checked.layout };
  }

  /** The organization's own menu (navLayout.ts) for every member; null: the default one (also when not a member). */
  @Get(':id/nav-layout')
  async getNavLayout(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true, layout: null };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await isOrgMember(db, id, callerId))) return { ok: true, layout: null };
    const [org] = await db.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, id));
    const settings = (org?.settings ?? {}) as Record<string, unknown>;
    return { ok: true, layout: normalizeNavLayout(settings.navLayout) };
  }

  /** Replaces the organization's own menu (null: back to the default); same gate as the rest of Organization settings. */
  @Put(':id/nav-layout')
  async setNavLayout(@Param('id') id: string, @Body() body: { layout?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };
    if (!(await can(db, id, callerId, 'nav.orgSettings', 'edit'))) return { ok: false, error: 'forbidden' };
    const checked = validateNavLayout(body?.layout);
    if (!checked.ok) return checked;
    const settings = checked.layout
      ? sql`${organizations.settings} || ${JSON.stringify({ navLayout: checked.layout })}::jsonb`
      : sql`${organizations.settings} - 'navLayout'`;
    const updated = await db.update(organizations).set({ settings }).where(eq(organizations.id, id)).returning({ id: organizations.id });
    if (updated.length === 0) return { ok: false, error: 'not-found' };
    // The audit log says that it changed; the history keeps the layout (titles of menu areas, no one's data).
    void this.audit.record(id, callerId, 'organization.navLayout', 'organization', id, {}).catch(() => {});
    void this.versions.record('organizations', id, 'update_delta', callerId, { settings: { navLayout: checked.layout } }).catch(() => {});
    return { ok: true, layout: checked.layout };
  }

  /**
   * Which optional modules (packages/shared/src/modules.ts) the organization uses, for every member
   * (the web app hides switched-off ones); `catalogue` lists every module with its default and
   * whether it is licensed (and its free plan), and `offered: false` for one not made for the organization's country (`countries`); `licenses` = the organization's valid licenses (module id -> last day,
   * null = open), `plans` their plans (module id -> plan, null = none).
   */
  @Get(':id/modules')
  async getModules(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const catalogue = MODULES.map((m) => ({ id: m.id, caption: m.caption, defaultEnabled: m.defaultEnabled, licensed: m.licensed === true, objects: m.objects, ...(m.freePlan ? { freePlan: m.freePlan } : {}) }));
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true, modules: resolveModules(undefined), catalogue, licenses: {}, trials: {}, readOnly: [], canManage: false };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await isOrgMember(db, id, callerId))) return { ok: true, modules: resolveModules(undefined), catalogue, licenses: {}, trials: {}, readOnly: [], canManage: false };
    const [org] = await db.select({ settings: organizations.settings, country: organizations.country }).from(organizations).where(eq(organizations.id, id));
    const settings = (org?.settings ?? {}) as Record<string, unknown>;
    const country = countryOf(org?.country);
    const elsewhere = new Set(MODULES.filter((m) => !offeredIn(m, country)).map((m) => m.id));
    const licenses = await validLicenses(db, id);
    // The plan of each valid license (214; null: none, no limit), e.g. a club's `free`.
    const plans = await licensePlans(db, id);
    // The trials taken (module-licenses.controller.ts, 141): module id -> their last day; one per module, ever.
    const trialRows = (await db.execute(sql`SELECT module_id, trial_until::text AS until FROM organization_module_trials WHERE organization_id = ${id}::uuid`)).rows as { module_id: string; until: string }[];
    const trials = Object.fromEntries(trialRows.map((r) => [r.module_id, r.until]));
    const canManage = id !== OPERATOR_ORG_ID && (await can(db, id, callerId, 'nav.orgSettings', 'edit'));
    // A module whose license ended stays on, read only (readOnlyModules), until it is ordered or switched off.
    const lapsed = await lapsedLicenses(db, id);
    // A hosted instance's free test (seats.ts): how many people it allows, has, and whether a license lifts it (`core`, or a `seats` module's, e.g. a club's).
    const s = await seatState(db, id);
    const seats = s.limit === null ? null : {
      limit: s.limit, active: s.active, pending: s.pending, licensed: s.licensed, readOnly: !s.licensed && s.active > s.limit,
      until: licenses[CORE_LICENSE] ?? seatLicenseIds().map((m) => licenses[m]).find((u) => u !== undefined) ?? null, trialUntil: trials[CORE_LICENSE] ?? null,
    };
    return {
      ok: true, modules: resolveModules(settings.modules, Object.keys(licenses), lapsed), licenses, plans,
      catalogue: catalogue.map((m) => (elsewhere.has(m.id) ? { ...m, offered: false } : m)), trials,
      readOnly: readOnlyModules(settings.modules, Object.keys(licenses), lapsed), canManage, seats, kind: parseKind(settings.kind), addressForm: parseAddressForm(settings),
    };
  }

  /** The organization's kind (company or club, `settings.kind`) and form of address: every member reads them (the web names and addresses people by them). */
  @Get(':id/kind')
  async getKind(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true, kind: 'company' };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await isOrgMember(db, id, callerId))) return { ok: true, kind: 'company' };
    const [org] = await db.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, id));
    return { ok: true, kind: parseKind(((org?.settings ?? {}) as Record<string, unknown>).kind), addressForm: parseAddressForm(org?.settings) };
  }

  /** How the app addresses the organization's people (`settings.addressForm`, @apensum/shared/addressForm). */
  @Put(':id/address-form')
  async setAddressForm(@Param('id') id: string, @Body() body: { addressForm?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };
    if (id === OPERATOR_ORG_ID || !(await can(db, id, callerId, 'nav.orgSettings', 'edit'))) return { ok: false, error: 'forbidden' };
    if (body?.addressForm !== 'formal' && body?.addressForm !== 'informal') return { ok: false, error: 'invalid-address-form' };
    const [org] = await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.id, id));
    if (!org) return { ok: false, error: 'not-found' };
    await db.update(organizations)
      .set({ settings: sql`${organizations.settings} || ${JSON.stringify({ addressForm: body.addressForm })}::jsonb` })
      .where(eq(organizations.id, id));
    const logged = { settings: { addressForm: body.addressForm } };
    void this.audit.record(id, callerId, 'organization.addressForm', 'organization', id, logged).catch(() => {});
    void this.versions.record('organizations', id, 'update_delta', callerId, logged).catch(() => {});
    return { ok: true, addressForm: body.addressForm };
  }

  /**
   * Sets the organization's kind and its modules at once (modulesForKind): a club remembers the modules it had
   * (`settings.kindBefore`), and becoming a company again brings them back with the core's parts on (switchKind).
   */
  @Put(':id/kind')
  async setKind(@Param('id') id: string, @Body() body: { kind?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };
    if (id === OPERATOR_ORG_ID || !(await can(db, id, callerId, 'nav.orgSettings', 'edit'))) return { ok: false, error: 'forbidden' };
    if (body?.kind !== 'club' && body?.kind !== 'company') return { ok: false, error: 'invalid-kind' };
    const [org] = await db.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, id));
    if (!org) return { ok: false, error: 'not-found' };
    const settings = (org.settings ?? {}) as Record<string, unknown>;
    // A club gets the licenses of what it keeps that has a free plan (the member register's `free`, modules.ts freePlan).
    if (body.kind === 'club') { const keeps = modulesForKind('club', MODULES); await grantFreePlans(db, id, Object.keys(keeps).filter((m) => keeps[m])); }
    const licenses = Object.keys(await validLicenses(db, id));
    const lapsed = await lapsedLicenses(db, id);
    const before = settings.kindBefore && typeof settings.kindBefore === 'object' ? (settings.kindBefore as ModuleSettings) : null;
    const next = switchKind(body.kind, { kind: parseKind(settings.kind), modules: resolveModules(settings.modules, licenses, lapsed), before }, MODULES, licenses);
    const stored = settings.modules && typeof settings.modules === 'object' ? (settings.modules as ModuleSettings) : {};
    const modules = { ...stored, ...next.modules };
    await db.update(organizations)
      .set({ settings: sql`(${organizations.settings} - 'kindBefore') || ${JSON.stringify({ modules, kind: body.kind, ...(next.before ? { kindBefore: next.before } : {}) })}::jsonb` })
      .where(eq(organizations.id, id));
    const logged = { settings: { kind: body.kind, modules } };
    void this.audit.record(id, callerId, 'organization.kind', 'organization', id, logged).catch(() => {});
    void this.versions.record('organizations', id, 'update_delta', callerId, logged).catch(() => {});
    return { ok: true, kind: body.kind, modules: resolveModules(modules, licenses, lapsed), readOnly: readOnlyModules(modules, licenses, lapsed) };
  }

  /**
   * Switches modules on or off: `{ "<module id>": true|false, ... }`, merged into the stored choice.
   * A licensed module (`licensed` in its definition) goes on only with a license, which the operator's CLI gives
   * (cli/operator.ts), or, for one with a free plan (`freePlan`), switching it on; it can always go off. One not made for the organization's country (`countries`) goes on only
   * where it is on already.
   */
  @Put(':id/modules')
  async setModules(@Param('id') id: string, @Body() body: unknown, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };
    if (!(await can(db, id, callerId, 'nav.orgSettings', 'edit'))) return { ok: false, error: 'forbidden' };
    const result = validateModules(body);
    if (!result.ok) return result;
    const [org] = await db.select({ settings: organizations.settings, country: organizations.country }).from(organizations).where(eq(organizations.id, id));
    if (!org) return { ok: false, error: 'not-found' };
    const chosen = ((org.settings ?? {}) as Record<string, unknown>).modules;
    const stored = chosen && typeof chosen === 'object' ? (chosen as Record<string, boolean>) : {};
    const country = countryOf(org.country);
    if (MODULES.some((m) => result.modules[m.id] && !stored[m.id] && !offeredIn(m, country))) return { ok: false, error: 'module-not-in-country' };
    // A licensed module with a free plan (modules.ts freePlan) gets its license on that plan when it goes on.
    await grantFreePlans(db, id, Object.keys(result.modules).filter((m) => result.modules[m]));
    const licenses = Object.keys(await validLicenses(db, id));
    if (licensedIn(result.modules).some((m) => result.modules[m] && !licenses.includes(m))) return { ok: false, error: 'module-licensed' };
    const modules = { ...stored, ...result.modules };
    await db
      .update(organizations)
      .set({ settings: sql`${organizations.settings} || ${JSON.stringify({ modules })}::jsonb` })
      .where(eq(organizations.id, id));
    const logged = { settings: { modules } };
    void this.audit.record(id, callerId, 'organization.modules', 'organization', id, logged).catch(() => {});
    void this.versions.record('organizations', id, 'update_delta', callerId, logged).catch(() => {});
    const lapsed = await lapsedLicenses(db, id);
    return { ok: true, modules: resolveModules(modules, licenses, lapsed), readOnly: readOnlyModules(modules, licenses, lapsed) };
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body() body: { name?: string; avatarUrl?: string | null; defaultCurrency?: string; country?: string; timeZone?: string },
    @Req() req: AuthenticatedRequest,
  ) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };
    if (!(await can(db, id, callerId, 'nav.orgSettings', 'edit'))) return { ok: false, error: 'forbidden' };
    if (body.name !== undefined && !body.name.trim()) return { ok: false, error: 'name-required' };
    if (body.defaultCurrency !== undefined && !/^[A-Za-z]{3}$/.test(body.defaultCurrency)) {
      return { ok: false, error: 'invalid-default-currency' };
    }
    if (body.country !== undefined && !isCountryCode(body.country)) return { ok: false, error: 'invalid-country' };
    if (body.timeZone !== undefined && !isTimeZone(body.timeZone)) return { ok: false, error: 'invalid-time-zone' };

    const patch: Partial<typeof organizations.$inferInsert> = {};
    if (body.name !== undefined) patch.name = body.name.trim();
    if (body.avatarUrl !== undefined) patch.avatar_url = body.avatarUrl;
    // Another country: its pack's regions apply from now on (a region of the former country gives no built-in days).
    if (body.country !== undefined) patch.country = body.country;
    // Its time zone (the business date follows it): the one given, else, for another country, the pack's.
    if (body.timeZone !== undefined) patch.time_zone = body.timeZone;
    else if (body.country !== undefined) {
      const [current] = await db.select({ country: organizations.country }).from(organizations).where(eq(organizations.id, id));
      if (current && current.country !== body.country) patch.time_zone = countryTimeZone(body.country);
    }
    // Merged into the existing settings JSON rather than a dedicated column — same bucket
    // every other org-level, rarely-queried setting already lives in (see 006-fold-org-settings-and-sso.sql).
    const settingsPatch: Record<string, unknown> = {};
    if (body.defaultCurrency !== undefined) settingsPatch.defaultCurrency = body.defaultCurrency.toUpperCase();
    if (Object.keys(settingsPatch).length > 0) {
      patch.settings = sql`${organizations.settings} || ${JSON.stringify(settingsPatch)}::jsonb`;
    }
    if (Object.keys(patch).length > 0) {
      await db.update(organizations).set(patch).where(eq(organizations.id, id));
      if (body.country !== undefined || body.defaultCurrency !== undefined) {
        await runInOrg(this.db, id, async (tx) => {
          await seedDefaultExchangeRatesOnSetup(tx, id);
          if (body.country !== undefined) await followCountryStaticData(tx, id, body.country);
        });
      }
      void this.audit.record(id, callerId, 'organization.update', 'organization', id, { ...patch, settings: settingsPatch }).catch(() => {});
      void this.versions.record('organizations', id, 'update_delta', callerId, { ...patch, settings: settingsPatch }).catch(() => {});
    }
    return { ok: true };
  }

  /**
   * The organization's members, without those past their exit (no employment any more, `exit_at` reached on the
   * business clock): pickers offer only the present. `all=1` (the Users page, which shows the others on request)
   * brings everyone, each with `exited` and `exit_date` (the last day, in the person's time zone).
   */
  @Get(':id/members')
  async members(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Query('all') all?: string) {
    const db = this.db.getDb();
    if (!db) return [];
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await isOrgMember(db, id, callerId))) return [];
    const rows = await db
      .select({
        id: organization_memberships.id,
        user_id: organization_memberships.user_id,
        status: organization_memberships.status,
        email: users.email,
        display_name: users.display_name,
        start_date: organization_memberships.start_date,
        joined_at: organization_memberships.joined_at,
        exit_date: sql<string | null>`((${organization_memberships.exit_at} AT TIME ZONE COALESCE(NULLIF(${users.timezone}, ''), ${sqlOrgZone(id)})) - interval '1 microsecond')::date::text`,
        exited: sql<boolean>`(${organization_memberships.exit_at} IS NOT NULL AND ${organization_memberships.exit_at} <= ${sqlNow()})`,
        settings: organization_memberships.settings,
        role_id: roles.id,
        role_name: roles.name,
      })
      .from(organization_memberships)
      .innerJoin(users, eq(users.id, organization_memberships.user_id))
      .leftJoin(membership_roles, eq(membership_roles.membership_id, organization_memberships.id))
      .leftJoin(roles, eq(roles.id, membership_roles.role_id))
      .where(and(eq(organization_memberships.organization_id, id), all === '1' ? undefined : notExited(organization_memberships.exit_at)));

    // Department, function and manager come from each person's assignment in force today.
    const assigned = await db.execute(sql`
      SELECT DISTINCT ON (a.user_id) a.user_id, a.manager_user_id, m.display_name AS manager_name,
             a.department_id, d.name AS department_name, a.job_function
      FROM employee_assignments a
      LEFT JOIN users m ON m.id = a.manager_user_id
      LEFT JOIN departments d ON d.id = a.department_id
      WHERE a.organization_id = ${id} AND a.valid_from <= ${sqlToday(id)}
      ORDER BY a.user_id, a.valid_from DESC`);
    type Current = { user_id: string; manager_user_id: string | null; manager_name: string | null; department_id: string | null; department_name: string | null; job_function: string | null };
    const current = new Map((assigned.rows as Current[]).map((r) => [r.user_id, r]));

    // A membership can hold several roles now — fold the joined rows back into one entry per member.
    const byMembership = new Map<
      string,
      {
        id: string;
        user_id: string;
        status: string;
        email: string;
        display_name: string;
        manager_user_id: string | null;
        manager_display_name: string | null;
        department_id: string | null;
        department_name: string | null;
        job_function: string | null;
        start_date: string | null;
        exit_date: string | null;
        exited: boolean;
        settings: unknown;
        role_ids: string[];
        role_names: string[];
      }
    >();
    for (const row of rows) {
      let entry = byMembership.get(row.id);
      if (!entry) {
        entry = {
          id: row.id,
          user_id: row.user_id,
          status: row.status,
          email: row.email,
          display_name: row.display_name,
          manager_user_id: current.get(row.user_id)?.manager_user_id ?? null,
          manager_display_name: current.get(row.user_id)?.manager_name ?? null,
          department_id: current.get(row.user_id)?.department_id ?? null,
          department_name: current.get(row.user_id)?.department_name ?? null,
          job_function: current.get(row.user_id)?.job_function ?? null,
          start_date: row.start_date ?? row.joined_at?.slice(0, 10) ?? null,
          exit_date: row.exit_date ?? null,
          exited: row.exited === true,
          settings: withoutFeed(row.settings),
          role_ids: [],
          role_names: [],
        };
        byMembership.set(row.id, entry);
      }
      if (row.role_id) entry.role_ids.push(row.role_id);
      if (row.role_name) entry.role_names.push(row.role_name);
    }
    return [...byMembership.values()];
  }

  /**
   * Admin-only: free-form per-membership data. The manager line is dated now: it is set through
   * employment assignments (`organizations/:orgId/users/:userId/assignments`).
   */
  @Patch(':id/members/:membershipId')
  async updateMember(
    @Param('id') id: string,
    @Param('membershipId') membershipId: string,
    @Body() body: { managerUserId?: string | null; settings?: Record<string, unknown> },
    @Req() req: AuthenticatedRequest,
  ) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };
    if (!(await reachesAll(db, id, callerId, 'nav.users', 'edit'))) return { ok: false, error: 'forbidden' };
    if (body.managerUserId !== undefined) return { ok: false, error: 'use-employment-assignments' };

    const [membership] = await db
      .select({ user_id: organization_memberships.user_id, settings: organization_memberships.settings })
      .from(organization_memberships)
      .where(and(eq(organization_memberships.id, membershipId), eq(organization_memberships.organization_id, id)));
    if (!membership) return { ok: false, error: 'membership-not-found' };

    const patch: Partial<typeof organization_memberships.$inferInsert> = {};
    // The person's calendar feed is theirs alone: never set from here, never in the history.
    if (body.settings !== undefined) patch.settings = keepingFeed(body.settings, membership.settings);
    if (Object.keys(patch).length === 0) return { ok: true, noop: true };

    await db.update(organization_memberships).set(patch).where(eq(organization_memberships.id, membershipId));
    const logged = { settings: withoutFeed(patch.settings) };
    void this.audit.record(id, callerId, 'membership.update', 'membership', membershipId).catch(() => {});
    void this.versions.record('organization_memberships', membershipId, 'update_delta', callerId, logged).catch(() => {});
    return { ok: true };
  }

  @Post(':id/members/:membershipId/roles')
  async grantRole(
    @Param('id') id: string,
    @Param('membershipId') membershipId: string,
    @Body() body: { roleId: string },
    @Req() req: AuthenticatedRequest,
  ) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };
    if (!body.roleId) return { ok: false, error: 'role-id-required' };
    const [membership] = await db
      .select({ organization_id: organization_memberships.organization_id })
      .from(organization_memberships)
      .where(and(eq(organization_memberships.id, membershipId), eq(organization_memberships.organization_id, id)));
    if (!membership) return { ok: false, error: 'membership-not-found' };
    if (!(await this.roleAssignable(db, id, body.roleId))) return { ok: false, error: 'invalid-role' };
    // Owner, admin and HR are the owners' to give; the other roles also an admin's.
    const refused = await this.refusal(db, id, callerId, body.roleId);
    if (refused) return { ok: false, error: refused };
    await db
      .insert(membership_roles)
      .values({ membership_id: membershipId, role_id: body.roleId, granted_by_user_id: callerId, granted_at: clock.now().toISOString() })
      .onConflictDoNothing();
    void this.audit.record(id, callerId, 'role.grant', 'membership', membershipId, { roleId: body.roleId }).catch(() => {});
    return { ok: true };
  }

  @Delete(':id/members/:membershipId/roles/:roleId')
  async revokeRole(
    @Param('id') id: string,
    @Param('membershipId') membershipId: string,
    @Param('roleId') roleId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };
    const [membership] = await db
      .select({ id: organization_memberships.id })
      .from(organization_memberships)
      .where(and(eq(organization_memberships.id, membershipId), eq(organization_memberships.organization_id, id)));
    if (!membership) return { ok: false, error: 'membership-not-found' };
    const refused = await this.refusal(db, id, callerId, roleId);
    if (refused) return { ok: false, error: refused };
    const existingRoles = await db
      .select({ role_id: membership_roles.role_id })
      .from(membership_roles)
      .where(eq(membership_roles.membership_id, membershipId));
    // A membership must always keep at least one role — revoke by removing the whole membership instead.
    if (existingRoles.length <= 1) return { ok: false, error: 'last-role' };
    const [role] = await db.select({ name: roles.name }).from(roles).where(eq(roles.id, roleId));
    const revoked = await db.transaction(async (tx) => {
      if (role?.name === 'owner') {
        // Only owners make owners, so an organization never loses its last one. The lock makes two at once wait.
        const owners = await tx.execute(
          sql`SELECT mr.membership_id FROM membership_roles mr
              JOIN roles r ON r.id = mr.role_id
              JOIN organization_memberships m ON m.id = mr.membership_id
              WHERE m.organization_id = ${id} AND m.status = 'active' AND r.name = 'owner'
              FOR UPDATE OF mr`,
        );
        // Compared with the stored id: the one in the path may be written differently.
        if (!owners.rows.some((o: Record<string, unknown>) => o.membership_id !== membership.id)) return false;
      }
      await tx
        .delete(membership_roles)
        .where(and(eq(membership_roles.membership_id, membership.id), eq(membership_roles.role_id, roleId)));
      return true;
    });
    if (!revoked) return { ok: false, error: 'last-owner' };
    void this.audit.record(id, callerId, 'role.revoke', 'membership', membershipId, { roleId }).catch(() => {});
    return { ok: true };
  }

  @Post(':id/invite')
  async invite(
    @Param('id') id: string,
    @Body() body: { email: string; roleId: string },
    @Req() req: AuthenticatedRequest,
  ) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const principal = req.user;
    if (!principal) return { ok: false, error: 'unauthenticated' };
    const callerId = await callerUserId(db, principal);
    if (!callerId) return { ok: false, error: 'unknown-user' };
    if (!(await isOrgMember(db, id, callerId))) return { ok: false, error: 'forbidden' };
    const email = (body.email ?? '').trim().toLowerCase();
    if (!isValidEmail(email)) return { ok: false, error: 'invalid-email' };
    if (!(await this.roleAssignable(db, id, body.roleId))) return { ok: false, error: 'invalid-role' };
    // The same rule as granting it.
    const refused = await this.refusal(db, id, callerId, body.roleId);
    if (refused) return { ok: false, error: refused };
    // A hosted instance's free test: the invitations sent count against its people too (seats.ts).
    const seats = await seatRefusal(db, id, 1, true);
    if (seats) return seats;
    const [org] = await db.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, id));
    if (!org) return { ok: false, error: 'unknown-organization' };
    const token = randomUUID();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(); // real time: invitations expire in real time
    const [inserted] = await db
      .insert(organization_invitations)
      .values({
        organization_id: id,
        email,
        role_id: body.roleId,
        token,
        invited_by_user_id: callerId,
        expires_at: expiresAt,
      })
      .returning({ id: organization_invitations.id });
    const mail = buildInviteEmail(org.name, token);
    // The link only ever goes to the invited address: an inviter who knew it could become that person.
    // So the mail is the action itself, and an invitation nobody received is taken back.
    try {
      await sendMail({ to: email, ...mail, organizationId: id, personalLink: true });
    } catch {
      await db.delete(organization_invitations).where(eq(organization_invitations.id, inserted.id));
      return { ok: false, error: 'invitation-mail-failed' };
    }
    void this.audit.record(id, callerId, 'invitation.send', 'organization_invitation', inserted.id, { email, roleId: body.roleId }).catch(() => {});
    void this.versions
      .record('organization_invitations', inserted.id, 'insert', callerId, { id: inserted.id, organization_id: id, email, role_id: body.roleId, expires_at: expiresAt })
      .catch(() => {});
    return { ok: true, id: inserted.id };
  }

  @Get(':id/invitations')
  async invitations(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return [];
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await can(db, id, callerId, 'nav.invitations', 'see'))) return [];
    return db
      .select({
        id: organization_invitations.id,
        email: organization_invitations.email,
        status: organization_invitations.status,
        expires_at: organization_invitations.expires_at,
        role_name: roles.name,
        invited_by: users.display_name,
      })
      .from(organization_invitations)
      .innerJoin(roles, eq(roles.id, organization_invitations.role_id))
      .innerJoin(users, eq(users.id, organization_invitations.invited_by_user_id))
      .where(eq(organization_invitations.organization_id, id));
  }

  @Delete('invitations/:invitationId')
  async revokeInvitation(@Param('invitationId') invitationId: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const [invitation] = await db
      .select({ organization_id: organization_invitations.organization_id, status: organization_invitations.status, role_id: organization_invitations.role_id })
      .from(organization_invitations)
      .where(eq(organization_invitations.id, invitationId));
    if (!invitation) return { ok: false, error: 'invitation-not-found' };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };
    if (!(await can(db, invitation.organization_id, callerId, 'nav.invitations', 'edit'))) {
      return { ok: false, error: 'forbidden' };
    }
    // Whoever may not invite with a role (owner, admin, ... only by an owner) may not revoke such an invitation either.
    const refused = await this.refusal(db, invitation.organization_id, callerId, invitation.role_id);
    if (refused) return { ok: false, error: refused };
    if (invitation.status !== 'pending') return { ok: false, error: 'invitation-not-pending' };
    await db
      .update(organization_invitations)
      .set({ status: 'revoked' })
      .where(eq(organization_invitations.id, invitationId));
    void this.audit
      .record(invitation.organization_id, callerId, 'invitation.revoke', 'organization_invitation', invitationId)
      .catch(() => {});
    void this.versions.record('organization_invitations', invitationId, 'update_delta', callerId, { status: 'revoked' }).catch(() => {});
    return { ok: true };
  }

  @Get(':id/domains')
  async domains(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return [];
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await can(db, id, callerId, 'nav.orgSettings', 'see'))) return [];
    return db
      .select({
        id: organization_domains.id,
        domain: organization_domains.domain,
        verified_at: organization_domains.verified_at,
        auto_join_enabled: organization_domains.auto_join_enabled,
      })
      .from(organization_domains)
      .where(eq(organization_domains.organization_id, id))
      .orderBy(asc(organization_domains.domain));
  }

  @Post(':id/domains')
  async upsertDomain(
    @Param('id') id: string,
    @Body() body: { domain: string; autoJoin: boolean },
    @Req() req: AuthenticatedRequest,
  ) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };
    if (!(await can(db, id, callerId, 'nav.orgSettings', 'edit'))) return { ok: false, error: 'forbidden' };
    const domain = (body.domain ?? '').trim().toLowerCase();
    if (!domain) return { ok: false, error: 'domain-required' };
    // Another organization's row is out of this request's sight (Row-Level Security), so it is looked for as the system.
    const [held] = await (this.db.systemDb() ?? db)
      .select({ organization_id: organization_domains.organization_id })
      .from(organization_domains)
      .where(eq(organization_domains.domain, domain));
    if (held && held.organization_id !== id) return { ok: false, error: 'domain-taken' };
    const [row] = await db
      .insert(organization_domains)
      .values({
        organization_id: id,
        domain,
        verification_token: randomUUID(),
        auto_join_enabled: body.autoJoin ?? false,
      })
      // Only this organization's own row: a domain another organization holds stays theirs.
      .onConflictDoUpdate({
        target: organization_domains.domain,
        set: { auto_join_enabled: body.autoJoin ?? false },
        setWhere: eq(organization_domains.organization_id, id),
      })
      .returning({ id: organization_domains.id });
    if (!row) return { ok: false, error: 'domain-taken' };
    void this.audit
      .record(id, callerId, 'domain.upsert', 'organization_domain', domain, { autoJoin: body.autoJoin ?? false })
      .catch(() => {});
    void this.versions.record('organization_domains', row.id, 'update_delta', callerId, { domain, auto_join_enabled: body.autoJoin ?? false }).catch(() => {});
    return { ok: true };
  }

  @Get(':id/sso')
  async sso(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return null;
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await can(db, id, callerId, 'nav.orgSettings', 'see'))) return null;
    const [org] = await db.select({ sso_config: organizations.sso_config }).from(organizations).where(eq(organizations.id, id));
    const config = org?.sso_config as Record<string, unknown> | undefined;
    if (!config || !config.protocol) return null;
    return {
      protocol: config.protocol,
      idp_entity_id: config.idp_entity_id,
      idp_sso_url: config.idp_sso_url,
      is_active: config.is_active ?? false,
      updated_at: config.updated_at,
    };
  }

  @Post(':id/sso')
  async upsertSso(
    @Param('id') id: string,
    @Body() body: { protocol: string; idpEntityId: string; idpSsoUrl: string },
    @Req() req: AuthenticatedRequest,
  ) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };
    if (!(await can(db, id, callerId, 'nav.orgSettings', 'edit'))) return { ok: false, error: 'forbidden' };
    if (!body.idpEntityId?.trim() || !body.idpSsoUrl?.trim()) return { ok: false, error: 'idp-fields-required' };
    const protocol = body.protocol;
    const idpEntityId = body.idpEntityId.trim();
    const idpSsoUrl = body.idpSsoUrl.trim();
    const ssoConfig = {
      protocol,
      idp_entity_id: idpEntityId,
      idp_sso_url: idpSsoUrl,
      is_active: true,
      updated_at: clock.now().toISOString(),
    };
    await db.update(organizations).set({ sso_config: ssoConfig }).where(eq(organizations.id, id));
    void this.audit.record(id, callerId, 'sso.upsert', 'organization', id, { protocol, idpEntityId }).catch(() => {});
    void this.versions.record('organizations', id, 'update_delta', callerId, { sso_config: ssoConfig }).catch(() => {});
    return { ok: true };
  }
}
