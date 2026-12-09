import { sql } from 'drizzle-orm';
import { OPERATOR_ORG_ID } from '@apensum/shared/operator';
import { MODULES, seatModules } from '@apensum/shared/modules';
import type { Executor } from './access';

/**
 * Seats on a hosted instance (docs/dev/FEATURES.md "Licenses"): with HOSTED_SEAT_LIMIT (2 on prod, set on the operator's
 * hosted production only) an organization is a free test up to that many active people; beyond it, it needs the
 * license `core` (the operator's, or a 30-day trial taken with one click on Organization settings -> Modules), or the
 * license of a module declared `seats` (a club's `club`: its price covers the accounts). Without
 * the variable (self-hosted, demo, test, dev) there is no limit. With more people than the limit and no valid `core`
 * license the organization is read only, except stamping and one's own time (SEAT_READ_ONLY_KEEPS, permissionIdsOf).
 */

/** The license id of more people than the limit (organization_licenses.module_id; no module of its own). */
export const CORE_LICENSE = 'core';

/** The licenses that lift the limit: `core` and those of the modules declared `seats` (seatModules). */
export function seatLicenseIds(catalogue = MODULES): string[] {
  return [CORE_LICENSE, ...seatModules(catalogue)];
}

/** Whether an organization's valid licenses (their module ids) lift the limit. */
export function liftsSeatLimit(licenses: unknown, catalogue = MODULES): boolean {
  const held = Array.isArray(licenses) ? licenses : [];
  return seatLicenseIds(catalogue).some((id) => held.includes(id));
}

/**
 * What an organization keeps over its limit without a license: stamping and recording one's own (project) time, and
 * its settings, where it orders the license (Organization settings -> Modules).
 */
export const SEAT_READ_ONLY_KEEPS: readonly string[] = ['nav.workTime:edit:own', 'nav.time:edit:own', 'nav.orgSettings:edit:all'];

/** The `core` license as a licensable entry (the operator's Licenses page, trials, orders): only with a limit. */
export function coreLicenseEntry(): { id: string; caption: string } | null {
  return seatLimit() === null ? null : { id: CORE_LICENSE, caption: 'modules.seats' };
}

/** The instance's limit of active people per organization without the `core` license, or null (no limit). */
export function seatLimit(env: NodeJS.ProcessEnv = process.env): number | null {
  const n = Number.parseInt((env.HOSTED_SEAT_LIMIT ?? '').trim(), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export interface SeatState {
  limit: number | null;
  /** Active members. */
  active: number;
  /** Invitations sent and not yet answered (they take a seat once accepted). */
  pending: number;
  /** A valid license that lifts the limit (`core` or a `seats` module's, or a trial of one): no limit. */
  licensed: boolean;
}

export async function seatState(db: Executor, orgId: string): Promise<SeatState> {
  const limit = seatLimit();
  if (limit === null || orgId === OPERATOR_ORG_ID) return { limit: null, active: 0, pending: 0, licensed: true };
  const r = (await db.execute(sql`
    SELECT
      (SELECT count(*)::int FROM organization_memberships WHERE organization_id = ${orgId}::uuid AND status = 'active') AS active,
      (SELECT count(*)::int FROM organization_invitations WHERE organization_id = ${orgId}::uuid AND status = 'pending') AS pending,
      EXISTS (SELECT 1 FROM organization_licenses WHERE organization_id = ${orgId}::uuid AND module_id = ANY(${`{${seatLicenseIds().join(',')}}`}::text[])
        AND (valid_until IS NULL OR valid_until >= (now() AT TIME ZONE 'Europe/Zurich')::date)) AS licensed -- real time: licenses are contracts in real time
  `)).rows[0] as { active: number; pending: number; licensed: boolean };
  return { limit, active: Number(r.active), pending: Number(r.pending), licensed: r.licensed === true };
}

/** Whether `adding` more people fit (`withPending`: invitations sent count too, when inviting). */
export function seatsFit(s: SeatState, adding: number, withPending = false): boolean {
  if (s.limit === null || s.licensed) return true;
  return s.active + (withPending ? s.pending : 0) + adding <= s.limit;
}

/** The refusal when they do not fit: the code the web explains (errors.seat-limit) with the limit. */
export async function seatRefusal(db: Executor, orgId: string, adding = 1, withPending = false): Promise<{ ok: false; error: 'seat-limit'; limit: number } | null> {
  const s = await seatState(db, orgId);
  return seatsFit(s, adding, withPending) ? null : { ok: false, error: 'seat-limit', limit: s.limit ?? 0 };
}

/** Over the limit without a license: every edit grant becomes see, but stamping and one's own time stay. */
export function withSeatReadOnly(ids: Set<string>): Set<string> {
  const out = new Set<string>();
  for (const id of ids) {
    const [object, action, scope] = id.split(':');
    if (action === 'edit' && !SEAT_READ_ONLY_KEEPS.includes(id)) out.add(`${object}:see:${scope}`);
    else out.add(id);
  }
  return out;
}
