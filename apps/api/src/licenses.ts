import { sql } from 'drizzle-orm';
import { MODULES, freePlansOf, type ModuleDefinition } from '@apensum/shared/modules';
import type { Executor } from './access';

// Licenses of paid modules (093, organization_licenses): written by the operator's CLI (cli/operator.ts), a trial,
// and a module's free plan (grantFreePlans, 214 `plan`); read here and, for permissions, inside permissionIdsOf's own query.

/** The licensed modules whose license (or trial) ended and that hold no valid one: read only while switched on. */
export async function lapsedLicenses(db: Executor, organizationId: string): Promise<string[]> {
  const rows = await db.execute(
    sql`SELECT module_id FROM organization_licenses
        WHERE organization_id = ${organizationId} AND valid_until < (now() AT TIME ZONE 'Europe/Zurich')::date`, // real time: licenses are contracts in real time
  );
  return (rows.rows as { module_id?: string }[]).map((r) => r.module_id).filter((m): m is string => typeof m === 'string');
}

/** The organization's licenses valid today in Zurich: module id -> last day (inclusive), null = open-ended. */
export async function validLicenses(db: Executor, organizationId: string): Promise<Record<string, string | null>> {
  const rows = await db.execute(
    sql`SELECT module_id, valid_until::text AS valid_until FROM organization_licenses
        WHERE organization_id = ${organizationId}
          AND (valid_until IS NULL OR valid_until >= (now() AT TIME ZONE 'Europe/Zurich')::date)`, // real time: licenses are contracts in real time
  );
  const out: Record<string, string | null> = {};
  for (const r of rows.rows as { module_id?: string; valid_until?: string | null }[]) {
    if (typeof r.module_id === 'string') out[r.module_id] = r.valid_until ?? null;
  }
  return out;
}

/**
 * Gives the licenses of the modules among `modules` that have a free plan (`freePlan`, modules.ts) and that the
 * organization holds no valid license of: open-ended, on that plan. A license that ended (a paid plan not renewed, a
 * trial) falls back to it; a valid one stays as it is. Called when an organization switches such a module on or becomes
 * the kind that keeps it, and hourly for every license that ended (fallBackToFreePlans, job core.freePlans). Returns the modules granted.
 */
export async function grantFreePlans(db: Executor, organizationId: string, modules: readonly string[], catalogue: readonly ModuleDefinition[] = MODULES): Promise<string[]> {
  const granted: string[] = [];
  for (const { module, plan } of freePlansOf(modules, catalogue)) {
    const rows = (await db.execute(sql`INSERT INTO organization_licenses (organization_id, module_id, valid_until, plan)
      VALUES (${organizationId}::uuid, ${module}, NULL, ${plan})
      ON CONFLICT (organization_id, module_id) DO UPDATE SET valid_until = NULL, plan = EXCLUDED.plan, reminded_for = NULL
        WHERE organization_licenses.valid_until < (now() AT TIME ZONE 'Europe/Zurich')::date -- real time: licenses are contracts in real time
      RETURNING module_id`)).rows;
    if (rows.length) granted.push(module);
  }
  return granted;
}

/** Every license of a module with a free plan that ended falls back to that plan (open-ended). Returns how many. */
export async function fallBackToFreePlans(db: Executor, catalogue: readonly ModuleDefinition[] = MODULES): Promise<number> {
  let count = 0;
  for (const { module, plan } of freePlansOf(catalogue.map((m) => m.id), catalogue)) {
    const rows = (await db.execute(sql`UPDATE organization_licenses SET valid_until = NULL, plan = ${plan}, reminded_for = NULL
      WHERE module_id = ${module} AND valid_until < (now() AT TIME ZONE 'Europe/Zurich')::date -- real time: licenses are contracts in real time
      RETURNING organization_id`)).rows;
    count += rows.length;
  }
  return count;
}

/** The plans of the organization's valid licenses: module id -> plan (null = no plan, no limit). */
export async function licensePlans(db: Executor, organizationId: string): Promise<Record<string, string | null>> {
  const rows = (await db.execute(sql`SELECT module_id, plan FROM organization_licenses
    WHERE organization_id = ${organizationId}::uuid
      AND (valid_until IS NULL OR valid_until >= (now() AT TIME ZONE 'Europe/Zurich')::date)`)).rows as { module_id: string; plan: string | null }[]; // real time: licenses are contracts in real time
  return Object.fromEntries(rows.map((r) => [r.module_id, r.plan]));
}

/**
 * The plan of the organization's valid license of a module (organization_licenses.plan): `undefined` without a valid
 * license, `null` a license without a plan (no limit), else the plan's id. A module reads it to set its own limits.
 */
export async function licensePlan(db: Executor, organizationId: string, module: string): Promise<string | null | undefined> {
  const [row] = (await db.execute(sql`SELECT plan FROM organization_licenses
    WHERE organization_id = ${organizationId}::uuid AND module_id = ${module}
      AND (valid_until IS NULL OR valid_until >= (now() AT TIME ZONE 'Europe/Zurich')::date)`)).rows as { plan: string | null }[]; // real time: licenses are contracts in real time
  return row ? row.plan : undefined;
}

