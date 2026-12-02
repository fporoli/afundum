--liquibase formatted sql

-- Termine (events.controller.ts, docs/dev/FEATURES.md "Events"): whether those a date is for see who else comes
-- (names and answers, not the reasons), e.g. a club's training; set per date, on by default in a club.

--changeset worktime:148-event-answers-public
ALTER TABLE events ADD COLUMN answers_public BOOLEAN NOT NULL DEFAULT false;
--rollback ALTER TABLE events DROP COLUMN answers_public;
