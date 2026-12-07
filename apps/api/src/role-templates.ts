import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { MODULE_ROLES, allPermissionIds } from '@apensum/shared/permissions';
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

/** Git-managed base role templates from `apps/api/templates/roles.json`, plus any runtime plugin roles. */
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
  const byName = new Map(cachedRoleTemplates.map((r) => [r.name, r]));
  for (const mr of MODULE_ROLES) {
    if (!byName.has(mr.name)) {
      byName.set(mr.name, {
        name: mr.name,
        description: null,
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
