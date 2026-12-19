--liquibase formatted sql

-- Incoming mail (docs/dev/FEATURES.md "Incoming mail"): a mail to the organization's address on this instance
-- (info+<instance>_<slug>@…, the one Termine answers come to, ical.ts eventsMailbox) that is no calendar answer is kept
-- here and forwarded to the people the organization chose, so nobody watches another mailbox; who holds nav.sentMails
-- reads them beside the sent ones.
-- received_mails.from_address: the sender's address in lower case; payload: sender's name, subject, text, Cc, the
-- attachments' names and sizes, sealed; forwarded: to how many people it went (0: none, an automatic reply is never
-- forwarded). Kept 365 days (real time).
-- organization_mail.inbox_forward_to: whom incoming mail goes to (users of the organization); NULL: everyone holding
-- nav.sentMails, an empty list: nobody. Only additions: an API that does not know them reads answers as before.

--changeset worktime:213-received-mails
CREATE TABLE received_mails (
    id               uuid PRIMARY KEY,
    organization_id  uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    from_address     text NOT NULL CHECK (char_length(from_address) <= 320),
    payload          jsonb NOT NULL,
    forwarded        integer NOT NULL DEFAULT 0 CHECK (forwarded >= 0),
    received_at      timestamptz NOT NULL
);
CREATE INDEX idx_received_mails_org ON received_mails (organization_id, received_at DESC);
CREATE INDEX idx_received_mails_received_at ON received_mails (received_at);
SELECT org_isolation('received_mails');
ALTER TABLE organization_mail ADD COLUMN inbox_forward_to uuid[];
--rollback DROP TABLE received_mails; ALTER TABLE organization_mail DROP COLUMN inbox_forward_to;
