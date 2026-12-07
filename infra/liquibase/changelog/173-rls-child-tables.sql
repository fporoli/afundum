--liquibase formatted sql

-- Row-Level Security on the tables whose rows belong to an organization through the row above them, not by an
-- organization_id of their own (docs/dev/ACCESS.md "Row-Level Security"). `org_isolation_via(table, column, parent)`
-- gives `app_tenant` a row only while it may see the parent row the column points to: the parent's own policy decides,
-- so the two never drift apart. A plugin calls it for its own such tables. Two need a rule of their own: who read a
-- post (a product news post is everyone's, its readers are not) and the newsletter's deliveries (product news only).
-- Rows of a person or of the instance (users, their keys, permissions, instance settings) are no organization's;
-- `versions` points to any table and is not covered yet.

--changeset worktime:173-rls-via-function splitStatements:false
CREATE OR REPLACE FUNCTION org_isolation_via(tbl regclass, col text, parent regclass) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  name text := (SELECT relname FROM pg_class WHERE oid = tbl) || '_org_isolation';
  -- The parent's column the foreign key on `col` points to (its id, or another key such as a lead's customer_id).
  pk text := (SELECT pa.attname FROM pg_constraint c
              JOIN pg_attribute ca ON ca.attrelid = c.conrelid AND ca.attnum = c.conkey[1]
              JOIN pg_attribute pa ON pa.attrelid = c.confrelid AND pa.attnum = c.confkey[1]
              WHERE c.contype = 'f' AND c.conrelid = tbl AND c.confrelid = parent AND ca.attname = col
                AND array_length(c.conkey, 1) = 1 LIMIT 1);
  rule text;
BEGIN
  IF pk IS NULL THEN RAISE EXCEPTION 'org_isolation_via: no foreign key %.% -> %', tbl, col, parent; END IF;
  rule := format('EXISTS (SELECT 1 FROM %s p WHERE p.%I = %s.%I)', parent, pk, tbl, col);
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', tbl);
  EXECUTE format('DROP POLICY IF EXISTS %I ON %s', name, tbl);
  EXECUTE format('CREATE POLICY %I ON %s AS PERMISSIVE FOR ALL TO app_tenant USING (%s) WITH CHECK (%s)', name, tbl, rule, rule);
END $$;
REVOKE ALL ON FUNCTION org_isolation_via(regclass, text, regclass) FROM PUBLIC;
--rollback DROP FUNCTION IF EXISTS org_isolation_via(regclass, text, regclass);

--changeset worktime:173-rls-child-tables
SELECT org_isolation_via('membership_roles', 'membership_id', 'organization_memberships');
SELECT org_isolation_via('role_permissions', 'role_id', 'roles');
SELECT org_isolation_via('team_members', 'team_id', 'teams');
SELECT org_isolation_via('project_teams', 'project_id', 'projects');
SELECT org_isolation_via('event_teams', 'event_id', 'events');
SELECT org_isolation_via('event_responses', 'event_id', 'events');
SELECT org_isolation_via('flow_messages', 'flow_id', 'flows');
SELECT org_isolation_via('vault_group_members', 'group_id', 'vault_groups');
SELECT org_isolation_via('support_messages', 'conversation_id', 'support_conversations');
--rollback SELECT 1;

--changeset worktime:173-rls-news-reads
-- A read of a post this organization sees (its own or a product news post), by one of its members: of a product news
-- post every organization sees only its own people's reads.
ALTER TABLE news_post_reads ENABLE ROW LEVEL SECURITY;
CREATE POLICY news_post_reads_org_isolation ON news_post_reads AS PERMISSIVE FOR ALL TO app_tenant
  USING (EXISTS (SELECT 1 FROM news_posts p WHERE p.id = news_post_reads.post_id)
         AND EXISTS (SELECT 1 FROM organization_memberships m WHERE m.user_id = news_post_reads.user_id))
  WITH CHECK (EXISTS (SELECT 1 FROM news_posts p WHERE p.id = news_post_reads.post_id)
         AND EXISTS (SELECT 1 FROM organization_memberships m WHERE m.user_id = news_post_reads.user_id));
-- The newsletter's deliveries go to the instance's subscribers: only an organization's own post's, never product news'.
ALTER TABLE newsletter_deliveries ENABLE ROW LEVEL SECURITY;
CREATE POLICY newsletter_deliveries_org_isolation ON newsletter_deliveries AS PERMISSIVE FOR ALL TO app_tenant
  USING (EXISTS (SELECT 1 FROM news_posts p WHERE p.id = newsletter_deliveries.post_id AND p.organization_id IS NOT NULL))
  WITH CHECK (EXISTS (SELECT 1 FROM news_posts p WHERE p.id = newsletter_deliveries.post_id AND p.organization_id IS NOT NULL));
--rollback DROP POLICY IF EXISTS newsletter_deliveries_org_isolation ON newsletter_deliveries; ALTER TABLE newsletter_deliveries DISABLE ROW LEVEL SECURITY; DROP POLICY IF EXISTS news_post_reads_org_isolation ON news_post_reads; ALTER TABLE news_post_reads DISABLE ROW LEVEL SECURITY;
