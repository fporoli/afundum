import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { MODULE_GRANTS, MODULE_ROLES, allPermissionIds } from '@apensum/shared/permissions';
import type { Executor } from './access';

export interface RoleTemplate {
  name: string;
  description: string | null;
  is_system_role: boolean;
  settings: Record<string, unknown>;
  translations: Record<string, string>;
  grants: string[];
}

const TEMPLATE_PATH = join(__dirname, '..', 'templates', 'roles.json');
let cachedRoleTemplates: readonly RoleTemplate[] | null = null;

function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/**
 * The roles every organization gets as its own copy: the core's (`apps/api/templates/roles.json`, only the core's
 * permissions) with the installed plugins' grants for them (`apensum.grants`), and the plugins' own roles.
 */
export function defaultRoleTemplates(): readonly RoleTemplate[] {
  if (!cachedRoleTemplates) {
    const raw = readFileSync(TEMPLATE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) throw new Error('roles.json must be an array');
    cachedRoleTemplates = parsed.map((r) => ({
      name: String(r.name),
      description: typeof r.description === 'string' ? r.description : null,
      is_system_role: r.is_system_role !== false,
      settings: isObject(r.settings) ? r.settings : {},
      translations: isObject(r.translations) ? (r.translations as Record<string, string>) : {},
      grants: Array.isArray(r.grants) ? r.grants.filter((g: unknown): g is string => typeof g === 'string').sort() : [],
    }));
  }
  // The modules' default grants for the core's roles (their package.json `apensum.grants`).
  const byName = new Map(cachedRoleTemplates.map((r) => [r.name, MODULE_GRANTS[r.name] ? { ...r, grants: [...new Set([...r.grants, ...MODULE_GRANTS[r.name]])].sort() } : r]));
  for (const mr of MODULE_ROLES) {
    if (!byName.has(mr.name)) {
      byName.set(mr.name, {
        name: mr.name,
        description: mr.description ?? null,
        is_system_role: true,
        settings: {},
        translations: {},
        grants: [...mr.grants].sort(),
      });
    }
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function roleTemplateNamed(name: string): RoleTemplate | null {
  return defaultRoleTemplates().find((r) => r.name === name) ?? null;
}

function stableJson(v: unknown): string {
  if (!isObject(v)) return JSON.stringify(v ?? {});
  return JSON.stringify(Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])));
}

/** True when an org's role still matches its Git template (ignoring disabled/uninstalled plugin permissions). */
export function roleMatchesTemplate(
  role: { description: string | null; translations: unknown },
  held: readonly string[],
  tpl: RoleTemplate,
  catalogue: ReadonlySet<string> = new Set(allPermissionIds()),
): boolean {
  if ((role.description ?? null) !== (tpl.description ?? null)) return false;
  if (stableJson(role.translations) !== stableJson(tpl.translations)) return false;
  const tplGrants = tpl.grants.filter((g) => catalogue.has(g)).sort();
  const heldGrants = held.filter((g) => catalogue.has(g)).sort();
  if (tplGrants.length !== heldGrants.length) return false;
  return tplGrants.every((g, i) => g === heldGrants[i]);
}

function withKnown(settings: Record<string, unknown>, grants: readonly string[]): Record<string, unknown> {
  return { ...settings, knownDefaults: [...new Set(grants)].sort() };
}

/** Seeds all default system/module roles into an organization (at creation or demo setup). */
export async function seedDefaultRoles(db: Executor, orgId: string): Promise<Map<string, string>> {
  const templates = defaultRoleTemplates();
  for (const tpl of templates) {
    const inserted = await db.execute(sql`
      INSERT INTO roles (organization_id, name, description, is_system_role, settings, translations, admin_user_ids)
      VALUES (${orgId}::uuid, ${tpl.name}, ${tpl.description}, ${tpl.is_system_role},
              ${JSON.stringify(withKnown(tpl.settings, tpl.grants))}::jsonb,
              ${JSON.stringify(tpl.translations)}::jsonb, '{}'::uuid[])
      ON CONFLICT (organization_id, name) DO NOTHING
      RETURNING id`);
    const createdId = (inserted.rows[0] as { id?: string } | undefined)?.id;
    if (createdId && tpl.grants.length > 0) {
      for (const perm of tpl.grants) {
        await db.execute(sql`
          INSERT INTO role_permissions (role_id, permission_id)
          SELECT ${createdId}::uuid, p.id FROM permissions p WHERE p.id = ${perm}
          ON CONFLICT DO NOTHING`);
      }
    }
  }
  const rows = (await db.execute(sql`SELECT id, name FROM roles WHERE organization_id = ${orgId}::uuid`))
    .rows as { id: string; name: string }[];
  return new Map(rows.map((r) => [r.name, r.id]));
}

export async function orgRoleIdByName(db: Executor, orgId: string, name: string): Promise<string | null> {
  const res = await db.execute(sql`SELECT id FROM roles WHERE organization_id = ${orgId}::uuid AND name = ${name} LIMIT 1`);
  return ((res.rows[0] as { id?: string } | undefined)?.id) ?? null;
}

/**
 * What an organization's copy of a template role gains when its template does (syncOrganizationTemplates): the
 * template's grants it lacks, but only while the role is as its template last was (`knownDefaults`, compared within
 * the catalogue); a role an owner changed is offered them instead (Roles page, `newDefaults`). A role without
 * `knownDefaults` (made by the demo seeds, or by the API version before during a deploy; migration 169 stamps every
 * other) gets the template's grants beside its own.
 */
export function templateGrantsToAdd(held: readonly string[], known: unknown, tpl: RoleTemplate, catalogue: ReadonlySet<string>): string[] | null {
  const inCatalogue = (ids: readonly string[]) => [...new Set(ids.filter((g) => catalogue.has(g)))].sort();
  const tplGrants = inCatalogue(tpl.grants);
  const have = inCatalogue(held);
  if (!Array.isArray(known)) return tplGrants.filter((g) => !have.includes(g));
  const was = inCatalogue(known.filter((k): k is string => typeof k === 'string'));
  if (was.length !== have.length || was.some((g, i) => g !== have[i])) return null;
  return tplGrants.filter((g) => !have.includes(g));
}

/**
 * Brings an organization's roles up to their templates: makes the template roles it lacks (a plugin installed since),
 * hangs what still points to a role of the time before organizations had their own copies (`organization_id` NULL)
 * onto its copy, and adds what a template gained to the copies nobody changed (templateGrantsToAdd).
 * Run for every organization at the API's start and after the demo seed (templates-sync.ts).
 */
export async function syncOrganizationRoles(db: Executor, orgId: string): Promise<{ created: number; updated: number }> {
  const before = (await db.execute(sql`SELECT count(*)::int AS n FROM roles WHERE organization_id = ${orgId}::uuid`)).rows[0] as { n: number };
  const roleIds = await seedDefaultRoles(db, orgId);
  // Left over from before the copies (an invitation or a membership the previous API version made during a deploy).
  await db.execute(sql`
    INSERT INTO membership_roles (membership_id, role_id, granted_at)
    SELECT mr.membership_id, nr.id, mr.granted_at
    FROM membership_roles mr
    JOIN organization_memberships m ON m.id = mr.membership_id AND m.organization_id = ${orgId}::uuid
    JOIN roles g ON g.id = mr.role_id AND g.organization_id IS NULL
    JOIN roles nr ON nr.organization_id = ${orgId}::uuid AND nr.name = g.name
    ON CONFLICT DO NOTHING`);
  await db.execute(sql`
    DELETE FROM membership_roles mr USING organization_memberships m, roles g
    WHERE m.id = mr.membership_id AND m.organization_id = ${orgId}::uuid AND g.id = mr.role_id AND g.organization_id IS NULL
      AND EXISTS (SELECT 1 FROM roles nr WHERE nr.organization_id = ${orgId}::uuid AND nr.name = g.name)`);
  await db.execute(sql`
    UPDATE organization_invitations oi SET role_id = nr.id
    FROM roles g, roles nr
    WHERE oi.organization_id = ${orgId}::uuid AND oi.role_id = g.id AND g.organization_id IS NULL
      AND nr.organization_id = ${orgId}::uuid AND nr.name = g.name`);
  await db.execute(sql`
    UPDATE team_members tm SET team_role_id = nr.id
    FROM teams t, roles g, roles nr
    WHERE tm.team_id = t.id AND t.organization_id = ${orgId}::uuid AND tm.team_role_id = g.id AND g.organization_id IS NULL
      AND nr.organization_id = ${orgId}::uuid AND nr.name = g.name`);

  const catalogue = new Set(allPermissionIds());
  let updated = 0;
  for (const tpl of defaultRoleTemplates()) {
    const roleId = roleIds.get(tpl.name);
    if (!roleId || tpl.name === 'owner') continue;
    const role = (await db.execute(sql`SELECT settings FROM roles WHERE id = ${roleId}::uuid`)).rows[0] as { settings: Record<string, unknown> | null } | undefined;
    const held = ((await db.execute(sql`SELECT permission_id FROM role_permissions WHERE role_id = ${roleId}::uuid`)).rows as { permission_id: string }[]).map((r) => r.permission_id);
    const add = templateGrantsToAdd(held, role?.settings?.knownDefaults, tpl, catalogue);
    if (add === null) continue;
    for (const perm of add) {
      await db.execute(sql`
        INSERT INTO role_permissions (role_id, permission_id)
        SELECT ${roleId}::uuid, p.id FROM permissions p WHERE p.id = ${perm}
        ON CONFLICT DO NOTHING`);
    }
    const fresh = !Array.isArray(role?.settings?.knownDefaults);
    if (add.length > 0 || fresh) {
      await db.execute(sql`UPDATE roles SET settings = COALESCE(settings, '{}'::jsonb) || ${JSON.stringify({ knownDefaults: [...new Set(tpl.grants)].sort() })}::jsonb WHERE id = ${roleId}::uuid`);
      // A role that never met its template (a seed's) takes its texts too, so it reads as the template's.
      if (fresh) await db.execute(sql`UPDATE roles SET description = ${tpl.description}, translations = ${JSON.stringify(tpl.translations)}::jsonb WHERE id = ${roleId}::uuid`);
      updated++;
    }
  }
  return { created: roleIds.size - before.n, updated };
}
