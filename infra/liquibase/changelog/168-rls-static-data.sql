--liquibase formatted sql

-- Phase 2 Git-template & org-isolation migration for static_data:
-- 1. Moves instance-wide `login / demo_accounts` out of static_data into `instance_settings`.
-- 2. Backfills all existing organizations with missing default static_data lists (preserving any org overrides).
-- 3. Deletes global NULL rows, enforces static_data.organization_id NOT NULL, cleans up unique/global indexes,
--    and enables RLS (`TO apensum_app` + `app.org_id`).

--changeset worktime:168-rls-static-data
CREATE TABLE IF NOT EXISTS instance_settings (
  key TEXT PRIMARY KEY,
  "values" JSONB NOT NULL DEFAULT '{}'::jsonb
);

INSERT INTO instance_settings (key, "values")
SELECT 'login.demo_accounts', "values"
FROM static_data
WHERE organization_id IS NULL AND entity = 'login' AND enum_name = 'demo_accounts'
ON CONFLICT (key) DO NOTHING;

INSERT INTO static_data (organization_id, entity, entity_uuid, enum_name, "values", translation, operator_keys, description, dialog_width)
SELECT o.id, g.entity, g.entity_uuid, g.enum_name, g."values", g.translation, '{}'::text[], g.description, g.dialog_width
FROM organizations o
CROSS JOIN static_data g
WHERE g.organization_id IS NULL
  AND NOT (g.entity = 'login' AND g.enum_name = 'demo_accounts')
  AND NOT EXISTS (
    SELECT 1 FROM static_data existing
    WHERE existing.organization_id = o.id
      AND existing.entity = g.entity
      AND existing.enum_name = g.enum_name
  )
ON CONFLICT DO NOTHING;

DELETE FROM static_data WHERE organization_id IS NULL;
ALTER TABLE static_data ALTER COLUMN organization_id SET NOT NULL;
DROP INDEX IF EXISTS idx_static_data_global_entity;
DROP INDEX IF EXISTS uq_static_data_org_entity_enum;
CREATE UNIQUE INDEX uq_static_data_org_entity_enum ON static_data (organization_id, entity, enum_name);

ALTER TABLE static_data ENABLE ROW LEVEL SECURITY;
CREATE POLICY static_data_org_isolation ON static_data
  AS PERMISSIVE FOR ALL TO apensum_app
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid);
