--liquibase formatted sql

-- Termine (module "events", events.controller.ts, packages/shared/src/events.ts, docs/dev/FEATURES.md "Events"): dates
-- an organization sets for its people, e.g. a club's trainings, matches and meetings, or a company's meetings.
-- - events: one date each; a weekly series is its occurrences (series_id the same), each changed or cancelled alone.
-- - event_teams: who it is for: the members of these teams (and their leads); none = everyone in the organization.
-- - event_responses: yes / no / maybe from those it is for (when ask_response), with a reason; the record, not
--   audit timestamps (history goes to versions).
-- Times are written by the code (clock.ts), never a column's DEFAULT now().

--changeset worktime:145-events
CREATE TABLE events (
    id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_id  UUID         NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    series_id        UUID,
    title            TEXT         NOT NULL,
    description      TEXT         NOT NULL DEFAULT '',
    location         TEXT         NOT NULL DEFAULT '',
    starts_at        TIMESTAMPTZ  NOT NULL,
    ends_at          TIMESTAMPTZ,
    all_day          BOOLEAN      NOT NULL DEFAULT false,
    ask_response     BOOLEAN      NOT NULL DEFAULT true,
    created_by       UUID         REFERENCES users(id) ON DELETE SET NULL,
    cancelled_at     TIMESTAMPTZ,
    CONSTRAINT chk_events_end CHECK (ends_at IS NULL OR ends_at >= starts_at)
);
CREATE INDEX idx_events_org_start ON events (organization_id, starts_at);
CREATE INDEX idx_events_series ON events (series_id) WHERE series_id IS NOT NULL;

CREATE TABLE event_teams (
    event_id  UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    team_id   UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    PRIMARY KEY (event_id, team_id)
);
CREATE INDEX idx_event_teams_team ON event_teams (team_id);

CREATE TABLE event_responses (
    event_id     UUID         NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    user_id      UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    answer       TEXT         NOT NULL CHECK (answer IN ('yes', 'no', 'maybe')),
    reason       TEXT         NOT NULL DEFAULT '',
    answered_at  TIMESTAMPTZ  NOT NULL,
    PRIMARY KEY (event_id, user_id)
);
CREATE INDEX idx_event_responses_user ON event_responses (user_id);
--rollback DROP TABLE event_responses; DROP TABLE event_teams; DROP TABLE events;
