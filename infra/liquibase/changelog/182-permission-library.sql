--liquibase formatted sql

--changeset worktime:182-permission-library
-- nav.library: `see:all` reads the public and the members' folders (every role), `edit:all` changes the library (admin,
-- HR; the owner through OWNER_PERMISSIONS); section.library.board `see:all`: the board's folders (admin, HR, owner).
-- The roles get them from their templates (apps/api/templates/roles.json, synced at the API's start).
INSERT INTO permissions (id, description) VALUES
    ('nav.library:see:all', 'nav.library — see (all)'),
    ('nav.library:edit:all', 'nav.library — edit (all)'),
    ('section.library.board:see:all', 'section.library.board — see (all)'),
    ('section.library.board:edit:all', 'section.library.board — edit (all)')
ON CONFLICT (id) DO NOTHING;
--rollback DELETE FROM role_permissions WHERE permission_id IN ('nav.library:see:all', 'nav.library:edit:all', 'section.library.board:see:all', 'section.library.board:edit:all'); DELETE FROM permissions WHERE id IN ('nav.library:see:all', 'nav.library:edit:all', 'section.library.board:see:all', 'section.library.board:edit:all');
