import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { drizzle } from 'drizzle-orm/node-postgres';
import { work_times } from '../../apps/api/src/db/schema';
import { periodLockedSql } from '../../apps/api/src/access';

test("a session's lock in a list compares the closed months and years with the session's own organization and person", () => {
  const { sql } = drizzle.mock()
    .select({ id: work_times.id, locked: periodLockedSql(work_times.organization_id, work_times.user_id, work_times.check_in, work_times.check_out) })
    .from(work_times)
    .toSQL();
  // Unqualified, "organization_id" inside the subquery would be timesheet_periods' own column: always equal.
  assert.ok(sql.includes('tp.organization_id = "work_times"."organization_id" AND tp.user_id = "work_times"."user_id"'), sql);
  assert.ok(sql.includes('by_.organization_id = "work_times"."organization_id" AND by_.user_id = "work_times"."user_id"'), sql);
});
