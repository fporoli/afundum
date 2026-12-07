import { sql, type SQL } from 'drizzle-orm';
import type { Db } from './db.service';
import { sqlToday } from './clock';
import { canManageItem, canManageTeamMembers, reachesAll } from './access';

/**
 * Vacation blocks (`absence_blocks`, 176): a period in which people should not take time off, for the organization or
 * one department, team or project. `warn` tells the person and the approver, `approval` adds HR's approval (the absence
 * workflow's fact `blocked`), `block` refuses the request. Only absence types that need approval are affected.
 */
export const BLOCK_SCOPES = ['organization', 'department', 'team', 'project'] as const;
export const BLOCK_MODES = ['warn', 'approval', 'block'] as const;
export type BlockScope = (typeof BLOCK_SCOPES)[number];
export type BlockMode = (typeof BLOCK_MODES)[number];

/** How many days back a booking on a project makes someone one of its people. */
export const PROJECT_BOOKING_DAYS = 90;

export interface AbsenceBlock {
  id: string;
  name: string;
  note: string | null;
  date_start: string;
  date_end: string;
  scope: BlockScope;
  department_id: string | null;
  team_id: string | null;
  project_id: string | null;
  mode: BlockMode;
  target_name: string | null;
}

/** The strictest mode among blocks (block > approval > warn), or null for none. */
export function strictestMode(blocks: readonly { mode: string }[]): BlockMode | null {
  let best: BlockMode | null = null;
  for (const b of blocks) {
    const mode = b.mode as BlockMode;
    if (BLOCK_MODES.indexOf(mode) > (best ? BLOCK_MODES.indexOf(best) : -1)) best = mode;
  }
  return best;
}

/** A block's fields from a request body, checked; an error code when they don't make sense. */
export function parseBlock(body: Record<string, unknown>):
  | { ok: true; value: { name: string; note: string | null; date_start: string; date_end: string; scope: BlockScope; department_id: string | null; team_id: string | null; project_id: string | null; mode: BlockMode } }
  | { ok: false; error: string } {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 120) return { ok: false, error: 'invalid-name' };
  const dateStart = typeof body.dateStart === 'string' ? body.dateStart : '';
  const dateEnd = typeof body.dateEnd === 'string' ? body.dateEnd : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStart) || !/^\d{4}-\d{2}-\d{2}$/.test(dateEnd) || dateEnd < dateStart) return { ok: false, error: 'invalid-dates' };
  const scope = body.scope as BlockScope;
  if (!BLOCK_SCOPES.includes(scope)) return { ok: false, error: 'invalid-scope' };
  const mode = body.mode as BlockMode;
  if (!BLOCK_MODES.includes(mode)) return { ok: false, error: 'invalid-mode' };
  const target = typeof body.targetId === 'string' && /^[0-9a-f-]{36}$/i.test(body.targetId) ? body.targetId : null;
  if (scope !== 'organization' && !target) return { ok: false, error: 'invalid-scope' };
  const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim() : null;
  return {
    ok: true,
    value: {
      name,
      note,
      date_start: dateStart,
      date_end: dateEnd,
      scope,
      department_id: scope === 'department' ? target : null,
      team_id: scope === 'team' ? target : null,
      project_id: scope === 'project' ? target : null,
      mode,
    },
  };
}

/** The active member, over `om`, is `user`. */
function memberOf(teamId: SQL, user: SQL): SQL {
  return sql`EXISTS (SELECT 1 FROM team_members tm JOIN organization_memberships om ON om.id = tm.membership_id
    WHERE tm.team_id = ${teamId} AND om.user_id = ${user} AND om.status = 'active')`;
}

/**
 * SQL condition (over `b` = absence_blocks) for "the block reaches `user`": everyone for the organization; a department
 * by the person's assignment on the block's first day (their first assignment if it starts later); a team's members and
 * lead; a project's owner, its teams' members and leads, and whoever booked on it in the last PROJECT_BOOKING_DAYS days.
 */
export function blockReaches(user: SQL): SQL {
  return sql`(b.scope = 'organization'
    OR (b.scope = 'department' AND b.department_id = (
      SELECT ea.department_id FROM employee_assignments ea
      WHERE ea.organization_id = b.organization_id AND ea.user_id = ${user}
      ORDER BY (ea.valid_from <= b.date_start) DESC, CASE WHEN ea.valid_from <= b.date_start THEN ea.valid_from END DESC NULLS LAST, ea.valid_from
      LIMIT 1))
    OR (b.scope = 'team' AND (EXISTS (SELECT 1 FROM teams t WHERE t.id = b.team_id AND t.lead_user_id = ${user}) OR ${memberOf(sql`b.team_id`, user)}))
    OR (b.scope = 'project' AND (
      EXISTS (SELECT 1 FROM projects p WHERE p.id = b.project_id AND p.owner_user_id = ${user})
      OR EXISTS (SELECT 1 FROM project_teams ptm JOIN teams t ON t.id = ptm.team_id
        WHERE ptm.project_id = b.project_id AND (t.lead_user_id = ${user} OR ${memberOf(sql`t.id`, user)}))
      OR EXISTS (SELECT 1 FROM project_times pti WHERE pti.organization_id = b.organization_id AND pti.project_id = b.project_id
        AND pti.user_id = ${user} AND pti.start_time >= (LEAST(b.date_start, ${sqlToday(sql`b.organization_id`)}) - ${PROJECT_BOOKING_DAYS}::int)::timestamptz))))`;
}

const COLUMNS = sql`b.id, b.name, b.note, b.date_start::text AS date_start, b.date_end::text AS date_end, b.scope, b.department_id, b.team_id,
  b.project_id, b.mode, COALESCE(d.name, t.name, p.name) AS target_name`;
const TARGETS = sql`LEFT JOIN departments d ON d.id = b.department_id LEFT JOIN teams t ON t.id = b.team_id LEFT JOIN projects p ON p.id = b.project_id`;

/** The blocks overlapping [from, to] that reach this person, strictest first. */
export async function blocksFor(db: Db, orgId: string, userId: string, from: string, to: string): Promise<AbsenceBlock[]> {
  const rows = await db.execute(sql`
    SELECT ${COLUMNS} FROM absence_blocks b ${TARGETS}
    WHERE b.organization_id = ${orgId}::uuid AND b.date_start <= ${to}::date AND b.date_end >= ${from}::date
      AND ${blockReaches(sql`${userId}::uuid`)}
    ORDER BY CASE b.mode WHEN 'block' THEN 0 WHEN 'approval' THEN 1 ELSE 2 END, b.date_start`);
  return rows.rows as unknown as AbsenceBlock[];
}

/** Every block overlapping [from, to], with whom of `userIds` each reaches. */
export async function blocksWithPeople(db: Db, orgId: string, from: string, to: string, userIds: string[]): Promise<(AbsenceBlock & { user_ids: string[] })[]> {
  const rows = await db.execute(sql`
    SELECT ${COLUMNS} FROM absence_blocks b ${TARGETS}
    WHERE b.organization_id = ${orgId}::uuid AND b.date_start <= ${to}::date AND b.date_end >= ${from}::date
    ORDER BY b.date_start, b.name`);
  const blocks = rows.rows as unknown as AbsenceBlock[];
  if (blocks.length === 0) return [];
  const reached = userIds.length
    ? await db.execute(sql`
        SELECT b.id, u.id AS user_id FROM absence_blocks b CROSS JOIN unnest(${sql`ARRAY[${sql.join(userIds.map((id) => sql`${id}::uuid`), sql`, `)}]`}) AS u(id)
        WHERE b.id IN (${sql.join(blocks.map((x) => sql`${x.id}::uuid`), sql`, `)}) AND ${blockReaches(sql`u.id`)}`)
    : { rows: [] };
  const byBlock = new Map<string, string[]>();
  for (const r of reached.rows as { id: string; user_id: string }[]) byBlock.set(r.id, [...(byBlock.get(r.id) ?? []), r.user_id]);
  return blocks.map((b) => ({ ...b, user_ids: byBlock.get(b.id) ?? [] }));
}

/** HR: an `edit` grant on the absences reaching everyone; sets any block. */
export async function editsAllBlocks(db: Db, orgId: string, callerId: string): Promise<boolean> {
  return reachesAll(db, orgId, callerId, 'nav.absences', 'edit');
}

/**
 * Whether the caller may set or change a block of this scope and target: HR any; a department's leader for it; whoever
 * manages a team (Team Management, its lead) for it; whoever manages a project (its owner) for it.
 */
export async function mayEditBlock(db: Db, orgId: string, callerId: string, block: { scope: string; department_id: string | null; team_id: string | null; project_id: string | null }, hr?: boolean): Promise<boolean> {
  if (hr ?? (await editsAllBlocks(db, orgId, callerId))) return true;
  if (block.scope === 'department' && block.department_id) {
    const r = await db.execute(sql`SELECT 1 FROM departments WHERE id = ${block.department_id}::uuid AND organization_id = ${orgId}::uuid AND leader_user_id = ${callerId}::uuid`);
    return r.rows.length > 0;
  }
  if (block.scope === 'team' && block.team_id) return canManageTeamMembers(db, orgId, block.team_id, callerId);
  if (block.scope === 'project' && block.project_id) {
    const r = await db.execute(sql`SELECT owner_user_id FROM projects WHERE id = ${block.project_id}::uuid AND organization_id = ${orgId}::uuid`);
    if (r.rows.length === 0) return false;
    return canManageItem(db, orgId, callerId, [r.rows[0].owner_user_id as string | null]);
  }
  return false;
}

/** Whether the target (department, team or project) belongs to the organization. */
export async function targetInOrg(db: Db, orgId: string, block: { scope: string; department_id: string | null; team_id: string | null; project_id: string | null }): Promise<boolean> {
  if (block.scope === 'organization') return true;
  const table = block.scope === 'department' ? sql`departments` : block.scope === 'team' ? sql`teams` : sql`projects`;
  const id = block.department_id ?? block.team_id ?? block.project_id;
  const r = await db.execute(sql`SELECT 1 FROM ${table} WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid`);
  return r.rows.length > 0;
}
