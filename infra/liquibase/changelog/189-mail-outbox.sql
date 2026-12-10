--liquibase formatted sql

-- The organizations' bulk mail (docs/dev/FEATURES.md "Mail sending"): club mailings, bills and reminders, news by mail,
-- the website's newsletter and Termine invitations wait in mail_outbox and go out within limits (mail-outbox.service.ts):
-- per organization and day over the instance's sender, and for the whole instance, so one organization cannot use up
-- the mailbox's allowance for everyone. System mail (logins, invitations to the app, flows) does not wait here.
-- A mail's content is sealed (sealed.ts) and dropped once it is sent; what stays a while is when and to how many, for
-- the limits. queued_at, next_attempt_at and sent_at are real time (a sending queue, not business time).
-- organization_mail: an organization's own SMTP account for its bulk mail (password sealed) and the limits; the
-- operator sets shared_daily_limit, the organization its own account and own_daily_limit.

--changeset worktime:189-mail-outbox
CREATE TABLE mail_outbox (
    id               UUID PRIMARY KEY,
    organization_id  UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    channel          TEXT NOT NULL CHECK (channel IN ('shared', 'own')),
    payload          JSONB NOT NULL,
    recipients       INTEGER NOT NULL CHECK (recipients > 0),
    status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
    attempts         INTEGER NOT NULL DEFAULT 0,
    error            TEXT CHECK (char_length(error) <= 200),
    queued_at        TIMESTAMPTZ NOT NULL,
    next_attempt_at  TIMESTAMPTZ NOT NULL,
    sent_at          TIMESTAMPTZ
);
CREATE INDEX mail_outbox_due ON mail_outbox (status, next_attempt_at);
CREATE INDEX mail_outbox_sent ON mail_outbox (organization_id, sent_at);
SELECT org_isolation('mail_outbox');

CREATE TABLE organization_mail (
    organization_id     UUID PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
    smtp_host           TEXT CHECK (char_length(smtp_host) <= 200),
    smtp_port           INTEGER CHECK (smtp_port BETWEEN 1 AND 65535),
    smtp_secure         BOOLEAN NOT NULL DEFAULT false,
    smtp_user           TEXT CHECK (char_length(smtp_user) <= 200),
    smtp_password       JSONB,
    from_address        TEXT CHECK (char_length(from_address) <= 200),
    from_name           TEXT CHECK (char_length(from_name) <= 120),
    use_own             BOOLEAN NOT NULL DEFAULT false,
    own_daily_limit     INTEGER CHECK (own_daily_limit BETWEEN 1 AND 100000),
    shared_daily_limit  INTEGER CHECK (shared_daily_limit BETWEEN 0 AND 100000)
);
SELECT org_isolation('organization_mail');
--rollback DROP TABLE organization_mail; DROP TABLE mail_outbox;
