--liquibase formatted sql

-- Lists' functions (lists.controller.ts, packages/shared/src/lists.ts, docs/dev/FEATURES.md "Lists"), each switched
-- on in a list's `functions`:
-- - status (`statuses`): an entry's state, one of the list's (`list_entries.status`, NULL in a list without them).
-- - expiry (`expiryDays`): when an entry ends (`list_entries.expires_at`, set when it is added or extended; NULL:
--   never); after that only who may change it sees it.
-- - contact (`contact`): who sees an entry tells the one who added it they are interested, with a short message
--   (`list_entry_interests`, one per person and entry; the author sees them and gets a notification).
-- Lending stays HR's (hrplus items and loans, the core's ReturnablesService).
-- Times and days are written by the code (clock.ts), never a column's DEFAULT now().

--changeset worktime:192-list-functions
ALTER TABLE list_entries ADD COLUMN status TEXT;
ALTER TABLE list_entries ADD COLUMN expires_at TIMESTAMPTZ;

CREATE TABLE list_entry_interests (
    organization_id  UUID         NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    entry_id         UUID         NOT NULL REFERENCES list_entries(id) ON DELETE CASCADE,
    user_id          UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message          TEXT         NOT NULL DEFAULT '' CHECK (length(message) <= 1000),
    at               TIMESTAMPTZ  NOT NULL,
    PRIMARY KEY (entry_id, user_id)
);
CREATE INDEX idx_list_entry_interests_org ON list_entry_interests (organization_id);

SELECT org_isolation('list_entry_interests');
--rollback DROP TABLE list_entry_interests; ALTER TABLE list_entries DROP COLUMN expires_at; ALTER TABLE list_entries DROP COLUMN status;
