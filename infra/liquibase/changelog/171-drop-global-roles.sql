--liquibase formatted sql

-- NOT YET IN db.changelog-master.xml: step 2 of 169, for the release after the one that brought 169. A deploy
-- migrates while the API before it still runs (docs/dev/ENVIRONMENTS.md); that one made memberships and invitations
-- with the global roles, this one does not, so only once it runs everywhere may they go.
-- Repeats 169's copies and re-pointing for what was made in between, then removes the global roles and makes every
-- role an organization's.

--changeset worktime:171-drop-global-roles
INSERT INTO roles (organization_id, name, description, is_system_role, settings, translations, admin_user_ids)
SELECT o.id, g.name, g.description, g.is_system_role,
       COALESCE(g.settings, '{}'::jsonb) || jsonb_build_object('knownDefaults',
         COALESCE((SELECT jsonb_agg(rp.permission_id ORDER BY rp.permission_id) FROM role_permissions rp WHERE rp.role_id = g.id), '[]'::jsonb)),
       g.translations, '{}'::uuid[]
FROM organizations o CROSS JOIN roles g
WHERE g.organization_id IS NULL
  AND EXISTS (SELECT 1 FROM organization_memberships m JOIN membership_roles mr ON mr.membership_id = m.id
              WHERE m.organization_id = o.id AND mr.role_id = g.id)
  AND NOT EXISTS (SELECT 1 FROM roles existing WHERE existing.organization_id = o.id AND existing.name = g.name);

INSERT INTO role_permissions (role_id, permission_id)
SELECT nr.id, rp.permission_id
FROM roles nr JOIN roles g ON g.organization_id IS NULL AND g.name = nr.name
JOIN role_permissions rp ON rp.role_id = g.id
WHERE nr.organization_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM role_permissions x WHERE x.role_id = nr.id)
ON CONFLICT DO NOTHING;

INSERT INTO membership_roles (membership_id, role_id, granted_at)
SELECT mr.membership_id, nr.id, mr.granted_at
FROM membership_roles mr
JOIN organization_memberships m ON m.id = mr.membership_id
JOIN roles g ON g.id = mr.role_id AND g.organization_id IS NULL
JOIN roles nr ON nr.organization_id = m.organization_id AND nr.name = g.name
ON CONFLICT DO NOTHING;

DELETE FROM membership_roles mr USING roles g WHERE g.id = mr.role_id AND g.organization_id IS NULL;

UPDATE organization_invitations oi SET role_id = nr.id
FROM roles g JOIN roles nr ON nr.name = g.name
WHERE oi.role_id = g.id AND g.organization_id IS NULL AND nr.organization_id = oi.organization_id;

UPDATE team_members tm SET team_role_id = nr.id
FROM teams t, roles g, roles nr
WHERE tm.team_id = t.id AND tm.team_role_id = g.id AND g.organization_id IS NULL
  AND nr.organization_id = t.organization_id AND nr.name = g.name;

DELETE FROM roles WHERE organization_id IS NULL;
ALTER TABLE roles ALTER COLUMN organization_id SET NOT NULL;
--rollback ALTER TABLE roles ALTER COLUMN organization_id DROP NOT NULL;
