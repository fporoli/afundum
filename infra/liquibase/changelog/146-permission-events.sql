--liquibase formatted sql

--changeset worktime:146-permission-events
-- "Termine" (packages/shared/src/permissions.ts, nav.events): `see:all` reads the dates one is invited to (every
-- role); `edit:own` sets dates for the teams one leads (managers: a club's trainers); `edit:all` for everyone (admin,
-- HR; the owner through OWNER_PERMISSIONS). Who a date reaches is its teams, not this grant.
INSERT INTO permissions (id, description) VALUES
    ('nav.events:see:own', 'nav.events — see (own)'),
    ('nav.events:see:all', 'nav.events — see (all)'),
    ('nav.events:edit:own', 'nav.events — edit (own)'),
    ('nav.events:edit:all', 'nav.events — edit (all)')
ON CONFLICT (id) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, CASE WHEN r.name IN ('admin', 'hr') THEN 'nav.events:edit:all'
                  WHEN r.name = 'manager' THEN 'nav.events:edit:own'
                  ELSE 'nav.events:see:all' END
FROM roles r
WHERE r.organization_id IS NULL AND r.name <> 'owner'
ON CONFLICT DO NOTHING;
--rollback DELETE FROM role_permissions WHERE permission_id IN ('nav.events:see:own', 'nav.events:see:all', 'nav.events:edit:own', 'nav.events:edit:all'); DELETE FROM permissions WHERE id IN ('nav.events:see:own', 'nav.events:see:all', 'nav.events:edit:own', 'nav.events:edit:all');
