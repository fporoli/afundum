--liquibase formatted sql

-- An incoming mail answered in the app (docs/dev/FEATURES.md "Incoming mail"): who answered it and when, so nobody
-- answers it twice; the answer itself is in sent_mails. Only an addition: an API that does not know it reads as before.

--changeset worktime:216-received-replies
ALTER TABLE received_mails ADD COLUMN replied_by uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE received_mails ADD COLUMN replied_at timestamptz;
--rollback ALTER TABLE received_mails DROP COLUMN replied_at; ALTER TABLE received_mails DROP COLUMN replied_by;
