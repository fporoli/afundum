--liquibase formatted sql

-- Row-Level Security Batch 2: enables tenant-scoped RLS (`apensum_app` + `app.org_id`)
-- on ten more `organization_id NOT NULL` core tables:
-- Vault (`vault_groups`, `vault_object_keys`, `vault_object_group_keys`, `vault_object_escrow`),
-- Balances (`balance_adjustments`, `vacation_entitlements`),
-- Reports (`saved_reports`, `report_schedules`, `report_runs`), and `org_holidays`.

--changeset worktime:166-rls-batch-2-tables
ALTER TABLE vault_groups ENABLE ROW LEVEL SECURITY;
CREATE POLICY vault_groups_org_isolation ON vault_groups
  AS PERMISSIVE FOR ALL TO apensum_app
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid);

ALTER TABLE vault_object_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY vault_object_keys_org_isolation ON vault_object_keys
  AS PERMISSIVE FOR ALL TO apensum_app
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid);

ALTER TABLE vault_object_group_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY vault_object_group_keys_org_isolation ON vault_object_group_keys
  AS PERMISSIVE FOR ALL TO apensum_app
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid);

ALTER TABLE vault_object_escrow ENABLE ROW LEVEL SECURITY;
CREATE POLICY vault_object_escrow_org_isolation ON vault_object_escrow
  AS PERMISSIVE FOR ALL TO apensum_app
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid);

ALTER TABLE balance_adjustments ENABLE ROW LEVEL SECURITY;
CREATE POLICY balance_adjustments_org_isolation ON balance_adjustments
  AS PERMISSIVE FOR ALL TO apensum_app
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid);

ALTER TABLE vacation_entitlements ENABLE ROW LEVEL SECURITY;
CREATE POLICY vacation_entitlements_org_isolation ON vacation_entitlements
  AS PERMISSIVE FOR ALL TO apensum_app
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid);

ALTER TABLE saved_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY saved_reports_org_isolation ON saved_reports
  AS PERMISSIVE FOR ALL TO apensum_app
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid);

ALTER TABLE report_schedules ENABLE ROW LEVEL SECURITY;
CREATE POLICY report_schedules_org_isolation ON report_schedules
  AS PERMISSIVE FOR ALL TO apensum_app
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid);

ALTER TABLE report_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY report_runs_org_isolation ON report_runs
  AS PERMISSIVE FOR ALL TO apensum_app
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid);

ALTER TABLE org_holidays ENABLE ROW LEVEL SECURITY;
CREATE POLICY org_holidays_org_isolation ON org_holidays
  AS PERMISSIVE FOR ALL TO apensum_app
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid);
--rollback DROP POLICY IF EXISTS org_holidays_org_isolation ON org_holidays; ALTER TABLE org_holidays DISABLE ROW LEVEL SECURITY; DROP POLICY IF EXISTS report_runs_org_isolation ON report_runs; ALTER TABLE report_runs DISABLE ROW LEVEL SECURITY; DROP POLICY IF EXISTS report_schedules_org_isolation ON report_schedules; ALTER TABLE report_schedules DISABLE ROW LEVEL SECURITY; DROP POLICY IF EXISTS saved_reports_org_isolation ON saved_reports; ALTER TABLE saved_reports DISABLE ROW LEVEL SECURITY; DROP POLICY IF EXISTS vacation_entitlements_org_isolation ON vacation_entitlements; ALTER TABLE vacation_entitlements DISABLE ROW LEVEL SECURITY; DROP POLICY IF EXISTS balance_adjustments_org_isolation ON balance_adjustments; ALTER TABLE balance_adjustments DISABLE ROW LEVEL SECURITY; DROP POLICY IF EXISTS vault_object_escrow_org_isolation ON vault_object_escrow; ALTER TABLE vault_object_escrow DISABLE ROW LEVEL SECURITY; DROP POLICY IF EXISTS vault_object_group_keys_org_isolation ON vault_object_group_keys; ALTER TABLE vault_object_group_keys DISABLE ROW LEVEL SECURITY; DROP POLICY IF EXISTS vault_object_keys_org_isolation ON vault_object_keys; ALTER TABLE vault_object_keys DISABLE ROW LEVEL SECURITY; DROP POLICY IF EXISTS vault_groups_org_isolation ON vault_groups; ALTER TABLE vault_groups DISABLE ROW LEVEL SECURITY;
