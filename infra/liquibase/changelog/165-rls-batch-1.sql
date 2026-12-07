--liquibase formatted sql

-- Row-Level Security Batch 1: enables tenant-scoped RLS (`apensum_app` + `app.org_id`)
-- on seven high-sensitivity `organization_id NOT NULL` core tables:
-- `customer_documents`, `customer_contacts`, `personnel_documents`,
-- `organization_ai_keys`, `organization_esign_keys`, `scim_tokens`, `audit_logs`.

--changeset worktime:165-rls-batch-1-tables
ALTER TABLE customer_documents ENABLE ROW LEVEL SECURITY;
CREATE POLICY customer_documents_org_isolation ON customer_documents
  AS PERMISSIVE FOR ALL TO apensum_app
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid);

ALTER TABLE customer_contacts ENABLE ROW LEVEL SECURITY;
CREATE POLICY customer_contacts_org_isolation ON customer_contacts
  AS PERMISSIVE FOR ALL TO apensum_app
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid);

ALTER TABLE personnel_documents ENABLE ROW LEVEL SECURITY;
CREATE POLICY personnel_documents_org_isolation ON personnel_documents
  AS PERMISSIVE FOR ALL TO apensum_app
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid);

ALTER TABLE organization_ai_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY organization_ai_keys_org_isolation ON organization_ai_keys
  AS PERMISSIVE FOR ALL TO apensum_app
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid);

ALTER TABLE organization_esign_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY organization_esign_keys_org_isolation ON organization_esign_keys
  AS PERMISSIVE FOR ALL TO apensum_app
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid);

ALTER TABLE scim_tokens ENABLE ROW LEVEL SECURITY;
CREATE POLICY scim_tokens_org_isolation ON scim_tokens
  AS PERMISSIVE FOR ALL TO apensum_app
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid);

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY audit_logs_org_isolation ON audit_logs
  AS PERMISSIVE FOR ALL TO apensum_app
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid);
--rollback DROP POLICY IF EXISTS audit_logs_org_isolation ON audit_logs; ALTER TABLE audit_logs DISABLE ROW LEVEL SECURITY; DROP POLICY IF EXISTS scim_tokens_org_isolation ON scim_tokens; ALTER TABLE scim_tokens DISABLE ROW LEVEL SECURITY; DROP POLICY IF EXISTS organization_esign_keys_org_isolation ON organization_esign_keys; ALTER TABLE organization_esign_keys DISABLE ROW LEVEL SECURITY; DROP POLICY IF EXISTS organization_ai_keys_org_isolation ON organization_ai_keys; ALTER TABLE organization_ai_keys DISABLE ROW LEVEL SECURITY; DROP POLICY IF EXISTS personnel_documents_org_isolation ON personnel_documents; ALTER TABLE personnel_documents DISABLE ROW LEVEL SECURITY; DROP POLICY IF EXISTS customer_contacts_org_isolation ON customer_contacts; ALTER TABLE customer_contacts DISABLE ROW LEVEL SECURITY; DROP POLICY IF EXISTS customer_documents_org_isolation ON customer_documents; ALTER TABLE customer_documents DISABLE ROW LEVEL SECURITY;
