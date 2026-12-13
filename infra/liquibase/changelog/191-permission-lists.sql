--liquibase formatted sql

--changeset worktime:191-permission-lists
-- nav.lists (module "lists"): `see:own` sees the shared lists meant for one; `edit:own` also keeps private lists and
-- adds entries where a list lets everyone who sees it (every role but guest, who only sees); `edit:all` makes, changes and deletes the
-- shared lists and everything in them (admin, HR; the owner through OWNER_PERMISSIONS). The roles get them from their
-- templates (apps/api/templates/roles.json, synced at the API's start).
INSERT INTO permissions (id, description) VALUES
    ('nav.lists:see:own', 'nav.lists — see (own)'),
    ('nav.lists:edit:own', 'nav.lists — edit (own)'),
    ('nav.lists:see:all', 'nav.lists — see (all)'),
    ('nav.lists:edit:all', 'nav.lists — edit (all)')
ON CONFLICT (id) DO NOTHING;
--rollback DELETE FROM role_permissions WHERE permission_id IN ('nav.lists:see:own', 'nav.lists:edit:own', 'nav.lists:see:all', 'nav.lists:edit:all'); DELETE FROM permissions WHERE id IN ('nav.lists:see:own', 'nav.lists:edit:own', 'nav.lists:see:all', 'nav.lists:edit:all');
