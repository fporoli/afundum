import { sql, type AnyColumn, type SQL } from 'drizzle-orm';
import type { Db } from './db.service';
import type { AuthenticatedPrincipal } from './jwt';
import {
  OWNER_ONLY_OBJECTS,
  ownerPermissions,
  allPermissionIds,
  grantedScopes,
  ownerAppoints,
  scopesCover,
  sectionParent,
  type Action,
  type Scope,
} from '@apensum/shared/permissions';
import { readOnlyModules, resolveModules, withReadOnlyModules, withoutDisabledModules } from '@apensum/shared/modules';
import { seatLimit, withSeatReadOnly } from './seats';
import { OPERATOR_ORG_ID, OPERATOR_PERMISSION } from '@apensum/shared/operator';
import { sqlNow, sqlToday } from './clock';

/** The slice of Db these helpers need — easy to fake in tests, satisfied by any real Db. */
export type Executor = Pick<Db, 'execute'>;

/**
 * Resolve the caller's app user id from a validated token principal. Sessions are local tokens only (an SSO
 * login is exchanged for one), so `sub` is the user id; the database argument stays for the callers.
 */
export async function callerUserId(_db: Executor, principal: AuthenticatedPrincipal): Promise<string | null> {
  return principal.kind === 'local' ? principal.sub : null;
}

/** Highest privilege first — used to pick a single "display" role out of a membership's role set. */
const ROLE_PRIORITY = ['owner', 'admin', 'manager', 'member', 'guest'];

/** Reduce a set of role names (one membership can hold several) to the single highest-privilege one. */
export function pickPrimaryRole(names: string[]): string | null {
  if (names.length === 0) return null;
  return [...names].sort((a, b) => {
    const ai = ROLE_PRIORITY.indexOf(a);
    const bi = ROLE_PRIORITY.indexOf(b);
    return (ai === -1 ? ROLE_PRIORITY.length : ai) - (bi === -1 ? ROLE_PRIORITY.length : bi);
  })[0];
}

/** All of a user's active role names in an organization — a membership can now hold more than one. */
/**
 * Roles and permissions are read for nearly every call, often several times in one: they are kept for ACCESS_TTL_MS
 * per database handle (so a test's or a transaction's never mixes with another's) and forgotten at once whenever
 * roles, permissions, memberships, modules or licences change (`forgetAccess`, access-cache.interceptor.ts). Holding
 * nothing (not a member) is never kept, so whoever joins or gets a first role is seen at once.
 */
/** `ACCESS_CACHE_TTL_MS=0` turns the cache off (e.g. to measure it). */
const ACCESS_TTL_MS = Number(process.env.ACCESS_CACHE_TTL_MS ?? 3000);
const accessCaches = new WeakMap<object, Map<string, { at: number; value: Promise<unknown> }>>();
let accessGeneration = 0;

/** Forgets every cached role and permission (after a change to roles, permissions, memberships, modules, licences). */
export function forgetAccess(): void {
  accessGeneration++;
}

function cachedAccess<T>(db: Executor, key: string, load: () => Promise<T>): Promise<T> {
  let cache = accessCaches.get(db as object);
  if (!cache) accessCaches.set(db as object, (cache = new Map()));
  const now = Date.now(); // real time: cache
  const k = `${accessGeneration}:${key}`;
  const hit = cache.get(k);
  if (ACCESS_TTL_MS <= 0) return load();
  if (hit && now - hit.at < ACCESS_TTL_MS) return hit.value as Promise<T>;
  if (cache.size > 5000) cache.clear();
  const value = load();
  cache.set(k, { at: now, value });
  // Nothing held (not a member, no roles) is not kept: joining or a first role counts at once, wherever it happens.
  value.then((v) => { if ((Array.isArray(v) && !v.length) || (v instanceof Set && !v.size)) cache.delete(k); }, () => cache.delete(k));
  return value;
}

async function activeRoleNames(db: Executor, organizationId: string, userId: string): Promise<string[]> {
  return cachedAccess(db, `roles:${organizationId}:${userId}`, () => loadActiveRoleNames(db, organizationId, userId));
}

async function loadActiveRoleNames(db: Executor, organizationId: string, userId: string): Promise<string[]> {
  const rows = await db.execute(
    sql`SELECT r.name FROM organization_memberships m
        JOIN membership_roles mr ON mr.membership_id = m.id
        JOIN roles r ON r.id = mr.role_id
        WHERE m.organization_id = ${organizationId} AND m.user_id = ${userId} AND m.status = 'active'`,
  );
  return rows.rows.map((r: Record<string, unknown>) => r.name as string);
}

/** True when the user has any active membership in the organization — the baseline gate for reading its data at all. */
export async function isOrgMember(db: Executor, organizationId: string, userId: string): Promise<boolean> {
  const names = await activeRoleNames(db, organizationId, userId);
  return names.length > 0;
}

/** True when the user is an active owner/admin of the organization. */
export async function isOrgAdmin(db: Executor, organizationId: string, userId: string): Promise<boolean> {
  const names = await activeRoleNames(db, organizationId, userId);
  return names.includes('owner') || names.includes('admin');
}

/** True when the user is an active owner of the organization. */
export async function isOrgOwner(db: Executor, organizationId: string, userId: string): Promise<boolean> {
  return (await activeRoleNames(db, organizationId, userId)).includes('owner');
}

/** True when only an owner hands the role out or takes it away (`ownerAppoints`); an unknown role counts as one. */
export async function roleNeedsOwner(db: Executor, roleId: string): Promise<boolean> {
  const rows = await db.execute(sql`SELECT name FROM roles WHERE id = ${roleId}`);
  const name = rows.rows[0]?.name;
  return typeof name !== 'string' || ownerAppoints(name);
}

/**
 * Whether only an owner's invitation counts: its role is one only owners appoint, or the invitee holds
 * such a role here and accepting would reactivate it or set the password of their account without login.
 */
export async function invitationNeedsOwner(
  db: Executor,
  organizationId: string,
  roleId: string,
  invitee: { id: string; setsPassword: boolean } | null,
): Promise<boolean> {
  if (await roleNeedsOwner(db, roleId)) return true;
  if (!invitee) return false;
  const rows = await db.execute(
    sql`SELECT m.status, r.name FROM organization_memberships m
        JOIN membership_roles mr ON mr.membership_id = m.id
        JOIN roles r ON r.id = mr.role_id
        WHERE m.organization_id = ${organizationId} AND m.user_id = ${invitee.id}`,
  );
  return rows.rows.some((r: Record<string, unknown>) => (invitee.setsPassword || r.status !== 'active') && ownerAppoints(String(r.name)));
}

/**
 * True when the user is an operator: an active member of the Admin organization (OPERATOR_ORG_ID,
 * 098). Licenses, product news, superusers and the AI limits; nothing inside any other organization.
 */
export async function isOperator(db: Executor, userId: string): Promise<boolean> {
  // Through is_operator() (172): inside another organization's scope Row-Level Security hides the Admin organization's
  // memberships; the function looks as the owner and answers only yes or no.
  const rows = await db.execute(sql`SELECT is_operator(${userId}::uuid) AS is_operator`);
  return rows.rows[0]?.is_operator === true;
}

/** True when the user may edit this organization's form template: its developer. */
export async function isOrgDeveloper(db: Executor, organizationId: string, userId: string): Promise<boolean> {
  const names = await activeRoleNames(db, organizationId, userId);
  return names.includes('developer');
}

/**
 * The caller's single highest-privilege role name in the organization — a
 * membership can hold several roles at once, so this collapses them to the
 * one existing single-role permission checks (e.g. `role === 'manager'`)
 * still expect. Custom roles outside the known ladder sort after it.
 */
export async function userOrgRole(db: Executor, organizationId: string, userId: string): Promise<string | null> {
  const names = await activeRoleNames(db, organizationId, userId);
  return pickPrimaryRole(names);
}

/**
 * True when the caller may give or take `roleId` (grant, invite, revoke): only an owner for the roles
 * owners appoint (owner, admin, hr, ...); for the others an owner, or whoever administers members
 * (Users edit on everyone, admin by default). `roles.admin_user_ids` is no longer read.
 */
export async function canManageRole(db: Executor, organizationId: string, callerId: string, roleId: string): Promise<boolean> {
  if (await roleNeedsOwner(db, roleId)) return isOrgOwner(db, organizationId, callerId);
  if (await reachesAll(db, organizationId, callerId, 'nav.users', 'edit')) return true;
  return isOrgOwner(db, organizationId, callerId);
}

/**
 * `userId`'s manager in this org on `onDate` ('YYYY-MM-DD', default today): the manager of their
 * employee assignment in force then (latest `valid_from` on or before it), or null if none (top of
 * their chain). Managers change over time, so always ask this rather than storing the answer.
 */
export async function membershipManagerId(db: Executor, organizationId: string, userId: string, onDate?: string): Promise<string | null> {
  const rows = await db.execute(
    sql`SELECT manager_user_id FROM employee_assignments
        WHERE organization_id = ${organizationId} AND user_id = ${userId}
          AND valid_from <= COALESCE(${onDate ?? null}::date, ${sqlToday(organizationId)})
        ORDER BY valid_from DESC LIMIT 1`,
  );
  return (rows.rows[0]?.manager_user_id as string | null) ?? null;
}

/** How far up a reporting line a manager who left is passed over (a loop in the assignments ends here too). */
const ACTING_DEPTH = 10;

/**
 * SQL: a membership whose `exit_at` column (`organization_memberships.exit_at`) is not reached at `at` (default now, on the
 * business clock): the person still has their employment. Lists and pickers show only these by default; who left
 * comes back on request (Users) or where a period they belonged to is shown (reports, the month of a team view).
 */
export function notExited(exitAt: AnyColumn, at: SQL = sqlNow()): SQL {
  return sql`(${exitAt} IS NULL OR ${exitAt} > ${at})`;
}

/** SQL: `userId` (a column or value) is in the organization today: an active member, not past their exit. */
export function presentMember(organizationId: string, userId: SQL): SQL {
  return sql`EXISTS (SELECT 1 FROM organization_memberships pm WHERE pm.organization_id = ${organizationId}::uuid AND pm.user_id = ${userId}
    AND pm.status = 'active' AND (pm.exit_at IS NULL OR pm.exit_at > ${sqlNow()}))`;
}

/**
 * The manager who acts for `userId` today: the manager of their assignment in force, or, when that manager has left
 * the organization (and HR has not named a successor yet), the next one up the reporting line who is still there.
 * Null when nobody above is (HR and admin, who reach everyone, pick such requests up). Requests are routed and decided
 * by this (isManagerOf, the steps that go to the manager, Free Flows to the manager, rerouteToCurrentManagers);
 * `membershipManagerId` stays the assignment's own answer (the reporting line as recorded, its loops checked).
 */
export async function actingManagerId(db: Executor, organizationId: string, userId: string): Promise<string | null> {
  // Written out (no nested fragments): the organization and the person stay plain parameters of this query.
  const rows = await db.execute(
    sql`WITH RECURSIVE chain(manager_user_id, depth) AS (
          SELECT (SELECT a.manager_user_id FROM employee_assignments a
                  WHERE a.organization_id = ${organizationId}::uuid AND a.user_id = ${userId}::uuid AND a.valid_from <= ${sqlToday(organizationId)}
                  ORDER BY a.valid_from DESC LIMIT 1), 0
          UNION ALL
          SELECT (SELECT a.manager_user_id FROM employee_assignments a
                  WHERE a.organization_id = ${organizationId}::uuid AND a.user_id = chain.manager_user_id AND a.valid_from <= ${sqlToday(organizationId)}
                  ORDER BY a.valid_from DESC LIMIT 1), chain.depth + 1
          FROM chain
          WHERE chain.manager_user_id IS NOT NULL AND chain.depth < ${ACTING_DEPTH}
            AND NOT EXISTS (SELECT 1 FROM organization_memberships pm WHERE pm.organization_id = ${organizationId}::uuid
                            AND pm.user_id = chain.manager_user_id AND pm.status = 'active' AND (pm.exit_at IS NULL OR pm.exit_at > ${sqlNow()}))
        )
        SELECT manager_user_id FROM chain
        WHERE manager_user_id IS NOT NULL AND EXISTS (SELECT 1 FROM organization_memberships pm WHERE pm.organization_id = ${organizationId}::uuid
          AND pm.user_id = chain.manager_user_id AND pm.status = 'active' AND (pm.exit_at IS NULL OR pm.exit_at > ${sqlNow()}))
        ORDER BY depth LIMIT 1`,
  );
  return (rows.rows[0]?.manager_user_id as string | null) ?? null;
}

/**
 * SQL: one row per person of the organization with an acting manager today (`actingManagerId` for all at once:
 * user_id, manager_user_id), for joins (Free Flows to the manager).
 */
export function actingManagers(organizationId: string): SQL {
  return sql`WITH RECURSIVE cur AS (${currentManagers(organizationId)}),
    chain(user_id, manager_user_id, depth) AS (
      SELECT user_id, manager_user_id, 0 FROM cur WHERE manager_user_id IS NOT NULL
      UNION ALL
      SELECT chain.user_id, cur.manager_user_id, chain.depth + 1 FROM chain JOIN cur ON cur.user_id = chain.manager_user_id
      WHERE cur.manager_user_id IS NOT NULL AND chain.depth < ${ACTING_DEPTH}
        AND NOT ${presentMember(organizationId, sql`chain.manager_user_id`)}
    )
    SELECT DISTINCT ON (user_id) user_id, manager_user_id FROM chain
    WHERE ${presentMember(organizationId, sql`chain.manager_user_id`)}
    ORDER BY user_id, depth`;
}

/** True when `managerId` is the manager who acts for `targetUserId` today (actingManagerId): approvals for them route to `managerId`. */
export async function isManagerOf(db: Executor, organizationId: string, managerId: string, targetUserId: string): Promise<boolean> {
  return (await actingManagerId(db, organizationId, targetUserId)) === managerId;
}

/** Assignments in force today, one row per person of the organization (user, manager). */
function currentManagers(organizationId: string): SQL {
  return sql`SELECT DISTINCT ON (user_id) user_id, manager_user_id FROM employee_assignments
             WHERE organization_id = ${organizationId} AND valid_from <= ${sqlToday(organizationId)}
             ORDER BY user_id, valid_from DESC`;
}

/**
 * Everyone below `managerId` in today's reporting line: their direct reports, those people's reports,
 * and so on down. Read access only (canSeeUserData, listableUserIds); editing, approving and reopening
 * stay with the direct manager (isManagerOf). A loop in the assignments ends instead of repeating.
 */
export async function reportingLineUserIds(db: Executor, organizationId: string, managerId: string): Promise<string[]> {
  const rows = await db.execute(
    sql`WITH RECURSIVE cur AS (${currentManagers(organizationId)}),
        below(user_id) AS (
          SELECT user_id FROM cur WHERE manager_user_id = ${managerId}
          UNION
          SELECT cur.user_id FROM cur JOIN below ON cur.manager_user_id = below.user_id
        )
        SELECT user_id FROM below WHERE user_id <> ${managerId}`,
  );
  return rows.rows.map((r: Record<string, unknown>) => r.user_id as string);
}

/** True when `managerId` is above `targetUserId` in today's reporting line (their manager, that manager's manager, ...). */
export async function isAboveInReportingLine(db: Executor, organizationId: string, managerId: string, targetUserId: string): Promise<boolean> {
  if (managerId === targetUserId) return false;
  const rows = await db.execute(
    sql`WITH RECURSIVE cur AS (${currentManagers(organizationId)}),
        above(user_id) AS (
          SELECT manager_user_id FROM cur WHERE user_id = ${targetUserId} AND manager_user_id IS NOT NULL
          UNION
          SELECT cur.manager_user_id FROM cur JOIN above ON cur.user_id = above.user_id WHERE cur.manager_user_id IS NOT NULL
        )
        SELECT 1 FROM above WHERE user_id = ${managerId} LIMIT 1`,
  );
  return rows.rows.length > 0;
}

/** user_ids whose assignment in force today names `managerId` as their manager — i.e. `managerId`'s direct reports. */
export async function directReportUserIds(db: Executor, organizationId: string, managerId: string): Promise<string[]> {
  const rows = await db.execute(
    sql`SELECT user_id FROM (
          SELECT DISTINCT ON (user_id) user_id, manager_user_id FROM employee_assignments
          WHERE organization_id = ${organizationId} AND valid_from <= ${sqlToday(organizationId)}
          ORDER BY user_id, valid_from DESC
        ) current_assignment WHERE manager_user_id = ${managerId}`,
  );
  return rows.rows.map((r: Record<string, unknown>) => r.user_id as string);
}

/**
 * Team Management on one team/project/subproject: an `edit` grant reaching `all` manages any,
 * an `own` grant only those the caller leads or owns (`ownerIds`: lead, owner, parent owner).
 */
export async function canManageItem(db: Executor, organizationId: string, callerId: string, ownerIds: (string | null | undefined)[]): Promise<boolean> {
  const scopes = grantedScopes(await permissionIdsOf(db, organizationId, callerId), 'nav.management', 'edit');
  return scopes.has('all') || (scopes.has('own') && ownerIds.includes(callerId));
}

/** True when the caller may onboard/offboard members on this team: Team Management on it (its lead, or `all`). */
export async function canManageTeamMembers(db: Executor, organizationId: string, teamId: string, callerId: string): Promise<boolean> {
  const rows = await db.execute(
    sql`SELECT lead_user_id FROM teams WHERE id = ${teamId} AND organization_id = ${organizationId} LIMIT 1`,
  );
  if (rows.rows.length === 0) return false;
  return canManageItem(db, organizationId, callerId, [rows.rows[0].lead_user_id as string | null]);
}

/**
 * SQL condition (over `p` = projects) for "`userId` may book time on project p": the project has
 * no teams (project_teams, 070), or the person owns it, or is an active member or the lead of one
 * of its teams.
 */
export function bookableProjectCondition(userId: string): SQL {
  return sql`(NOT EXISTS (SELECT 1 FROM project_teams pt WHERE pt.project_id = p.id)
    OR p.owner_user_id = ${userId}
    OR EXISTS (
      SELECT 1 FROM project_teams pt JOIN teams t ON t.id = pt.team_id
      WHERE pt.project_id = p.id AND (t.lead_user_id = ${userId} OR EXISTS (
        SELECT 1 FROM team_members tm JOIN organization_memberships m ON m.id = tm.membership_id
        WHERE tm.team_id = t.id AND m.user_id = ${userId} AND m.status = 'active'))))`;
}

/**
 * Whether `userId` may book project time on this project (and subproject): both belong to the
 * organization, the subproject to the project, and the project is open to the person
 * (`bookableProjectCondition`). Returns the refusal as an error code, or null when allowed.
 * No project at all is always allowed (hours without a project).
 */
export async function projectBookingError(
  db: Executor,
  organizationId: string,
  userId: string,
  projectId: string | null | undefined,
  subprojectId?: string | null,
): Promise<string | null> {
  if (!projectId) return subprojectId ? 'unknown-project' : null;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuid.test(projectId) || (subprojectId && !uuid.test(subprojectId))) return 'unknown-project';
  const rows = await db.execute(
    sql`SELECT ${bookableProjectCondition(userId)} AS bookable,
          ${subprojectId ? sql`EXISTS (SELECT 1 FROM subprojects s WHERE s.id = ${subprojectId}::uuid AND s.project_id = p.id)` : sql`TRUE`} AS sub_ok,
          ${subprojectId ? sql`EXISTS (SELECT 1 FROM subprojects s WHERE s.id = ${subprojectId}::uuid AND s.closed_at IS NOT NULL)` : sql`FALSE`} AS sub_closed
        FROM projects p WHERE p.id = ${projectId}::uuid AND p.organization_id = ${organizationId}`,
  );
  const row = rows.rows[0] as { bookable: boolean; sub_ok: boolean; sub_closed: boolean } | undefined;
  if (!row || !row.sub_ok) return 'unknown-project';
  // Closed for booking (e.g. its case archived): nothing new goes on it.
  if (row.sub_closed) return 'subproject-closed';
  return row.bookable ? null : 'project-not-allowed';
}

/**
 * A local calendar day for the lock checks: a 'YYYY-MM-DD' date as it is, a timestamp as its date
 * in the person's time zone (`users.timezone`, else UTC), so 00:30 on the 1st is in the new month.
 */
function lockDay(userId: string, value: string): SQL {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return sql`${value}::date`;
  return sql`(${value}::timestamptz AT TIME ZONE coalesce((SELECT timezone FROM users WHERE id = ${userId}), 'UTC'))::date`;
}

/**
 * The first and last local day of `from` .. `until` (exclusive end: a session ending at 00:00 does
 * not reach into that day). Without `until`, or with an end not after the start, only `from`'s day.
 */
function lockDays(userId: string, from: string, until?: string | null): { first: SQL; last: SQL } {
  const first = lockDay(userId, from);
  const end = until ? Date.parse(until) : NaN;
  if (Number.isNaN(end) || end <= Date.parse(from)) return { first, last: first };
  return { first, last: lockDay(userId, new Date(end - 1).toISOString()) };
}

/**
 * True when `dateOrTimestamp` (through `until`, for a session running past midnight) touches a
 * submitted/approved working-time timesheet month of this user: the single gate the work-time and
 * absence handlers call before touching an entry. `rejected`/`open` periods are NOT locked (an
 * employee fixing a rejected month must be able to edit again).
 */
export async function isPeriodLocked(
  db: Executor,
  organizationId: string,
  userId: string,
  dateOrTimestamp: string,
  until?: string | null,
): Promise<boolean> {
  const { first, last } = lockDays(userId, dateOrTimestamp, until);
  // A closed year (year-end closing, balance_years) locks every month of it too.
  const rows = await db.execute(
    sql`SELECT 1 FROM timesheet_periods
        WHERE organization_id = ${organizationId} AND user_id = ${userId}
          AND status IN ('submitted', 'approved')
          AND period_start <= ${last} AND period_end > ${first}
        UNION ALL
        SELECT 1 FROM balance_years
        WHERE organization_id = ${organizationId} AND user_id = ${userId}
          AND year BETWEEN extract(year FROM ${first})::int AND extract(year FROM ${last})::int
        LIMIT 1`,
  );
  return rows.rows.length > 0;
}

/**
 * The same lock as isPeriodLocked, as an SQL condition over a row's own columns (a list marks its locked entries in one
 * query): the local days from `start` to `end` (exclusive; none = `start`'s day) touch a submitted/approved
 * working-time month or a closed year of that person.
 */
export function periodLockedSql(organizationIdArg: SQL | AnyColumn, userIdArg: SQL | AnyColumn, start: SQL | AnyColumn, end: SQL | AnyColumn): SQL<boolean> {
  // In a fragment of their own: a column put straight into a select's field is written without its table, and inside
  // the subqueries below `"organization_id"` / `"user_id"` would then name timesheet_periods' and balance_years' own
  // columns (always equal: every person's closed month would lock everyone's sessions).
  const organizationId = sql`${organizationIdArg}`;
  const userId = sql`${userIdArg}`;
  const tz = sql`coalesce((SELECT timezone FROM users WHERE id = ${userId}), 'UTC')`;
  const first = sql`(${start} AT TIME ZONE ${tz})::date`;
  const last = sql`((CASE WHEN ${end} > ${start} THEN ${end} - interval '1 microsecond' ELSE ${start} END) AT TIME ZONE ${tz})::date`;
  return sql<boolean>`(EXISTS (SELECT 1 FROM timesheet_periods tp
      WHERE tp.organization_id = ${organizationId} AND tp.user_id = ${userId} AND tp.status IN ('submitted', 'approved')
        AND tp.period_start <= ${last} AND tp.period_end > ${first})
    OR EXISTS (SELECT 1 FROM balance_years by_
      WHERE by_.organization_id = ${organizationId} AND by_.user_id = ${userId}
        AND by_.year BETWEEN extract(year FROM ${first})::int AND extract(year FROM ${last})::int))`;
}

/** True when the person's year is closed (year-end closing, `balance_years`): nothing in it changes until it is reopened. */
export async function isYearClosed(db: Executor, organizationId: string, userId: string, year: number): Promise<boolean> {
  const rows = await db.execute(
    sql`SELECT 1 FROM balance_years WHERE organization_id = ${organizationId} AND user_id = ${userId} AND year = ${year} LIMIT 1`,
  );
  return rows.rows.length > 0;
}

/**
 * True when project time from `dateOrTimestamp` (through `until`) on this project touches a
 * submitted/approved project month (project timesheet) of this user. No project never locks.
 */
export async function isProjectPeriodLocked(
  db: Executor,
  organizationId: string,
  userId: string,
  projectId: string | null | undefined,
  dateOrTimestamp: string,
  until?: string | null,
): Promise<boolean> {
  if (!projectId) return false;
  const { first, last } = lockDays(userId, dateOrTimestamp, until);
  const rows = await db.execute(
    sql`SELECT 1 FROM project_time_periods
        WHERE organization_id = ${organizationId} AND user_id = ${userId} AND project_id = ${projectId}
          AND status IN ('submitted', 'approved')
          AND period_start <= ${last} AND period_end > ${first}
        LIMIT 1`,
  );
  return rows.rows.length > 0;
}

// ---------------------------------------------------------------------------------------------
// Permissions (packages/shared/src/permissions.ts): `<object>:<action>:<scope>` ids held via
// membership_roles -> role_permissions. An organization's own copy of a role carries its own
// rows, so this is a plain join; `owner` holds OWNER_PERMISSIONS and nothing else, without rows.

/** The caller's permission ids in this organization, merged across all their active roles. */
export async function permissionIdsOf(db: Executor, organizationId: string, userId: string): Promise<Set<string>> {
  // A copy, so a caller that changes its set does not change the cached one.
  return new Set(await cachedAccess(db, `permissions:${organizationId}:${userId}`, () => loadPermissionIdsOf(db, organizationId, userId)));
}

async function loadPermissionIdsOf(db: Executor, organizationId: string, userId: string): Promise<Set<string>> {
  // The Admin organization: its members hold the Super Admin pages and nothing else, whatever any role says.
  if (organizationId === OPERATOR_ORG_ID) return new Set((await isOperator(db, userId)) ? [OPERATOR_PERMISSION] : []);
  const rows = await db.execute(
    sql`SELECT r.name, rp.permission_id, o.settings -> 'modules' AS modules,
          (SELECT jsonb_agg(l.module_id) FROM organization_licenses l
            WHERE l.organization_id = o.id AND (l.valid_until IS NULL OR l.valid_until >= (now() AT TIME ZONE 'Europe/Zurich')::date)) AS licenses, -- real time: licenses are contracts in real time
          (SELECT jsonb_agg(l.module_id) FROM organization_licenses l
            WHERE l.organization_id = o.id AND l.valid_until < (now() AT TIME ZONE 'Europe/Zurich')::date) AS lapsed, -- real time: licenses are contracts in real time
          (SELECT count(*)::int FROM organization_memberships am WHERE am.organization_id = o.id AND am.status = 'active') AS active_members,
          -- 'core' = seats.ts CORE_LICENSE (written here, so the query's parameters stay the organization and the person)
          EXISTS (SELECT 1 FROM organization_licenses cl WHERE cl.organization_id = o.id AND cl.module_id = 'core'
            AND (cl.valid_until IS NULL OR cl.valid_until >= (now() AT TIME ZONE 'Europe/Zurich')::date)) AS core_licensed -- real time: licenses are contracts in real time
        FROM organization_memberships m
        JOIN organizations o ON o.id = m.organization_id
        JOIN membership_roles mr ON mr.membership_id = m.id
        JOIN roles r ON r.id = mr.role_id
        LEFT JOIN role_permissions rp ON rp.role_id = r.id
        WHERE m.organization_id = ${organizationId} AND m.user_id = ${userId} AND m.status = 'active'`,
  );
  const list = rows.rows as { name: string; permission_id: string | null; modules?: unknown; licenses?: unknown; lapsed?: unknown; active_members?: number; core_licensed?: boolean }[];
  // A module the organization switched off takes its navbar entries' permissions with it (modules.ts); one whose
  // license ended keeps them for seeing only.
  const first = list[0];
  const ids = withoutDisabledModules(mergePermissionRows(list), resolveModules(first?.modules, first?.licenses, first?.lapsed));
  const writable = withReadOnlyModules(ids, readOnlyModules(first?.modules, first?.licenses, first?.lapsed));
  // A hosted instance's free test (HOSTED_SEAT_LIMIT, seats.ts): more people than that without the `core` license
  // reads only, but stamps and records its own time.
  const limit = seatLimit();
  return limit !== null && Number(first?.active_members ?? 0) > limit && first?.core_licensed !== true ? withSeatReadOnly(writable) : writable;
}

/**
 * Folds `(role name, permission id)` rows into one set; an `owner` row means ownerPermissions() only (OWNER_PERMISSIONS and
 * what plugins' objects give the owner).
 * Only catalogue ids count: grants on objects nobody registered (a plugin that is not installed,
 * legacy ids like `data:read`) stay in the database but grant nothing.
 */
export function mergePermissionRows(rows: { name: string; permission_id: string | null }[]): Set<string> {
  const catalogue = new Set(allPermissionIds());
  const ids = new Set<string>(rows.some((r) => r.name === 'owner') ? ownerPermissions() : []);
  for (const r of rows) {
    if (r.name === 'owner' || !r.permission_id || !catalogue.has(r.permission_id)) continue;
    if (!OWNER_ONLY_OBJECTS.includes(r.permission_id.split(':')[0])) ids.add(r.permission_id);
  }
  return ids;
}

/** True when `a` and `b` share a team in this organization, as members or as its lead. */
async function sharesTeam(db: Executor, organizationId: string, a: string, b: string): Promise<boolean> {
  const rows = await db.execute(
    sql`WITH people AS (
          SELECT t.id AS team_id, m.user_id FROM teams t
            JOIN team_members tm ON tm.team_id = t.id
            JOIN organization_memberships m ON m.id = tm.membership_id
            WHERE t.organization_id = ${organizationId} AND m.organization_id = t.organization_id AND m.status = 'active'
          UNION
          SELECT t.id, t.lead_user_id FROM teams t
            JOIN organization_memberships lm ON lm.organization_id = t.organization_id AND lm.user_id = t.lead_user_id AND lm.status = 'active'
            WHERE t.organization_id = ${organizationId}
        )
        SELECT 1 FROM people x JOIN people y ON y.team_id = x.team_id
        WHERE x.user_id = ${a} AND y.user_id = ${b} LIMIT 1`,
  );
  return rows.rows.length > 0;
}

/** user_ids sharing a team with `userId` in this organization (including `userId` if they are in one). */
async function teammateUserIds(db: Executor, organizationId: string, userId: string): Promise<string[]> {
  const rows = await db.execute(
    sql`WITH people AS (
          SELECT t.id AS team_id, m.user_id FROM teams t
            JOIN team_members tm ON tm.team_id = t.id
            JOIN organization_memberships m ON m.id = tm.membership_id
            WHERE t.organization_id = ${organizationId} AND m.organization_id = t.organization_id AND m.status = 'active'
          UNION
          SELECT t.id, t.lead_user_id FROM teams t
            JOIN organization_memberships lm ON lm.organization_id = t.organization_id AND lm.user_id = t.lead_user_id AND lm.status = 'active'
            WHERE t.organization_id = ${organizationId}
        )
        SELECT DISTINCT y.user_id FROM people x JOIN people y ON y.team_id = x.team_id
        WHERE x.user_id = ${userId}`,
  );
  return rows.rows.map((r: Record<string, unknown>) => r.user_id as string);
}

async function isActiveMember(db: Executor, organizationId: string, userId: string): Promise<boolean> {
  const rows = await db.execute(
    sql`SELECT 1 FROM organization_memberships WHERE organization_id = ${organizationId} AND user_id = ${userId} AND status = 'active' LIMIT 1`,
  );
  return rows.rows.length > 0;
}

/** Whether `scopes` cover `targetUserId`; only runs the queries the scopes need. */
async function coversTarget(db: Executor, organizationId: string, callerId: string, targetUserId: string, scopes: Set<Scope>): Promise<boolean> {
  const isSelf = targetUserId === callerId;
  if (isSelf && scopes.has('own')) return true;
  const rel = { isSelf, isTeammate: false, isReport: false, isMember: false };
  if (scopes.has('all')) rel.isMember = await isActiveMember(db, organizationId, targetUserId);
  if (!rel.isMember && scopes.has('reports')) rel.isReport = await isManagerOf(db, organizationId, callerId, targetUserId);
  if (!rel.isMember && !rel.isReport && scopes.has('team')) rel.isTeammate = await sharesTeam(db, organizationId, callerId, targetUserId);
  return scopesCover(scopes, rel);
}

/**
 * True when the caller may `action` (`see` / `edit`) `object` (a navbar entry or UI section) —
 * for `targetUserId`'s data when given, otherwise at all (e.g. to show a navbar entry).
 * A section also needs its parent navbar entry: My data for the caller's own data, the
 * Users page for anyone else's.
 */
export async function can(
  db: Executor,
  organizationId: string,
  callerId: string,
  object: string,
  action: Action,
  targetUserId?: string,
  held?: Set<string>,
): Promise<boolean> {
  const ids = held ?? (await permissionIdsOf(db, organizationId, callerId));
  const parent = sectionParent(object, targetUserId === undefined || targetUserId === callerId);
  if (parent && !(await can(db, organizationId, callerId, parent, 'see', targetUserId, ids))) return false;
  const scopes = grantedScopes(ids, object, action);
  if (scopes.size === 0) return false;
  if (targetUserId === undefined) return true;
  return coversTarget(db, organizationId, callerId, targetUserId, scopes);
}

/**
 * Whose data the caller may `action` on `object`: `'all'`, or the set of user ids their
 * grants cover (for list endpoints, instead of calling `can()` per person). For a section,
 * the parent navbar entries narrow the result the same way `can()` does.
 */
export async function visibleUserIds(
  db: Executor,
  organizationId: string,
  callerId: string,
  object: string,
  action: Action,
  held?: Set<string>,
): Promise<'all' | Set<string>> {
  const ids = held ?? (await permissionIdsOf(db, organizationId, callerId));
  const own = await scopedUserIds(db, organizationId, callerId, grantedScopes(ids, object, action));
  const ownParent = sectionParent(object, true);
  const othersParent = sectionParent(object, false);
  if (!ownParent || !othersParent) return own;
  // Own data needs the "own" parent, everyone else's the "others" parent.
  const selfAllowed = (await can(db, organizationId, callerId, ownParent, 'see', callerId, ids)) && hasUser(own, callerId);
  const others = intersect(own, await scopedUserIds(db, organizationId, callerId, grantedScopes(ids, othersParent, 'see')));
  if (others !== 'all') {
    others.delete(callerId);
    if (selfAllowed) others.add(callerId);
    return others;
  }
  if (selfAllowed) return 'all';
  // Everyone but the caller: spell out the members.
  const rows = await db.execute(
    sql`SELECT user_id FROM organization_memberships WHERE organization_id = ${organizationId} AND status = 'active' AND user_id <> ${callerId}`,
  );
  return new Set(rows.rows.map((r: Record<string, unknown>) => r.user_id as string));
}

async function scopedUserIds(db: Executor, organizationId: string, callerId: string, scopes: Set<Scope>): Promise<'all' | Set<string>> {
  if (scopes.has('all')) return 'all';
  const out = new Set<string>();
  if (scopes.has('own')) out.add(callerId);
  if (scopes.has('reports')) for (const id of await directReportUserIds(db, organizationId, callerId)) out.add(id);
  if (scopes.has('team')) for (const id of await teammateUserIds(db, organizationId, callerId)) out.add(id);
  return out;
}

function hasUser(set: 'all' | Set<string>, userId: string): boolean {
  return set === 'all' || set.has(userId);
}

function intersect(a: 'all' | Set<string>, b: 'all' | Set<string>): 'all' | Set<string> {
  if (a === 'all') return b === 'all' ? 'all' : new Set(b);
  if (b === 'all') return new Set(a);
  return new Set([...a].filter((id) => b.has(id)));
}

// ---------------------------------------------------------------------------------------------
// People's data on a page (project time, absences, expenses, ...). Two rules combine:
// - the reporting line: everyone above a person (their manager, that manager's manager, ... up the
//   chain) always sees their data, whatever role they hold; only the direct manager also edits,
//   approves and reopens (approvals route there);
// - permissions: a `see` grant on the page's object reaching that person (e.g. admin `all`).

/** Self, anyone above the target in the reporting line, or a `see` grant on `object` covering the target. */
export async function canSeeUserData(db: Executor, organizationId: string, callerId: string, object: string, targetUserId: string): Promise<boolean> {
  if (targetUserId === callerId) return true;
  if (await isAboveInReportingLine(db, organizationId, callerId, targetUserId)) return true;
  return can(db, organizationId, callerId, object, 'see', targetUserId);
}

/**
 * Who may change a person's time records (work time, project time) and reopen their months:
 * the person themselves, their designated manager, or an `edit` grant on `object` beyond `own`
 * covering them (HR: `all`). Period locks are checked separately.
 */
export async function canEditUserData(db: Executor, organizationId: string, callerId: string, object: string, targetUserId: string): Promise<boolean> {
  if (targetUserId === callerId) return true;
  if (await isManagerOf(db, organizationId, callerId, targetUserId)) return true;
  return canEditBeyondOwn(db, organizationId, callerId, object, targetUserId);
}

/** Whose time records the caller may change (`canEditUserData` for a list): `'all'`, or self + direct reports + grants beyond own. */
export async function editableUserIds(db: Executor, organizationId: string, callerId: string, object: string): Promise<'all' | Set<string>> {
  const ids = await permissionIdsOf(db, organizationId, callerId);
  const beyond = new Set([...ids].filter((id) => id !== `${object}:edit:own`));
  const granted = await visibleUserIds(db, organizationId, callerId, object, 'edit', beyond);
  if (granted === 'all') return 'all';
  const out = new Set(granted);
  out.add(callerId);
  for (const id of await directReportUserIds(db, organizationId, callerId)) out.add(id);
  return out;
}

/** True when the caller's `action` grants on `object` reach everyone in the organization. */
export async function reachesAll(db: Executor, organizationId: string, callerId: string, object: string, action: Action = 'see'): Promise<boolean> {
  const ids = await permissionIdsOf(db, organizationId, callerId);
  return grantedScopes(ids, object, action).has('all');
}

/** Whose data a list shows when no person is asked for: everyone, or self + the whole reporting line below + whoever the grants cover. */
export async function listableUserIds(db: Executor, organizationId: string, callerId: string, object: string): Promise<'all' | string[]> {
  const granted = await visibleUserIds(db, organizationId, callerId, object, 'see');
  if (granted === 'all') return 'all';
  const ids = new Set(granted);
  ids.add(callerId);
  for (const id of await reportingLineUserIds(db, organizationId, callerId)) ids.add(id);
  return [...ids];
}

/**
 * An override on someone else's data: an `edit` grant on `object` covering the target that goes
 * beyond `own` (e.g. admin `all`). Everyone's `own` grant is ignored, so a member does not
 * gain admin-only actions on their own records; and the caller's own records are never covered
 * (four eyes: nobody books their own balances, approves their own month, sets their own manager).
 */
export async function canEditBeyondOwn(db: Executor, organizationId: string, callerId: string, object: string, targetUserId: string): Promise<boolean> {
  if (targetUserId === callerId) return false;
  const ids = await permissionIdsOf(db, organizationId, callerId);
  const beyond = new Set([...ids].filter((id) => id !== `${object}:edit:own`));
  return can(db, organizationId, callerId, object, 'edit', targetUserId, beyond);
}
