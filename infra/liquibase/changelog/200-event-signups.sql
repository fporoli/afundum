--liquibase formatted sql

-- Sign-ups to a date from the website (docs/dev/FEATURES.md "Events", "Sign-ups"): anyone, members or not, signs up
-- to a date the website shows, with the questions its organizer asks; a link by mail confirms it (pending until
-- then); past the seats a confirmed one waits, and moves up when another cancels.
-- - events.signup_open / signup_capacity (NULL: no limit) / signup_deadline (NULL: until it starts) / signup_spec
--   (the questions, as the contact form's: { fields: [{ type, label, required, options }] }).
-- - event_signups: one each; token_hash the hash of the link's secret (confirm, cancel), never the secret itself.
-- Only additions: an API that does not know them yet shows no sign-up. Times are written by the code (clock.ts).

--changeset worktime:200-event-signups
ALTER TABLE events ADD COLUMN signup_open boolean NOT NULL DEFAULT false;
ALTER TABLE events ADD COLUMN signup_capacity integer CHECK (signup_capacity IS NULL OR signup_capacity > 0);
ALTER TABLE events ADD COLUMN signup_deadline timestamptz;
ALTER TABLE events ADD COLUMN signup_spec jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE event_signups (
    id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_id  UUID         NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    event_id         UUID         NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    name             TEXT         NOT NULL,
    email            TEXT         NOT NULL,
    phone            TEXT         NOT NULL DEFAULT '',
    answers          JSONB        NOT NULL DEFAULT '[]'::jsonb,
    message          TEXT         NOT NULL DEFAULT '',
    status           TEXT         NOT NULL CHECK (status IN ('pending', 'confirmed', 'waiting', 'cancelled')),
    token_hash       TEXT         NOT NULL,
    signed_up_at     TIMESTAMPTZ  NOT NULL,
    confirmed_at     TIMESTAMPTZ
);
CREATE INDEX idx_event_signups_event ON event_signups (event_id, status);
CREATE UNIQUE INDEX idx_event_signups_token ON event_signups (token_hash);

SELECT org_isolation('event_signups');
--rollback DROP TABLE event_signups; ALTER TABLE events DROP COLUMN signup_spec; ALTER TABLE events DROP COLUMN signup_deadline; ALTER TABLE events DROP COLUMN signup_capacity; ALTER TABLE events DROP COLUMN signup_open;
