import { relations } from "drizzle-orm/relations";
import { users, organizations, organization_domains, organization_memberships, roles, organization_invitations, audit_logs, customer_contacts, projects, customers, project_times, subprojects, timesheet_periods, workflow_definitions, static_data, versions, teams, workflows, notifications, work_times, documents, absences, field_config, work_time_months, locations, org_holidays, vacation_entitlements, project_time_periods, timesheet_documents, flow_messages, flows, saved_reports, report_schedules, exchange_rates, news_posts, ai_usage, assistant_prompts, work_schedules, demo_companies, organization_esign_keys, support_conversations, support_messages, esign_requests, departments, customer_documents, personnel_documents, balance_years, core_events, employee_assignments, organization_ai_keys, scim_tokens, balance_adjustments, vault_groups, report_runs, flow_trigger_runs, vault_user_keys, events, customer_notes, flow_triggers, library_folders, library_files, absence_blocks, website_pages, mail_outbox, website_albums, organization_mail, lists, list_entries, list_counts, website_imports, test_mails, event_signups, sent_mails, received_mails, mcp_clients, mcp_requests, mcp_grants, mcp_codes, mcp_tokens, rulebook_circumstances, websites, permissions, role_permissions, team_members, newsletter_deliveries, newsletter_subscribers, membership_roles, news_post_reads, vault_group_members, backup_tombstones, website_views, organization_module_trials, event_responses, vault_object_group_keys, vault_object_escrow, organization_licenses, list_entry_interests, vault_object_keys, event_guest_responses } from "./schema";

export const organizationsRelations = relations(organizations, ({one, many}) => ({
	user: one(users, {
		fields: [organizations.created_by_user_id],
		references: [users.id],
		relationName: "organizations_created_by_user_id_users_id"
	}),
	organization: one(organizations, {
		fields: [organizations.parent_organization_id],
		references: [organizations.id],
		relationName: "organizations_parent_organization_id_organizations_id"
	}),
	organizations: many(organizations, {
		relationName: "organizations_parent_organization_id_organizations_id"
	}),
	organization_domains: many(organization_domains),
	organization_memberships: many(organization_memberships),
	roles: many(roles),
	organization_invitations: many(organization_invitations),
	users: many(users, {
		relationName: "users_organization_id_organizations_id"
	}),
	audit_logs: many(audit_logs),
	projects: many(projects),
	project_times: many(project_times),
	timesheet_periods: many(timesheet_periods),
	workflow_definitions: many(workflow_definitions),
	static_data: many(static_data),
	versions: many(versions),
	workflows: many(workflows),
	notifications: many(notifications),
	work_times: many(work_times),
	absences: many(absences),
	documents: many(documents),
	field_configs: many(field_config),
	work_time_months: many(work_time_months),
	org_holidays: many(org_holidays),
	vacation_entitlements: many(vacation_entitlements),
	project_time_periods: many(project_time_periods),
	timesheet_documents: many(timesheet_documents),
	saved_reports: many(saved_reports),
	report_schedules: many(report_schedules),
	exchange_rates: many(exchange_rates),
	news_posts: many(news_posts),
	ai_usages: many(ai_usage),
	assistant_prompts: many(assistant_prompts),
	work_schedules: many(work_schedules),
	subprojects: many(subprojects),
	customer_contacts: many(customer_contacts),
	demo_companies: many(demo_companies),
	organization_esign_keys: many(organization_esign_keys),
	support_conversations: many(support_conversations),
	customers: many(customers),
	esign_requests: many(esign_requests),
	departments: many(departments),
	customer_documents: many(customer_documents),
	personnel_documents: many(personnel_documents),
	balance_years: many(balance_years),
	core_events: many(core_events),
	employee_assignments: many(employee_assignments),
	organization_ai_keys: many(organization_ai_keys),
	scim_tokens: many(scim_tokens),
	balance_adjustments: many(balance_adjustments),
	vault_groups: many(vault_groups),
	report_runs: many(report_runs),
	flow_trigger_runs: many(flow_trigger_runs),
	events: many(events),
	customer_notes: many(customer_notes),
	flow_triggers: many(flow_triggers),
	flows: many(flows),
	locations: many(locations),
	teams: many(teams),
	library_folders: many(library_folders),
	library_files: many(library_files),
	absence_blocks: many(absence_blocks),
	website_pages: many(website_pages),
	mail_outboxes: many(mail_outbox),
	website_albums: many(website_albums),
	organization_mails: many(organization_mail),
	lists: many(lists),
	list_entries: many(list_entries),
	list_counts: many(list_counts),
	website_imports: many(website_imports),
	test_mails: many(test_mails),
	event_signups: many(event_signups),
	sent_mails: many(sent_mails),
	received_mails: many(received_mails),
	mcp_grants: many(mcp_grants),
	rulebook_circumstances: many(rulebook_circumstances),
	websites: many(websites),
	backup_tombstones: many(backup_tombstones),
	website_views: many(website_views),
	organization_module_trials: many(organization_module_trials),
	vault_object_group_keys: many(vault_object_group_keys),
	vault_object_escrows: many(vault_object_escrow),
	organization_licenses: many(organization_licenses),
	list_entry_interests: many(list_entry_interests),
	vault_object_keys: many(vault_object_keys),
}));

export const usersRelations = relations(users, ({one, many}) => ({
	organizations: many(organizations, {
		relationName: "organizations_created_by_user_id_users_id"
	}),
	organization_memberships_deputy_user_id: many(organization_memberships, {
		relationName: "organization_memberships_deputy_user_id_users_id"
	}),
	organization_memberships_user_id: many(organization_memberships, {
		relationName: "organization_memberships_user_id_users_id"
	}),
	organization_invitations: many(organization_invitations),
	organization: one(organizations, {
		fields: [users.organization_id],
		references: [organizations.id],
		relationName: "users_organization_id_organizations_id"
	}),
	audit_logs: many(audit_logs),
	projects: many(projects),
	project_times: many(project_times),
	timesheet_periods_reviewed_by_user_id: many(timesheet_periods, {
		relationName: "timesheet_periods_reviewed_by_user_id_users_id"
	}),
	timesheet_periods_user_id: many(timesheet_periods, {
		relationName: "timesheet_periods_user_id_users_id"
	}),
	versions_created_by_user_id: many(versions, {
		relationName: "versions_created_by_user_id_users_id"
	}),
	versions_lastmodified_by_user_id: many(versions, {
		relationName: "versions_lastmodified_by_user_id_users_id"
	}),
	notifications: many(notifications),
	work_times: many(work_times),
	absences_reviewed_by_user_id: many(absences, {
		relationName: "absences_reviewed_by_user_id_users_id"
	}),
	absences_user_id: many(absences, {
		relationName: "absences_user_id_users_id"
	}),
	documents: many(documents),
	work_time_months_closed_by_user_id: many(work_time_months, {
		relationName: "work_time_months_closed_by_user_id_users_id"
	}),
	work_time_months_user_id: many(work_time_months, {
		relationName: "work_time_months_user_id_users_id"
	}),
	vacation_entitlements: many(vacation_entitlements),
	project_time_periods_reviewed_by_user_id: many(project_time_periods, {
		relationName: "project_time_periods_reviewed_by_user_id_users_id"
	}),
	project_time_periods_user_id: many(project_time_periods, {
		relationName: "project_time_periods_user_id_users_id"
	}),
	timesheet_documents: many(timesheet_documents),
	flow_messages: many(flow_messages),
	saved_reports: many(saved_reports),
	news_posts: many(news_posts),
	ai_usages: many(ai_usage),
	assistant_prompts: many(assistant_prompts),
	work_schedules: many(work_schedules),
	subprojects: many(subprojects),
	organization_esign_keys: many(organization_esign_keys),
	support_conversations: many(support_conversations),
	support_messages: many(support_messages),
	customers: many(customers),
	esign_requests: many(esign_requests),
	departments: many(departments),
	customer_documents: many(customer_documents),
	personnel_documents_uploaded_by_user_id: many(personnel_documents, {
		relationName: "personnel_documents_uploaded_by_user_id_users_id"
	}),
	personnel_documents_user_id: many(personnel_documents, {
		relationName: "personnel_documents_user_id_users_id"
	}),
	balance_years_closed_by_user_id: many(balance_years, {
		relationName: "balance_years_closed_by_user_id_users_id"
	}),
	balance_years_user_id: many(balance_years, {
		relationName: "balance_years_user_id_users_id"
	}),
	core_events_actor_user_id: many(core_events, {
		relationName: "core_events_actor_user_id_users_id"
	}),
	core_events_user_id: many(core_events, {
		relationName: "core_events_user_id_users_id"
	}),
	employee_assignments_manager_user_id: many(employee_assignments, {
		relationName: "employee_assignments_manager_user_id_users_id"
	}),
	employee_assignments_user_id: many(employee_assignments, {
		relationName: "employee_assignments_user_id_users_id"
	}),
	scim_tokens: many(scim_tokens),
	balance_adjustments_created_by_user_id: many(balance_adjustments, {
		relationName: "balance_adjustments_created_by_user_id_users_id"
	}),
	balance_adjustments_user_id: many(balance_adjustments, {
		relationName: "balance_adjustments_user_id_users_id"
	}),
	vault_groups: many(vault_groups),
	report_runs: many(report_runs),
	flow_trigger_runs: many(flow_trigger_runs),
	vault_user_keys: many(vault_user_keys),
	events: many(events),
	customer_notes: many(customer_notes),
	flows_about_user_id: many(flows, {
		relationName: "flows_about_user_id_users_id"
	}),
	flows_assignee_user_id: many(flows, {
		relationName: "flows_assignee_user_id_users_id"
	}),
	flows_requester_user_id: many(flows, {
		relationName: "flows_requester_user_id_users_id"
	}),
	teams: many(teams),
	library_files: many(library_files),
	absence_blocks: many(absence_blocks),
	lists: many(lists),
	list_entries: many(list_entries),
	list_counts_closed_by: many(list_counts, {
		relationName: "list_counts_closed_by_users_id"
	}),
	list_counts_started_by: many(list_counts, {
		relationName: "list_counts_started_by_users_id"
	}),
	website_imports: many(website_imports),
	received_mails: many(received_mails),
	mcp_grants: many(mcp_grants),
	rulebook_circumstances_confirmed_by: many(rulebook_circumstances, {
		relationName: "rulebook_circumstances_confirmed_by_users_id"
	}),
	rulebook_circumstances_user_id: many(rulebook_circumstances, {
		relationName: "rulebook_circumstances_user_id_users_id"
	}),
	membership_roles: many(membership_roles),
	news_post_reads: many(news_post_reads),
	vault_group_members_granted_by: many(vault_group_members, {
		relationName: "vault_group_members_granted_by_users_id"
	}),
	vault_group_members_user_id: many(vault_group_members, {
		relationName: "vault_group_members_user_id_users_id"
	}),
	organization_module_trials: many(organization_module_trials),
	event_responses: many(event_responses),
	list_entry_interests: many(list_entry_interests),
	vault_object_keys_granted_by: many(vault_object_keys, {
		relationName: "vault_object_keys_granted_by_users_id"
	}),
	vault_object_keys_user_id: many(vault_object_keys, {
		relationName: "vault_object_keys_user_id_users_id"
	}),
}));

export const organization_domainsRelations = relations(organization_domains, ({one}) => ({
	organization: one(organizations, {
		fields: [organization_domains.organization_id],
		references: [organizations.id]
	}),
}));

export const organization_membershipsRelations = relations(organization_memberships, ({one, many}) => ({
	user_deputy_user_id: one(users, {
		fields: [organization_memberships.deputy_user_id],
		references: [users.id],
		relationName: "organization_memberships_deputy_user_id_users_id"
	}),
	organization: one(organizations, {
		fields: [organization_memberships.organization_id],
		references: [organizations.id]
	}),
	user_user_id: one(users, {
		fields: [organization_memberships.user_id],
		references: [users.id],
		relationName: "organization_memberships_user_id_users_id"
	}),
	team_members: many(team_members),
	membership_roles: many(membership_roles),
}));

export const rolesRelations = relations(roles, ({one, many}) => ({
	organization: one(organizations, {
		fields: [roles.organization_id],
		references: [organizations.id]
	}),
	organization_invitations: many(organization_invitations),
	role_permissions: many(role_permissions),
	team_members: many(team_members),
	membership_roles: many(membership_roles),
}));

export const organization_invitationsRelations = relations(organization_invitations, ({one}) => ({
	user: one(users, {
		fields: [organization_invitations.invited_by_user_id],
		references: [users.id]
	}),
	organization: one(organizations, {
		fields: [organization_invitations.organization_id],
		references: [organizations.id]
	}),
	role: one(roles, {
		fields: [organization_invitations.role_id],
		references: [roles.id]
	}),
}));

export const audit_logsRelations = relations(audit_logs, ({one}) => ({
	user: one(users, {
		fields: [audit_logs.actor_user_id],
		references: [users.id]
	}),
	organization: one(organizations, {
		fields: [audit_logs.organization_id],
		references: [organizations.id]
	}),
}));

export const projectsRelations = relations(projects, ({one, many}) => ({
	customer_contact: one(customer_contacts, {
		fields: [projects.customer_contact_id],
		references: [customer_contacts.id]
	}),
	customer: one(customers, {
		fields: [projects.customer_id],
		references: [customers.id]
	}),
	organization: one(organizations, {
		fields: [projects.organization_id],
		references: [organizations.id]
	}),
	user: one(users, {
		fields: [projects.owner_user_id],
		references: [users.id]
	}),
	project_times: many(project_times),
	project_time_periods: many(project_time_periods),
	subprojects: many(subprojects),
	customer_notes: many(customer_notes),
	absence_blocks: many(absence_blocks),
}));

export const customer_contactsRelations = relations(customer_contacts, ({one, many}) => ({
	projects: many(projects),
	subprojects: many(subprojects),
	customer: one(customers, {
		fields: [customer_contacts.customer_id],
		references: [customers.id]
	}),
	organization: one(organizations, {
		fields: [customer_contacts.organization_id],
		references: [organizations.id]
	}),
}));

export const customersRelations = relations(customers, ({one, many}) => ({
	projects: many(projects),
	customer_contacts: many(customer_contacts),
	organization: one(organizations, {
		fields: [customers.organization_id],
		references: [organizations.id]
	}),
	user: one(users, {
		fields: [customers.owner_user_id],
		references: [users.id]
	}),
	customer_documents: many(customer_documents),
	customer_notes: many(customer_notes),
}));

export const project_timesRelations = relations(project_times, ({one}) => ({
	organization: one(organizations, {
		fields: [project_times.organization_id],
		references: [organizations.id]
	}),
	project: one(projects, {
		fields: [project_times.project_id],
		references: [projects.id]
	}),
	subproject: one(subprojects, {
		fields: [project_times.subproject_id],
		references: [subprojects.id]
	}),
	user: one(users, {
		fields: [project_times.user_id],
		references: [users.id]
	}),
}));

export const subprojectsRelations = relations(subprojects, ({one, many}) => ({
	project_times: many(project_times),
	customer_contact: one(customer_contacts, {
		fields: [subprojects.customer_contact_id],
		references: [customer_contacts.id]
	}),
	organization: one(organizations, {
		fields: [subprojects.organization_id],
		references: [organizations.id]
	}),
	user: one(users, {
		fields: [subprojects.owner_user_id],
		references: [users.id]
	}),
	project: one(projects, {
		fields: [subprojects.project_id],
		references: [projects.id]
	}),
}));

export const timesheet_periodsRelations = relations(timesheet_periods, ({one, many}) => ({
	organization: one(organizations, {
		fields: [timesheet_periods.organization_id],
		references: [organizations.id]
	}),
	user_reviewed_by_user_id: one(users, {
		fields: [timesheet_periods.reviewed_by_user_id],
		references: [users.id],
		relationName: "timesheet_periods_reviewed_by_user_id_users_id"
	}),
	user_user_id: one(users, {
		fields: [timesheet_periods.user_id],
		references: [users.id],
		relationName: "timesheet_periods_user_id_users_id"
	}),
	work_time_months: many(work_time_months),
	timesheet_documents: many(timesheet_documents),
}));

export const workflow_definitionsRelations = relations(workflow_definitions, ({one, many}) => ({
	organization: one(organizations, {
		fields: [workflow_definitions.organization_id],
		references: [organizations.id]
	}),
	workflows: many(workflows),
}));

export const static_dataRelations = relations(static_data, ({one}) => ({
	organization: one(organizations, {
		fields: [static_data.organization_id],
		references: [organizations.id]
	}),
}));

export const versionsRelations = relations(versions, ({one}) => ({
	user_created_by_user_id: one(users, {
		fields: [versions.created_by_user_id],
		references: [users.id],
		relationName: "versions_created_by_user_id_users_id"
	}),
	user_lastmodified_by_user_id: one(users, {
		fields: [versions.lastmodified_by_user_id],
		references: [users.id],
		relationName: "versions_lastmodified_by_user_id_users_id"
	}),
	organization: one(organizations, {
		fields: [versions.organization_id],
		references: [organizations.id]
	}),
}));

export const workflowsRelations = relations(workflows, ({one, many}) => ({
	team: one(teams, {
		fields: [workflows.assigned_to_team_id],
		references: [teams.id]
	}),
	organization: one(organizations, {
		fields: [workflows.organization_id],
		references: [organizations.id]
	}),
	workflow_definition: one(workflow_definitions, {
		fields: [workflows.workflow_def_id],
		references: [workflow_definitions.workflow_def_id]
	}),
	notifications: many(notifications),
}));

export const teamsRelations = relations(teams, ({one, many}) => ({
	workflows: many(workflows),
	user: one(users, {
		fields: [teams.lead_user_id],
		references: [users.id]
	}),
	organization: one(organizations, {
		fields: [teams.organization_id],
		references: [organizations.id]
	}),
	absence_blocks: many(absence_blocks),
	team_members: many(team_members),
}));

export const notificationsRelations = relations(notifications, ({one}) => ({
	organization: one(organizations, {
		fields: [notifications.organization_id],
		references: [organizations.id]
	}),
	user: one(users, {
		fields: [notifications.recipient_user_id],
		references: [users.id]
	}),
	workflow: one(workflows, {
		fields: [notifications.workflow_id],
		references: [workflows.workflow_id]
	}),
}));

export const work_timesRelations = relations(work_times, ({one}) => ({
	organization: one(organizations, {
		fields: [work_times.organization_id],
		references: [organizations.id]
	}),
	user: one(users, {
		fields: [work_times.user_id],
		references: [users.id]
	}),
}));

export const absencesRelations = relations(absences, ({one}) => ({
	document: one(documents, {
		fields: [absences.document_id],
		references: [documents.id]
	}),
	organization: one(organizations, {
		fields: [absences.organization_id],
		references: [organizations.id]
	}),
	user_reviewed_by_user_id: one(users, {
		fields: [absences.reviewed_by_user_id],
		references: [users.id],
		relationName: "absences_reviewed_by_user_id_users_id"
	}),
	user_user_id: one(users, {
		fields: [absences.user_id],
		references: [users.id],
		relationName: "absences_user_id_users_id"
	}),
}));

export const documentsRelations = relations(documents, ({one, many}) => ({
	absences: many(absences),
	organization: one(organizations, {
		fields: [documents.organization_id],
		references: [organizations.id]
	}),
	user: one(users, {
		fields: [documents.uploaded_by_user_id],
		references: [users.id]
	}),
	timesheet_documents: many(timesheet_documents),
	esign_requests: many(esign_requests),
	customer_documents: many(customer_documents),
	personnel_documents: many(personnel_documents),
	report_runs: many(report_runs),
	library_files: many(library_files),
	website_pages: many(website_pages),
	websites: many(websites),
}));

export const field_configRelations = relations(field_config, ({one}) => ({
	organization: one(organizations, {
		fields: [field_config.organization_id],
		references: [organizations.id]
	}),
}));

export const work_time_monthsRelations = relations(work_time_months, ({one}) => ({
	user_closed_by_user_id: one(users, {
		fields: [work_time_months.closed_by_user_id],
		references: [users.id],
		relationName: "work_time_months_closed_by_user_id_users_id"
	}),
	organization: one(organizations, {
		fields: [work_time_months.organization_id],
		references: [organizations.id]
	}),
	timesheet_period: one(timesheet_periods, {
		fields: [work_time_months.timesheet_period_id],
		references: [timesheet_periods.id]
	}),
	user_user_id: one(users, {
		fields: [work_time_months.user_id],
		references: [users.id],
		relationName: "work_time_months_user_id_users_id"
	}),
}));

export const org_holidaysRelations = relations(org_holidays, ({one}) => ({
	location: one(locations, {
		fields: [org_holidays.location_id],
		references: [locations.id]
	}),
	organization: one(organizations, {
		fields: [org_holidays.organization_id],
		references: [organizations.id]
	}),
}));

export const locationsRelations = relations(locations, ({one, many}) => ({
	org_holidays: many(org_holidays),
	employee_assignments: many(employee_assignments),
	organization: one(organizations, {
		fields: [locations.organization_id],
		references: [organizations.id]
	}),
}));

export const vacation_entitlementsRelations = relations(vacation_entitlements, ({one}) => ({
	organization: one(organizations, {
		fields: [vacation_entitlements.organization_id],
		references: [organizations.id]
	}),
	user: one(users, {
		fields: [vacation_entitlements.user_id],
		references: [users.id]
	}),
}));

export const project_time_periodsRelations = relations(project_time_periods, ({one}) => ({
	organization: one(organizations, {
		fields: [project_time_periods.organization_id],
		references: [organizations.id]
	}),
	project: one(projects, {
		fields: [project_time_periods.project_id],
		references: [projects.id]
	}),
	user_reviewed_by_user_id: one(users, {
		fields: [project_time_periods.reviewed_by_user_id],
		references: [users.id],
		relationName: "project_time_periods_reviewed_by_user_id_users_id"
	}),
	user_user_id: one(users, {
		fields: [project_time_periods.user_id],
		references: [users.id],
		relationName: "project_time_periods_user_id_users_id"
	}),
}));

export const timesheet_documentsRelations = relations(timesheet_documents, ({one}) => ({
	document: one(documents, {
		fields: [timesheet_documents.document_id],
		references: [documents.id]
	}),
	organization: one(organizations, {
		fields: [timesheet_documents.organization_id],
		references: [organizations.id]
	}),
	timesheet_period: one(timesheet_periods, {
		fields: [timesheet_documents.timesheet_period_id],
		references: [timesheet_periods.id]
	}),
	user: one(users, {
		fields: [timesheet_documents.user_id],
		references: [users.id]
	}),
}));

export const flow_messagesRelations = relations(flow_messages, ({one}) => ({
	user: one(users, {
		fields: [flow_messages.author_user_id],
		references: [users.id]
	}),
	flow: one(flows, {
		fields: [flow_messages.flow_id],
		references: [flows.id]
	}),
}));

export const flowsRelations = relations(flows, ({one, many}) => ({
	flow_messages: many(flow_messages),
	user_about_user_id: one(users, {
		fields: [flows.about_user_id],
		references: [users.id],
		relationName: "flows_about_user_id_users_id"
	}),
	user_assignee_user_id: one(users, {
		fields: [flows.assignee_user_id],
		references: [users.id],
		relationName: "flows_assignee_user_id_users_id"
	}),
	organization: one(organizations, {
		fields: [flows.organization_id],
		references: [organizations.id]
	}),
	user_requester_user_id: one(users, {
		fields: [flows.requester_user_id],
		references: [users.id],
		relationName: "flows_requester_user_id_users_id"
	}),
	department: one(departments, {
		fields: [flows.target_department_id],
		references: [departments.id]
	}),
}));

export const saved_reportsRelations = relations(saved_reports, ({one, many}) => ({
	organization: one(organizations, {
		fields: [saved_reports.organization_id],
		references: [organizations.id]
	}),
	user: one(users, {
		fields: [saved_reports.owner_user_id],
		references: [users.id]
	}),
	report_schedules: many(report_schedules),
}));

export const report_schedulesRelations = relations(report_schedules, ({one, many}) => ({
	organization: one(organizations, {
		fields: [report_schedules.organization_id],
		references: [organizations.id]
	}),
	saved_report: one(saved_reports, {
		fields: [report_schedules.saved_report_id],
		references: [saved_reports.id]
	}),
	report_runs: many(report_runs),
}));

export const exchange_ratesRelations = relations(exchange_rates, ({one}) => ({
	organization: one(organizations, {
		fields: [exchange_rates.organization_id],
		references: [organizations.id]
	}),
}));

export const news_postsRelations = relations(news_posts, ({one, many}) => ({
	user: one(users, {
		fields: [news_posts.author_user_id],
		references: [users.id]
	}),
	organization: one(organizations, {
		fields: [news_posts.organization_id],
		references: [organizations.id]
	}),
	newsletter_deliveries: many(newsletter_deliveries),
	news_post_reads: many(news_post_reads),
}));

export const ai_usageRelations = relations(ai_usage, ({one}) => ({
	organization: one(organizations, {
		fields: [ai_usage.organization_id],
		references: [organizations.id]
	}),
	user: one(users, {
		fields: [ai_usage.user_id],
		references: [users.id]
	}),
}));

export const assistant_promptsRelations = relations(assistant_prompts, ({one}) => ({
	organization: one(organizations, {
		fields: [assistant_prompts.organization_id],
		references: [organizations.id]
	}),
	user: one(users, {
		fields: [assistant_prompts.user_id],
		references: [users.id]
	}),
}));

export const work_schedulesRelations = relations(work_schedules, ({one}) => ({
	organization: one(organizations, {
		fields: [work_schedules.organization_id],
		references: [organizations.id]
	}),
	user: one(users, {
		fields: [work_schedules.user_id],
		references: [users.id]
	}),
}));

export const demo_companiesRelations = relations(demo_companies, ({one}) => ({
	organization: one(organizations, {
		fields: [demo_companies.organization_id],
		references: [organizations.id]
	}),
}));

export const organization_esign_keysRelations = relations(organization_esign_keys, ({one}) => ({
	organization: one(organizations, {
		fields: [organization_esign_keys.organization_id],
		references: [organizations.id]
	}),
	user: one(users, {
		fields: [organization_esign_keys.updated_by],
		references: [users.id]
	}),
}));

export const support_conversationsRelations = relations(support_conversations, ({one, many}) => ({
	organization: one(organizations, {
		fields: [support_conversations.organization_id],
		references: [organizations.id]
	}),
	user: one(users, {
		fields: [support_conversations.user_id],
		references: [users.id]
	}),
	support_messages: many(support_messages),
}));

export const support_messagesRelations = relations(support_messages, ({one}) => ({
	support_conversation: one(support_conversations, {
		fields: [support_messages.conversation_id],
		references: [support_conversations.id]
	}),
	user: one(users, {
		fields: [support_messages.operator_user_id],
		references: [users.id]
	}),
}));

export const esign_requestsRelations = relations(esign_requests, ({one}) => ({
	organization: one(organizations, {
		fields: [esign_requests.organization_id],
		references: [organizations.id]
	}),
	user: one(users, {
		fields: [esign_requests.requested_by_user_id],
		references: [users.id]
	}),
	document: one(documents, {
		fields: [esign_requests.signed_document_id],
		references: [documents.id]
	}),
}));

export const departmentsRelations = relations(departments, ({one, many}) => ({
	user: one(users, {
		fields: [departments.leader_user_id],
		references: [users.id]
	}),
	organization: one(organizations, {
		fields: [departments.organization_id],
		references: [organizations.id]
	}),
	employee_assignments: many(employee_assignments),
	vault_groups: many(vault_groups),
	flow_triggers: many(flow_triggers),
	flows: many(flows),
	absence_blocks: many(absence_blocks),
}));

export const customer_documentsRelations = relations(customer_documents, ({one}) => ({
	customer: one(customers, {
		fields: [customer_documents.customer_id],
		references: [customers.id]
	}),
	document: one(documents, {
		fields: [customer_documents.document_id],
		references: [documents.id]
	}),
	organization: one(organizations, {
		fields: [customer_documents.organization_id],
		references: [organizations.id]
	}),
	user: one(users, {
		fields: [customer_documents.uploaded_by_user_id],
		references: [users.id]
	}),
}));

export const personnel_documentsRelations = relations(personnel_documents, ({one}) => ({
	document: one(documents, {
		fields: [personnel_documents.document_id],
		references: [documents.id]
	}),
	organization: one(organizations, {
		fields: [personnel_documents.organization_id],
		references: [organizations.id]
	}),
	user_uploaded_by_user_id: one(users, {
		fields: [personnel_documents.uploaded_by_user_id],
		references: [users.id],
		relationName: "personnel_documents_uploaded_by_user_id_users_id"
	}),
	user_user_id: one(users, {
		fields: [personnel_documents.user_id],
		references: [users.id],
		relationName: "personnel_documents_user_id_users_id"
	}),
}));

export const balance_yearsRelations = relations(balance_years, ({one}) => ({
	user_closed_by_user_id: one(users, {
		fields: [balance_years.closed_by_user_id],
		references: [users.id],
		relationName: "balance_years_closed_by_user_id_users_id"
	}),
	organization: one(organizations, {
		fields: [balance_years.organization_id],
		references: [organizations.id]
	}),
	user_user_id: one(users, {
		fields: [balance_years.user_id],
		references: [users.id],
		relationName: "balance_years_user_id_users_id"
	}),
}));

export const core_eventsRelations = relations(core_events, ({one}) => ({
	user_actor_user_id: one(users, {
		fields: [core_events.actor_user_id],
		references: [users.id],
		relationName: "core_events_actor_user_id_users_id"
	}),
	organization: one(organizations, {
		fields: [core_events.organization_id],
		references: [organizations.id]
	}),
	user_user_id: one(users, {
		fields: [core_events.user_id],
		references: [users.id],
		relationName: "core_events_user_id_users_id"
	}),
}));

export const employee_assignmentsRelations = relations(employee_assignments, ({one}) => ({
	department: one(departments, {
		fields: [employee_assignments.department_id],
		references: [departments.id]
	}),
	location: one(locations, {
		fields: [employee_assignments.location_id],
		references: [locations.id]
	}),
	user_manager_user_id: one(users, {
		fields: [employee_assignments.manager_user_id],
		references: [users.id],
		relationName: "employee_assignments_manager_user_id_users_id"
	}),
	organization: one(organizations, {
		fields: [employee_assignments.organization_id],
		references: [organizations.id]
	}),
	user_user_id: one(users, {
		fields: [employee_assignments.user_id],
		references: [users.id],
		relationName: "employee_assignments_user_id_users_id"
	}),
}));

export const organization_ai_keysRelations = relations(organization_ai_keys, ({one}) => ({
	organization: one(organizations, {
		fields: [organization_ai_keys.organization_id],
		references: [organizations.id]
	}),
}));

export const scim_tokensRelations = relations(scim_tokens, ({one}) => ({
	user: one(users, {
		fields: [scim_tokens.created_by_user_id],
		references: [users.id]
	}),
	organization: one(organizations, {
		fields: [scim_tokens.organization_id],
		references: [organizations.id]
	}),
}));

export const balance_adjustmentsRelations = relations(balance_adjustments, ({one}) => ({
	user_created_by_user_id: one(users, {
		fields: [balance_adjustments.created_by_user_id],
		references: [users.id],
		relationName: "balance_adjustments_created_by_user_id_users_id"
	}),
	organization: one(organizations, {
		fields: [balance_adjustments.organization_id],
		references: [organizations.id]
	}),
	user_user_id: one(users, {
		fields: [balance_adjustments.user_id],
		references: [users.id],
		relationName: "balance_adjustments_user_id_users_id"
	}),
}));

export const vault_groupsRelations = relations(vault_groups, ({one, many}) => ({
	user: one(users, {
		fields: [vault_groups.created_by],
		references: [users.id]
	}),
	department: one(departments, {
		fields: [vault_groups.department_id],
		references: [departments.id]
	}),
	organization: one(organizations, {
		fields: [vault_groups.organization_id],
		references: [organizations.id]
	}),
	vault_group_members: many(vault_group_members),
	vault_object_group_keys: many(vault_object_group_keys),
}));

export const report_runsRelations = relations(report_runs, ({one}) => ({
	document: one(documents, {
		fields: [report_runs.document_id],
		references: [documents.id]
	}),
	organization: one(organizations, {
		fields: [report_runs.organization_id],
		references: [organizations.id]
	}),
	report_schedule: one(report_schedules, {
		fields: [report_runs.schedule_id],
		references: [report_schedules.id]
	}),
	user: one(users, {
		fields: [report_runs.user_id],
		references: [users.id]
	}),
}));

export const flow_trigger_runsRelations = relations(flow_trigger_runs, ({one}) => ({
	user: one(users, {
		fields: [flow_trigger_runs.by_user_id],
		references: [users.id]
	}),
	organization: one(organizations, {
		fields: [flow_trigger_runs.organization_id],
		references: [organizations.id]
	}),
}));

export const vault_user_keysRelations = relations(vault_user_keys, ({one}) => ({
	user: one(users, {
		fields: [vault_user_keys.user_id],
		references: [users.id]
	}),
}));

export const eventsRelations = relations(events, ({one, many}) => ({
	user: one(users, {
		fields: [events.created_by],
		references: [users.id]
	}),
	organization: one(organizations, {
		fields: [events.organization_id],
		references: [organizations.id]
	}),
	website_albums: many(website_albums),
	event_signups: many(event_signups),
	event_responses: many(event_responses),
	event_guest_responses: many(event_guest_responses),
}));

export const customer_notesRelations = relations(customer_notes, ({one}) => ({
	user: one(users, {
		fields: [customer_notes.author_user_id],
		references: [users.id]
	}),
	customer: one(customers, {
		fields: [customer_notes.customer_id],
		references: [customers.id]
	}),
	organization: one(organizations, {
		fields: [customer_notes.organization_id],
		references: [organizations.id]
	}),
	project: one(projects, {
		fields: [customer_notes.project_id],
		references: [projects.id]
	}),
}));

export const flow_triggersRelations = relations(flow_triggers, ({one}) => ({
	department: one(departments, {
		fields: [flow_triggers.department_id],
		references: [departments.id]
	}),
	organization: one(organizations, {
		fields: [flow_triggers.organization_id],
		references: [organizations.id]
	}),
}));

export const library_foldersRelations = relations(library_folders, ({one, many}) => ({
	organization: one(organizations, {
		fields: [library_folders.organization_id],
		references: [organizations.id]
	}),
	library_files: many(library_files),
}));

export const library_filesRelations = relations(library_files, ({one}) => ({
	user: one(users, {
		fields: [library_files.added_by],
		references: [users.id]
	}),
	document: one(documents, {
		fields: [library_files.document_id],
		references: [documents.id]
	}),
	library_folder: one(library_folders, {
		fields: [library_files.folder_id],
		references: [library_folders.id]
	}),
	organization: one(organizations, {
		fields: [library_files.organization_id],
		references: [organizations.id]
	}),
}));

export const absence_blocksRelations = relations(absence_blocks, ({one}) => ({
	user: one(users, {
		fields: [absence_blocks.created_by_user_id],
		references: [users.id]
	}),
	department: one(departments, {
		fields: [absence_blocks.department_id],
		references: [departments.id]
	}),
	organization: one(organizations, {
		fields: [absence_blocks.organization_id],
		references: [organizations.id]
	}),
	project: one(projects, {
		fields: [absence_blocks.project_id],
		references: [projects.id]
	}),
	team: one(teams, {
		fields: [absence_blocks.team_id],
		references: [teams.id]
	}),
}));

export const website_pagesRelations = relations(website_pages, ({one, many}) => ({
	document: one(documents, {
		fields: [website_pages.hero_document_id],
		references: [documents.id]
	}),
	organization: one(organizations, {
		fields: [website_pages.organization_id],
		references: [organizations.id]
	}),
	website_page_parent_id: one(website_pages, {
		fields: [website_pages.parent_id],
		references: [website_pages.id],
		relationName: "website_pages_parent_id_website_pages_id"
	}),
	website_pages_parent_id: many(website_pages, {
		relationName: "website_pages_parent_id_website_pages_id"
	}),
	website_page_translation_of: one(website_pages, {
		fields: [website_pages.translation_of],
		references: [website_pages.id],
		relationName: "website_pages_translation_of_website_pages_id"
	}),
	website_pages_translation_of: many(website_pages, {
		relationName: "website_pages_translation_of_website_pages_id"
	}),
}));

export const mail_outboxRelations = relations(mail_outbox, ({one}) => ({
	organization: one(organizations, {
		fields: [mail_outbox.organization_id],
		references: [organizations.id]
	}),
}));

export const website_albumsRelations = relations(website_albums, ({one}) => ({
	event: one(events, {
		fields: [website_albums.event_id],
		references: [events.id]
	}),
	organization: one(organizations, {
		fields: [website_albums.organization_id],
		references: [organizations.id]
	}),
}));

export const organization_mailRelations = relations(organization_mail, ({one}) => ({
	organization: one(organizations, {
		fields: [organization_mail.organization_id],
		references: [organizations.id]
	}),
}));

export const listsRelations = relations(lists, ({one, many}) => ({
	organization: one(organizations, {
		fields: [lists.organization_id],
		references: [organizations.id]
	}),
	user: one(users, {
		fields: [lists.owner_user_id],
		references: [users.id]
	}),
	list_entries: many(list_entries),
	list_counts: many(list_counts),
}));

export const list_entriesRelations = relations(list_entries, ({one, many}) => ({
	user: one(users, {
		fields: [list_entries.added_by],
		references: [users.id]
	}),
	list: one(lists, {
		fields: [list_entries.list_id],
		references: [lists.id]
	}),
	organization: one(organizations, {
		fields: [list_entries.organization_id],
		references: [organizations.id]
	}),
	list_entry_interests: many(list_entry_interests),
}));

export const list_countsRelations = relations(list_counts, ({one}) => ({
	user_closed_by: one(users, {
		fields: [list_counts.closed_by],
		references: [users.id],
		relationName: "list_counts_closed_by_users_id"
	}),
	list: one(lists, {
		fields: [list_counts.list_id],
		references: [lists.id]
	}),
	organization: one(organizations, {
		fields: [list_counts.organization_id],
		references: [organizations.id]
	}),
	user_started_by: one(users, {
		fields: [list_counts.started_by],
		references: [users.id],
		relationName: "list_counts_started_by_users_id"
	}),
}));

export const website_importsRelations = relations(website_imports, ({one}) => ({
	organization: one(organizations, {
		fields: [website_imports.organization_id],
		references: [organizations.id]
	}),
	user: one(users, {
		fields: [website_imports.started_by],
		references: [users.id]
	}),
}));

export const test_mailsRelations = relations(test_mails, ({one}) => ({
	organization: one(organizations, {
		fields: [test_mails.organization_id],
		references: [organizations.id]
	}),
}));

export const event_signupsRelations = relations(event_signups, ({one}) => ({
	event: one(events, {
		fields: [event_signups.event_id],
		references: [events.id]
	}),
	organization: one(organizations, {
		fields: [event_signups.organization_id],
		references: [organizations.id]
	}),
}));

export const sent_mailsRelations = relations(sent_mails, ({one}) => ({
	organization: one(organizations, {
		fields: [sent_mails.organization_id],
		references: [organizations.id]
	}),
}));

export const received_mailsRelations = relations(received_mails, ({one}) => ({
	organization: one(organizations, {
		fields: [received_mails.organization_id],
		references: [organizations.id]
	}),
	user: one(users, {
		fields: [received_mails.replied_by],
		references: [users.id]
	}),
}));

export const mcp_requestsRelations = relations(mcp_requests, ({one}) => ({
	mcp_client: one(mcp_clients, {
		fields: [mcp_requests.client_id],
		references: [mcp_clients.id]
	}),
}));

export const mcp_clientsRelations = relations(mcp_clients, ({many}) => ({
	mcp_requests: many(mcp_requests),
	mcp_grants: many(mcp_grants),
}));

export const mcp_grantsRelations = relations(mcp_grants, ({one, many}) => ({
	mcp_client: one(mcp_clients, {
		fields: [mcp_grants.client_id],
		references: [mcp_clients.id]
	}),
	organization: one(organizations, {
		fields: [mcp_grants.organization_id],
		references: [organizations.id]
	}),
	user: one(users, {
		fields: [mcp_grants.user_id],
		references: [users.id]
	}),
	mcp_codes: many(mcp_codes),
	mcp_tokens: many(mcp_tokens),
}));

export const mcp_codesRelations = relations(mcp_codes, ({one}) => ({
	mcp_grant: one(mcp_grants, {
		fields: [mcp_codes.grant_id],
		references: [mcp_grants.id]
	}),
}));

export const mcp_tokensRelations = relations(mcp_tokens, ({one}) => ({
	mcp_grant: one(mcp_grants, {
		fields: [mcp_tokens.grant_id],
		references: [mcp_grants.id]
	}),
}));

export const rulebook_circumstancesRelations = relations(rulebook_circumstances, ({one}) => ({
	user_confirmed_by: one(users, {
		fields: [rulebook_circumstances.confirmed_by],
		references: [users.id],
		relationName: "rulebook_circumstances_confirmed_by_users_id"
	}),
	organization: one(organizations, {
		fields: [rulebook_circumstances.organization_id],
		references: [organizations.id]
	}),
	user_user_id: one(users, {
		fields: [rulebook_circumstances.user_id],
		references: [users.id],
		relationName: "rulebook_circumstances_user_id_users_id"
	}),
}));

export const websitesRelations = relations(websites, ({one}) => ({
	document: one(documents, {
		fields: [websites.background_document_id],
		references: [documents.id]
	}),
	organization: one(organizations, {
		fields: [websites.organization_id],
		references: [organizations.id]
	}),
}));

export const role_permissionsRelations = relations(role_permissions, ({one}) => ({
	permission: one(permissions, {
		fields: [role_permissions.permission_id],
		references: [permissions.id]
	}),
	role: one(roles, {
		fields: [role_permissions.role_id],
		references: [roles.id]
	}),
}));

export const permissionsRelations = relations(permissions, ({many}) => ({
	role_permissions: many(role_permissions),
}));

export const team_membersRelations = relations(team_members, ({one}) => ({
	organization_membership: one(organization_memberships, {
		fields: [team_members.membership_id],
		references: [organization_memberships.id]
	}),
	team: one(teams, {
		fields: [team_members.team_id],
		references: [teams.id]
	}),
	role: one(roles, {
		fields: [team_members.team_role_id],
		references: [roles.id]
	}),
}));

export const newsletter_deliveriesRelations = relations(newsletter_deliveries, ({one}) => ({
	news_post: one(news_posts, {
		fields: [newsletter_deliveries.post_id],
		references: [news_posts.id]
	}),
	newsletter_subscriber: one(newsletter_subscribers, {
		fields: [newsletter_deliveries.subscriber_id],
		references: [newsletter_subscribers.id]
	}),
}));

export const newsletter_subscribersRelations = relations(newsletter_subscribers, ({many}) => ({
	newsletter_deliveries: many(newsletter_deliveries),
}));

export const membership_rolesRelations = relations(membership_roles, ({one}) => ({
	user: one(users, {
		fields: [membership_roles.granted_by_user_id],
		references: [users.id]
	}),
	organization_membership: one(organization_memberships, {
		fields: [membership_roles.membership_id],
		references: [organization_memberships.id]
	}),
	role: one(roles, {
		fields: [membership_roles.role_id],
		references: [roles.id]
	}),
}));

export const news_post_readsRelations = relations(news_post_reads, ({one}) => ({
	news_post: one(news_posts, {
		fields: [news_post_reads.post_id],
		references: [news_posts.id]
	}),
	user: one(users, {
		fields: [news_post_reads.user_id],
		references: [users.id]
	}),
}));

export const vault_group_membersRelations = relations(vault_group_members, ({one}) => ({
	user_granted_by: one(users, {
		fields: [vault_group_members.granted_by],
		references: [users.id],
		relationName: "vault_group_members_granted_by_users_id"
	}),
	vault_group: one(vault_groups, {
		fields: [vault_group_members.group_id],
		references: [vault_groups.id]
	}),
	user_user_id: one(users, {
		fields: [vault_group_members.user_id],
		references: [users.id],
		relationName: "vault_group_members_user_id_users_id"
	}),
}));

export const backup_tombstonesRelations = relations(backup_tombstones, ({one}) => ({
	organization: one(organizations, {
		fields: [backup_tombstones.organization_id],
		references: [organizations.id]
	}),
}));

export const website_viewsRelations = relations(website_views, ({one}) => ({
	organization: one(organizations, {
		fields: [website_views.organization_id],
		references: [organizations.id]
	}),
}));

export const organization_module_trialsRelations = relations(organization_module_trials, ({one}) => ({
	organization: one(organizations, {
		fields: [organization_module_trials.organization_id],
		references: [organizations.id]
	}),
	user: one(users, {
		fields: [organization_module_trials.started_by],
		references: [users.id]
	}),
}));

export const event_responsesRelations = relations(event_responses, ({one}) => ({
	event: one(events, {
		fields: [event_responses.event_id],
		references: [events.id]
	}),
	user: one(users, {
		fields: [event_responses.user_id],
		references: [users.id]
	}),
}));

export const vault_object_group_keysRelations = relations(vault_object_group_keys, ({one}) => ({
	vault_group: one(vault_groups, {
		fields: [vault_object_group_keys.group_id],
		references: [vault_groups.id]
	}),
	organization: one(organizations, {
		fields: [vault_object_group_keys.organization_id],
		references: [organizations.id]
	}),
}));

export const vault_object_escrowRelations = relations(vault_object_escrow, ({one}) => ({
	organization: one(organizations, {
		fields: [vault_object_escrow.organization_id],
		references: [organizations.id]
	}),
}));

export const organization_licensesRelations = relations(organization_licenses, ({one}) => ({
	organization: one(organizations, {
		fields: [organization_licenses.organization_id],
		references: [organizations.id]
	}),
}));

export const list_entry_interestsRelations = relations(list_entry_interests, ({one}) => ({
	list_entry: one(list_entries, {
		fields: [list_entry_interests.entry_id],
		references: [list_entries.id]
	}),
	organization: one(organizations, {
		fields: [list_entry_interests.organization_id],
		references: [organizations.id]
	}),
	user: one(users, {
		fields: [list_entry_interests.user_id],
		references: [users.id]
	}),
}));

export const vault_object_keysRelations = relations(vault_object_keys, ({one}) => ({
	user_granted_by: one(users, {
		fields: [vault_object_keys.granted_by],
		references: [users.id],
		relationName: "vault_object_keys_granted_by_users_id"
	}),
	organization: one(organizations, {
		fields: [vault_object_keys.organization_id],
		references: [organizations.id]
	}),
	user_user_id: one(users, {
		fields: [vault_object_keys.user_id],
		references: [users.id],
		relationName: "vault_object_keys_user_id_users_id"
	}),
}));

export const event_guest_responsesRelations = relations(event_guest_responses, ({one}) => ({
	event: one(events, {
		fields: [event_guest_responses.event_id],
		references: [events.id]
	}),
}));