--liquibase formatted sql

--changeset worktime:184-permission-website
-- nav.website (module "website"): `edit:all` makes and publishes the organization's website (admin, HR; the owner through
-- OWNER_PERMISSIONS). The roles get it from their templates (apps/api/templates/roles.json, synced at the API's start).
INSERT INTO permissions (id, description) VALUES
    ('nav.website:see:all', 'nav.website — see (all)'),
    ('nav.website:edit:all', 'nav.website — edit (all)')
ON CONFLICT (id) DO NOTHING;
--rollback DELETE FROM role_permissions WHERE permission_id IN ('nav.website:see:all', 'nav.website:edit:all'); DELETE FROM permissions WHERE id IN ('nav.website:see:all', 'nav.website:edit:all');
