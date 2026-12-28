--liquibase formatted sql

-- What a rulebook of the country (docs/dev/AI.md "Rulebooks") has to know of a person beyond the recorded times: one
-- row per person and rulebook.
-- payload: the text HR wrote and the circumstances read out of it, as HR confirmed them, sealed; NULL: none saved, the
-- row only says that the month was checked. checked_month: the first day of the last month the monthly pass
-- (rulebook-months.service.ts) has checked. Only additions.

--changeset worktime:221-rulebook-circumstances
CREATE TABLE rulebook_circumstances (
    id               uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_id  uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    rulebook_key     text NOT NULL CHECK (char_length(rulebook_key) <= 60),
    payload          jsonb,
    confirmed_by     uuid REFERENCES users(id) ON DELETE SET NULL,
    confirmed_on     date,
    checked_month    date,
    CONSTRAINT rulebook_circumstances_person UNIQUE (organization_id, user_id, rulebook_key)
);
CREATE INDEX idx_rulebook_circumstances_user ON rulebook_circumstances (user_id);
SELECT org_isolation('rulebook_circumstances');
--rollback DROP TABLE rulebook_circumstances;
