--liquibase formatted sql

-- The test mailbox (docs/dev/FEATURES.md "Test mailbox"): an organization's mails to test addresses (reserved domains
-- such as `.example`), and all its mails while organization_mail.test_mode is on, are kept in test_mails instead of
-- sent; its members read the ones to their address in the app, who holds section.admin.testMailbox (203) all of them.
-- test_mails.recipients: the held To and Cc in lower case (who reads which); payload: the mail, sealed; personal_link:
-- it carries a link only its recipient may follow (shown only for test addresses). Kept 30 days (real time).
-- Only additions: an API that does not know them sends as before.

--changeset worktime:202-test-mailbox
ALTER TABLE organization_mail ADD COLUMN test_mode boolean NOT NULL DEFAULT false;
CREATE TABLE test_mails (
    id               uuid PRIMARY KEY,
    organization_id  uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    recipients       text[] NOT NULL,
    personal_link    boolean NOT NULL DEFAULT false,
    payload          jsonb NOT NULL,
    held_at          timestamptz NOT NULL
);
CREATE INDEX idx_test_mails_org ON test_mails (organization_id, held_at DESC);
CREATE INDEX idx_test_mails_held_at ON test_mails (held_at);
SELECT org_isolation('test_mails');
--rollback DROP TABLE test_mails; ALTER TABLE organization_mail DROP COLUMN test_mode;
