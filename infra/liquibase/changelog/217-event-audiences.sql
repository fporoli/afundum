--liquibase formatted sql

-- Termine for a module's audiences (docs/dev/FEATURES.md "Events", docs/PLUGINS.md "Event audiences"): a date may be for
-- groups a module keeps (a club's Gruppen) besides the core's teams, and the module's people without an account answer
-- it too (through the module's page or the calendar invitation).
-- - event_audiences: who a date is for in a module's words, by reference `<module>:<kind>:<id>` (`club:group:<id>`).
-- - event_guest_responses: yes / no / maybe of a module's person (`<module>:person:<id>`) who has no account here, or
--   answered before they had one; an account's own answer (event_responses) counts first.
-- Only additions: an API that does not know them reads the dates as before.

--changeset worktime:217-event-audiences
CREATE TABLE event_audiences (
    event_id  UUID         NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    ref       VARCHAR(120) NOT NULL,
    PRIMARY KEY (event_id, ref)
);
CREATE INDEX idx_event_audiences_ref ON event_audiences (ref);

CREATE TABLE event_guest_responses (
    event_id     UUID         NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    person_ref   VARCHAR(120) NOT NULL,
    answer       TEXT         NOT NULL CHECK (answer IN ('yes', 'no', 'maybe')),
    reason       TEXT         NOT NULL DEFAULT '',
    answered_at  TIMESTAMPTZ  NOT NULL,
    via          VARCHAR(10)  NOT NULL DEFAULT 'link' CHECK (via IN ('link', 'mail')),
    PRIMARY KEY (event_id, person_ref)
);
CREATE INDEX idx_event_guest_responses_person ON event_guest_responses (person_ref);

SELECT org_isolation_via('event_audiences', 'event_id', 'events');
SELECT org_isolation_via('event_guest_responses', 'event_id', 'events');
--rollback DROP TABLE event_guest_responses; DROP TABLE event_audiences;
