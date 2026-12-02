--liquibase formatted sql

-- Termine by e-mail (events.controller.ts, event-mail.service.ts, event-inbox.service.ts, docs/dev/FEATURES.md
-- "Events"): invitations as calendar mails (iTIP REQUEST / CANCEL) to those a date is for, and their calendars'
-- answers (REPLY) read back from the instance's mailbox (info+<instance>_<organization>@apensum.ch).
-- - mail_invite: whether a date is sent as a calendar invitation.
-- - original_start: the start it was created with; a calendar names an occurrence of a series by it (RECURRENCE-ID),
--   also after the occurrence moved. Filled from starts_at for the dates there are.
-- - ical_sequence: raised with every change sent, so calendars take the newest (SEQUENCE).

--changeset worktime:147-event-mail
ALTER TABLE events ADD COLUMN mail_invite BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE events ADD COLUMN original_start TIMESTAMPTZ;
UPDATE events SET original_start = starts_at WHERE original_start IS NULL;
ALTER TABLE events ALTER COLUMN original_start SET NOT NULL;
ALTER TABLE events ADD COLUMN ical_sequence INTEGER NOT NULL DEFAULT 0;
--rollback ALTER TABLE events DROP COLUMN ical_sequence; ALTER TABLE events DROP COLUMN original_start; ALTER TABLE events DROP COLUMN mail_invite;
