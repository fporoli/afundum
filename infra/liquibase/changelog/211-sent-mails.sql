--liquibase formatted sql

-- The sent-mail record (docs/dev/FEATURES.md "Sent mail"): every mail an organization sends (a mail naming it,
-- `organizationId`, or its bulk mail through the outbox), as it went out or failed for good, so whoever holds
-- nav.sentMails (212) sees what was sent to whom. Sign-in mails name no organization and are not kept; held mails
-- (the test mailbox) are not sent and not kept here.
-- recipients: To and Cc in lower case; bulk: it went through the outbox; status sent or failed, error its short code
-- (mailer.ts mailErrorCode, never the server's text); payload: sender name, subject, the text with every link and code
-- removed (nobody may follow another's personal link), Cc, reply address, the attachments' names and sizes; sealed.
-- Kept 365 days (real time). Only additions: an API that does not know them sends as before.

--changeset worktime:211-sent-mails
CREATE TABLE sent_mails (
    id               uuid PRIMARY KEY,
    organization_id  uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    recipients       text[] NOT NULL,
    bulk             boolean NOT NULL DEFAULT false,
    status           text NOT NULL CHECK (status IN ('sent', 'failed')),
    error            text CHECK (char_length(error) <= 60),
    payload          jsonb NOT NULL,
    sent_at          timestamptz NOT NULL
);
CREATE INDEX idx_sent_mails_org ON sent_mails (organization_id, sent_at DESC);
CREATE INDEX idx_sent_mails_sent_at ON sent_mails (sent_at);
SELECT org_isolation('sent_mails');
--rollback DROP TABLE sent_mails;
