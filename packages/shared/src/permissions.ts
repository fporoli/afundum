// Permission catalogue: which navbar entries and UI sections a role may see or edit, and for whom.
//
// A permission id is `<object>:<action>:<scope>`, e.g. `nav.balances:see:reports` or
// `section.basicdata.personalien:edit:all`. Roles hold ids through `role_permissions`; a
// role with `organization_id = NULL` is the default, an organization's own copy of a role
// carries its own rows. The API checks them with `can()` / `visibleUserIds()` (access.ts),
// the web app shows a navbar entry when the caller holds any id for its object.
//
// Keep this file erasable TypeScript (no enums, no imports) so Node tests can load it directly.

/** `edit` implies `see`. */
export const ACTIONS = ['see', 'edit'] as const;
export type Action = (typeof ACTIONS)[number];

/**
 * Whose data a grant covers, relative to the caller:
 * - `own`: the caller themselves
 * - `team`: anyone sharing a team with the caller (as member or lead)
 * - `reports`: the caller's direct reports (`organization_memberships.manager_user_id`)
 * - `all`: everyone in the organization
 * Teams & Projects reads `own` as "items you lead or own" (see its catalogue entry).
 */
export const SCOPES = ['own', 'team', 'reports', 'all'] as const;
export type Scope = (typeof SCOPES)[number];

/** Scopes for objects that hold people's data vs. organization-wide pages. */
const PEOPLE_SCOPES: readonly Scope[] = SCOPES;
const ORG_SCOPES: readonly Scope[] = ['all'];

export interface PermissionObject {
  /** `nav.<entry>` or `section.<form>.<group>`. */
  id: string;
  kind: 'nav' | 'section';
  /** Scopes this object can be granted with. */
  scopes: readonly Scope[];
  /** i18n key of the object's label (for the permission editor). */
  caption: string;
  /**
   * Sections only: the navbar entry whose page shows this section, depending on whose data it is.
   * Without the parent, the section is unreachable whatever its own grants say.
   */
  parent?: { own: string; others: string };
  /**
   * A plugin's object the `owner` role holds on `all` with these actions, as OWNER_PERMISSIONS (it has no rows): only
   * for what tells nothing about people (e.g. the cases plugin's archive register: case numbers and dates, restoring).
   */
  owner?: readonly Action[];
}

/**
 * Navbar entries that can be granted. `home` is not here: it is always visible, since it is
 * where the app falls back to when a page is not allowed.
 */
export const NAV_OBJECTS: PermissionObject[] = [
  { id: 'nav.time', kind: 'nav', scopes: PEOPLE_SCOPES, caption: 'nav.timeTracking' },
  { id: 'nav.projectTimesheet', kind: 'nav', scopes: PEOPLE_SCOPES, caption: 'nav.projectTimesheet' },
  { id: 'nav.timesheet', kind: 'nav', scopes: PEOPLE_SCOPES, caption: 'nav.monthlyTimesheet' },
  { id: 'nav.workTime', kind: 'nav', scopes: PEOPLE_SCOPES, caption: 'nav.workTime' },
  { id: 'nav.absences', kind: 'nav', scopes: PEOPLE_SCOPES, caption: 'nav.absences' },
  { id: 'nav.myData', kind: 'nav', scopes: PEOPLE_SCOPES, caption: 'nav.myData' },
  { id: 'nav.balances', kind: 'nav', scopes: PEOPLE_SCOPES, caption: 'nav.balances' },
  { id: 'nav.approvals', kind: 'nav', scopes: PEOPLE_SCOPES, caption: 'nav.approvals' },
  // Flows module (modules.ts): `own` = start and follow one's own Free Flows and flows of own types, `all` = handle
  // every flow of the organization. Handling as manager or department member needs no extra grant.
  { id: 'nav.flows', kind: 'nav', scopes: ['own', 'all'], caption: 'nav.flows' },
  // News module (modules.ts, news.ts): `see:all` reads the organization's news, `edit:all` writes and publishes.
  { id: 'nav.news', kind: 'nav', scopes: ['all'], caption: 'nav.news' },
  // Termine (module "events", events.controller.ts): see the dates one is invited to; edit own = for the teams one leads.
  { id: 'nav.events', kind: 'nav', scopes: ['own', 'all'], caption: 'nav.events' },
  // Library (module "library", library.controller.ts, library.ts): `see:all` reads the public and the members' folders,
  // `edit:all` makes folders and adds, renames and removes files; the board's folders need section.library.board too.
  { id: 'nav.library', kind: 'nav', scopes: ['all'], caption: 'nav.library' },
  // Lists (module "lists", lists.controller.ts, lists.ts): `see` sees the shared lists meant for one, `edit:own` also keeps
  // private lists and adds entries where a list lets everyone who sees it, `edit:all` manages the shared lists.
  { id: 'nav.lists', kind: 'nav', scopes: ['own', 'all'], caption: 'nav.lists' },
  // Website (module "website", website.controller.ts, website.ts): `edit:all` makes and publishes the organization's website.
  { id: 'nav.website', kind: 'nav', scopes: ['all'], caption: 'nav.website' },
  { id: 'nav.documents', kind: 'nav', scopes: ['own'], caption: 'nav.documents' },
  { id: 'nav.directory', kind: 'nav', scopes: ['all'], caption: 'nav.directory' },
  // Reports module (modules.ts, reports.ts): the Reports page. Whose rows a report shows is not this
  // grant's scope but the matching page's (project hours -> nav.time, attendance -> nav.workTime, ...).
  { id: 'nav.reports', kind: 'nav', scopes: ['own'], caption: 'nav.reports' },
  { id: 'nav.users', kind: 'nav', scopes: PEOPLE_SCOPES, caption: 'nav.users' },
  { id: 'nav.invitations', kind: 'nav', scopes: ORG_SCOPES, caption: 'nav.invitations' },
  // The team calendar (absences and vacations per day): who appears is the reach of `nav.absences`
  // (HR everyone, a manager the line below); this grant only shows the page. Read only.
  { id: 'nav.calendar', kind: 'nav', scopes: ['team', 'reports', 'all'], caption: 'nav.calendar' },
  // Scope here is ownership: `own` = teams you lead and projects/subprojects you own, `all` = every one.
  { id: 'nav.management', kind: 'nav', scopes: ['own', 'all'], caption: 'nav.management' },
  // Customers (127): whom the organization works for, with address and contact people; a project names its customer.
  { id: 'nav.customers', kind: 'nav', scopes: ['all'], caption: 'nav.customers' },
  { id: 'nav.orgSettings', kind: 'nav', scopes: ORG_SCOPES, caption: 'nav.organizationSettings' },
  { id: 'nav.audit', kind: 'nav', scopes: ORG_SCOPES, caption: 'nav.auditLog' },
  // The organization's mail (E-Mails): what it sent (sent-mail.service.ts, 211) and what came to its address
  // (received-mail.service.ts, 213); `edit` also chooses whom incoming mail goes to. Other people's data: HR holds it
  // (roles.json), never admin, developer or owner by default.
  { id: 'nav.sentMails', kind: 'nav', scopes: ['all'], caption: 'nav.sentMails' },
  { id: 'nav.admin', kind: 'nav', scopes: ORG_SCOPES, caption: 'nav.adminSettings' },
  { id: 'nav.importExport', kind: 'nav', scopes: ORG_SCOPES, caption: 'nav.importExport' },
];

/** Personal-details sections live on My data (own) and on the Users page (everyone else). */
const BASICDATA_PARENT = { own: 'nav.myData', others: 'nav.users' };

/** Personal-details sections: the built-in groups of the basic-data form (fields.ts). */
export const SECTION_OBJECTS: readonly PermissionObject[] = [
  { id: 'section.basicdata.personalien', kind: 'section', scopes: PEOPLE_SCOPES, caption: 'home.section.personalien', parent: BASICDATA_PARENT },
  { id: 'section.basicdata.address', kind: 'section', scopes: PEOPLE_SCOPES, caption: 'home.section.address', parent: BASICDATA_PARENT },
  { id: 'section.basicdata.civilStatus', kind: 'section', scopes: PEOPLE_SCOPES, caption: 'home.section.civilStatus', parent: BASICDATA_PARENT },
];

/** Working-time sections about one person: on My data (own) and from the Users page (others). */
export const WORK_SECTION_OBJECTS: readonly PermissionObject[] = [
  // The person's work schedule (target hours per weekday, workload, holiday canton).
  { id: 'section.workTime.schedule', kind: 'section', scopes: PEOPLE_SCOPES, caption: 'workSchedule.title', parent: BASICDATA_PARENT },
  // The person's employment: start date and dated department / function / manager (051).
  { id: 'section.people.employment', kind: 'section', scopes: PEOPLE_SCOPES, caption: 'employment.title', parent: BASICDATA_PARENT },
  { id: 'section.people.documents', kind: 'section', scopes: PEOPLE_SCOPES, caption: 'personnelDocs.title', parent: BASICDATA_PARENT },
];

/** Organization-wide sections of a page; both parents are that page. */
export const ADMIN_SECTION_OBJECTS: readonly PermissionObject[] = [
  // Roles & permissions in Admin settings: create/edit roles and what they grant.
  // The library's board folders (library.ts "board"): read them; with nav.library edit, also change them.
  { id: 'section.library.board', kind: 'section', scopes: ['all'], caption: 'library.level.board', parent: { own: 'nav.library', others: 'nav.library' } },
  { id: 'section.admin.roles', kind: 'section', scopes: ORG_SCOPES, caption: 'roles.title', parent: { own: 'nav.admin', others: 'nav.admin' } },
  // The Flow-Designer: changing who does a step of whose flows (absences, expenses, the flow types). Only the owner by
  // default (113), who may give it to a role (admins, developers): whoever has it routes other people's flows.
  { id: 'section.admin.workflows', kind: 'section', scopes: ORG_SCOPES, caption: 'workflowConfig.title', parent: { own: 'nav.admin', others: 'nav.admin' } },
  // The test mailbox (test-mailbox.ts, 202): `see` reads every held mail of the organization (not only one's own),
  // `edit` also switches its test mode. Only the owner by default, who may give it to a role (the one who tests).
  { id: 'section.admin.testMailbox', kind: 'section', scopes: ['all'], caption: 'testMailbox.permission', parent: { own: 'nav.admin', others: 'nav.admin' } },
];

/** Sections the plugins add (registerPermissionObjects); navbar objects of plugins join NAV_OBJECTS. */
export const PLUGIN_SECTION_OBJECTS: PermissionObject[] = [];

/** The whole catalogue: the core's objects, then the plugins' (registerPermissionObjects). */
export const PERMISSION_OBJECTS: PermissionObject[] = [...NAV_OBJECTS, ...SECTION_OBJECTS, ...WORK_SECTION_OBJECTS, ...ADMIN_SECTION_OBJECTS];

/**
 * All the `owner` role holds, whatever its rows say: it decides who is owner, admin or HR and what
 * each role may do, and sees no one's data by itself. A registration adds admin and HR as roles of their own.
 */
export const OWNER_PERMISSIONS: readonly string[] = [
  'nav.users:see:all',
  'nav.invitations:edit:all',
  'nav.admin:see:all',
  'section.admin.roles:edit:all',
  'section.admin.workflows:edit:all',
  'section.admin.testMailbox:edit:all',
  'nav.audit:see:all',
  'nav.events:edit:all',
  'nav.library:edit:all',
  'section.library.board:see:all',
  'nav.lists:edit:all',
  'nav.website:edit:all',
];

/** Objects no role but `owner` holds, whatever its rows say: whoever edits the roles gets any right. */
export const OWNER_ONLY_OBJECTS: readonly string[] = ['section.admin.roles'];

/** The standard roles an admin hands out and takes away. */
export const ADMIN_APPOINTS: readonly string[] = ['manager', 'member', 'guest', 'developer'];

/**
 * True for a role only an owner hands out or takes away: owner, admin, hr, billing_admin and every role
 * an organization made itself. By name is enough: only owners change what a role may do.
 */
export function ownerAppoints(roleName: string): boolean {
  return !ADMIN_APPOINTS.includes(roleName) && !MODULE_ROLES.some((r) => r.name === roleName && r.appointedBy === 'admin');
}

/** Grants the `admin` role always keeps, so it stays the one that runs the system. */
export const ADMIN_LOCKED_PERMISSIONS: readonly string[] = ['nav.admin:edit:all'];

const OBJECTS_BY_ID = new Map(PERMISSION_OBJECTS.map((o) => [o.id, o]));

/**
 * Adds a plugin's permission objects (its package.json `apensum.permissions`) to the catalogue, so
 * the API grants and checks them and the roles editor lists them. Their rows and default grants come
 * from the plugin's own changelog (docs/PLUGINS.md). Registering the same object again is a no-op;
 * an id the core or another plugin already uses differently is refused.
 */
export function registerPermissionObjects(objects: readonly PermissionObject[]): void {
  for (const o of objects) {
    const pattern = o?.kind === 'nav' ? /^nav\.\w+$/ : o?.kind === 'section' ? /^section\.\w+\.\w+$/ : null;
    if (!pattern || typeof o.id !== 'string' || !pattern.test(o.id)) throw new Error(`Invalid permission object: ${JSON.stringify(o)}`);
    if (!Array.isArray(o.scopes) || o.scopes.length === 0 || o.scopes.some((s) => !(SCOPES as readonly string[]).includes(s))) {
      throw new Error(`${o.id}: scopes must be some of ${SCOPES.join(', ')}`);
    }
    if (typeof o.caption !== 'string' || !o.caption) throw new Error(`${o.id}: caption (an i18n key) is required`);
    if (o.kind === 'section' && !(o.parent && typeof o.parent.own === 'string' && typeof o.parent.others === 'string')) {
      throw new Error(`${o.id}: a section needs parent { own, others }`);
    }
    if (o.owner !== undefined && (!Array.isArray(o.owner) || !o.owner.length || o.owner.some((a) => !(ACTIONS as readonly string[]).includes(a)) || !o.scopes.includes('all'))) {
      throw new Error(`${o.id}: owner must be some of ${ACTIONS.join(', ')}, on an object with the scope all`);
    }
    const existing = OBJECTS_BY_ID.get(o.id);
    if (existing) {
      if (JSON.stringify(existing) === JSON.stringify(o)) continue;
      throw new Error(`Permission object ${o.id} is already defined`);
    }
    const object: PermissionObject = { ...o, scopes: [...o.scopes], ...(o.owner ? { owner: [...o.owner] } : {}) };
    (object.kind === 'nav' ? NAV_OBJECTS : PLUGIN_SECTION_OBJECTS).push(object);
    PERMISSION_OBJECTS.push(object);
    OBJECTS_BY_ID.set(object.id, object);
  }
}

/** All the `owner` role holds: OWNER_PERMISSIONS and what plugins' objects give it (`PermissionObject.owner`). */
export function ownerPermissions(): string[] {
  return [...OWNER_PERMISSIONS, ...PERMISSION_OBJECTS.flatMap((o) => (o.owner ?? []).map((a) => permissionId(o.id, a, 'all')))];
}

export function permissionObject(id: string): PermissionObject | undefined {
  return OBJECTS_BY_ID.get(id);
}

export function permissionId(object: string, action: Action, scope: Scope): string {
  return `${object}:${action}:${scope}`;
}

export interface ParsedPermission {
  object: string;
  action: Action;
  scope: Scope;
}

/** Splits `<object>:<action>:<scope>`; null for anything else (e.g. legacy ids like `data:read`). */
export function parsePermissionId(id: string): ParsedPermission | null {
  const parts = id.split(':');
  if (parts.length !== 3) return null;
  const [object, action, scope] = parts;
  if (!(ACTIONS as readonly string[]).includes(action) || !(SCOPES as readonly string[]).includes(scope)) return null;
  return { object, action: action as Action, scope: scope as Scope };
}

/** Every permission id in the catalogue. */
export function allPermissionIds(): string[] {
  const ids: string[] = [];
  for (const o of PERMISSION_OBJECTS) {
    for (const action of ACTIONS) for (const scope of o.scopes) ids.push(permissionId(o.id, action, scope));
  }
  return ids;
}

/**
 * The scopes `held` grants for `action` on `object`. `edit` grants also count for `see`.
 * Ids for other objects, unknown ids and legacy ids are ignored.
 */
export function grantedScopes(held: Iterable<string>, object: string, action: Action): Set<Scope> {
  const scopes = new Set<Scope>();
  for (const id of held) {
    const p = parsePermissionId(id);
    if (!p || p.object !== object) continue;
    if (p.action === action || (action === 'see' && p.action === 'edit')) scopes.add(p.scope);
  }
  return scopes;
}

/** How a target user relates to the caller; computed by the API, only for the scopes it needs. */
export interface TargetRelation {
  isSelf: boolean;
  isTeammate: boolean;
  isReport: boolean;
  /** The target is an active member of the organization. */
  isMember: boolean;
}

/** True when any of `scopes` covers a target with this relation to the caller. */
export function scopesCover(scopes: Iterable<Scope>, rel: TargetRelation): boolean {
  for (const s of scopes) {
    if (s === 'own' && rel.isSelf) return true;
    if (s === 'team' && rel.isTeammate) return true;
    if (s === 'reports' && rel.isReport) return true;
    if (s === 'all' && rel.isMember) return true;
  }
  return false;
}

/** True when the caller holds any grant on the object: enough to show its navbar entry. */
export function holdsAny(held: Iterable<string>, object: string): boolean {
  return grantedScopes(held, object, 'see').size > 0;
}

/** True when the caller holds `action` on the object for someone other than themselves (scope beyond `own`). */
export function holdsBeyondOwn(held: Iterable<string>, object: string, action: Action): boolean {
  for (const s of grantedScopes(held, object, action)) if (s !== 'own') return true;
  return false;
}

/** True when the caller may edit (and so review change requests for) other people's personal details. */
export function isBasicDataReviewer(held: Iterable<string>): boolean {
  const ids = [...held];
  return SECTION_OBJECTS.some((o) => holdsBeyondOwn(ids, o.id, 'edit'));
}

/** True when the caller may see some of other people's personal details. */
export function seesOthersBasicData(held: Iterable<string>): boolean {
  const ids = [...held];
  return SECTION_OBJECTS.some((o) => holdsBeyondOwn(ids, o.id, 'see'));
}

/** The navbar entry a section depends on, for own data vs. someone else's. */
export function sectionParent(object: string, forSelf: boolean): string | null {
  const o = permissionObject(object);
  if (!o?.parent) return null;
  return forSelf ? o.parent.own : o.parent.others;
}

/** The core's roles; a module's role takes another name. */
export const CORE_ROLES: readonly string[] = ['owner', 'admin', 'hr', 'billing_admin', 'manager', 'member', 'guest', 'developer'];

/**
 * Grants of the core a module's role may hold beside its module's own: the organization's customers, the directory and
 * the projects, nothing about people's data (those stay with HR and the managers).
 */
export const MODULE_ROLE_CORE_GRANTS: readonly string[] = [
  'nav.customers:see:all',
  'nav.customers:edit:all',
  'nav.directory:see:all',
  'nav.management:see:own',
  'nav.management:see:all',
];

/**
 * A role a module brings (its package.json `apensum.roles`), for the people who work only in that module, e.g. `sales`.
 * It is a global role like `manager`: the plugin's changelog creates it with its grants, an organization may copy and
 * change it, and it is gone from the pickers where the module is off (its grants count nowhere then anyway).
 * Its name and description show through the texts `roles.builtin.<name>` and `roles.builtinDescription.<name>`.
 */
export interface ModuleRole {
  /** The role's name: the plugin's id, or one starting with it (`sales`, `sales_lead`). */
  name: string;
  /** Who gives and takes it: `admin` only for a role that shows nothing about people; else `owner`. */
  appointedBy: 'owner' | 'admin';
  /** What it is for, as the Roles page shows it. */
  description?: string;
  /** Its default grants: its module's own objects, and of the core's only MODULE_ROLE_CORE_GRANTS. */
  grants: readonly string[];
  /** The module it belongs to (the plugin's `apensum.module.id`); none: always offered. */
  module?: string;
}

/** The modules' roles (registerModuleRoles). */
export const MODULE_ROLES: ModuleRole[] = [];

/**
 * Adds a plugin's roles, after its permission objects. `own` are the plugin's own permission objects; a grant on
 * anything else must be one of MODULE_ROLE_CORE_GRANTS. A role an admin hands out holds only grants on the
 * organization's things: navbar entries whose scopes do not follow people (no `team`, no `reports`).
 * Registering the same role again is a no-op; another role of that name is refused.
 */
export function registerModuleRoles(pluginId: string, module: string | undefined, own: readonly string[], roles: readonly ModuleRole[]): void {
  for (const r of roles) {
    if (!r || typeof r.name !== 'string' || !/^[a-z][a-z0-9_]*$/.test(r.name) || r.name.length > 64) throw new Error(`Invalid role of ${pluginId}: ${JSON.stringify(r)}`);
    if (r.name !== pluginId && !r.name.startsWith(`${pluginId}_`)) throw new Error(`Role ${r.name}: its name starts with the plugin's id (${pluginId})`);
    if (CORE_ROLES.includes(r.name)) throw new Error(`Role ${r.name} is one of the core's`);
    if (r.appointedBy !== 'owner' && r.appointedBy !== 'admin') throw new Error(`Role ${r.name}: appointedBy is owner or admin`);
    if (!Array.isArray(r.grants) || r.grants.length === 0) throw new Error(`Role ${r.name}: grants are required`);
    for (const id of r.grants) {
      const p = typeof id === 'string' ? parsePermissionId(id) : null;
      const object = p ? permissionObject(p.object) : undefined;
      if (!p || !object || !object.scopes.includes(p.scope)) throw new Error(`Role ${r.name}: ${String(id)} is not in the catalogue`);
      if (!own.includes(p.object) && !MODULE_ROLE_CORE_GRANTS.includes(id)) throw new Error(`Role ${r.name}: ${id} is neither the plugin's nor one a module's role may hold`);
      if (r.appointedBy === 'admin' && (object.kind !== 'nav' || object.scopes.some((s) => s === 'team' || s === 'reports'))) {
        throw new Error(`Role ${r.name}: ${id} may reach people's data, so only an owner hands the role out (appointedBy: owner)`);
      }
    }
    if (r.description !== undefined && typeof r.description !== 'string') throw new Error(`Role ${r.name}: description is a text`);
    const role: ModuleRole = { name: r.name, appointedBy: r.appointedBy, grants: [...new Set(r.grants)].sort(), ...(r.description ? { description: r.description } : {}), ...(module ? { module } : {}) };
    const existing = MODULE_ROLES.find((x) => x.name === r.name);
    if (existing) {
      if (JSON.stringify(existing) === JSON.stringify(role)) continue;
      throw new Error(`Role ${r.name} is already defined`);
    }
    MODULE_ROLES.push(role);
  }
}

/**
 * What the modules add to the core's roles by default (registerModuleGrants), by role name: an organization's copy of
 * the role gets them with the role's template (apps/api/src/role-templates.ts).
 */
export const MODULE_GRANTS: Record<string, string[]> = {};

/**
 * Adds a plugin's default grants for the core's roles (its package.json `apensum.grants`: `{ "hr": ["nav.x:see:all"] }`),
 * after its permission objects. Only on the plugin's own objects (`own`), never for `owner` (who holds OWNER_PERMISSIONS
 * without rows); registering the same grants again is a no-op.
 */
export function registerModuleGrants(pluginId: string, own: readonly string[], grants: Readonly<Record<string, readonly string[]>>): void {
  if (!grants || typeof grants !== 'object' || Array.isArray(grants)) throw new Error(`Plugin ${pluginId}: apensum.grants is { role: [permission ids] }`);
  for (const [role, ids] of Object.entries(grants)) {
    if (!CORE_ROLES.includes(role) || role === 'owner') throw new Error(`Plugin ${pluginId}: grants go to the core's roles other than owner, not ${role}`);
    if (!Array.isArray(ids)) throw new Error(`Plugin ${pluginId}: grants of ${role} are a list`);
    for (const id of ids) {
      const p = typeof id === 'string' ? parsePermissionId(id) : null;
      const object = p ? permissionObject(p.object) : undefined;
      if (!p || !object || !object.scopes.includes(p.scope)) throw new Error(`Plugin ${pluginId}: ${String(id)} (for ${role}) is not in the catalogue`);
      if (!own.includes(p.object)) throw new Error(`Plugin ${pluginId}: ${id} (for ${role}) is not one of the plugin's permission objects`);
    }
    MODULE_GRANTS[role] = [...new Set([...(MODULE_GRANTS[role] ?? []), ...ids])].sort();
  }
}

/** The module a role belongs to, if a module brought it. */
export function moduleOfRole(roleName: string): string | undefined {
  return MODULE_ROLES.find((r) => r.name === roleName)?.module;
}

/**
 * The default grants a copy of a role has not seen yet: what its default (the global role) holds now, minus what the
 * copy held or was shown when it was made or last answered (`known`, the copy's `settings.knownDefaults`) and minus
 * what it holds. Without `known` (a copy from before this was kept), nothing: it is not told what it already decided.
 */
export function newDefaults(defaults: readonly string[], held: readonly string[], known: unknown): string[] {
  if (!Array.isArray(known)) return [];
  const skip = new Set([...held, ...known.filter((x): x is string => typeof x === 'string')]);
  return [...new Set(defaults)].filter((id) => !skip.has(id)).sort();
}
