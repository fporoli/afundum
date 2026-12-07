/**
 * The organizations' isolation on a migrated and seeded database (CI after `db:seed`; `npm run db:checkisolation`):
 * - the role Row-Level Security applies to (`app_tenant`, DbService.withOrg) may use every schema of the instance's
 *   tables and every table in them (a plugin's own schema too: handlers inside withOrg reach them through hooks);
 * - every table with RLS has a policy for that role, and as that role with one organization's context it sees that
 *   organization's rows and none of another's, and without a context none at all;
 * - every organization's roles that come from a template (the core's, roles.json) hold grants: the seed's roles get
 *   them from the templates (`npm run db:templates`), a role without any lets nobody do anything.
 * Exits 1 with every problem listed.
 */
import { Pool, type PoolClient } from 'pg';
import { OPERATOR_ORG_ID } from '@apensum/shared/operator';

const ROLE = 'app_tenant';
/** Roles every organization has from the core's templates and that hold grants (owner holds its own without rows). */
const GRANTED_ROLES = ['admin', 'billing_admin', 'developer', 'guest', 'hr', 'manager', 'member'];

async function inTenant<T>(client: PoolClient, orgId: string | null, fn: () => Promise<T>): Promise<T> {
  await client.query('BEGIN');
  try {
    await client.query(`SET LOCAL ROLE ${ROLE}`);
    if (orgId) await client.query(`SELECT set_config('app.org_id', $1, true)`, [orgId]);
    return await fn();
  } finally {
    await client.query('ROLLBACK');
  }
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('check-isolation: DATABASE_URL is not set');
    process.exit(1);
  }
  const pool = new Pool({ connectionString: url });
  const client = await pool.connect();
  const problems: string[] = [];
  try {
    if (!(await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [ROLE])).rowCount) {
      problems.push(`role ${ROLE} is missing`);
    } else {
      const schemas = (await client.query<{ nspname: string; usable: boolean }>(
        `SELECT nspname, has_schema_privilege($1, oid, 'USAGE') AS usable FROM pg_namespace
         WHERE (nspowner = (SELECT oid FROM pg_roles WHERE rolname = current_user) OR nspname = 'public')
           AND nspname NOT LIKE 'pg\\_%' AND nspname NOT IN ('information_schema', 'auth')`, [ROLE])).rows;
      for (const s of schemas) if (!s.usable) problems.push(`${ROLE} may not use schema ${s.nspname}`);
      const tables = (await client.query<{ name: string; rls: boolean; writable: boolean; org: boolean; policy: boolean }>(
        `SELECT format('%I.%I', n.nspname, c.relname) AS name, c.relrowsecurity AS rls,
                has_table_privilege($1, c.oid, 'SELECT, INSERT, UPDATE, DELETE') AS writable,
                EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'organization_id' AND NOT a.attisdropped) AS org,
                EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND (SELECT oid FROM pg_roles WHERE rolname = $1) = ANY (p.polroles)) AS policy
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE c.relkind = 'r' AND n.nspname = ANY ($2) ORDER BY 1`, [ROLE, schemas.map((s) => s.nspname)])).rows;
      for (const t of tables) if (!t.writable) problems.push(`${ROLE} may not read and write ${t.name}`);
      let checked = 0;
      for (const t of tables.filter((x) => x.rls)) {
        if (!t.policy) { problems.push(`${t.name} has RLS but no policy for ${ROLE}`); continue; }
        if (!t.org) { problems.push(`${t.name} has RLS but no organization_id`); continue; }
        const orgs = (await client.query<{ organization_id: string; n: number }>(
          `SELECT organization_id, count(*)::int AS n FROM ${t.name} WHERE organization_id IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 2`)).rows;
        const none = await inTenant(client, null, async () => (await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${t.name}`)).rows[0].n);
        if (none !== 0) problems.push(`${t.name}: ${none} rows seen without an organization`);
        for (const o of orgs) {
          const seen = await inTenant(client, o.organization_id, async () => (await client.query<{ own: number; other: number }>(
            `SELECT count(*) FILTER (WHERE organization_id = $1)::int AS own, count(*) FILTER (WHERE organization_id IS DISTINCT FROM $1)::int AS other FROM ${t.name}`,
            [o.organization_id])).rows[0]);
          if (seen.other !== 0) problems.push(`${t.name}: organization ${o.organization_id} sees ${seen.other} rows of others`);
          if (seen.own !== o.n) problems.push(`${t.name}: organization ${o.organization_id} sees ${seen.own} of its ${o.n} rows`);
        }
        checked++;
      }
      console.log(`check-isolation: ${schemas.length} schemas, ${tables.length} tables, ${checked} with RLS checked`);
    }
    const empty = (await client.query<{ org: string; role: string }>(
      `SELECT o.name AS org, r.name AS role FROM roles r JOIN organizations o ON o.id = r.organization_id
       WHERE r.name = ANY ($1) AND o.id <> $2::uuid AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id)
       ORDER BY 1, 2`, [GRANTED_ROLES, OPERATOR_ORG_ID])).rows;
    for (const e of empty) problems.push(`${e.org}: role ${e.role} holds no grants`);
  } finally {
    client.release();
    await pool.end();
  }
  if (problems.length) {
    for (const p of problems) console.error(`check-isolation: ${p}`);
    process.exit(1);
  }
  console.log('check-isolation: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
