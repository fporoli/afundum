--liquibase formatted sql

--changeset worktime:212-permission-sent-mails
-- nav.sentMails (the sent-mail record, 211): `see:all` reads every mail the organization sent. Mails carry other
-- people's data, so HR holds it (in a club the board), never admin, developer or owner by default; the owner may give
-- it to a role. The roles get it from their templates (apps/api/templates/roles.json, synced at the API's start).
INSERT INTO permissions (id, description) VALUES
    ('nav.sentMails:see:all', 'nav.sentMails — see (all)'),
    ('nav.sentMails:edit:all', 'nav.sentMails — edit (all)')
ON CONFLICT (id) DO NOTHING;

--rollback DELETE FROM role_permissions WHERE permission_id IN ('nav.sentMails:see:all', 'nav.sentMails:edit:all'); DELETE FROM permissions WHERE id IN ('nav.sentMails:see:all', 'nav.sentMails:edit:all');
