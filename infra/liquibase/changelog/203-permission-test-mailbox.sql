--liquibase formatted sql

--changeset worktime:203-permission-test-mailbox
-- section.admin.testMailbox (the test mailbox, 202): `see:all` reads every mail the organization held, not only those to
-- one's own address; `edit:all` also switches its test mode. The owner holds it through OWNER_PERMISSIONS and may give
-- it to a role (the one who tests); no role template has it.
INSERT INTO permissions (id, description) VALUES
    ('section.admin.testMailbox:see:all', 'section.admin.testMailbox — see (all)'),
    ('section.admin.testMailbox:edit:all', 'section.admin.testMailbox — edit (all)')
ON CONFLICT (id) DO NOTHING;
--rollback DELETE FROM role_permissions WHERE permission_id IN ('section.admin.testMailbox:see:all', 'section.admin.testMailbox:edit:all'); DELETE FROM permissions WHERE id IN ('section.admin.testMailbox:see:all', 'section.admin.testMailbox:edit:all');
