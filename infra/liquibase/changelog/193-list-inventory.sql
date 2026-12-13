--liquibase formatted sql

-- Lists as an inventory (lists.controller.ts, packages/shared/src/lists.ts, docs/dev/FEATURES.md "Lists"), switched on
-- in a list's `functions` (`stock`, its `places`; `numbering`, `numberPrefix`):
-- - list_entries.number: an entry's running number in its list (unique per list), given when it is added, or to the
--   entries without one when numbering is switched on.
-- - list_entries.stock (JSON, `EntryStock`): its quantity, its place (one of the list's places), who keeps it (a person
--   of the organization, `keeperUserId`, or a name, `keeperName`, e.g. a club member without an account), and when and
--   by whom it was last counted (`countedOn`, `countedBy`, written when a stocktaking is closed); checked by the code.
-- - list_counts: a stocktaking of a list (one open at a time); `lines` (JSON, by entry id, `CountLine`): its count or not
--   found, the quantity before, who counted it and when. Closing it writes the counts to the entries' stock.
-- Times and days are written by the code (clock.ts), never a column's DEFAULT now().

--changeset worktime:193-list-inventory
ALTER TABLE list_entries ADD COLUMN number INTEGER;
ALTER TABLE list_entries ADD COLUMN stock JSONB CHECK (stock IS NULL OR jsonb_typeof(stock) = 'object');
CREATE UNIQUE INDEX idx_list_entries_number ON list_entries (list_id, number) WHERE number IS NOT NULL;

CREATE TABLE list_counts (
    id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_id  UUID         NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    list_id          UUID         NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
    started_at       TIMESTAMPTZ  NOT NULL,
    started_by       UUID         REFERENCES users(id) ON DELETE SET NULL,
    closed_at        TIMESTAMPTZ,
    closed_by        UUID         REFERENCES users(id) ON DELETE SET NULL,
    lines            JSONB        NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(lines) = 'object')
);
CREATE UNIQUE INDEX idx_list_counts_open ON list_counts (list_id) WHERE closed_at IS NULL;
CREATE INDEX idx_list_counts_list ON list_counts (list_id, started_at DESC);
CREATE INDEX idx_list_counts_org ON list_counts (organization_id);

SELECT org_isolation('list_counts');
--rollback DROP TABLE list_counts; DROP INDEX idx_list_entries_number; ALTER TABLE list_entries DROP COLUMN stock; ALTER TABLE list_entries DROP COLUMN number;
