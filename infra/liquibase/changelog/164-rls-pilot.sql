--liquibase formatted sql

-- Row-Level Security pilot: creates the unprivileged Postgres role `apensum_app`
-- (used inside `DbService.withOrg` via `SET LOCAL ROLE`) and enables tenant-scoped RLS
-- on `work_times` and `customer_notes`. Table owners (`withSystem` / seeds / migrations)
-- continue to bypass RLS unless `FORCE ROW LEVEL SECURITY` is enabled in a later phase.

--changeset worktime:164-rls-pilot-role splitStatements:false
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'apensum_app') THEN
    CREATE ROLE apensum_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
  EXECUTE format('GRANT apensum_app TO %I', current_user);
END $$;
--rollback SELECT 1;

--changeset worktime:164-rls-pilot-grants
GRANT USAGE ON SCHEMA public TO apensum_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO apensum_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO apensum_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO apensum_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO apensum_app;
--rollback REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM apensum_app; REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM apensum_app; REVOKE USAGE ON SCHEMA public FROM apensum_app;

--changeset worktime:164-rls-work-times
ALTER TABLE work_times ENABLE ROW LEVEL SECURITY;
CREATE POLICY work_times_org_isolation ON work_times
  AS PERMISSIVE FOR ALL TO apensum_app
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid);
--rollback DROP POLICY IF EXISTS work_times_org_isolation ON work_times; ALTER TABLE work_times DISABLE ROW LEVEL SECURITY;

--changeset worktime:164-rls-customer-notes
ALTER TABLE customer_notes ENABLE ROW LEVEL SECURITY;
CREATE POLICY customer_notes_org_isolation ON customer_notes
  AS PERMISSIVE FOR ALL TO apensum_app
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid);
--rollback DROP POLICY IF EXISTS customer_notes_org_isolation ON customer_notes; ALTER TABLE customer_notes DISABLE ROW LEVEL SECURITY;
