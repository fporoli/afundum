import { sql } from 'drizzle-orm';
import { can, canManageItem, canSeeUserData } from './access';
import type { Db } from './db.service';
import { registerHistorySource } from './history';

/** Names of an organization's rows of a table, by id (a fixed query per table: nothing from a request in its text). */
function namesOf(query: (orgId: string, ids: string) => ReturnType<typeof sql>) {
  return async (db: Db, orgId: string, ids: readonly string[]) => {
    if (!ids.length) return new Map<string, string>();
    const rows = (await db.execute(query(orgId, `{${ids.join(',')}}`))).rows as { id: string; name: string }[];
    return new Map(rows.map((r) => [r.id, r.name]));
  };
}

/** The core's tables with a history people see (history.ts); a plugin adds its own (ApiPlugin.historySources). */
export function registerCoreHistorySources(): void {
  registerHistorySource({
    table: 'customers',
    fields: [
      'name', 'number', 'category', 'street', 'house_number', 'zip', 'city', 'country', 'email', 'phone', 'website', 'language',
      'vat_number', 'register_number', 'owner_user_id', 'active', 'notes', 'contacts',
    ],
    people: ['owner_user_id'],
    // Whoever sees customers (or picks one for a project), as the customer's own page.
    access: async (db, { orgId, userId, id }) => {
      const here = (await db.execute(sql`SELECT 1 FROM customers WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid`)).rows.length > 0;
      return here && ((await can(db, orgId, userId, 'nav.customers', 'see')) || (await can(db, orgId, userId, 'nav.management', 'edit')));
    },
  });

  registerHistorySource({
    table: 'projects',
    fields: ['name', 'type', 'cost_item', 'owner_user_id', 'customer_id', 'customer_reference', 'customer_contact_id', 'team_ids'],
    people: ['owner_user_id'],
    refs: {
      customer_id: namesOf((orgId, ids) => sql`SELECT id, name FROM customers WHERE organization_id = ${orgId}::uuid AND id = ANY(${ids}::uuid[])`),
      customer_contact_id: namesOf((orgId, ids) => sql`SELECT id, name FROM customer_contacts WHERE organization_id = ${orgId}::uuid AND id = ANY(${ids}::uuid[])`),
      team_ids: namesOf((orgId, ids) => sql`SELECT id, name FROM teams WHERE organization_id = ${orgId}::uuid AND id = ANY(${ids}::uuid[])`),
    },
    // Whoever may change the project (Projects & Teams: one's own, or all).
    access: async (db, { orgId, userId, id }) => {
      const row = (await db.execute(sql`SELECT owner_user_id FROM projects WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid`)).rows[0] as
        { owner_user_id: string | null } | undefined;
      return !!row && (await canManageItem(db, orgId, userId, [row.owner_user_id]));
    },
  });

  // A project time entry (its edit dialog's "last changed" line): for whoever sees the person's project time.
  registerHistorySource({
    table: 'project_times',
    fields: ['project_id', 'subproject_id', 'start_time', 'end_time', 'comment', 'description'],
    refs: {
      project_id: namesOf((orgId, ids) => sql`SELECT id, name FROM projects WHERE organization_id = ${orgId}::uuid AND id = ANY(${ids}::uuid[])`),
      subproject_id: namesOf((orgId, ids) => sql`SELECT s.id, s.name FROM subprojects s JOIN projects p ON p.id = s.project_id
        WHERE p.organization_id = ${orgId}::uuid AND s.id = ANY(${ids}::uuid[])`),
    },
    access: async (db, { orgId, userId, id }) => {
      const row = (await db.execute(sql`SELECT user_id FROM project_times WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid`)).rows[0] as
        { user_id: string } | undefined;
      return !!row && (await canSeeUserData(db, orgId, userId, 'nav.time', row.user_id));
    },
  });
}
