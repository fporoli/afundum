import { pgTable, type AnyPgColumn, index, foreignKey, unique, check, uuid, varchar, boolean, jsonb, text, integer, inet, pgPolicy, timestamp, date, uniqueIndex, numeric, char, time, primaryKey, pgView, pgEnum, customType } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"

const citext = customType<{ data: string }>({
  dataType() {
    return 'citext';
  },
});

export const absence_status = pgEnum("absence_status", ['pending', 'approved', 'rejected'])
export const auth_provider_type = pgEnum("auth_provider_type", ['password', 'google', 'apple', 'github', 'saml_sso', 'oidc', 'passkey'])
export const balance_entry_type = pgEnum("balance_entry_type", ['overtime', 'vacation'])
export const invitation_status = pgEnum("invitation_status", ['pending', 'accepted', 'revoked', 'expired'])
export const membership_status = pgEnum("membership_status", ['active', 'invited', 'suspended'])
export const organization_type = pgEnum("organization_type", ['personal', 'team', 'enterprise'])
export const project_type = pgEnum("project_type", ['internal', 'customer', 'research'])
export const subproject_type = pgEnum("subproject_type", ['phase', 'work_package', 'task'])
export const timesheet_status = pgEnum("timesheet_status", ['open', 'submitted', 'approved', 'rejected'])
export const user_status = pgEnum("user_status", ['active', 'suspended', 'deactivated'])


export const organizations = pgTable("organizations", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	parent_organization_id: uuid(),
	slug: citext("slug").notNull(),
	name: varchar({ length: 100 }).notNull(),
	type: organization_type().default('personal').notNull(),
	avatar_url: varchar({ length: 1024 }),
	created_by_user_id: uuid(),
	is_active: boolean().default(true).notNull(),
	country: varchar({ length: 2 }).default('CH'),
	settings: jsonb().default({}).notNull(),
	enforce_sso: boolean().default(false).notNull(),
	enforce_mfa: boolean().default(false).notNull(),
	allowed_email_domains: text().array().default(sql`'{}'`).notNull(),
	session_duration_minutes: integer().default(1440).notNull(),
	ip_allowlist: inet().array().default(sql`'{}'`).notNull(),
	sso_config: jsonb().default({}).notNull(),
	time_zone: text().default('Europe/Zurich').notNull(),
}, (table) => [
	index("idx_organizations_parent").using("btree", table.parent_organization_id.asc().nullsLast()),
	foreignKey({
			columns: [table.created_by_user_id],
			foreignColumns: [users.id],
			name: "organizations_created_by_user_id_fkey"
		}),
	foreignKey({
			columns: [table.parent_organization_id],
			foreignColumns: [table.id],
			name: "organizations_parent_organization_id_fkey"
		}).onDelete("set null"),
	unique("organizations_slug_key").on(table.slug),
	check("chk_organizations_time_zone", sql`(char_length(time_zone) >= 1) AND (char_length(time_zone) <= 64)`),
]);

export const organization_domains = pgTable("organization_domains", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	domain: citext("domain").notNull(),
	verification_token: varchar({ length: 255 }).notNull(),
	verified_at: timestamp({ withTimezone: true, mode: 'string' }),
	auto_join_enabled: boolean().default(false).notNull(),
}, (table) => [
	index("idx_org_domains_domain").using("btree", table.domain.asc().nullsLast()),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "organization_domains_organization_id_fkey"
		}).onDelete("cascade"),
	unique("uq_org_domain").on(table.domain),
	pgPolicy("organization_domains_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
]);

export const organization_memberships = pgTable("organization_memberships", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	user_id: uuid().notNull(),
	status: membership_status().default('active').notNull(),
	scim_external_id: varchar({ length: 255 }),
	joined_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow(),
	is_active: boolean().default(true).notNull(),
	settings: jsonb().default({}).notNull(),
	exit_at: timestamp({ withTimezone: true, mode: 'string' }),
	start_date: date(),
	probation_until: date(),
	deputy_user_id: uuid(),
	permit_note: jsonb(),
}, (table) => [
	index("idx_memberships_org").using("btree", table.organization_id.asc().nullsLast()),
	index("idx_memberships_scim").using("btree", table.scim_external_id.asc().nullsLast()),
	index("idx_memberships_user").using("btree", table.user_id.asc().nullsLast()),
	foreignKey({
			columns: [table.deputy_user_id],
			foreignColumns: [users.id],
			name: "organization_memberships_deputy_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "organization_memberships_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "organization_memberships_user_id_fkey"
		}).onDelete("cascade"),
	unique("uq_org_user_membership").on(table.organization_id, table.user_id),
	pgPolicy("organization_memberships_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_membership_deputy_not_self", sql`(deputy_user_id IS NULL) OR (deputy_user_id <> user_id)`),
	check("chk_membership_exit_after_joined", sql`(exit_at IS NULL) OR (joined_at IS NULL) OR (exit_at > joined_at)`),
]);

export const permissions = pgTable("permissions", {
	id: varchar({ length: 64 }).primaryKey().notNull(),
	description: varchar({ length: 255 }).notNull(),
});

export const roles = pgTable("roles", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	name: varchar({ length: 64 }).notNull(),
	description: varchar({ length: 255 }),
	is_system_role: boolean().default(false).notNull(),
	settings: jsonb().default({}).notNull(),
	translations: jsonb().default({}).notNull(),
	admin_user_ids: uuid().array().default(sql`'{}'`).notNull(),
}, (table) => [
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "roles_organization_id_fkey"
		}).onDelete("cascade"),
	unique("uq_role_per_org").on(table.organization_id, table.name),
	pgPolicy("roles_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
]);

export const organization_invitations = pgTable("organization_invitations", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	email: citext("email").notNull(),
	role_id: uuid().notNull(),
	token: varchar({ length: 255 }).notNull(),
	invited_by_user_id: uuid().notNull(),
	status: invitation_status().default('pending').notNull(),
	expires_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
}, (table) => [
	index("idx_invitations_email").using("btree", table.email.asc().nullsLast()),
	index("idx_invitations_token").using("btree", table.token.asc().nullsLast()),
	foreignKey({
			columns: [table.invited_by_user_id],
			foreignColumns: [users.id],
			name: "organization_invitations_invited_by_user_id_fkey"
		}),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "organization_invitations_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.role_id],
			foreignColumns: [roles.id],
			name: "organization_invitations_role_id_fkey"
		}),
	unique("organization_invitations_token_key").on(table.token),
	pgPolicy("organization_invitations_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
]);

export const users = pgTable("users", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	email: citext("email").notNull(),
	email_verified_at: timestamp({ withTimezone: true, mode: 'string' }),
	display_name: varchar({ length: 100 }).notNull(),
	avatar_url: varchar({ length: 1024 }),
	locale: varchar({ length: 10 }).default('en').notNull(),
	timezone: varchar({ length: 50 }).default('UTC').notNull(),
	status: user_status().default('active').notNull(),
	first_name: varchar({ length: 100 }),
	middle_name: varchar({ length: 100 }),
	last_name: varchar({ length: 100 }),
	settings: jsonb().default({}).notNull(),
	basicdata: jsonb().default({}).notNull(),
	organization_id: uuid(),
	login: jsonb().default({}).notNull(),
}, (table) => [
	index("idx_users_email").using("btree", table.email.asc().nullsLast()),
	index("idx_users_login_sso").using("gin", sql`((login -> 'sso'::text))`),
	unique("users_organization_email_key").on(table.email, table.organization_id),
	pgPolicy("users_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
]);

export const audit_logs = pgTable("audit_logs", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	actor_user_id: uuid(),
	action: varchar({ length: 128 }).notNull(),
	target_type: varchar({ length: 64 }).notNull(),
	target_id: varchar({ length: 255 }).notNull(),
	metadata: jsonb().default({}).notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("idx_audit_logs_actor").using("btree", table.actor_user_id.asc().nullsLast()),
	index("idx_audit_logs_org_date").using("btree", table.organization_id.asc().nullsLast(), table.created_at.desc().nullsFirst()),
	foreignKey({
			columns: [table.actor_user_id],
			foreignColumns: [users.id],
			name: "audit_logs_actor_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "audit_logs_organization_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("audit_logs_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
]);

export const projects = pgTable("projects", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	name: varchar({ length: 255 }).notNull(),
	owner_user_id: uuid(),
	cost_item: varchar({ length: 255 }),
	type: project_type().default('internal').notNull(),
	customer_id: uuid(),
	customer_reference: text(),
	customer_contact_id: uuid(),
	team_ids: uuid().array().default(sql`'{}'`).notNull(),
}, (table) => [
	index("idx_projects_customer").using("btree", table.customer_id.asc().nullsLast()),
	index("idx_projects_org").using("btree", table.organization_id.asc().nullsLast()),
	foreignKey({
			columns: [table.customer_contact_id],
			foreignColumns: [customer_contacts.id],
			name: "projects_customer_contact_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.customer_id],
			foreignColumns: [customers.id],
			name: "projects_customer_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "projects_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.owner_user_id],
			foreignColumns: [users.id],
			name: "projects_owner_user_id_fkey"
		}).onDelete("set null"),
	pgPolicy("projects_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("projects_customer_reference_check", sql`(customer_reference IS NULL) OR (char_length(customer_reference) <= 70)`),
]);

export const project_times = pgTable("project_times", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	user_id: uuid().notNull(),
	organization_id: uuid().notNull(),
	project_id: uuid(),
	subproject_id: uuid(),
	start_time: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	end_time: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	comment: text(),
	description: text(),
}, (table) => [
	index("idx_project_times_org_start").using("btree", table.organization_id.asc().nullsLast(), table.start_time.asc().nullsLast()),
	index("idx_project_times_project").using("btree", table.project_id.asc().nullsLast()),
	index("idx_project_times_user_start").using("btree", table.user_id.asc().nullsLast(), table.start_time.asc().nullsLast()),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "project_times_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.project_id],
			foreignColumns: [projects.id],
			name: "project_times_project_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.subproject_id],
			foreignColumns: [subprojects.id],
			name: "project_times_subproject_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "project_times_user_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("project_times_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_project_time_order", sql`end_time > start_time`),
]);

export const timesheet_periods = pgTable("timesheet_periods", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	user_id: uuid().notNull(),
	period_start: date().notNull(),
	period_end: date().notNull(),
	status: timesheet_status().default('open').notNull(),
	submitted_at: timestamp({ withTimezone: true, mode: 'string' }),
	reviewed_by_user_id: uuid(),
	reviewed_at: timestamp({ withTimezone: true, mode: 'string' }),
	review_note: text(),
}, (table) => [
	index("idx_timesheet_periods_org_status").using("btree", table.organization_id.asc().nullsLast(), table.status.asc().nullsLast()),
	index("idx_timesheet_periods_user").using("btree", table.user_id.asc().nullsLast(), table.period_start.asc().nullsLast()),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "timesheet_periods_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.reviewed_by_user_id],
			foreignColumns: [users.id],
			name: "timesheet_periods_reviewed_by_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "timesheet_periods_user_id_fkey"
		}).onDelete("cascade"),
	unique("uq_timesheet_period").on(table.organization_id, table.user_id, table.period_start),
	pgPolicy("timesheet_periods_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_timesheet_period_order", sql`period_end > period_start`),
]);

export const workflow_definitions = pgTable("workflow_definitions", {
	workflow_def_id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	name: text().notNull(),
	description: text(),
	steps: jsonb().default([]).notNull(),
	config: jsonb(),
}, (table) => [
	index("idx_workflow_definitions_org").using("btree", table.organization_id.asc().nullsLast()),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "workflow_definitions_organization_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("workflow_definitions_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
]);

export const static_data = pgTable("static_data", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	entity: varchar({ length: 128 }).notNull(),
	entity_uuid: uuid(),
	enum_name: varchar({ length: 128 }).notNull(),
	values: jsonb().default({}).notNull(),
	translation: jsonb().default({}).notNull(),
	organization_id: uuid().notNull(),
	operator_keys: text().array().default(sql`'{}'`).notNull(),
	description: jsonb().default({}).notNull(),
	dialog_width: integer(),
}, (table) => [
	index("idx_static_data_org_entity").using("btree", table.organization_id.asc().nullsLast(), table.entity.asc().nullsLast(), table.enum_name.asc().nullsLast()),
	uniqueIndex("uq_static_data_org_entity_enum").using("btree", table.organization_id.asc().nullsLast(), table.entity.asc().nullsLast(), table.enum_name.asc().nullsLast()),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "static_data_organization_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("static_data_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("static_data_dialog_width_check", sql`(dialog_width >= 320) AND (dialog_width <= 1600)`),
]);

export const versions = pgTable("versions", {
	version_id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	source_table: text().notNull(),
	source_table_uuid: uuid().notNull(),
	version_nr: integer().default(1).notNull(),
	created: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	created_by_user_id: uuid(),
	lastmodified: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	lastmodified_by_user_id: uuid(),
	lastmodified_by_workflow_id: uuid(),
	history: jsonb().default([]).notNull(),
	organization_id: uuid(),
}, (table) => [
	index("idx_versions_organization").using("btree", table.organization_id.asc().nullsLast()),
	uniqueIndex("uq_versions_source_table_record").using("btree", table.source_table.asc().nullsLast(), table.source_table_uuid.asc().nullsLast()),
	foreignKey({
			columns: [table.created_by_user_id],
			foreignColumns: [users.id],
			name: "versions_created_by_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.lastmodified_by_user_id],
			foreignColumns: [users.id],
			name: "versions_lastmodified_by_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "versions_organization_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("versions_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`((organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid) OR ((organization_id IS NULL) AND (source_table = ANY (ARRAY['users'::text, 'basicdata'::text])) AND (EXISTS ( SELECT 1
   FROM organization_memberships m
  WHERE (m.user_id = versions.source_table_uuid)))))`, withCheck: sql`((organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid) OR ((organization_id IS NULL) AND (source_table = ANY (ARRAY['users'::text, 'basicdata'::text])) AND (EXISTS ( SELECT 1
   FROM organization_memberships m
  WHERE (m.user_id = versions.source_table_uuid)))))`  }),
	check("chk_versions_version_nr_positive", sql`version_nr >= 1`),
]);

export const workflows = pgTable("workflows", {
	workflow_id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	workflow_def_id: uuid().notNull(),
	source_table: text().notNull(),
	source_table_uuid: uuid().notNull(),
	workflow_data: jsonb().default({}).notNull(),
	workflow_started: timestamp({ withTimezone: true, mode: 'string' }),
	workflow_finished: timestamp({ withTimezone: true, mode: 'string' }),
	workflow_to_be_finished_until: timestamp({ withTimezone: true, mode: 'string' }),
	step: text(),
	step_status: text(),
	workflow_step_started: timestamp({ withTimezone: true, mode: 'string' }),
	workflow_step_finished: timestamp({ withTimezone: true, mode: 'string' }),
	workflow_step_to_be_finished_until: timestamp({ withTimezone: true, mode: 'string' }),
	assigned_to_user_id: uuid().array(),
	assigned_to_team_id: uuid(),
	notification: jsonb().default({}).notNull(),
	steps: jsonb(),
	organization_id: uuid().notNull(),
}, (table) => [
	index("idx_workflows_def").using("btree", table.workflow_def_id.asc().nullsLast()),
	index("idx_workflows_org").using("btree", table.organization_id.asc().nullsLast(), table.step_status.asc().nullsLast()),
	index("idx_workflows_source").using("btree", table.source_table.asc().nullsLast(), table.source_table_uuid.asc().nullsLast()),
	index("idx_workflows_team").using("btree", table.assigned_to_team_id.asc().nullsLast()),
	foreignKey({
			columns: [table.assigned_to_team_id],
			foreignColumns: [teams.id],
			name: "workflows_assigned_to_team_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "workflows_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.workflow_def_id],
			foreignColumns: [workflow_definitions.workflow_def_id],
			name: "workflows_workflow_def_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("workflows_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_workflows_assignee_required", sql`(assigned_to_user_id IS NOT NULL) OR (assigned_to_team_id IS NOT NULL)`),
]);

export const notifications = pgTable("notifications", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	recipient_user_id: uuid().notNull(),
	type: text().notNull(),
	title: text().notNull(),
	body: text(),
	source_table: text().notNull(),
	source_table_uuid: uuid().notNull(),
	workflow_id: uuid(),
	data: jsonb().default({}).notNull(),
	read_at: timestamp({ withTimezone: true, mode: 'string' }),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("idx_notifications_recipient_created").using("btree", table.recipient_user_id.asc().nullsLast(), table.created_at.desc().nullsFirst()),
	index("idx_notifications_recipient_unread").using("btree", table.recipient_user_id.asc().nullsLast()).where(sql`(read_at IS NULL)`),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "notifications_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.recipient_user_id],
			foreignColumns: [users.id],
			name: "notifications_recipient_user_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.workflow_id],
			foreignColumns: [workflows.workflow_id],
			name: "notifications_workflow_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("notifications_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
]);

export const work_times = pgTable("work_times", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	user_id: uuid().notNull(),
	organization_id: uuid().notNull(),
	check_in: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	check_out: timestamp({ withTimezone: true, mode: 'string' }),
	comment: text(),
	home_office: boolean().default(false).notNull(),
	client_ip: varchar({ length: 64 }),
	late_reason: text(),
}, (table) => [
	index("idx_work_times_org_check_in").using("btree", table.organization_id.asc().nullsLast(), table.check_in.asc().nullsLast()),
	index("idx_work_times_user_check_in").using("btree", table.user_id.asc().nullsLast(), table.check_in.asc().nullsLast()),
	uniqueIndex("uq_work_times_one_open_session").using("btree", table.user_id.asc().nullsLast()).where(sql`(check_out IS NULL)`),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "work_times_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "work_times_user_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("work_times_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_work_time_order", sql`(check_out IS NULL) OR (check_out > check_in)`),
	check("chk_work_times_late_reason", sql`(late_reason IS NULL) OR ((char_length(late_reason) >= 1) AND (char_length(late_reason) <= 500))`),
]);

export const absences = pgTable("absences", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	user_id: uuid().notNull(),
	date_start: date().notNull(),
	date_end: date().notNull(),
	status: absence_status().default('pending').notNull(),
	reviewed_by_user_id: uuid(),
	reviewed_at: timestamp({ withTimezone: true, mode: 'string' }),
	review_note: text(),
	note: text(),
	absence_type: varchar({ length: 64 }).default('vacation').notNull(),
	half_day: boolean().default(false).notNull(),
	document_id: uuid(),
}, (table) => [
	index("idx_absences_org_status").using("btree", table.organization_id.asc().nullsLast(), table.status.asc().nullsLast()),
	index("idx_absences_user").using("btree", table.user_id.asc().nullsLast(), table.date_start.asc().nullsLast()),
	foreignKey({
			columns: [table.document_id],
			foreignColumns: [documents.id],
			name: "absences_document_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "absences_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.reviewed_by_user_id],
			foreignColumns: [users.id],
			name: "absences_reviewed_by_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "absences_user_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("absences_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_absence_half_day_single_day", sql`(NOT half_day) OR (date_start = date_end)`),
	check("chk_absence_order", sql`date_end >= date_start`),
]);

export const documents = pgTable("documents", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	file_name: text().notNull(),
	mime_type: text().notNull(),
	size_bytes: integer().notNull(),
	storage_path: text().notNull(),
	source_table: text(),
	source_table_id: uuid(),
	uploaded_by_user_id: uuid(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	encrypted_key: text(),
	key_id: text(),
}, (table) => [
	index("idx_documents_organization").using("btree", table.organization_id.asc().nullsLast()),
	index("idx_documents_source").using("btree", table.source_table.asc().nullsLast(), table.source_table_id.asc().nullsLast()),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "documents_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.uploaded_by_user_id],
			foreignColumns: [users.id],
			name: "documents_uploaded_by_user_id_fkey"
		}).onDelete("set null"),
	pgPolicy("documents_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_documents_encryption", sql`(encrypted_key IS NULL) = (key_id IS NULL)`),
]);

export const field_config = pgTable("field_config", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	form_id: varchar({ length: 64 }).notNull(),
	field_key: varchar({ length: 64 }).notNull(),
	is_custom: boolean().default(false).notNull(),
	config: jsonb().default({}).notNull(),
}, (table) => [
	uniqueIndex("uq_field_config").using("btree", table.organization_id.asc().nullsLast(), table.form_id.asc().nullsLast(), table.field_key.asc().nullsLast()),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "field_config_organization_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("field_config_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
]);

export const work_time_months = pgTable("work_time_months", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	user_id: uuid().notNull(),
	month: date().notNull(),
	timesheet_period_id: uuid(),
	scheduled_minutes: integer().default(0).notNull(),
	holiday_minutes: integer().default(0).notNull(),
	absence_minutes: jsonb().default({}).notNull(),
	target_minutes: integer().notNull(),
	actual_minutes: integer().notNull(),
	delta_minutes: integer().notNull(),
	vacation_days: numeric({ precision: 6, scale:  2 }).default('0').notNull(),
	closed_by_user_id: uuid(),
	closed_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	legal_overtime_minutes: integer(),
}, (table) => [
	foreignKey({
			columns: [table.closed_by_user_id],
			foreignColumns: [users.id],
			name: "work_time_months_closed_by_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "work_time_months_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.timesheet_period_id],
			foreignColumns: [timesheet_periods.id],
			name: "work_time_months_timesheet_period_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "work_time_months_user_id_fkey"
		}).onDelete("cascade"),
	unique("uq_work_time_months").on(table.organization_id, table.user_id, table.month),
	pgPolicy("work_time_months_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_work_time_months_first", sql`EXTRACT(day FROM month) = (1)::numeric`),
]);

export const org_holidays = pgTable("org_holidays", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	date: date().notNull(),
	name: text(),
	fraction: numeric({ precision: 3, scale:  2 }).default('1').notNull(),
	observed: boolean().default(true).notNull(),
	location_id: uuid(),
}, (table) => [
	uniqueIndex("uq_org_holidays").using("btree", sql`organization_id`, sql`date`, sql`COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)`),
	foreignKey({
			columns: [table.location_id],
			foreignColumns: [locations.id],
			name: "org_holidays_location_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "org_holidays_organization_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("org_holidays_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_org_holidays_fraction", sql`(fraction > (0)::numeric) AND (fraction <= (1)::numeric)`),
]);

export const vacation_entitlements = pgTable("vacation_entitlements", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	user_id: uuid().notNull(),
	year: integer().notNull(),
	days: numeric({ precision: 6, scale:  2 }).notNull(),
	note: text(),
}, (table) => [
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "vacation_entitlements_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "vacation_entitlements_user_id_fkey"
		}).onDelete("cascade"),
	unique("uq_vacation_entitlements").on(table.organization_id, table.user_id, table.year),
	pgPolicy("vacation_entitlements_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_vacation_entitlements_days", sql`(days >= (0)::numeric) AND (days <= (366)::numeric)`),
	check("chk_vacation_entitlements_year", sql`(year >= 2000) AND (year <= 2100)`),
]);

export const project_time_periods = pgTable("project_time_periods", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	user_id: uuid().notNull(),
	project_id: uuid().notNull(),
	period_start: date().notNull(),
	period_end: date().notNull(),
	status: timesheet_status().default('open').notNull(),
	submitted_at: timestamp({ withTimezone: true, mode: 'string' }),
	reviewed_by_user_id: uuid(),
	reviewed_at: timestamp({ withTimezone: true, mode: 'string' }),
	review_note: text(),
}, (table) => [
	index("idx_project_time_periods_project").using("btree", table.project_id.asc().nullsLast(), table.period_start.asc().nullsLast()),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "project_time_periods_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.project_id],
			foreignColumns: [projects.id],
			name: "project_time_periods_project_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.reviewed_by_user_id],
			foreignColumns: [users.id],
			name: "project_time_periods_reviewed_by_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "project_time_periods_user_id_fkey"
		}).onDelete("cascade"),
	unique("uq_project_time_periods").on(table.organization_id, table.user_id, table.project_id, table.period_start),
	pgPolicy("project_time_periods_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_project_time_periods_range", sql`period_end > period_start`),
]);

export const timesheet_documents = pgTable("timesheet_documents", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	user_id: uuid().notNull(),
	document_id: uuid().notNull(),
	timesheet_period_id: uuid(),
	period_start: date().notNull(),
	issued_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	superseded_at: timestamp({ withTimezone: true, mode: 'string' }),
	kind: text().notNull(),
}, (table) => [
	index("idx_timesheet_documents_user").using("btree", table.organization_id.asc().nullsLast(), table.user_id.asc().nullsLast()),
	uniqueIndex("uq_timesheet_documents_current_project").using("btree", table.organization_id.asc().nullsLast(), table.user_id.asc().nullsLast(), table.period_start.asc().nullsLast()).where(sql`((superseded_at IS NULL) AND (kind = 'project_timesheet'::text))`),
	uniqueIndex("uq_timesheet_documents_current_ts").using("btree", table.timesheet_period_id.asc().nullsLast()).where(sql`((superseded_at IS NULL) AND (timesheet_period_id IS NOT NULL))`),
	foreignKey({
			columns: [table.document_id],
			foreignColumns: [documents.id],
			name: "timesheet_documents_document_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "timesheet_documents_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.timesheet_period_id],
			foreignColumns: [timesheet_periods.id],
			name: "timesheet_documents_timesheet_period_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "timesheet_documents_user_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("timesheet_documents_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_timesheet_documents_kind", sql`((kind = 'timesheet'::text) AND (timesheet_period_id IS NOT NULL)) OR ((kind = 'project_timesheet'::text) AND (timesheet_period_id IS NULL))`),
]);

export const flow_messages = pgTable("flow_messages", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	flow_id: uuid().notNull(),
	author_user_id: uuid(),
	kind: text().default('message').notNull(),
	body: text(),
	data: jsonb().default({}).notNull(),
	posted_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("idx_flow_messages_flow").using("btree", table.flow_id.asc().nullsLast(), table.posted_at.asc().nullsLast()),
	foreignKey({
			columns: [table.author_user_id],
			foreignColumns: [users.id],
			name: "flow_messages_author_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.flow_id],
			foreignColumns: [flows.id],
			name: "flow_messages_flow_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("flow_messages_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(EXISTS ( SELECT 1
   FROM flows p
  WHERE (p.id = flow_messages.flow_id)))`, withCheck: sql`(EXISTS ( SELECT 1
   FROM flows p
  WHERE (p.id = flow_messages.flow_id)))`  }),
	check("chk_flow_messages_kind", sql`kind = ANY (ARRAY['message'::text, 'event'::text])`),
]);

export const saved_reports = pgTable("saved_reports", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	owner_user_id: uuid().notNull(),
	name: text().notNull(),
	report_id: text().notNull(),
	settings: jsonb().default({}).notNull(),
	shared_roles: text().array().default(sql`'{}'`).notNull(),
}, (table) => [
	index("idx_saved_reports_org").using("btree", table.organization_id.asc().nullsLast(), table.owner_user_id.asc().nullsLast()),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "saved_reports_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.owner_user_id],
			foreignColumns: [users.id],
			name: "saved_reports_owner_user_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("saved_reports_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_saved_reports_name", sql`(length(btrim(name)) >= 1) AND (length(btrim(name)) <= 120)`),
]);

export const report_schedules = pgTable("report_schedules", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	saved_report_id: uuid().notNull(),
	frequency: text().notNull(),
	weekday: integer(),
	month_day: integer(),
	hour: integer().default(6).notNull(),
	time_zone: text().notNull(),
	format: text().default('pdf').notNull(),
	recipient_user_ids: uuid().array().default(sql`'{}'`).notNull(),
	is_active: boolean().default(true).notNull(),
	next_run_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	last_run_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	index("idx_report_schedules_due").using("btree", table.next_run_at.asc().nullsLast()).where(sql`is_active`),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "report_schedules_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.saved_report_id],
			foreignColumns: [saved_reports.id],
			name: "report_schedules_saved_report_id_fkey"
		}).onDelete("cascade"),
	unique("report_schedules_saved_report_id_key").on(table.saved_report_id),
	pgPolicy("report_schedules_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_report_schedules_format", sql`format = ANY (ARRAY['pdf'::text, 'xlsx'::text])`),
	check("chk_report_schedules_frequency", sql`((frequency = 'weekly'::text) AND ((weekday >= 1) AND (weekday <= 7))) OR ((frequency = 'monthly'::text) AND ((month_day >= 1) AND (month_day <= 28)))`),
	check("chk_report_schedules_hour", sql`(hour >= 0) AND (hour <= 23)`),
]);

export const exchange_rates = pgTable("exchange_rates", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	currency: char({ length: 3 }).notNull(),
	target_currency: char({ length: 3 }).notNull(),
	valid_from: date().notNull(),
	rate: numeric({ precision: 18, scale:  8 }).notNull(),
}, (table) => [
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "exchange_rates_organization_id_fkey"
		}).onDelete("cascade"),
	unique("uq_exchange_rates").on(table.organization_id, table.currency, table.target_currency, table.valid_from),
	pgPolicy("exchange_rates_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_exchange_rates_currency", sql`currency ~ '^[A-Z]{3}$'::text`),
	check("chk_exchange_rates_rate", sql`rate > (0)::numeric`),
	check("chk_exchange_rates_target", sql`(target_currency ~ '^[A-Z]{3}$'::text) AND (target_currency <> currency)`),
]);

export const news_posts = pgTable("news_posts", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid(),
	author_user_id: uuid(),
	texts: jsonb().notNull(),
	require_ack: boolean().default(false).notNull(),
	published_at: timestamp({ withTimezone: true, mode: 'string' }),
	is_public: boolean().default(false).notNull(),
	department_ids: uuid().array().default(sql`'{}'`).notNull(),
	on_website: boolean().default(false).notNull(),
}, (table) => [
	index("idx_news_posts_org").using("btree", table.organization_id.asc().nullsLast(), table.published_at.desc().nullsFirst()),
	index("idx_news_posts_product").using("btree", table.published_at.desc().nullsFirst()).where(sql`(organization_id IS NULL)`),
	index("idx_news_posts_public").using("btree", table.published_at.desc().nullsFirst()).where(sql`is_public`),
	foreignKey({
			columns: [table.author_user_id],
			foreignColumns: [users.id],
			name: "news_posts_author_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "news_posts_organization_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("news_posts_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`((organization_id IS NULL) OR (organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid))`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_news_posts_public", sql`(organization_id IS NULL) OR (NOT is_public)`),
	check("chk_news_posts_texts", sql`jsonb_typeof(texts) = 'object'::text`),
]);

export const ai_usage = pgTable("ai_usage", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	user_id: uuid(),
	subject_table: text(),
	subject_id: uuid(),
	kind: text().notNull(),
	provider: text().notNull(),
	status: text().default('pending').notNull(),
	error: text(),
	audio_seconds: numeric({ precision: 10, scale:  1 }),
	input_tokens: integer(),
	output_tokens: integer(),
	estimated_chf: numeric({ precision: 10, scale:  4 }).notNull(),
	actual_chf: numeric({ precision: 10, scale:  4 }),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	finished_at: timestamp({ withTimezone: true, mode: 'string' }),
	level: text(),
}, (table) => [
	index("idx_ai_usage_created").using("btree", table.created_at.asc().nullsLast()),
	index("idx_ai_usage_org_created").using("btree", table.organization_id.asc().nullsLast(), table.created_at.asc().nullsLast()),
	index("idx_ai_usage_user_created").using("btree", table.user_id.asc().nullsLast(), table.created_at.asc().nullsLast()),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "ai_usage_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "ai_usage_user_id_fkey"
		}).onDelete("set null"),
	pgPolicy("ai_usage_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_ai_usage_kind", sql`kind ~ '^[a-z][a-z0-9_.-]*$'::text`),
	check("chk_ai_usage_status", sql`status = ANY (ARRAY['pending'::text, 'ok'::text, 'failed'::text])`),
	check("chk_ai_usage_subject", sql`(subject_table IS NULL) = (subject_id IS NULL)`),
]);

export const assistant_prompts = pgTable("assistant_prompts", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	user_id: uuid().notNull(),
	prompt: text().notNull(),
	is_favorite: boolean().default(false).notNull(),
	use_count: integer().default(1).notNull(),
	last_used_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("idx_assistant_prompts_user").using("btree", table.organization_id.asc().nullsLast(), table.user_id.asc().nullsLast(), table.last_used_at.desc().nullsFirst()),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "assistant_prompts_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "assistant_prompts_user_id_fkey"
		}).onDelete("cascade"),
	unique("uq_assistant_prompts").on(table.organization_id, table.user_id, table.prompt),
	pgPolicy("assistant_prompts_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_assistant_prompts_length", sql`(char_length(prompt) >= 1) AND (char_length(prompt) <= 2000)`),
]);

export const newsletter_subscribers = pgTable("newsletter_subscribers", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	email: citext("email").notNull(),
	lang: text().default('de').notNull(),
	status: text().default('pending').notNull(),
	token_hash: text().notNull(),
	site_origin: text().notNull(),
	requested_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	confirmed_at: timestamp({ withTimezone: true, mode: 'string' }),
	unsubscribed_at: timestamp({ withTimezone: true, mode: 'string' }),
	last_mail_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	uniqueIndex("uq_newsletter_token").using("btree", table.token_hash.asc().nullsLast()),
	unique("newsletter_subscribers_email_key").on(table.email),
	check("chk_newsletter_lang", sql`lang = ANY (ARRAY['de'::text, 'fr'::text, 'it'::text, 'en'::text])`),
	check("chk_newsletter_status", sql`status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'unsubscribed'::text])`),
]);

export const work_schedules = pgTable("work_schedules", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	user_id: uuid().notNull(),
	valid_from: date().notNull(),
	workload_percent: numeric({ precision: 5, scale:  2 }).default('100').notNull(),
	day_minutes: integer().array().notNull(),
	time_recording: text().default('full').notNull(),
	exemption_reason: text(),
}, (table) => [
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "work_schedules_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "work_schedules_user_id_fkey"
		}).onDelete("cascade"),
	unique("uq_work_schedules").on(table.organization_id, table.user_id, table.valid_from),
	pgPolicy("work_schedules_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_work_schedules_days", sql`array_length(day_minutes, 1) = 7`),
	check("chk_work_schedules_exemption", sql`((time_recording = 'none'::text) AND (exemption_reason IS NOT NULL) AND (exemption_reason = ANY (ARRAY['senior_executive'::text, 'waiver'::text]))) OR ((time_recording <> 'none'::text) AND (exemption_reason IS NULL))`),
	check("chk_work_schedules_recording", sql`time_recording = ANY (ARRAY['full'::text, 'daily'::text, 'none'::text])`),
	check("chk_work_schedules_workload", sql`(workload_percent >= (0)::numeric) AND (workload_percent <= (100)::numeric)`),
]);

export const subprojects = pgTable("subprojects", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	project_id: uuid().notNull(),
	organization_id: uuid().notNull(),
	name: varchar({ length: 255 }).notNull(),
	owner_user_id: uuid(),
	cost_item: varchar({ length: 255 }),
	type: subproject_type().default('phase').notNull(),
	customer_reference: text(),
	customer_contact_id: uuid(),
	closed_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	index("idx_subprojects_org").using("btree", table.organization_id.asc().nullsLast()),
	index("idx_subprojects_project").using("btree", table.project_id.asc().nullsLast()),
	foreignKey({
			columns: [table.customer_contact_id],
			foreignColumns: [customer_contacts.id],
			name: "subprojects_customer_contact_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "subprojects_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.owner_user_id],
			foreignColumns: [users.id],
			name: "subprojects_owner_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.project_id],
			foreignColumns: [projects.id],
			name: "subprojects_project_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("subprojects_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("subprojects_customer_reference_check", sql`(customer_reference IS NULL) OR (char_length(customer_reference) <= 70)`),
]);

export const customer_contacts = pgTable("customer_contacts", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	customer_id: uuid().notNull(),
	name: text().notNull(),
	role: text(),
	email: text(),
	phone: text(),
	sort: integer().default(0).notNull(),
}, (table) => [
	index("idx_customer_contacts_customer").using("btree", table.customer_id.asc().nullsLast(), table.sort.asc().nullsLast()),
	foreignKey({
			columns: [table.customer_id],
			foreignColumns: [customers.id],
			name: "customer_contacts_customer_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "customer_contacts_organization_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("customer_contacts_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("customer_contacts_email_check", sql`(email IS NULL) OR (char_length(email) <= 200)`),
	check("customer_contacts_name_check", sql`(char_length(name) >= 1) AND (char_length(name) <= 70)`),
	check("customer_contacts_phone_check", sql`(phone IS NULL) OR (char_length(phone) <= 40)`),
	check("customer_contacts_role_check", sql`(role IS NULL) OR (char_length(role) <= 70)`),
]);

export const demo_companies = pgTable("demo_companies", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	name: text().notNull(),
	organization_id: uuid(),
	status: text().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	claimed_at: timestamp({ withTimezone: true, mode: 'string' }),
	last_used_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	index("idx_demo_companies_status").using("btree", table.status.asc().nullsLast(), table.created_at.asc().nullsLast()),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "demo_companies_organization_id_fkey"
		}).onDelete("cascade"),
	unique("demo_companies_name_key").on(table.name),
	unique("demo_companies_organization_id_key").on(table.organization_id),
	pgPolicy("demo_companies_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("demo_companies_name_check", sql`name ~ '^[A-Za-z]+[0-9]$'::text`),
	check("demo_companies_status_check", sql`status = ANY (ARRAY['building'::text, 'free'::text, 'claimed'::text])`),
]);

export const organization_esign_keys = pgTable("organization_esign_keys", {
	organization_id: uuid().primaryKey().notNull(),
	provider: varchar({ length: 32 }).notNull(),
	api_user: varchar({ length: 200 }),
	base_url: varchar({ length: 500 }),
	signature_quality: varchar({ length: 16 }).default('FES').notNull(),
	webhook_secret: varchar({ length: 128 }).notNull(),
	sealed_secret: text().notNull(),
	key_id: varchar({ length: 64 }).notNull(),
	key_hint: varchar({ length: 16 }),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_by: uuid(),
}, (table) => [
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "organization_esign_keys_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.updated_by],
			foreignColumns: [users.id],
			name: "organization_esign_keys_updated_by_fkey"
		}).onDelete("set null"),
	pgPolicy("organization_esign_keys_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("organization_esign_keys_provider_check", sql`(provider)::text = ANY ((ARRAY['skribble'::character varying, 'deepsign'::character varying])::text[])`),
	check("organization_esign_keys_signature_quality_check", sql`(signature_quality)::text = ANY ((ARRAY['FES'::character varying, 'QES'::character varying])::text[])`),
]);

export const support_conversations = pgTable("support_conversations", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	channel: text().notNull(),
	token_hash: text(),
	user_id: uuid(),
	organization_id: uuid(),
	name: text().notNull(),
	email: text().notNull(),
	phone: text(),
	lang: text().notNull(),
	transcript: jsonb().default([]).notNull(),
	status: text().default('open').notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	last_message_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	operator_read_at: timestamp({ withTimezone: true, mode: 'string' }),
	requester_read_at: timestamp({ withTimezone: true, mode: 'string' }),
	requester_seen_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	index("idx_support_conversations_last").using("btree", table.last_message_at.asc().nullsLast()),
	index("idx_support_conversations_user").using("btree", table.user_id.asc().nullsLast(), table.last_message_at.asc().nullsLast()),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "support_conversations_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "support_conversations_user_id_fkey"
		}).onDelete("cascade"),
	unique("support_conversations_token_hash_key").on(table.token_hash),
	pgPolicy("support_conversations_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("support_conversations_channel_check", sql`channel = ANY (ARRAY['website'::text, 'assistant'::text, 'order'::text])`),
	check("support_conversations_check", sql`(channel = 'website'::text) = (token_hash IS NOT NULL)`),
	check("support_conversations_check1", sql`(channel = ANY (ARRAY['assistant'::text, 'order'::text])) = (user_id IS NOT NULL)`),
	check("support_conversations_status_check", sql`status = ANY (ARRAY['open'::text, 'closed'::text])`),
]);

export const support_messages = pgTable("support_messages", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	conversation_id: uuid().notNull(),
	author: text().notNull(),
	operator_user_id: uuid(),
	body: text().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
}, (table) => [
	index("idx_support_messages_conversation").using("btree", table.conversation_id.asc().nullsLast(), table.created_at.asc().nullsLast()),
	foreignKey({
			columns: [table.conversation_id],
			foreignColumns: [support_conversations.id],
			name: "support_messages_conversation_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.operator_user_id],
			foreignColumns: [users.id],
			name: "support_messages_operator_user_id_fkey"
		}).onDelete("set null"),
	pgPolicy("support_messages_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(EXISTS ( SELECT 1
   FROM support_conversations p
  WHERE (p.id = support_messages.conversation_id)))`, withCheck: sql`(EXISTS ( SELECT 1
   FROM support_conversations p
  WHERE (p.id = support_messages.conversation_id)))`  }),
	check("support_messages_author_check", sql`author = ANY (ARRAY['requester'::text, 'operator'::text])`),
]);

export const customers = pgTable("customers", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	name: text().notNull(),
	street: text(),
	house_number: text(),
	zip: text(),
	city: text(),
	country: char({ length: 2 }).default('CH').notNull(),
	email: text(),
	phone: text(),
	language: text().default('de').notNull(),
	active: boolean().default(true).notNull(),
	number: integer(),
	category: text().default('customer').notNull(),
	website: text(),
	vat_number: text(),
	register_number: text(),
	owner_user_id: uuid(),
	notes: text(),
}, (table) => [
	index("idx_customers_org").using("btree", sql`organization_id`, sql`lower(name)`),
	uniqueIndex("uq_customers_org_number").using("btree", table.organization_id.asc().nullsLast(), table.number.asc().nullsLast()).where(sql`(number IS NOT NULL)`),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "customers_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.owner_user_id],
			foreignColumns: [users.id],
			name: "customers_owner_user_id_fkey"
		}).onDelete("set null"),
	pgPolicy("customers_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("customers_category_check", sql`category = ANY (ARRAY['customer'::text, 'prospect'::text, 'supplier'::text, 'partner'::text])`),
	check("customers_city_check", sql`(city IS NULL) OR (char_length(city) <= 35)`),
	check("customers_email_check", sql`(email IS NULL) OR (char_length(email) <= 200)`),
	check("customers_house_number_check", sql`(house_number IS NULL) OR (char_length(house_number) <= 16)`),
	check("customers_language_check", sql`language = ANY (ARRAY['de'::text, 'fr'::text, 'it'::text, 'en'::text])`),
	check("customers_name_check", sql`(char_length(name) >= 1) AND (char_length(name) <= 70)`),
	check("customers_notes_check", sql`(notes IS NULL) OR (char_length(notes) <= 2000)`),
	check("customers_number_check", sql`(number IS NULL) OR (number > 0)`),
	check("customers_phone_check", sql`(phone IS NULL) OR (char_length(phone) <= 40)`),
	check("customers_register_number_check", sql`(register_number IS NULL) OR (char_length(register_number) <= 40)`),
	check("customers_street_check", sql`(street IS NULL) OR (char_length(street) <= 70)`),
	check("customers_vat_number_check", sql`(vat_number IS NULL) OR (char_length(vat_number) <= 40)`),
	check("customers_website_check", sql`(website IS NULL) OR (char_length(website) <= 200)`),
	check("customers_zip_check", sql`(zip IS NULL) OR (char_length(zip) <= 16)`),
]);

export const esign_requests = pgTable("esign_requests", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	source_table: varchar({ length: 64 }).notNull(),
	source_id: uuid().notNull(),
	provider: varchar({ length: 32 }).notNull(),
	quality: varchar({ length: 16 }).notNull(),
	external_id: varchar({ length: 200 }),
	signing_url: text(),
	signer_email: varchar({ length: 320 }).notNull(),
	signer_name: varchar({ length: 200 }).notNull(),
	title: varchar({ length: 300 }).notNull(),
	status: varchar({ length: 32 }).default('pending').notNull(),
	signed_document_id: uuid(),
	requested_by_user_id: uuid(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	completed_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	index("idx_esign_requests_external").using("btree", table.external_id.asc().nullsLast()).where(sql`(external_id IS NOT NULL)`),
	index("idx_esign_requests_source").using("btree", table.organization_id.asc().nullsLast(), table.source_table.asc().nullsLast(), table.source_id.asc().nullsLast(), table.created_at.desc().nullsFirst()),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "esign_requests_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.requested_by_user_id],
			foreignColumns: [users.id],
			name: "esign_requests_requested_by_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.signed_document_id],
			foreignColumns: [documents.id],
			name: "esign_requests_signed_document_id_fkey"
		}).onDelete("set null"),
	pgPolicy("esign_requests_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("esign_requests_provider_check", sql`(provider)::text = ANY ((ARRAY['skribble'::character varying, 'deepsign'::character varying])::text[])`),
	check("esign_requests_quality_check", sql`(quality)::text = ANY ((ARRAY['FES'::character varying, 'QES'::character varying])::text[])`),
	check("esign_requests_status_check", sql`(status)::text = ANY ((ARRAY['pending'::character varying, 'signed'::character varying, 'declined'::character varying, 'cancelled'::character varying, 'expired'::character varying])::text[])`),
]);

export const departments = pgTable("departments", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	name: text().notNull(),
	leader_user_id: uuid(),
	is_active: boolean().default(true).notNull(),
	sort_order: integer().default(0).notNull(),
	code: text(),
}, (table) => [
	uniqueIndex("departments_org_code_key").using("btree", table.organization_id.asc().nullsLast(), table.code.asc().nullsLast()).where(sql`(code IS NOT NULL)`),
	foreignKey({
			columns: [table.leader_user_id],
			foreignColumns: [users.id],
			name: "departments_leader_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "departments_organization_id_fkey"
		}).onDelete("cascade"),
	unique("uq_departments_name").on(table.organization_id, table.name),
	pgPolicy("departments_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_departments_name", sql`length(btrim(name)) > 0`),
]);

export const customer_documents = pgTable("customer_documents", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	customer_id: uuid().notNull(),
	document_id: uuid().notNull(),
	title: text(),
	uploaded_by_user_id: uuid(),
}, (table) => [
	index("idx_customer_documents_customer").using("btree", table.customer_id.asc().nullsLast()),
	index("idx_customer_documents_org").using("btree", table.organization_id.asc().nullsLast()),
	foreignKey({
			columns: [table.customer_id],
			foreignColumns: [customers.id],
			name: "customer_documents_customer_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.document_id],
			foreignColumns: [documents.id],
			name: "customer_documents_document_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "customer_documents_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.uploaded_by_user_id],
			foreignColumns: [users.id],
			name: "customer_documents_uploaded_by_user_id_fkey"
		}).onDelete("set null"),
	pgPolicy("customer_documents_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("customer_documents_title_check", sql`(title IS NULL) OR (char_length(title) <= 200)`),
]);

export const personnel_documents = pgTable("personnel_documents", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	user_id: uuid().notNull(),
	document_id: uuid().notNull(),
	title: text().notNull(),
	category: text().notNull(),
	document_date: date(),
	visible_to_employee: boolean().default(false).notNull(),
	uploaded_by_user_id: uuid(),
	effective_date: date(),
	follow_up_date: date(),
	visible_to_manager: boolean().default(false).notNull(),
	require_ack: boolean().default(false).notNull(),
	acknowledged_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	index("idx_personnel_documents_user").using("btree", table.organization_id.asc().nullsLast(), table.user_id.asc().nullsLast()),
	foreignKey({
			columns: [table.document_id],
			foreignColumns: [documents.id],
			name: "personnel_documents_document_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "personnel_documents_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.uploaded_by_user_id],
			foreignColumns: [users.id],
			name: "personnel_documents_uploaded_by_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "personnel_documents_user_id_fkey"
		}).onDelete("cascade"),
	unique("personnel_documents_document_id_key").on(table.document_id),
	pgPolicy("personnel_documents_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_personnel_documents_category", sql`category = ANY (ARRAY['evaluation'::text, 'bonus'::text, 'contract'::text, 'certificate'::text, 'salary'::text, 'other'::text])`),
	check("chk_personnel_documents_title", sql`length(btrim(title)) > 0`),
]);

export const balance_years = pgTable("balance_years", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	user_id: uuid().notNull(),
	year: integer().notNull(),
	overtime_minutes: integer().notNull(),
	legal_overtime_minutes: integer().notNull(),
	vacation_days: numeric({ precision: 8, scale:  2 }).notNull(),
	incomplete_months: integer().default(0).notNull(),
	closed_by_user_id: uuid(),
	closed_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.closed_by_user_id],
			foreignColumns: [users.id],
			name: "balance_years_closed_by_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "balance_years_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "balance_years_user_id_fkey"
		}).onDelete("cascade"),
	unique("uq_balance_years").on(table.organization_id, table.user_id, table.year),
	pgPolicy("balance_years_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_balance_years_year", sql`(year >= 2000) AND (year <= 2100)`),
]);

export const core_events = pgTable("core_events", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	organization_id: uuid().notNull(),
	type: text().notNull(),
	record_table: text().notNull(),
	record_id: uuid(),
	user_id: uuid(),
	actor_user_id: uuid(),
	occurred_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	pending: text().array().notNull(),
	attempts: integer().default(0).notNull(),
	next_attempt_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	done_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	index("ix_core_events_done").using("btree", table.done_at.asc().nullsLast()).where(sql`(done_at IS NOT NULL)`),
	index("ix_core_events_due").using("btree", table.next_attempt_at.asc().nullsLast()).where(sql`(done_at IS NULL)`),
	foreignKey({
			columns: [table.actor_user_id],
			foreignColumns: [users.id],
			name: "core_events_actor_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "core_events_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "core_events_user_id_fkey"
		}).onDelete("set null"),
	pgPolicy("core_events_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("core_events_record_table_check", sql`(char_length(record_table) >= 1) AND (char_length(record_table) <= 100)`),
	check("core_events_type_check", sql`(char_length(type) >= 1) AND (char_length(type) <= 100)`),
]);

export const employee_assignments = pgTable("employee_assignments", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	user_id: uuid().notNull(),
	valid_from: date().notNull(),
	department_id: uuid(),
	job_function: text(),
	manager_user_id: uuid(),
	location_id: uuid(),
	is_management: boolean().default(false).notNull(),
}, (table) => [
	index("idx_employee_assignments_manager").using("btree", table.organization_id.asc().nullsLast(), table.manager_user_id.asc().nullsLast()),
	foreignKey({
			columns: [table.department_id],
			foreignColumns: [departments.id],
			name: "employee_assignments_department_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.location_id],
			foreignColumns: [locations.id],
			name: "employee_assignments_location_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.manager_user_id],
			foreignColumns: [users.id],
			name: "employee_assignments_manager_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "employee_assignments_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "employee_assignments_user_id_fkey"
		}).onDelete("cascade"),
	unique("uq_employee_assignments").on(table.organization_id, table.user_id, table.valid_from),
	pgPolicy("employee_assignments_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_employee_assignments_manager", sql`(manager_user_id IS NULL) OR (manager_user_id <> user_id)`),
]);

export const organization_ai_keys = pgTable("organization_ai_keys", {
	organization_id: uuid().primaryKey().notNull(),
	sealed_key: text().notNull(),
	key_id: text().notNull(),
	key_hint: text(),
}, (table) => [
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "organization_ai_keys_organization_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("organization_ai_keys_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
]);

export const scim_tokens = pgTable("scim_tokens", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	name: varchar({ length: 100 }).notNull(),
	token_hash: varchar({ length: 128 }).notNull(),
	token_prefix: varchar({ length: 24 }).notNull(),
	created_by_user_id: uuid(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	last_used_at: timestamp({ withTimezone: true, mode: 'string' }),
	revoked_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	index("idx_scim_tokens_org").using("btree", table.organization_id.asc().nullsLast(), table.created_at.desc().nullsFirst()),
	foreignKey({
			columns: [table.created_by_user_id],
			foreignColumns: [users.id],
			name: "scim_tokens_created_by_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "scim_tokens_organization_id_fkey"
		}).onDelete("cascade"),
	unique("scim_tokens_token_hash_key").on(table.token_hash),
	pgPolicy("scim_tokens_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
]);

export const balance_adjustments = pgTable("balance_adjustments", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	user_id: uuid().notNull(),
	balance: text().notNull(),
	kind: text().notNull(),
	effective_date: date().notNull(),
	amount: numeric({ precision: 10, scale:  2 }).notNull(),
	note: text(),
	created_by_user_id: uuid(),
}, (table) => [
	index("idx_balance_adjustments_user").using("btree", table.organization_id.asc().nullsLast(), table.user_id.asc().nullsLast(), table.effective_date.asc().nullsLast()),
	foreignKey({
			columns: [table.created_by_user_id],
			foreignColumns: [users.id],
			name: "balance_adjustments_created_by_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "balance_adjustments_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "balance_adjustments_user_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("balance_adjustments_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_balance_adjustments_balance", sql`balance = ANY (ARRAY['overtime'::text, 'vacation'::text, 'legal_overtime'::text])`),
	check("chk_balance_adjustments_kind", sql`kind = ANY (ARRAY['opening'::text, 'correction'::text, 'payout'::text])`),
]);

export const vault_groups = pgTable("vault_groups", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	department_id: uuid(),
	public_key: text().notNull(),
	sealed_private_key: text().notNull(),
	created_by: uuid(),
}, (table) => [
	uniqueIndex("vault_groups_org_department_key").using("btree", sql`organization_id`, sql`COALESCE(department_id, '00000000-0000-0000-0000-000000000000'::uuid)`),
	foreignKey({
			columns: [table.created_by],
			foreignColumns: [users.id],
			name: "vault_groups_created_by_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.department_id],
			foreignColumns: [departments.id],
			name: "vault_groups_department_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "vault_groups_organization_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("vault_groups_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
]);

export const report_runs = pgTable("report_runs", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	schedule_id: uuid(),
	user_id: uuid().notNull(),
	document_id: uuid(),
	title: text().notNull(),
	period_from: text().notNull(),
	period_to: text().notNull(),
	ran_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	error: text(),
}, (table) => [
	index("idx_report_runs_schedule").using("btree", table.schedule_id.asc().nullsLast(), table.ran_at.asc().nullsLast()),
	index("idx_report_runs_user").using("btree", table.organization_id.asc().nullsLast(), table.user_id.asc().nullsLast(), table.ran_at.asc().nullsLast()),
	foreignKey({
			columns: [table.document_id],
			foreignColumns: [documents.id],
			name: "report_runs_document_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "report_runs_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.schedule_id],
			foreignColumns: [report_schedules.id],
			name: "report_runs_schedule_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "report_runs_user_id_fkey"
		}).onDelete("cascade"),
	unique("report_runs_document_id_key").on(table.document_id),
	pgPolicy("report_runs_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
]);

export const instance_settings = pgTable("instance_settings", {
	key: text().primaryKey().notNull(),
	values: jsonb().default({}).notNull(),
});

export const flow_trigger_runs = pgTable("flow_trigger_runs", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	ran_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	by_user_id: uuid(),
	opened: integer().default(0).notNull(),
	updated: integer().default(0).notNull(),
	closed: integer().default(0).notNull(),
	errors: integer().default(0).notNull(),
	details: jsonb().default([]).notNull(),
}, (table) => [
	index("idx_flow_trigger_runs_org").using("btree", table.organization_id.asc().nullsLast(), table.ran_at.desc().nullsFirst()),
	foreignKey({
			columns: [table.by_user_id],
			foreignColumns: [users.id],
			name: "flow_trigger_runs_by_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "flow_trigger_runs_organization_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("flow_trigger_runs_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
]);

export const vault_user_keys = pgTable("vault_user_keys", {
	user_id: uuid().primaryKey().notNull(),
	public_key: text().notNull(),
	wrapped_private_key: text().notNull(),
	salt: text().notNull(),
	iterations: integer().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "vault_user_keys_user_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("vault_user_keys_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(EXISTS ( SELECT 1
   FROM users p
  WHERE (p.id = vault_user_keys.user_id)))`, withCheck: sql`(EXISTS ( SELECT 1
   FROM users p
  WHERE (p.id = vault_user_keys.user_id)))`  }),
	check("vault_user_keys_iterations_check", sql`iterations >= 100000`),
]);

export const events = pgTable("events", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	series_id: uuid(),
	title: text().notNull(),
	description: text().default('').notNull(),
	location: text().default('').notNull(),
	starts_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	ends_at: timestamp({ withTimezone: true, mode: 'string' }),
	all_day: boolean().default(false).notNull(),
	ask_response: boolean().default(true).notNull(),
	created_by: uuid(),
	cancelled_at: timestamp({ withTimezone: true, mode: 'string' }),
	mail_invite: boolean().default(true).notNull(),
	original_start: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	ical_sequence: integer().default(0).notNull(),
	answers_public: boolean().default(false).notNull(),
	on_website: boolean().default(false).notNull(),
	signup_open: boolean().default(false).notNull(),
	signup_capacity: integer(),
	signup_deadline: timestamp({ withTimezone: true, mode: 'string' }),
	signup_spec: jsonb().default({}).notNull(),
	team_ids: uuid().array().default(sql`'{}'`).notNull(),
	audience_refs: text().array().default(sql`'{}'`).notNull(),
}, (table) => [
	index("idx_events_org_start").using("btree", table.organization_id.asc().nullsLast(), table.starts_at.asc().nullsLast()),
	index("idx_events_series").using("btree", table.series_id.asc().nullsLast()).where(sql`(series_id IS NOT NULL)`),
	foreignKey({
			columns: [table.created_by],
			foreignColumns: [users.id],
			name: "events_created_by_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "events_organization_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("events_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_events_end", sql`(ends_at IS NULL) OR (ends_at >= starts_at)`),
	check("events_signup_capacity_check", sql`(signup_capacity IS NULL) OR (signup_capacity > 0)`),
]);

export const customer_notes = pgTable("customer_notes", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	customer_id: uuid().notNull(),
	project_id: uuid(),
	kind: text().default('note').notNull(),
	happened_on: date().notNull(),
	subject: text().notNull(),
	body: text(),
	author_user_id: uuid(),
	happened_time: time(),
}, (table) => [
	index("idx_customer_notes_customer").using("btree", table.customer_id.asc().nullsLast(), table.happened_on.desc().nullsFirst()),
	index("idx_customer_notes_org").using("btree", table.organization_id.asc().nullsLast()),
	foreignKey({
			columns: [table.author_user_id],
			foreignColumns: [users.id],
			name: "customer_notes_author_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.customer_id],
			foreignColumns: [customers.id],
			name: "customer_notes_customer_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "customer_notes_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.project_id],
			foreignColumns: [projects.id],
			name: "customer_notes_project_id_fkey"
		}).onDelete("set null"),
	pgPolicy("customer_notes_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("customer_notes_body_check", sql`(body IS NULL) OR (char_length(body) <= 5000)`),
	check("customer_notes_kind_check", sql`kind = ANY (ARRAY['note'::text, 'call'::text, 'meeting'::text, 'mail'::text, 'chat'::text])`),
	check("customer_notes_subject_check", sql`(char_length(subject) >= 1) AND (char_length(subject) <= 200)`),
]);

export const flow_triggers = pgTable("flow_triggers", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	event: text().notNull(),
	enabled: boolean().default(true).notNull(),
	lead_days: integer().default(14).notNull(),
	flow_type: text(),
	target: text().default('department').notNull(),
	department_id: uuid(),
	confidential: boolean().default(true).notNull(),
	label: text(),
}, (table) => [
	index("idx_flow_triggers_org").using("btree", table.organization_id.asc().nullsLast()),
	foreignKey({
			columns: [table.department_id],
			foreignColumns: [departments.id],
			name: "flow_triggers_department_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "flow_triggers_organization_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("flow_triggers_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_flow_triggers_label", sql`(label IS NULL) OR (char_length(label) <= 100)`),
	check("chk_flow_triggers_lead", sql`(lead_days >= 0) AND (lead_days <= 365)`),
	check("chk_flow_triggers_target", sql`target = ANY (ARRAY['department'::text, 'manager'::text, 'person'::text])`),
]);

export const flows = pgTable("flows", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	requester_user_id: uuid(),
	target_kind: text().notNull(),
	target_department_id: uuid(),
	subject: text().notNull(),
	status: text().default('open').notNull(),
	assignee_user_id: uuid(),
	opened_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	last_activity_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	resolved_at: timestamp({ withTimezone: true, mode: 'string' }),
	archived_at: timestamp({ withTimezone: true, mode: 'string' }),
	flow_type: text(),
	urgent: boolean().default(false).notNull(),
	link_url: text(),
	due_date: date(),
	overdue_alerted_at: timestamp({ withTimezone: true, mode: 'string' }),
	source: text(),
	source_key: text(),
	source_section: text(),
	confidential: boolean().default(false).notNull(),
	custom: jsonb().default({}).notNull(),
	urgent_alerted_at: timestamp({ withTimezone: true, mode: 'string' }),
	about_user_id: uuid(),
	task_data: jsonb(),
}, (table) => [
	index("idx_flows_department").using("btree", table.organization_id.asc().nullsLast(), table.target_department_id.asc().nullsLast()),
	index("idx_flows_due").using("btree", table.due_date.asc().nullsLast()).where(sql`((due_date IS NOT NULL) AND (overdue_alerted_at IS NULL))`),
	index("idx_flows_requester").using("btree", table.organization_id.asc().nullsLast(), table.requester_user_id.asc().nullsLast()),
	uniqueIndex("uq_flows_source_key").using("btree", table.organization_id.asc().nullsLast(), table.source_key.asc().nullsLast()).where(sql`(source_key IS NOT NULL)`),
	foreignKey({
			columns: [table.about_user_id],
			foreignColumns: [users.id],
			name: "flows_about_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.assignee_user_id],
			foreignColumns: [users.id],
			name: "flows_assignee_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "flows_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.requester_user_id],
			foreignColumns: [users.id],
			name: "flows_requester_user_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.target_department_id],
			foreignColumns: [departments.id],
			name: "flows_target_department_id_fkey"
		}).onDelete("restrict"),
	pgPolicy("flows_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_flows_link_url", sql`(link_url IS NULL) OR ((link_url ~* '^https?://'::text) AND (length(link_url) <= 2000))`),
	check("chk_flows_requester_or_source", sql`(requester_user_id IS NOT NULL) OR ((source IS NOT NULL) AND ((target_kind = ANY (ARRAY['department'::text, 'workflow'::text])) OR ((target_kind = ANY (ARRAY['manager'::text, 'person'::text])) AND (about_user_id IS NOT NULL))))`),
	check("chk_flows_status", sql`status = ANY (ARRAY['open'::text, 'in_progress'::text, 'resolved'::text])`),
	check("chk_flows_subject", sql`length(btrim(subject)) > 0`),
	check("chk_flows_target", sql`((target_kind = 'manager'::text) AND (target_department_id IS NULL)) OR ((target_kind = 'department'::text) AND (target_department_id IS NOT NULL)) OR ((target_kind = 'workflow'::text) AND (target_department_id IS NULL)) OR ((target_kind = 'person'::text) AND (target_department_id IS NULL) AND (about_user_id IS NOT NULL))`),
]);

export const locations = pgTable("locations", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	name: text().notNull(),
	canton: varchar({ length: 3 }),
	municipality: text(),
}, (table) => [
	uniqueIndex("uq_locations_name").using("btree", sql`organization_id`, sql`lower(name)`),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "locations_organization_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("locations_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("chk_locations_canton", sql`(canton IS NULL) OR ((canton)::text ~ '^[A-Z0-9]{1,3}$'::text)`),
	check("chk_locations_name", sql`(char_length(name) >= 1) AND (char_length(name) <= 100)`),
]);

export const teams = pgTable("teams", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	name: varchar({ length: 100 }).notNull(),
	description: varchar({ length: 255 }),
	lead_user_id: uuid(),
	code: text(),
}, (table) => [
	uniqueIndex("teams_org_code_key").using("btree", table.organization_id.asc().nullsLast(), table.code.asc().nullsLast()).where(sql`(code IS NOT NULL)`),
	foreignKey({
			columns: [table.lead_user_id],
			foreignColumns: [users.id],
			name: "teams_lead_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "teams_organization_id_fkey"
		}).onDelete("cascade"),
	unique("uq_org_team_name").on(table.organization_id, table.name),
	pgPolicy("teams_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
]);

export const library_folders = pgTable("library_folders", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	level: text().notNull(),
	name: text().notNull(),
	sort_order: integer().default(0).notNull(),
}, (table) => [
	index("idx_library_folders_org").using("btree", table.organization_id.asc().nullsLast(), table.level.asc().nullsLast(), table.sort_order.asc().nullsLast()),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "library_folders_organization_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("library_folders_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("library_folders_level_check", sql`level = ANY (ARRAY['public'::text, 'members'::text, 'board'::text])`),
]);

export const library_files = pgTable("library_files", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	folder_id: uuid().notNull(),
	document_id: uuid().notNull(),
	name: text().notNull(),
	added_by: uuid(),
	added_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
}, (table) => [
	index("idx_library_files_folder").using("btree", table.folder_id.asc().nullsLast()),
	index("idx_library_files_org").using("btree", table.organization_id.asc().nullsLast()),
	foreignKey({
			columns: [table.added_by],
			foreignColumns: [users.id],
			name: "library_files_added_by_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.document_id],
			foreignColumns: [documents.id],
			name: "library_files_document_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.folder_id],
			foreignColumns: [library_folders.id],
			name: "library_files_folder_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "library_files_organization_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("library_files_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
]);

export const absence_blocks = pgTable("absence_blocks", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	name: varchar({ length: 120 }).notNull(),
	note: text(),
	date_start: date().notNull(),
	date_end: date().notNull(),
	scope: varchar({ length: 20 }).default('organization').notNull(),
	department_id: uuid(),
	team_id: uuid(),
	project_id: uuid(),
	mode: varchar({ length: 20 }).default('warn').notNull(),
	created_by_user_id: uuid(),
}, (table) => [
	index("idx_absence_blocks_org_dates").using("btree", table.organization_id.asc().nullsLast(), table.date_start.asc().nullsLast(), table.date_end.asc().nullsLast()),
	foreignKey({
			columns: [table.created_by_user_id],
			foreignColumns: [users.id],
			name: "absence_blocks_created_by_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.department_id],
			foreignColumns: [departments.id],
			name: "absence_blocks_department_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "absence_blocks_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.project_id],
			foreignColumns: [projects.id],
			name: "absence_blocks_project_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.team_id],
			foreignColumns: [teams.id],
			name: "absence_blocks_team_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("absence_blocks_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("absence_blocks_dates", sql`date_end >= date_start`),
	check("absence_blocks_mode", sql`(mode)::text = ANY ((ARRAY['warn'::character varying, 'approval'::character varying, 'block'::character varying])::text[])`),
	check("absence_blocks_scope", sql`(((scope)::text = 'organization'::text) AND (department_id IS NULL) AND (team_id IS NULL) AND (project_id IS NULL)) OR (((scope)::text = 'department'::text) AND (department_id IS NOT NULL) AND (team_id IS NULL) AND (project_id IS NULL)) OR (((scope)::text = 'team'::text) AND (team_id IS NOT NULL) AND (department_id IS NULL) AND (project_id IS NULL)) OR (((scope)::text = 'project'::text) AND (project_id IS NOT NULL) AND (department_id IS NULL) AND (team_id IS NULL))`),
]);

export const website_pages = pgTable("website_pages", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	path: text().notNull(),
	title: text().notNull(),
	body: text().default('').notNull(),
	in_menu: boolean().default(true).notNull(),
	sort_order: integer().default(0).notNull(),
	hero_document_id: uuid(),
	hero_text: text().default('').notNull(),
	parent_id: uuid(),
	seo_title: text().default('').notNull(),
	seo_description: text().default('').notNull(),
	draft: boolean().default(false).notNull(),
	imported_from: text(),
	language: text(),
	translation_of: uuid(),
}, (table) => [
	index("idx_website_pages_translation").using("btree", table.translation_of.asc().nullsLast()).where(sql`(translation_of IS NOT NULL)`),
	uniqueIndex("uq_website_pages_draft_path").using("btree", sql`organization_id`, sql`COALESCE(language, ''::text)`, sql`path`).where(sql`draft`),
	uniqueIndex("uq_website_pages_path").using("btree", sql`organization_id`, sql`COALESCE(language, ''::text)`, sql`path`).where(sql`(NOT draft)`),
	index("website_pages_parent_id_idx").using("btree", table.parent_id.asc().nullsLast()),
	foreignKey({
			columns: [table.hero_document_id],
			foreignColumns: [documents.id],
			name: "website_pages_hero_document_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "website_pages_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.parent_id],
			foreignColumns: [table.id],
			name: "website_pages_parent_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.translation_of],
			foreignColumns: [table.id],
			name: "website_pages_translation_of_fkey"
		}).onDelete("set null"),
	pgPolicy("website_pages_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("website_pages_imported_from_check", sql`(imported_from IS NULL) OR (length(imported_from) <= 2000)`),
	check("website_pages_language_check", sql`(language IS NULL) OR (language = ANY (ARRAY['de'::text, 'fr'::text, 'it'::text, 'en'::text]))`),
	check("website_pages_path_check", sql`(path = ''::text) OR (path ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text)`),
	check("website_pages_seo_description_check", sql`length(seo_description) <= 300`),
	check("website_pages_seo_title_check", sql`length(seo_title) <= 70`),
]);

export const mail_outbox = pgTable("mail_outbox", {
	id: uuid().primaryKey().notNull(),
	organization_id: uuid().notNull(),
	channel: text().notNull(),
	payload: jsonb().notNull(),
	recipients: integer().notNull(),
	status: text().default('pending').notNull(),
	attempts: integer().default(0).notNull(),
	error: text(),
	queued_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	next_attempt_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	sent_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	index("mail_outbox_due").using("btree", table.status.asc().nullsLast(), table.next_attempt_at.asc().nullsLast()),
	index("mail_outbox_sent").using("btree", table.organization_id.asc().nullsLast(), table.sent_at.asc().nullsLast()),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "mail_outbox_organization_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("mail_outbox_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("mail_outbox_channel_check", sql`channel = ANY (ARRAY['shared'::text, 'own'::text])`),
	check("mail_outbox_error_check", sql`char_length(error) <= 200`),
	check("mail_outbox_recipients_check", sql`recipients > 0`),
	check("mail_outbox_status_check", sql`status = ANY (ARRAY['pending'::text, 'sent'::text, 'failed'::text])`),
]);

export const website_albums = pgTable("website_albums", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	title: text().notNull(),
	day: date().notNull(),
	event_id: uuid(),
	captions: jsonb().default({}).notNull(),
}, (table) => [
	index("idx_website_albums_org").using("btree", table.organization_id.asc().nullsLast(), table.day.desc().nullsFirst()),
	foreignKey({
			columns: [table.event_id],
			foreignColumns: [events.id],
			name: "website_albums_event_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "website_albums_organization_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("website_albums_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("website_albums_captions_check", sql`jsonb_typeof(captions) = 'object'::text`),
]);

export const organization_mail = pgTable("organization_mail", {
	organization_id: uuid().primaryKey().notNull(),
	smtp_host: text(),
	smtp_port: integer(),
	smtp_secure: boolean().default(false).notNull(),
	smtp_user: text(),
	smtp_password: jsonb(),
	from_address: text(),
	from_name: text(),
	use_own: boolean().default(false).notNull(),
	own_daily_limit: integer(),
	shared_daily_limit: integer(),
	test_mode: boolean().default(false).notNull(),
	inbox_forward_to: uuid().array(),
}, (table) => [
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "organization_mail_organization_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("organization_mail_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("organization_mail_from_address_check", sql`char_length(from_address) <= 200`),
	check("organization_mail_from_name_check", sql`char_length(from_name) <= 120`),
	check("organization_mail_own_daily_limit_check", sql`(own_daily_limit >= 1) AND (own_daily_limit <= 100000)`),
	check("organization_mail_shared_daily_limit_check", sql`(shared_daily_limit >= 0) AND (shared_daily_limit <= 100000)`),
	check("organization_mail_smtp_host_check", sql`char_length(smtp_host) <= 200`),
	check("organization_mail_smtp_port_check", sql`(smtp_port >= 1) AND (smtp_port <= 65535)`),
	check("organization_mail_smtp_user_check", sql`char_length(smtp_user) <= 200`),
]);

export const lists = pgTable("lists", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	owner_user_id: uuid(),
	name: text().notNull(),
	description: text().default('').notNull(),
	icon: text().default('checklist').notNull(),
	department_ids: uuid().array().default(sql`'{}'`).notNull(),
	entries_by: text().default('viewers').notNull(),
	fields: jsonb().default([]).notNull(),
	categories: jsonb().default([]).notNull(),
	functions: jsonb().default({}).notNull(),
	template: text(),
}, (table) => [
	index("idx_lists_org").using("btree", table.organization_id.asc().nullsLast(), table.owner_user_id.asc().nullsLast()),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "lists_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.owner_user_id],
			foreignColumns: [users.id],
			name: "lists_owner_user_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("lists_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("lists_categories_check", sql`jsonb_typeof(categories) = 'array'::text`),
	check("lists_entries_by_check", sql`entries_by = ANY (ARRAY['viewers'::text, 'managers'::text])`),
	check("lists_fields_check", sql`jsonb_typeof(fields) = 'array'::text`),
	check("lists_functions_check", sql`jsonb_typeof(functions) = 'object'::text`),
	check("lists_name_check", sql`(length(name) >= 1) AND (length(name) <= 120)`),
]);

export const list_entries = pgTable("list_entries", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	list_id: uuid().notNull(),
	title: text().notNull(),
	body: text().default('').notNull(),
	category: text(),
	values: jsonb().default({}).notNull(),
	done: boolean().default(false).notNull(),
	added_by: uuid(),
	added_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	status: text(),
	expires_at: timestamp({ withTimezone: true, mode: 'string' }),
	number: integer(),
	stock: jsonb(),
}, (table) => [
	index("idx_list_entries_list").using("btree", table.list_id.asc().nullsLast(), table.added_at.desc().nullsFirst()),
	uniqueIndex("idx_list_entries_number").using("btree", table.list_id.asc().nullsLast(), table.number.asc().nullsLast()).where(sql`(number IS NOT NULL)`),
	index("idx_list_entries_org").using("btree", table.organization_id.asc().nullsLast()),
	foreignKey({
			columns: [table.added_by],
			foreignColumns: [users.id],
			name: "list_entries_added_by_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.list_id],
			foreignColumns: [lists.id],
			name: "list_entries_list_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "list_entries_organization_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("list_entries_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("list_entries_stock_check", sql`(stock IS NULL) OR (jsonb_typeof(stock) = 'object'::text)`),
	check("list_entries_title_check", sql`(length(title) >= 1) AND (length(title) <= 200)`),
	check("list_entries_values_check", sql`jsonb_typeof("values") = 'object'::text`),
]);

export const list_counts = pgTable("list_counts", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	list_id: uuid().notNull(),
	started_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	started_by: uuid(),
	closed_at: timestamp({ withTimezone: true, mode: 'string' }),
	closed_by: uuid(),
	lines: jsonb().default({}).notNull(),
}, (table) => [
	index("idx_list_counts_list").using("btree", table.list_id.asc().nullsLast(), table.started_at.desc().nullsFirst()),
	uniqueIndex("idx_list_counts_open").using("btree", table.list_id.asc().nullsLast()).where(sql`(closed_at IS NULL)`),
	index("idx_list_counts_org").using("btree", table.organization_id.asc().nullsLast()),
	foreignKey({
			columns: [table.closed_by],
			foreignColumns: [users.id],
			name: "list_counts_closed_by_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.list_id],
			foreignColumns: [lists.id],
			name: "list_counts_list_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "list_counts_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.started_by],
			foreignColumns: [users.id],
			name: "list_counts_started_by_fkey"
		}).onDelete("set null"),
	pgPolicy("list_counts_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("list_counts_lines_check", sql`jsonb_typeof(lines) = 'object'::text`),
]);

export const website_imports = pgTable("website_imports", {
	organization_id: uuid().primaryKey().notNull(),
	address: text().notNull(),
	status: text().notNull(),
	started_by: uuid(),
	started_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	finished_at: timestamp({ withTimezone: true, mode: 'string' }),
	heartbeat_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	step: text().default('read').notNull(),
	pages_found: integer().default(0).notNull(),
	pages_done: integer().default(0).notNull(),
	pictures: integer().default(0).notNull(),
	tidied: boolean().default(false).notNull(),
	error: text(),
	problems: jsonb().default([]).notNull(),
	footer: jsonb(),
}, (table) => [
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "website_imports_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.started_by],
			foreignColumns: [users.id],
			name: "website_imports_started_by_fkey"
		}).onDelete("set null"),
	pgPolicy("website_imports_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("website_imports_address_check", sql`length(address) <= 2000`),
	check("website_imports_status_check", sql`status = ANY (ARRAY['running'::text, 'done'::text, 'failed'::text])`),
	check("website_imports_step_check", sql`step = ANY (ARRAY['read'::text, 'pictures'::text, 'tidy'::text, 'done'::text])`),
]);

export const test_mails = pgTable("test_mails", {
	id: uuid().primaryKey().notNull(),
	organization_id: uuid().notNull(),
	recipients: text().array().notNull(),
	personal_link: boolean().default(false).notNull(),
	payload: jsonb().notNull(),
	held_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
}, (table) => [
	index("idx_test_mails_held_at").using("btree", table.held_at.asc().nullsLast()),
	index("idx_test_mails_org").using("btree", table.organization_id.asc().nullsLast(), table.held_at.desc().nullsFirst()),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "test_mails_organization_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("test_mails_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
]);

export const event_signups = pgTable("event_signups", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	event_id: uuid().notNull(),
	name: text().notNull(),
	email: text().notNull(),
	phone: text().default('').notNull(),
	answers: jsonb().default([]).notNull(),
	message: text().default('').notNull(),
	status: text().notNull(),
	token_hash: text().notNull(),
	signed_up_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	confirmed_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	index("idx_event_signups_event").using("btree", table.event_id.asc().nullsLast(), table.status.asc().nullsLast()),
	uniqueIndex("idx_event_signups_token").using("btree", table.token_hash.asc().nullsLast()),
	foreignKey({
			columns: [table.event_id],
			foreignColumns: [events.id],
			name: "event_signups_event_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "event_signups_organization_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("event_signups_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("event_signups_status_check", sql`status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'waiting'::text, 'cancelled'::text])`),
]);

export const websites = pgTable("websites", {
	organization_id: uuid().primaryKey().notNull(),
	name: text().notNull(),
	title: text().default('').notNull(),
	published: boolean().default(false).notNull(),
	template: text().default('classic').notNull(),
	language: text().default('de').notNull(),
	contact_email: text(),
	custom_css: text().default('').notNull(),
	custom_html: text().default('').notNull(),
	footer: jsonb().default({}).notNull(),
	members_only: boolean().default(false).notNull(),
	own_domain: text(),
	own_domain_token: text(),
	own_domain_verified_at: timestamp({ withTimezone: true, mode: 'string' }),
	font: text(),
	heading_font: text(),
	members_menu: boolean().default(true).notNull(),
	members_title: text(),
	redirects: jsonb().default([]).notNull(),
	background: text(),
	background_document_id: uuid(),
}, (table) => [
	uniqueIndex("idx_websites_own_domain").using("btree", table.own_domain.asc().nullsLast()).where(sql`(own_domain_verified_at IS NOT NULL)`),
	foreignKey({
			columns: [table.background_document_id],
			foreignColumns: [documents.id],
			name: "websites_background_document_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "websites_organization_id_fkey"
		}).onDelete("cascade"),
	unique("websites_name_key").on(table.name),
	pgPolicy("websites_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("websites_background_check", sql`(background IS NULL) OR (background = ANY (ARRAY['mountains'::text, 'contours'::text, 'pitch'::text, 'dots'::text, 'waves'::text, 'confetti'::text, 'linen'::text, 'stripes'::text, 'alps'::text, 'peaks'::text, 'sunset'::text, 'snow'::text, 'clouds'::text, 'forest'::text, 'stadium'::text, 'floodlight'::text, 'picture'::text]))`),
	check("websites_contact_email_check", sql`(contact_email IS NULL) OR (length(contact_email) <= 254)`),
	check("websites_font_check", sql`(font IS NULL) OR (font = ANY (ARRAY['lato'::text, 'inter'::text, 'source-sans-3'::text, 'source-serif-4'::text, 'montserrat'::text]))`),
	check("websites_heading_font_check", sql`(heading_font IS NULL) OR (heading_font = ANY (ARRAY['lato'::text, 'inter'::text, 'source-sans-3'::text, 'source-serif-4'::text, 'montserrat'::text]))`),
	check("websites_language_check", sql`language = ANY (ARRAY['de'::text, 'fr'::text, 'it'::text, 'en'::text])`),
	check("websites_members_title_check", sql`(members_title IS NULL) OR (length(members_title) <= 40)`),
	check("websites_name_check", sql`name ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'::text`),
	check("websites_template_check", sql`template = ANY (ARRAY['classic'::text, 'modern'::text, 'friendly'::text, 'sporty'::text, 'journal'::text, 'dark'::text, 'sidebar'::text, 'playful'::text, 'bold'::text, 'landing'::text, 'elegant'::text])`),
]);

export const sent_mails = pgTable("sent_mails", {
	id: uuid().primaryKey().notNull(),
	organization_id: uuid().notNull(),
	recipients: text().array().notNull(),
	bulk: boolean().default(false).notNull(),
	status: text().notNull(),
	error: text(),
	payload: jsonb().notNull(),
	sent_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
}, (table) => [
	index("idx_sent_mails_org").using("btree", table.organization_id.asc().nullsLast(), table.sent_at.desc().nullsFirst()),
	index("idx_sent_mails_sent_at").using("btree", table.sent_at.asc().nullsLast()),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "sent_mails_organization_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("sent_mails_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("sent_mails_error_check", sql`char_length(error) <= 60`),
	check("sent_mails_status_check", sql`status = ANY (ARRAY['sent'::text, 'failed'::text])`),
]);

export const received_mails = pgTable("received_mails", {
	id: uuid().primaryKey().notNull(),
	organization_id: uuid().notNull(),
	from_address: text().notNull(),
	payload: jsonb().notNull(),
	forwarded: integer().default(0).notNull(),
	received_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	forwarded_to: uuid().array(),
	replied_by: uuid(),
	replied_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	index("idx_received_mails_org").using("btree", table.organization_id.asc().nullsLast(), table.received_at.desc().nullsFirst()),
	index("idx_received_mails_received_at").using("btree", table.received_at.asc().nullsLast()),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "received_mails_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.replied_by],
			foreignColumns: [users.id],
			name: "received_mails_replied_by_fkey"
		}).onDelete("set null"),
	pgPolicy("received_mails_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("received_mails_forwarded_check", sql`forwarded >= 0`),
	check("received_mails_from_address_check", sql`char_length(from_address) <= 320`),
]);

export const mcp_clients = pgTable("mcp_clients", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	name: varchar({ length: 100 }).notNull(),
	redirect_uris: text().array().notNull(),
	expires_at: timestamp({ withTimezone: true, mode: 'string' }),
});

export const mcp_requests = pgTable("mcp_requests", {
	id: varchar({ length: 64 }).primaryKey().notNull(),
	client_id: uuid().notNull(),
	redirect_uri: text().notNull(),
	code_challenge: varchar({ length: 128 }).notNull(),
	state: varchar({ length: 500 }),
	expires_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
}, (table) => [
	foreignKey({
			columns: [table.client_id],
			foreignColumns: [mcp_clients.id],
			name: "mcp_requests_client_id_fkey"
		}).onDelete("cascade"),
]);

export const mcp_grants = pgTable("mcp_grants", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	client_id: uuid().notNull(),
	user_id: uuid().notNull(),
	organization_id: uuid().notNull(),
	write: boolean().default(false).notNull(),
	last_used_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	index("idx_mcp_grants_org").using("btree", table.organization_id.asc().nullsLast()),
	index("idx_mcp_grants_user").using("btree", table.user_id.asc().nullsLast()),
	foreignKey({
			columns: [table.client_id],
			foreignColumns: [mcp_clients.id],
			name: "mcp_grants_client_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "mcp_grants_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "mcp_grants_user_id_fkey"
		}).onDelete("cascade"),
	unique("mcp_grants_client_id_user_id_organization_id_key").on(table.client_id, table.user_id, table.organization_id),
	pgPolicy("mcp_grants_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
]);

export const mcp_codes = pgTable("mcp_codes", {
	hash: varchar({ length: 64 }).primaryKey().notNull(),
	grant_id: uuid().notNull(),
	redirect_uri: text().notNull(),
	code_challenge: varchar({ length: 128 }).notNull(),
	expires_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
}, (table) => [
	foreignKey({
			columns: [table.grant_id],
			foreignColumns: [mcp_grants.id],
			name: "mcp_codes_grant_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("mcp_codes_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(EXISTS ( SELECT 1
   FROM mcp_grants p
  WHERE (p.id = mcp_codes.grant_id)))`, withCheck: sql`(EXISTS ( SELECT 1
   FROM mcp_grants p
  WHERE (p.id = mcp_codes.grant_id)))`  }),
]);

export const mcp_tokens = pgTable("mcp_tokens", {
	hash: varchar({ length: 64 }).primaryKey().notNull(),
	grant_id: uuid().notNull(),
	kind: varchar({ length: 10 }).notNull(),
	pv: varchar({ length: 64 }).notNull(),
	used: boolean().default(false).notNull(),
	expires_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
}, (table) => [
	index("idx_mcp_tokens_grant").using("btree", table.grant_id.asc().nullsLast()),
	foreignKey({
			columns: [table.grant_id],
			foreignColumns: [mcp_grants.id],
			name: "mcp_tokens_grant_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("mcp_tokens_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(EXISTS ( SELECT 1
   FROM mcp_grants p
  WHERE (p.id = mcp_tokens.grant_id)))`, withCheck: sql`(EXISTS ( SELECT 1
   FROM mcp_grants p
  WHERE (p.id = mcp_tokens.grant_id)))`  }),
	check("mcp_tokens_kind_check", sql`(kind)::text = ANY ((ARRAY['access'::character varying, 'refresh'::character varying])::text[])`),
]);

export const rulebook_circumstances = pgTable("rulebook_circumstances", {
	id: uuid().default(sql`uuid_generate_v4()`).primaryKey().notNull(),
	organization_id: uuid().notNull(),
	user_id: uuid().notNull(),
	rulebook_key: text().notNull(),
	payload: jsonb(),
	confirmed_by: uuid(),
	confirmed_on: date(),
	checked_month: date(),
}, (table) => [
	index("idx_rulebook_circumstances_user").using("btree", table.user_id.asc().nullsLast()),
	foreignKey({
			columns: [table.confirmed_by],
			foreignColumns: [users.id],
			name: "rulebook_circumstances_confirmed_by_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "rulebook_circumstances_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "rulebook_circumstances_user_id_fkey"
		}).onDelete("cascade"),
	unique("rulebook_circumstances_person").on(table.organization_id, table.user_id, table.rulebook_key),
	pgPolicy("rulebook_circumstances_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("rulebook_circumstances_rulebook_key_check", sql`char_length(rulebook_key) <= 60`),
]);

export const role_permissions = pgTable("role_permissions", {
	role_id: uuid().notNull(),
	permission_id: varchar({ length: 64 }).notNull(),
}, (table) => [
	foreignKey({
			columns: [table.permission_id],
			foreignColumns: [permissions.id],
			name: "role_permissions_permission_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.role_id],
			foreignColumns: [roles.id],
			name: "role_permissions_role_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.role_id, table.permission_id], name: "role_permissions_pkey"}),
	pgPolicy("role_permissions_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(EXISTS ( SELECT 1
   FROM roles p
  WHERE (p.id = role_permissions.role_id)))`, withCheck: sql`(EXISTS ( SELECT 1
   FROM roles p
  WHERE (p.id = role_permissions.role_id)))`  }),
]);

export const team_members = pgTable("team_members", {
	team_id: uuid().notNull(),
	membership_id: uuid().notNull(),
	team_role_id: uuid(),
}, (table) => [
	foreignKey({
			columns: [table.membership_id],
			foreignColumns: [organization_memberships.id],
			name: "team_members_membership_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.team_id],
			foreignColumns: [teams.id],
			name: "team_members_team_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.team_role_id],
			foreignColumns: [roles.id],
			name: "team_members_team_role_id_fkey"
		}).onDelete("set null"),
	primaryKey({ columns: [table.team_id, table.membership_id], name: "team_members_pkey"}),
	pgPolicy("team_members_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(EXISTS ( SELECT 1
   FROM teams p
  WHERE (p.id = team_members.team_id)))`, withCheck: sql`(EXISTS ( SELECT 1
   FROM teams p
  WHERE (p.id = team_members.team_id)))`  }),
]);

export const newsletter_deliveries = pgTable("newsletter_deliveries", {
	post_id: uuid().notNull(),
	subscriber_id: uuid().notNull(),
	sent_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.post_id],
			foreignColumns: [news_posts.id],
			name: "newsletter_deliveries_post_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.subscriber_id],
			foreignColumns: [newsletter_subscribers.id],
			name: "newsletter_deliveries_subscriber_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.post_id, table.subscriber_id], name: "newsletter_deliveries_pkey"}),
	pgPolicy("newsletter_deliveries_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(EXISTS ( SELECT 1
   FROM news_posts p
  WHERE ((p.id = newsletter_deliveries.post_id) AND (p.organization_id IS NOT NULL))))`, withCheck: sql`(EXISTS ( SELECT 1
   FROM news_posts p
  WHERE ((p.id = newsletter_deliveries.post_id) AND (p.organization_id IS NOT NULL))))`  }),
]);

export const membership_roles = pgTable("membership_roles", {
	membership_id: uuid().notNull(),
	role_id: uuid().notNull(),
	granted_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	granted_by_user_id: uuid(),
}, (table) => [
	index("idx_membership_roles_role").using("btree", table.role_id.asc().nullsLast()),
	foreignKey({
			columns: [table.granted_by_user_id],
			foreignColumns: [users.id],
			name: "membership_roles_granted_by_user_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.membership_id],
			foreignColumns: [organization_memberships.id],
			name: "membership_roles_membership_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.role_id],
			foreignColumns: [roles.id],
			name: "membership_roles_role_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.membership_id, table.role_id], name: "membership_roles_pkey"}),
	pgPolicy("membership_roles_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(EXISTS ( SELECT 1
   FROM organization_memberships p
  WHERE (p.id = membership_roles.membership_id)))`, withCheck: sql`(EXISTS ( SELECT 1
   FROM organization_memberships p
  WHERE (p.id = membership_roles.membership_id)))`  }),
]);

export const news_post_reads = pgTable("news_post_reads", {
	post_id: uuid().notNull(),
	user_id: uuid().notNull(),
	read_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	acknowledged_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	index("idx_news_post_reads_user").using("btree", table.user_id.asc().nullsLast()),
	foreignKey({
			columns: [table.post_id],
			foreignColumns: [news_posts.id],
			name: "news_post_reads_post_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "news_post_reads_user_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.post_id, table.user_id], name: "news_post_reads_pkey"}),
	pgPolicy("news_post_reads_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`((EXISTS ( SELECT 1
   FROM news_posts p
  WHERE (p.id = news_post_reads.post_id))) AND (EXISTS ( SELECT 1
   FROM organization_memberships m
  WHERE (m.user_id = news_post_reads.user_id))))`, withCheck: sql`((EXISTS ( SELECT 1
   FROM news_posts p
  WHERE (p.id = news_post_reads.post_id))) AND (EXISTS ( SELECT 1
   FROM organization_memberships m
  WHERE (m.user_id = news_post_reads.user_id))))`  }),
]);

export const vault_group_members = pgTable("vault_group_members", {
	group_id: uuid().notNull(),
	user_id: uuid().notNull(),
	wrapped_key: text().notNull(),
	granted_by: uuid(),
}, (table) => [
	index("idx_vault_group_members_user").using("btree", table.user_id.asc().nullsLast()),
	foreignKey({
			columns: [table.granted_by],
			foreignColumns: [users.id],
			name: "vault_group_members_granted_by_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.group_id],
			foreignColumns: [vault_groups.id],
			name: "vault_group_members_group_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "vault_group_members_user_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.group_id, table.user_id], name: "vault_group_members_pkey"}),
	pgPolicy("vault_group_members_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(EXISTS ( SELECT 1
   FROM vault_groups p
  WHERE (p.id = vault_group_members.group_id)))`, withCheck: sql`(EXISTS ( SELECT 1
   FROM vault_groups p
  WHERE (p.id = vault_group_members.group_id)))`  }),
]);

export const backup_tombstones = pgTable("backup_tombstones", {
	organization_id: uuid().notNull(),
	table_name: text().notNull(),
	row_id: uuid().notNull(),
	erased_on: date().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "backup_tombstones_organization_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.organization_id, table.table_name, table.row_id], name: "backup_tombstones_pkey"}),
	pgPolicy("backup_tombstones_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("backup_tombstones_table_name_check", sql`table_name ~ '^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$'::text`),
]);

export const website_views = pgTable("website_views", {
	organization_id: uuid().notNull(),
	day: date().notNull(),
	path: text().notNull(),
	views: integer().default(0).notNull(),
}, (table) => [
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "website_views_organization_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.organization_id, table.day, table.path], name: "website_views_pkey"}),
	pgPolicy("website_views_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("website_views_path_check", sql`length(path) <= 200`),
	check("website_views_views_check", sql`views >= 0`),
]);

export const organization_module_trials = pgTable("organization_module_trials", {
	organization_id: uuid().notNull(),
	module_id: text().notNull(),
	started_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	started_by: uuid(),
	trial_until: date().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "organization_module_trials_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.started_by],
			foreignColumns: [users.id],
			name: "organization_module_trials_started_by_fkey"
		}).onDelete("set null"),
	primaryKey({ columns: [table.organization_id, table.module_id], name: "organization_module_trials_pkey"}),
	pgPolicy("organization_module_trials_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
]);

export const event_responses = pgTable("event_responses", {
	event_id: uuid().notNull(),
	user_id: uuid().notNull(),
	answer: text().notNull(),
	reason: text().default('').notNull(),
	answered_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
}, (table) => [
	index("idx_event_responses_user").using("btree", table.user_id.asc().nullsLast()),
	foreignKey({
			columns: [table.event_id],
			foreignColumns: [events.id],
			name: "event_responses_event_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "event_responses_user_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.event_id, table.user_id], name: "event_responses_pkey"}),
	pgPolicy("event_responses_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(EXISTS ( SELECT 1
   FROM events p
  WHERE (p.id = event_responses.event_id)))`, withCheck: sql`(EXISTS ( SELECT 1
   FROM events p
  WHERE (p.id = event_responses.event_id)))`  }),
	check("event_responses_answer_check", sql`answer = ANY (ARRAY['yes'::text, 'no'::text, 'maybe'::text])`),
]);

export const vault_object_group_keys = pgTable("vault_object_group_keys", {
	organization_id: uuid().notNull(),
	object_kind: text().notNull(),
	object_id: uuid().notNull(),
	group_id: uuid().notNull(),
	wrapped_key: text().notNull(),
}, (table) => [
	index("idx_vault_object_group_keys_group").using("btree", table.group_id.asc().nullsLast()),
	foreignKey({
			columns: [table.group_id],
			foreignColumns: [vault_groups.id],
			name: "vault_object_group_keys_group_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "vault_object_group_keys_organization_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.object_kind, table.object_id, table.group_id], name: "vault_object_group_keys_pkey"}),
	pgPolicy("vault_object_group_keys_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("vault_object_group_keys_object_kind_check", sql`object_kind ~ '^[a-z][a-z0-9]*\.[a-z][a-z0-9_]*$'::text`),
]);

export const vault_object_escrow = pgTable("vault_object_escrow", {
	organization_id: uuid().notNull(),
	object_kind: text().notNull(),
	object_id: uuid().notNull(),
	sealed_key: text().notNull(),
	key_id: text().notNull(),
}, (table) => [
	index("idx_vault_object_escrow_org").using("btree", table.organization_id.asc().nullsLast()),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "vault_object_escrow_organization_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.object_kind, table.object_id], name: "vault_object_escrow_pkey"}),
	pgPolicy("vault_object_escrow_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("vault_object_escrow_object_kind_check", sql`object_kind ~ '^[a-z][a-z0-9]*\.[a-z][a-z0-9_]*$'::text`),
]);

export const organization_licenses = pgTable("organization_licenses", {
	organization_id: uuid().notNull(),
	module_id: text().notNull(),
	valid_until: date(),
	reminded_for: date(),
	plan: text(),
}, (table) => [
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "organization_licenses_organization_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.organization_id, table.module_id], name: "organization_licenses_pkey"}),
	pgPolicy("organization_licenses_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("organization_licenses_plan_check", sql`(plan IS NULL) OR (plan ~ '^[a-z][a-z0-9-]{0,30}$'::text)`),
]);

export const list_entry_interests = pgTable("list_entry_interests", {
	organization_id: uuid().notNull(),
	entry_id: uuid().notNull(),
	user_id: uuid().notNull(),
	message: text().default('').notNull(),
	at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
}, (table) => [
	index("idx_list_entry_interests_org").using("btree", table.organization_id.asc().nullsLast()),
	foreignKey({
			columns: [table.entry_id],
			foreignColumns: [list_entries.id],
			name: "list_entry_interests_entry_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "list_entry_interests_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "list_entry_interests_user_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.entry_id, table.user_id], name: "list_entry_interests_pkey"}),
	pgPolicy("list_entry_interests_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("list_entry_interests_message_check", sql`length(message) <= 1000`),
]);

export const vault_object_keys = pgTable("vault_object_keys", {
	organization_id: uuid().notNull(),
	object_kind: text().notNull(),
	object_id: uuid().notNull(),
	user_id: uuid().notNull(),
	wrapped_key: text().notNull(),
	granted_by: uuid(),
}, (table) => [
	index("idx_vault_object_keys_org").using("btree", table.organization_id.asc().nullsLast()),
	index("idx_vault_object_keys_user").using("btree", table.user_id.asc().nullsLast()),
	foreignKey({
			columns: [table.granted_by],
			foreignColumns: [users.id],
			name: "vault_object_keys_granted_by_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.organization_id],
			foreignColumns: [organizations.id],
			name: "vault_object_keys_organization_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: "vault_object_keys_user_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.object_kind, table.object_id, table.user_id], name: "vault_object_keys_pkey"}),
	pgPolicy("vault_object_keys_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`, withCheck: sql`(organization_id = (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid)`  }),
	check("vault_object_keys_object_kind_check", sql`object_kind ~ '^[a-z][a-z0-9]*\.[a-z][a-z0-9_]*$'::text`),
]);

export const event_guest_responses = pgTable("event_guest_responses", {
	event_id: uuid().notNull(),
	person_ref: varchar({ length: 120 }).notNull(),
	answer: text().notNull(),
	reason: text().default('').notNull(),
	answered_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	via: varchar({ length: 10 }).default('link').notNull(),
}, (table) => [
	index("idx_event_guest_responses_person").using("btree", table.person_ref.asc().nullsLast()),
	foreignKey({
			columns: [table.event_id],
			foreignColumns: [events.id],
			name: "event_guest_responses_event_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.event_id, table.person_ref], name: "event_guest_responses_pkey"}),
	pgPolicy("event_guest_responses_org_isolation", { as: "permissive", for: "all", to: ["app_tenant"], using: sql`(EXISTS ( SELECT 1
   FROM events p
  WHERE (p.id = event_guest_responses.event_id)))`, withCheck: sql`(EXISTS ( SELECT 1
   FROM events p
  WHERE (p.id = event_guest_responses.event_id)))`  }),
	check("event_guest_responses_answer_check", sql`answer = ANY (ARRAY['yes'::text, 'no'::text, 'maybe'::text])`),
	check("event_guest_responses_via_check", sql`(via)::text = ANY ((ARRAY['link'::character varying, 'mail'::character varying])::text[])`),
]);
export const audit = pgView("audit", {	uuid: uuid(),
	entity: varchar({ length: 64 }),
	entity_uuid: varchar({ length: 255 }),
	action: varchar({ length: 128 }),
	actionby: uuid(),
	organization_id: uuid(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }),
}).as(sql`SELECT id AS uuid, target_type AS entity, target_id AS entity_uuid, action, actor_user_id AS actionby, organization_id, created_at FROM audit_logs`);