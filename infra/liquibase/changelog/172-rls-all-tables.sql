--liquibase formatted sql

-- Row-Level Security on every table that holds an `organization_id` (docs/dev/ACCESS.md "Row-Level Security").
-- `org_isolation(table)` turns it on with the one policy all of them share: `app_tenant` (an organization's request,
-- withOrg) sees and writes only its organization's rows. `org_isolation(table, true)` for a table whose rows without an
-- organization belong to everyone (a product news post, a template every organization starts from): readable, never
-- written from inside an organization; elsewhere such a row (a website visitor's support chat, a demo company nobody
-- claimed) is nobody's. `org_isolation_schema(schema)` does the first for every such table of a plugin's schema, for
-- the plugins' changelogs. The connection's owner (jobs, logins, withSystem) is not bound by it; `is_operator(user)` answers the
-- one question a request asks about another organization's rows.
-- Rows below one that has it (no organization_id of their own): 173.

--changeset worktime:172-rls-functions splitStatements:false
CREATE OR REPLACE FUNCTION org_isolation(tbl regclass, shared boolean DEFAULT false) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  name text := (SELECT relname FROM pg_class WHERE oid = tbl) || '_org_isolation';
  own text := 'organization_id = NULLIF(current_setting(''app.org_id'', true), '''')::uuid';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = tbl AND attname = 'organization_id' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'org_isolation: % has no organization_id', tbl;
  END IF;
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', tbl);
  EXECUTE format('DROP POLICY IF EXISTS %I ON %s', name, tbl);
  EXECUTE format('CREATE POLICY %I ON %s AS PERMISSIVE FOR ALL TO app_tenant USING (%s) WITH CHECK (%s)',
    name, tbl, CASE WHEN shared THEN 'organization_id IS NULL OR ' || own ELSE own END, own);
END $$;

CREATE OR REPLACE FUNCTION org_isolation_schema(nsp text) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE t regclass; n integer := 0;
BEGIN
  FOR t IN SELECT c.oid::regclass FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
           JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'organization_id' AND NOT a.attisdropped
           WHERE s.nspname = nsp AND c.relkind IN ('r', 'p') LOOP
    PERFORM org_isolation(t);
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

REVOKE ALL ON FUNCTION org_isolation(regclass, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION org_isolation_schema(text) FROM PUBLIC;
--rollback DROP FUNCTION IF EXISTS org_isolation_schema(text); DROP FUNCTION IF EXISTS org_isolation(regclass, boolean);

--changeset worktime:172-rls-operator-check splitStatements:false
-- Whether a user is an operator (an active member of the Admin organization, 098), for access.ts isOperator: inside
-- another organization's scope the Admin organization's memberships are out of sight, so it looks as the owner and
-- answers only yes or no.
CREATE OR REPLACE FUNCTION is_operator(uid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM organization_memberships
                 WHERE organization_id = '00000000-0000-0000-0000-00000000a0a0' AND user_id = uid AND status = 'active')
$$;
REVOKE ALL ON FUNCTION is_operator(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION is_operator(uuid) TO app_tenant;
--rollback DROP FUNCTION IF EXISTS is_operator(uuid);

--changeset worktime:172-rls-core-tables
SELECT org_isolation('absences');
SELECT org_isolation('ai_usage');
SELECT org_isolation('assistant_prompts');
SELECT org_isolation('balance_years');
SELECT org_isolation('core_events');
SELECT org_isolation('customers');
SELECT org_isolation('demo_companies');
SELECT org_isolation('departments');
SELECT org_isolation('documents');
SELECT org_isolation('employee_assignments');
SELECT org_isolation('esign_requests');
SELECT org_isolation('events');
SELECT org_isolation('expense_report_items');
SELECT org_isolation('expense_reports');
SELECT org_isolation('expenses');
SELECT org_isolation('flow_trigger_runs');
SELECT org_isolation('flow_triggers');
SELECT org_isolation('flows');
SELECT org_isolation('locations');
SELECT org_isolation('news_posts', true);
SELECT org_isolation('notifications');
SELECT org_isolation('organization_domains');
SELECT org_isolation('organization_invitations');
SELECT org_isolation('organization_licenses');
SELECT org_isolation('organization_memberships');
SELECT org_isolation('organization_module_trials');
SELECT org_isolation('project_time_periods');
SELECT org_isolation('project_times');
SELECT org_isolation('projects');
SELECT org_isolation('subprojects');
SELECT org_isolation('support_conversations');
SELECT org_isolation('teams');
SELECT org_isolation('timesheet_documents');
SELECT org_isolation('timesheet_periods');
SELECT org_isolation('work_schedules');
SELECT org_isolation('work_time_months');
SELECT org_isolation('workflow_definitions');
SELECT org_isolation('workflows');
--rollback SELECT 1;
