import { Body, Controller, Delete, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { ADMIN_LOCKED_PERMISSIONS, OWNER_PERMISSIONS, allPermissionIds, moduleOfRole, newDefaults, ownerAppoints } from '@apensum/shared/permissions';
import { disabledObjects, withoutDisabledModules } from '@apensum/shared/modules';
import { modulesOf } from './modules-of';
import { DbService, runInOrg, type Db } from './db.service';
import { callerUserId, isOrgMember, isOrgOwner } from './access';
import type { AuthenticatedRequest } from './jwt.guard';
import { membership_roles, organization_memberships, role_permissions, roles } from './db/schema';
import { AuditService } from './audit.service';
import { VersionsService } from './versions.service';
import { defaultRoleTemplates, roleMatchesTemplate, roleTemplateNamed } from './role-templates';

/** System roles offered when inviting someone; owner is handed over on the Users page, by owners. */
export function isAssignableInviteRole(name: string): boolean {
  return name !== 'owner';
}

@Controller('roles')
export class RolesController {
  /** Built-in role templates from Git (`apps/api/templates/roles.json`), for un-scoped pickers. */
  @Get()
  async list() {
    return defaultRoleTemplates()
      .filter((row) => isAssignableInviteRole(row.name))
      .map((row) => ({ id: row.name, name: row.name, description: row.description }));
  }
}

// ---------------------------------------------------------------------------------------------
// Roles & permissions administration.
//
// Roles are strictly organization-owned (`roles.organization_id NOT NULL`). On org setup,
// `seedDefaultRoles` copies the Git templates (`apps/api/templates/roles.json` + plugin manifest
// roles) into the organization. `scope` is computed dynamically against the Git template:
// `'global'` while it matches the template, `'override'` if customized (and resettable),
// `'custom'` for roles created by the organization. What a template gains later is offered via
// `newDefaults` (`POST :roleId/new-defaults`) using `settings.knownDefaults`.
// ---------------------------------------------------------------------------------------------

export type RoleScope = 'global' | 'override' | 'custom';

export interface RoleRowLike {
  id: string;
  organization_id: string | null;
  name: string;
}

/**
 * Pure helper kept for backwards unit compatibility: collapses any legacy NULL rows alongside org rows.
 * In normal runtime all rows belong to `orgId`.
 */
export function effectiveOrgRoles<T extends RoleRowLike>(rows: T[], orgId: string): (T & { scope: RoleScope })[] {
  const globalNames = new Set(rows.filter((r) => r.organization_id === null).map((r) => r.name));
  const orgNames = new Set(rows.filter((r) => r.organization_id === orgId).map((r) => r.name));
  const out: (T & { scope: RoleScope })[] = [];
  for (const r of rows) {
    if (r.organization_id === null) {
      if (!orgNames.has(r.name)) out.push({ ...r, scope: 'global' });
    } else if (r.organization_id === orgId) {
      out.push({ ...r, scope: globalNames.has(r.name) ? 'override' : 'custom' });
    }
  }
  return out;
}

/** The roles to offer in an organization: without those of modules it has switched off (or holds no license for). */
export function rolesForModules<T extends { name: string }>(list: T[], modules: Record<string, boolean>): T[] {
  return list.filter((r) => {
    const module = moduleOfRole(r.name);
    return !module || modules[module] === true;
  });
}

/** A role's settings with the template defaults it has now seen. */
export function withKnownDefaults(settings: unknown, known: readonly string[]): Record<string, unknown> {
  const base = settings && typeof settings === 'object' && !Array.isArray(settings) ? (settings as Record<string, unknown>) : {};
  return { ...base, knownDefaults: [...new Set(known)].sort() };
}

/** Error code when a permission list holds anything outside the catalogue, else null. */
export function checkPermissionIds(ids: unknown): string | null {
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) return 'invalid-permissions';
  const catalogue = new Set(allPermissionIds());
  return ids.every((id) => catalogue.has(id)) ? null : 'unknown-permission';
}

/** Error code when the `admin` role would lose a grant it must keep, else null. */
export function checkAdminLock(roleName: string, ids: string[]): string | null {
  if (roleName !== 'admin') return null;
  return ADMIN_LOCKED_PERMISSIONS.every((id) => ids.includes(id)) ? null : 'admin-role-locked';
}

/** Error code for a new/renamed custom role name, else null. Names are compared case-insensitively. */
export function checkRoleName(name: unknown, takenNames: string[]): string | null {
  if (typeof name !== 'string' || !name.trim()) return 'name-required';
  if (name.trim().length > 64) return 'name-too-long';
  const lower = name.trim().toLowerCase();
  return takenNames.some((n) => n.toLowerCase() === lower) ? 'name-taken' : null;
}

/** `{ locale: label }` with string values only; anything else is dropped. */
export function sanitizeTranslations(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value)) if (typeof v === 'string' && v.trim()) out[k] = v.trim();
  return out;
}

interface RoleBody {
  scope?: string;
  name?: string;
  description?: string | null;
  translations?: unknown;
  permissions?: unknown;
}

@Controller('organizations/:orgId/roles')
export class OrgRolesController {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly versions: VersionsService,
  ) {}

  /**
   * Only an owner changes what a role may do: whoever edits roles could give themselves any right.
   */
  private canAdminister(db: Db, orgId: string, callerId: string) {
    return isOrgOwner(db, orgId, callerId);
  }

  /**
   * The roles in effect for this organization (for role pickers and the Roles & permissions page).
   * Permissions and member counts only for callers who administer roles.
   */
  @Get()
  async list(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId) return { ok: true, roles: [] };
      const administers = await this.canAdminister(tx, orgId, callerId);
      if (!administers && !(await isOrgMember(tx, orgId, callerId))) return { ok: true, roles: [] };

      const rows = await tx
        .select()
        .from(roles)
        .where(eq(roles.organization_id, orgId))
        .orderBy(asc(roles.name));
      const modules = await modulesOf(tx, orgId);
      const effective = rolesForModules(rows, modules);

      if (!administers) {
        return {
          ok: true,
          canAdminister: false,
          callerIsOwner: false,
          roles: effective.map((r) => ({
            id: r.id,
            name: r.name,
            description: r.description,
            translations: r.translations,
            scope: (roleTemplateNamed(r.name) ? 'override' : 'custom') as RoleScope,
            ownerOnly: ownerAppoints(r.name),
          })),
        };
      }

      const ids = effective.map((r) => r.id);
      const perms = ids.length
        ? await tx.select().from(role_permissions).where(inArray(role_permissions.role_id, ids))
        : [];
      const counts = await tx
        .select({ role_id: membership_roles.role_id, n: sql<number>`count(*)::int` })
        .from(membership_roles)
        .innerJoin(organization_memberships, eq(organization_memberships.id, membership_roles.membership_id))
        .where(and(eq(organization_memberships.organization_id, orgId), inArray(membership_roles.role_id, ids.length ? ids : ['00000000-0000-0000-0000-000000000000'])))
        .groupBy(membership_roles.role_id);

      const catalogue = new Set(allPermissionIds());
      const byRole = (roleId: string) =>
        perms.filter((p) => p.role_id === roleId).map((p) => p.permission_id).sort();
      const defaultsOf = (name: string) => {
        const tpl = roleTemplateNamed(name);
        return tpl ? tpl.grants.filter((g) => catalogue.has(g)).sort() : null;
      };
      const scopeOf = (r: (typeof effective)[number]): RoleScope => {
        const tpl = roleTemplateNamed(r.name);
        if (!tpl) return r.is_system_role ? 'override' : 'custom';
        return roleMatchesTemplate(r, byRole(r.id), tpl, catalogue) ? 'global' : 'override';
      };
      const unseen = (r: (typeof effective)[number]) => {
        const defaults = defaultsOf(r.name);
        if (!defaults) return [];
        const known = (r.settings as Record<string, unknown> | null)?.knownDefaults;
        return [...withoutDisabledModules(new Set(newDefaults(defaults, byRole(r.id), known)), modules)];
      };

      return {
        ok: true,
        canAdminister: true,
        callerIsOwner: true,
        hiddenObjects: [...disabledObjects(modules)].sort(),
        roles: effective.map((r) => ({
          id: r.id,
          name: r.name,
          description: r.description,
          translations: r.translations,
          scope: scopeOf(r),
          ownerOnly: ownerAppoints(r.name),
          permissions: r.name === 'owner' ? [...OWNER_PERMISSIONS].sort() : byRole(r.id),
          defaultPermissions: defaultsOf(r.name),
          newDefaults: unseen(r),
          memberCount: counts.find((c) => c.role_id === r.id)?.n ?? 0,
        })),
      };
    });
    return out ?? { ok: true, offline: true, roles: [] };
  }

  /** Create a role only this organization has. */
  @Post()
  async create(@Param('orgId') orgId: string, @Body() body: RoleBody, @Req() req: AuthenticatedRequest) {
    const permissions = body.permissions ?? [];
    const permError = checkPermissionIds(permissions);
    if (permError) return { ok: false, error: permError };

    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId) return { ok: false as const, error: 'unauthenticated' };
      if (!(await this.canAdminister(tx, orgId, callerId))) return { ok: false as const, error: 'forbidden' };

      const taken = await tx
        .select({ name: roles.name })
        .from(roles)
        .where(eq(roles.organization_id, orgId));
      const nameError = checkRoleName(body.name, taken.map((r) => r.name));
      if (nameError) return { ok: false as const, error: nameError };

      const [created] = await tx
        .insert(roles)
        .values({
          organization_id: orgId,
          name: body.name!.trim(),
          description: typeof body.description === 'string' ? body.description.trim() || null : null,
          is_system_role: false,
          translations: sanitizeTranslations(body.translations),
        })
        .returning({ id: roles.id });
      const ids = [...new Set(permissions as string[])];
      if (ids.length) await tx.insert(role_permissions).values(ids.map((permission_id) => ({ role_id: created.id, permission_id })));
      return { ok: true as const, id: created.id, callerId, ids };
    });
    if (!out) return { ok: true, offline: true };
    if (!out.ok) return out;

    void this.audit.record(orgId, out.callerId, 'role.create', 'role', out.id, { name: body.name, permissions: out.ids }).catch(() => {});
    void this.versions.record('roles', out.id, 'insert', out.callerId, { id: out.id, organization_id: orgId, name: body.name, permissions: out.ids }).catch(() => {});
    return { ok: true, id: out.id };
  }

  /** Change a role of this organization. */
  @Patch(':roleId')
  async update(
    @Param('orgId') orgId: string,
    @Param('roleId') roleId: string,
    @Body() body: RoleBody,
    @Req() req: AuthenticatedRequest,
  ) {
    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId) return { ok: false as const, error: 'unauthenticated' };
      if (body.scope === 'global' || !(await this.canAdminister(tx, orgId, callerId))) return { ok: false as const, error: 'forbidden' };

      const [role] = await tx.select().from(roles).where(and(eq(roles.id, roleId), eq(roles.organization_id, orgId)));
      if (!role) return { ok: false as const, error: 'role-not-found' };
      if (role.name === 'owner') return { ok: false as const, error: 'owner-role-locked' };

      if (body.permissions !== undefined) {
        const permError = checkPermissionIds(body.permissions) ?? checkAdminLock(role.name, body.permissions as string[]);
        if (permError) return { ok: false as const, error: permError };
      }
      const isCustom = !roleTemplateNamed(role.name) && !role.is_system_role;
      if (body.name !== undefined && body.name.trim() !== role.name) {
        if (!isCustom) return { ok: false as const, error: 'system-role-name-locked' };
        const taken = await tx
          .select({ name: roles.name })
          .from(roles)
          .where(eq(roles.organization_id, orgId));
        const nameError = checkRoleName(body.name, taken.filter((r) => r.name !== role.name).map((r) => r.name));
        if (nameError) return { ok: false as const, error: nameError };
      }

      const patch: Partial<typeof roles.$inferInsert> = {};
      if (body.name !== undefined && isCustom) patch.name = body.name.trim();
      if (body.description !== undefined) patch.description = typeof body.description === 'string' ? body.description.trim() || null : null;
      if (body.translations !== undefined) patch.translations = sanitizeTranslations(body.translations);
      if (Object.keys(patch).length) await tx.update(roles).set(patch).where(and(eq(roles.id, role.id), eq(roles.organization_id, orgId)));
      if (body.permissions !== undefined) {
        const ids = [...new Set(body.permissions as string[])];
        await tx.delete(role_permissions).where(eq(role_permissions.role_id, role.id));
        if (ids.length) await tx.insert(role_permissions).values(ids.map((permission_id) => ({ role_id: role.id, permission_id })));
      }
      return { ok: true as const, id: role.id, callerId };
    });
    if (!out) return { ok: true, offline: true };
    if (!out.ok) return out;

    const change = { scope: 'org', name: body.name, description: body.description, translations: body.translations, permissions: body.permissions };
    void this.audit.record(orgId, out.callerId, 'role.update', 'role', out.id, change).catch(() => {});
    void this.versions.record('roles', out.id, 'update_delta', out.callerId, change).catch(() => {});
    return { ok: true, id: out.id };
  }

  /**
   * Answer what a template role gained in Git: `take` adds `ids`, either way they count as seen.
   */
  @Post(':roleId/new-defaults')
  async answerNewDefaults(
    @Param('orgId') orgId: string,
    @Param('roleId') roleId: string,
    @Body() body: { take?: unknown; ids?: unknown },
    @Req() req: AuthenticatedRequest,
  ) {
    if (typeof body?.take !== 'boolean' || !Array.isArray(body.ids) || body.ids.some((id) => typeof id !== 'string')) {
      return { ok: false, error: 'invalid-body' };
    }
    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId) return { ok: false as const, error: 'unauthenticated' };
      if (!(await this.canAdminister(tx, orgId, callerId))) return { ok: false as const, error: 'forbidden' };

      const [role] = await tx.select().from(roles).where(and(eq(roles.id, roleId), eq(roles.organization_id, orgId)));
      if (!role) return { ok: false as const, error: 'role-not-found' };
      const tpl = roleTemplateNamed(role.name);
      if (!tpl) return { ok: false as const, error: 'not-an-override' };
      const catalogue = new Set(allPermissionIds());
      const defaults = tpl.grants.filter((g) => catalogue.has(g));
      const held = (await tx.select().from(role_permissions).where(eq(role_permissions.role_id, role.id))).map((p) => p.permission_id);
      const known = (role.settings as Record<string, unknown> | null)?.knownDefaults;
      const unseen = new Set(newDefaults(defaults, held, known));
      const ids = [...new Set(body.ids as string[])].filter((id) => unseen.has(id));
      if (!ids.length) return { ok: true as const, callerId, roleId: role.id, ids: [] as string[] };

      if (body.take) {
        for (const perm of ids) {
          await tx.execute(sql`
            INSERT INTO role_permissions (role_id, permission_id)
            SELECT ${role.id}::uuid, p.id FROM permissions p WHERE p.id = ${perm}
            ON CONFLICT DO NOTHING`);
        }
      }
      await tx
        .update(roles)
        .set({ settings: withKnownDefaults(role.settings, [...(Array.isArray(known) ? known : []), ...ids]) })
        .where(and(eq(roles.id, role.id), eq(roles.organization_id, orgId)));
      return { ok: true as const, callerId, roleId: role.id, ids };
    });
    if (!out) return { ok: true, offline: true };
    if (!out.ok) return out;
    if (out.ids.length) {
      const change = { scope: 'org', newDefaults: body.take ? 'taken' : 'left', permissions: out.ids };
      void this.audit.record(orgId, out.callerId, 'role.update', 'role', out.roleId, change).catch(() => {});
      void this.versions.record('roles', out.roleId, 'update_delta', out.callerId, change).catch(() => {});
    }
    return { ok: true, taken: body.take ? out.ids : [] };
  }

  /** Reset a system role back to its Git template defaults (description, translations, and grants). */
  @Post(':roleId/reset')
  async reset(@Param('orgId') orgId: string, @Param('roleId') roleId: string, @Req() req: AuthenticatedRequest) {
    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId) return { ok: false as const, error: 'unauthenticated' };
      if (!(await this.canAdminister(tx, orgId, callerId))) return { ok: false as const, error: 'forbidden' };

      const [role] = await tx.select().from(roles).where(and(eq(roles.id, roleId), eq(roles.organization_id, orgId)));
      if (!role) return { ok: false as const, error: 'role-not-found' };
      const tpl = roleTemplateNamed(role.name);
      if (!tpl) return { ok: false as const, error: 'not-an-override' };

      await tx
        .update(roles)
        .set({
          description: tpl.description,
          translations: tpl.translations,
          settings: withKnownDefaults(role.settings, tpl.grants),
        })
        .where(and(eq(roles.id, role.id), eq(roles.organization_id, orgId)));
      await tx.delete(role_permissions).where(eq(role_permissions.role_id, role.id));
      for (const perm of tpl.grants) {
        await tx.execute(sql`
          INSERT INTO role_permissions (role_id, permission_id)
          SELECT ${role.id}::uuid, p.id FROM permissions p WHERE p.id = ${perm}
          ON CONFLICT DO NOTHING`);
      }
      return { ok: true as const, id: role.id, name: role.name, callerId };
    });
    if (!out) return { ok: true, offline: true };
    if (!out.ok) return out;
    void this.audit.record(orgId, out.callerId, 'role.reset', 'role', out.id, { name: out.name }).catch(() => {});
    void this.versions.record('roles', out.id, 'update_delta', out.callerId, { id: out.id, name: out.name, reset: true }).catch(() => {});
    return { ok: true, id: out.id };
  }

  /** Delete a custom role of this org; refused while anyone holds it or a pending invitation uses it. */
  @Delete(':roleId')
  async remove(@Param('orgId') orgId: string, @Param('roleId') roleId: string, @Req() req: AuthenticatedRequest) {
    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId) return { ok: false as const, error: 'unauthenticated' };
      if (!(await this.canAdminister(tx, orgId, callerId))) return { ok: false as const, error: 'forbidden' };

      const [role] = await tx.select().from(roles).where(and(eq(roles.id, roleId), eq(roles.organization_id, orgId)));
      if (!role) return { ok: false as const, error: 'role-not-found' };
      if (roleTemplateNamed(role.name) || role.is_system_role) return { ok: false as const, error: 'use-reset' };
      const inUse = await tx.execute(
        sql`SELECT 1 FROM membership_roles WHERE role_id = ${roleId}
            UNION ALL SELECT 1 FROM organization_invitations WHERE role_id = ${roleId}
            LIMIT 1`,
      );
      if (inUse.rows.length) return { ok: false as const, error: 'role-in-use' };
      await tx.delete(roles).where(and(eq(roles.id, roleId), eq(roles.organization_id, orgId)));
      return { ok: true as const, name: role.name, callerId };
    });
    if (!out) return { ok: true, offline: true };
    if (!out.ok) return out;
    void this.audit.record(orgId, out.callerId, 'role.delete', 'role', roleId, { name: out.name }).catch(() => {});
    void this.versions.record('roles', roleId, 'delete', out.callerId, { id: roleId, name: out.name }).catch(() => {});
    return { ok: true };
  }
}
