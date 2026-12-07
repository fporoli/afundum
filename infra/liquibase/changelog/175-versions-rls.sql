--liquibase formatted sql

-- NOT YET IN db.changelog-master.xml: step 2 of 174, for the release after the one that brought 174. A deploy
-- migrates while the API before it still runs (docs/dev/ENVIRONMENTS.md); that one wrote history without its
-- organization (inside an organization's request, as `app_tenant`), this one writes it with it, so only once it runs
-- everywhere may the policy refuse a row without one.
-- Fills in what was written in between, then Row-Level Security on `versions` (docs/dev/ACCESS.md): an organization's
-- request sees and writes its own rows' history, and a person's own (`users`, `basicdata`: no organization's) while
-- the person is one of its members.

--changeset worktime:175-versions-backfill
UPDATE versions v SET organization_id = version_org(v.source_table, v.source_table_uuid)
WHERE v.organization_id IS NULL AND v.source_table NOT IN ('users', 'basicdata');
UPDATE versions v SET organization_id = o.id
FROM organizations o
WHERE v.organization_id IS NULL AND v.source_table NOT IN ('users', 'basicdata')
  AND o.id = (SELECT (e->'record'->>'organization_id')::uuid FROM jsonb_array_elements(v.history) WITH ORDINALITY AS t(e, n)
              WHERE e->'record'->>'organization_id' ~ '^[0-9a-fA-F-]{36}$' ORDER BY n DESC LIMIT 1);
--rollback SELECT 1;

--changeset worktime:175-versions-rls
ALTER TABLE versions ENABLE ROW LEVEL SECURITY;
CREATE POLICY versions_org_isolation ON versions AS PERMISSIVE FOR ALL TO app_tenant
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid
         OR (organization_id IS NULL AND source_table IN ('users', 'basicdata')
             AND EXISTS (SELECT 1 FROM organization_memberships m WHERE m.user_id = versions.source_table_uuid)))
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid
         OR (organization_id IS NULL AND source_table IN ('users', 'basicdata')
             AND EXISTS (SELECT 1 FROM organization_memberships m WHERE m.user_id = versions.source_table_uuid)));
--rollback DROP POLICY IF EXISTS versions_org_isolation ON versions; ALTER TABLE versions DISABLE ROW LEVEL SECURITY;
