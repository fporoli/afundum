--liquibase formatted sql

-- Roles become the organizations' own (step 1 of 2; docs/dev/ACCESS.md "Row-Level Security"):
-- 1. Creates per-organization copies of all global roles (for every org lacking that role name),
--    copying their default role_permissions and stamping `settings.knownDefaults`.
-- 2. Stamps `settings.knownDefaults` on any pre-existing org overrides that lack it.
-- 3. Re-points membership_roles, organization_invitations, and team_members from global role ids
--    to each organization's own role id.
-- 4. Enables RLS (`TO apensum_app` + `app.org_id`; renamed by 170).
-- The global rows stay while the API version before this one may still make memberships and invitations with
-- them during the deploy; the API hangs what it finds of them onto the copies at its start (role-templates.ts
-- syncOrganizationRoles), and 171-drop-global-roles.sql removes them in the release after this one.

--changeset worktime:169-rls-roles
WITH created_roles AS (
  INSERT INTO roles (organization_id, name, description, is_system_role, settings, translations, admin_user_ids)
  SELECT
    o.id,
    g.name,
    g.description,
    g.is_system_role,
    COALESCE(g.settings, '{}'::jsonb) || jsonb_build_object(
      'knownDefaults',
      COALESCE((SELECT jsonb_agg(rp.permission_id ORDER BY rp.permission_id) FROM role_permissions rp WHERE rp.role_id = g.id), '[]'::jsonb)
    ),
    g.translations,
    '{}'::uuid[]
  FROM organizations o
  CROSS JOIN roles g
  WHERE g.organization_id IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM roles existing WHERE existing.organization_id = o.id AND existing.name = g.name
    )
  RETURNING id, name
)
INSERT INTO role_permissions (role_id, permission_id)
SELECT c.id, rp.permission_id
FROM created_roles c
JOIN roles g ON g.organization_id IS NULL AND g.name = c.name
JOIN role_permissions rp ON rp.role_id = g.id
ON CONFLICT DO NOTHING;

UPDATE roles r
SET settings = COALESCE(r.settings, '{}'::jsonb) || jsonb_build_object(
  'knownDefaults',
  COALESCE((SELECT jsonb_agg(rp.permission_id ORDER BY rp.permission_id) FROM role_permissions rp WHERE rp.role_id = g.id), '[]'::jsonb)
)
FROM roles g
WHERE r.organization_id IS NOT NULL
  AND g.organization_id IS NULL
  AND r.name = g.name
  AND NOT jsonb_exists(COALESCE(r.settings, '{}'::jsonb), 'knownDefaults');

INSERT INTO membership_roles (membership_id, role_id, granted_at)
SELECT mr.membership_id, nr.id, mr.granted_at
FROM membership_roles mr
JOIN organization_memberships m ON m.id = mr.membership_id
JOIN roles g ON g.id = mr.role_id AND g.organization_id IS NULL
JOIN roles nr ON nr.organization_id = m.organization_id AND nr.name = g.name
ON CONFLICT DO NOTHING;

DELETE FROM membership_roles mr
USING roles g
WHERE g.id = mr.role_id AND g.organization_id IS NULL;

UPDATE organization_invitations oi
SET role_id = nr.id
FROM roles g
JOIN roles nr ON nr.name = g.name
WHERE oi.role_id = g.id AND g.organization_id IS NULL AND nr.organization_id = oi.organization_id;

UPDATE team_members tm
SET team_role_id = nr.id
FROM teams t, roles g, roles nr
WHERE tm.team_id = t.id AND tm.team_role_id = g.id AND g.organization_id IS NULL
  AND nr.organization_id = t.organization_id AND nr.name = g.name;

ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY roles_org_isolation ON roles
  AS PERMISSIVE FOR ALL TO apensum_app
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid);
