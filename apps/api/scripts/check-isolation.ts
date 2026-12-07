/**
 * The organizations' isolation on a migrated and seeded database (CI after `db:seed`; `npm run db:checkisolation`):
 * - the role Row-Level Security applies to (`app_tenant`, DbService.withOrg) may use every schema of the instance's
 *   tables and every table in them (a plugin's own schema too: handlers inside withOrg reach them through hooks);
 * - every table with an `organization_id` has RLS (the core's changeset 172: `org_isolation(table)`, a plugin's
 *   `org_isolation_schema(schema)`) and a policy for that role that also checks what it writes;
 * - as that role with one organization's context it sees that organization's rows and none of another's, and without a
 *   context none at all; where the policy shares the rows without an organization (`org_isolation(table, true)`:
 *   product news, a starting template), it sees those too, in every context, and elsewhere never;
 * - every table without one whose required foreign key leads to a table with one (a case's documents, a role's
 *   grants) has RLS too (173: `org_isolation_via`), and with one organization's context each row it sees points to a
 *   parent row of that organization (or a shared one), all of them where the parent is never shared;
 * - every organization's roles that come from a template (the core's, roles.json) hold grants: the seed's roles get
 *   them from the templates (`npm run db:templates`), a role without any lets nobody do anything.
 * Exits 1 with every problem listed.
 */
import { Pool, type PoolClient } from 'pg';
import { OPERATOR_ORG_ID } from '@apensum/shared/operator';

const ROLE = 'app_tenant';
/**
 * Tables with an organization_id that get RLS only in a later release (a deploy migrates while the API before it still
 * runs, docs/dev/ENVIRONMENTS.md), and the changeset that brings it. Remove the entry with that changeset.
 */
const PENDING = new Map<string, string>([['public.versions', '175-versions-rls.sql, the release after 174']]);
/**
 * Tables whose rows without an organization are a person's (175: the history of the account and its "My data"): seen by
 * the organizations the person belongs to, and nowhere else. The condition picks those rows; `person` is the person.
 */
const PERSON_ROWS = new Map<string, { where: string; person: string }>([
  ['public.versions', { where: `source_table IN ('users', 'basicdata')`, person: 'source_table_uuid' }],
]);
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

/**
 * A table below one with organization_id: nothing without a context; with one organization's, only rows whose parent is
 * that organization's (or shared), and all of them where the parent is never shared.
 */
async function checkBelow(
  client: PoolClient,
  name: string,
  b: { col: string; parent: string; ref: string; parent_shared: boolean },
  problems: string[],
): Promise<void> {
  const none = await inTenant(client, null, async () => (await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${name}`)).rows[0].n);
  if (none !== 0) problems.push(`${name}: ${none} rows seen without an organization`);
  const orgs = (await client.query<{ organization_id: string; n: number }>(
    `SELECT p.organization_id, count(*)::int AS n FROM ${name} t JOIN ${b.parent} p ON p.${b.ref} = t.${b.col}
     WHERE p.organization_id IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 2`)).rows;
  for (const o of orgs) {
    const refs = await inTenant(client, o.organization_id, async () =>
      (await client.query<{ ref: string }>(`SELECT t.${b.col}::text AS ref FROM ${name} t`)).rows.map((r) => r.ref));
    const foreign = (await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM ${b.parent} p WHERE p.${b.ref}::text = ANY ($1)
         AND p.organization_id IS DISTINCT FROM $2::uuid AND NOT (p.organization_id IS NULL AND $3)`,
      [[...new Set(refs)], o.organization_id, b.parent_shared])).rows[0].n;
    if (foreign !== 0) problems.push(`${name}: organization ${o.organization_id} sees rows of ${foreign} parents of others (${b.parent})`);
    if (!b.parent_shared && refs.length !== o.n) problems.push(`${name}: organization ${o.organization_id} sees ${refs.length} of its ${o.n} rows`);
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
      const tables = (await client.query<{ name: string; rls: boolean; writable: boolean; org: boolean; shared: boolean; policy: boolean; checked: boolean }>(
        `SELECT format('%I.%I', n.nspname, c.relname) AS name, c.relrowsecurity AS rls,
                has_table_privilege($1, c.oid, 'SELECT, INSERT, UPDATE, DELETE') AS writable,
                a.attname IS NOT NULL AS org, EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = n.nspname AND p.tablename = c.relname AND $1 = ANY (p.roles)
                        AND p.qual LIKE '((organization_id IS NULL) OR %') AS shared,
                EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND (SELECT oid FROM pg_roles WHERE rolname = $1) = ANY (p.polroles)) AS policy,
                NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND (SELECT oid FROM pg_roles WHERE rolname = $1) = ANY (p.polroles)
                            AND p.polcmd IN ('*', 'a', 'w') AND p.polwithcheck IS NULL AND p.polqual IS NULL) AS checked
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         LEFT JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'organization_id' AND NOT a.attisdropped
         WHERE c.relkind = 'r' AND n.nspname = ANY ($2) ORDER BY 1`, [ROLE, schemas.map((s) => s.nspname)])).rows;
      for (const t of tables) if (!t.writable) problems.push(`${ROLE} may not read and write ${t.name}`);
      for (const t of tables.filter((x) => x.org && !x.rls)) {
        if (PENDING.has(t.name)) { console.log(`check-isolation: ${t.name} without RLS until ${PENDING.get(t.name)}`); continue; }
        problems.push(`${t.name} has an organization_id but no Row-Level Security: a changeset with SELECT org_isolation('${t.name}'), a plugin's org_isolation_schema('<schema>')`);
      }
      // Tables without organization_id below one that has it: the first required single-column foreign key there.
      const below = new Map((await client.query<{ name: string; col: string; parent: string; ref: string; parent_shared: boolean }>(
        `SELECT DISTINCT ON (c.conrelid) format('%I.%I', cn.nspname, cr.relname) AS name, ca.attname AS col,
                format('%I.%I', pn.nspname, pr.relname) AS parent, pa.attname AS ref,
                EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = pn.nspname AND p.tablename = pr.relname AND $1 = ANY (p.roles)
                        AND p.qual LIKE '((organization_id IS NULL) OR %') AS parent_shared
         FROM pg_constraint c
         JOIN pg_class cr ON cr.oid = c.conrelid JOIN pg_namespace cn ON cn.oid = cr.relnamespace
         JOIN pg_class pr ON pr.oid = c.confrelid JOIN pg_namespace pn ON pn.oid = pr.relnamespace
         JOIN pg_attribute ca ON ca.attrelid = c.conrelid AND ca.attnum = c.conkey[1]
         JOIN pg_attribute pa ON pa.attrelid = c.confrelid AND pa.attnum = c.confkey[1]
         WHERE c.contype = 'f' AND array_length(c.conkey, 1) = 1 AND ca.attnotnull AND c.conrelid <> c.confrelid
           AND cn.nspname = ANY ($2)
           AND NOT EXISTS (SELECT 1 FROM pg_attribute x WHERE x.attrelid = c.conrelid AND x.attname = 'organization_id' AND NOT x.attisdropped)
           AND EXISTS (SELECT 1 FROM pg_attribute x WHERE x.attrelid = c.confrelid AND x.attname = 'organization_id' AND NOT x.attisdropped)
         ORDER BY c.conrelid, ca.attname`, [ROLE, schemas.map((s) => s.nspname)])).rows.map((b) => [b.name, b] as const));
      for (const t of tables.filter((x) => below.has(x.name) && !x.rls)) {
        const b = below.get(t.name)!;
        problems.push(`${t.name} belongs to an organization through ${b.parent} but has no Row-Level Security: a changeset with SELECT org_isolation_via('${t.name}', '${b.col}', '${b.parent}')`);
      }
      let checked = 0;
      for (const t of tables.filter((x) => x.rls)) {
        if (!t.policy) { problems.push(`${t.name} has RLS but no policy for ${ROLE}`); continue; }
        if (!t.org && below.has(t.name)) {
          if (!t.checked) problems.push(`${t.name}: a policy for ${ROLE} lets it write without a check`);
          await checkBelow(client, t.name, below.get(t.name)!, problems);
          checked++;
          continue;
        }
        if (!t.org) { problems.push(`${t.name} has RLS but no organization_id, nor a parent with one`); continue; }
        if (!t.checked) problems.push(`${t.name}: a policy for ${ROLE} lets it write without a check`);
        const shared = t.shared
          ? (await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${t.name} WHERE organization_id IS NULL`)).rows[0].n
          : 0;
        const orgs = (await client.query<{ organization_id: string; n: number }>(
          `SELECT organization_id, count(*)::int AS n FROM ${t.name} WHERE organization_id IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 2`)).rows;
        const none = await inTenant(client, null, async () => (await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${t.name}`)).rows[0].n);
        if (none !== shared) problems.push(`${t.name}: ${none} rows seen without an organization (${shared} shared)`);
        const person = PERSON_ROWS.get(t.name);
        for (const o of orgs) {
          // A person's rows: as many as belong to its members, and only of those.
          const personal = person
            ? (await client.query<{ n: number }>(
                `SELECT count(*)::int AS n FROM ${t.name} t WHERE t.organization_id IS NULL AND ${person.where}
                   AND EXISTS (SELECT 1 FROM organization_memberships m WHERE m.organization_id = $1 AND m.user_id = t.${person.person})`,
                [o.organization_id])).rows[0].n
            : 0;
          const seen = await inTenant(client, o.organization_id, async () => (await client.query<{ own: number; other: number; shared: number }>(
            `SELECT count(*) FILTER (WHERE organization_id = $1)::int AS own,
                    count(*) FILTER (WHERE organization_id <> $1)::int AS other,
                    count(*) FILTER (WHERE organization_id IS NULL)::int AS shared FROM ${t.name}`,
            [o.organization_id])).rows[0]);
          if (seen.other !== 0) problems.push(`${t.name}: organization ${o.organization_id} sees ${seen.other} rows of others`);
          if (seen.own !== o.n) problems.push(`${t.name}: organization ${o.organization_id} sees ${seen.own} of its ${o.n} rows`);
          if (seen.shared !== shared + personal) {
            problems.push(`${t.name}: organization ${o.organization_id} sees ${seen.shared} rows without an organization, not ${shared} shared and ${personal} of its people`);
          }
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
