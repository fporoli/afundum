--liquibase formatted sql

-- The history (`versions`) learns whose it is, the first of two steps toward its Row-Level Security (175, in the next
-- release: a deploy migrates while the API before it still runs, and that one writes history without it).
-- `organization_id`: the organization of the recorded row; none for a person's own rows (`users`, `basicdata`: the
-- account and its "My data", shared by every organization the person belongs to).
-- `version_org(table, id)` reads it from the recorded row where its table has an organization_id (the API writes it
-- with every entry, VersionsService); `organizations` is its own. The rows written so far get it from the recorded row
-- or, for one deleted since, from the last entry that recorded an organization_id.

--changeset worktime:174-versions-organization
ALTER TABLE versions ADD COLUMN organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE;
CREATE INDEX idx_versions_organization ON versions (organization_id);
--rollback DROP INDEX IF EXISTS idx_versions_organization; ALTER TABLE versions DROP COLUMN IF EXISTS organization_id;

--changeset worktime:174-version-org-function splitStatements:false
CREATE OR REPLACE FUNCTION version_org(source_table text, source_id uuid) RETURNS uuid LANGUAGE plpgsql STABLE
SET search_path = public, pg_temp AS $$
DECLARE
  tbl regclass := to_regclass(CASE WHEN source_table LIKE '%.%' THEN source_table ELSE 'public.' || source_table END);
  org uuid;
BEGIN
  IF source_table = 'organizations' THEN
    RETURN (SELECT id FROM organizations WHERE id = source_id);
  END IF;
  IF tbl IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = tbl AND attname = 'organization_id' AND NOT attisdropped)
     OR NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = tbl AND attname = 'id' AND NOT attisdropped) THEN
    RETURN NULL;
  END IF;
  EXECUTE format('SELECT organization_id FROM %s WHERE id = $1', tbl) INTO org USING source_id;
  RETURN org;
END $$;
--rollback DROP FUNCTION IF EXISTS version_org(text, uuid);

--changeset worktime:174-versions-backfill
UPDATE versions v SET organization_id = version_org(v.source_table, v.source_table_uuid)
WHERE v.organization_id IS NULL AND v.source_table NOT IN ('users', 'basicdata');
UPDATE versions v SET organization_id = o.id
FROM organizations o
WHERE v.organization_id IS NULL AND v.source_table NOT IN ('users', 'basicdata')
  AND o.id = (SELECT (e->'record'->>'organization_id')::uuid FROM jsonb_array_elements(v.history) WITH ORDINALITY AS t(e, n)
              WHERE e->'record'->>'organization_id' ~ '^[0-9a-fA-F-]{36}$' ORDER BY n DESC LIMIT 1);
--rollback UPDATE versions SET organization_id = NULL;
