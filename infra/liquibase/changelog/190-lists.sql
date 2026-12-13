--liquibase formatted sql

-- Lists (module "lists", lists.controller.ts, packages/shared/src/lists.ts, docs/dev/FEATURES.md "Lists"): an
-- organization's lists of things, e.g. books to lend, a shopping list, a club's inventory.
-- - lists: a list with its own fields (`fields`, [{key, label, type, options?, required?}]), its categories, its
--   functions (`{"check": true}`: entries are checked off) and who adds entries (`entries_by`: everyone who sees it, or
--   only those who manage lists). A private list (`owner_user_id`) is seen by its owner only; a shared one (no owner) by
--   its audience: everyone, or the departments in `department_ids` (whoever's assignment in force is in one, and its
--   leaders), and by those who manage lists.
-- - list_entries: an entry: title, Markdown text, category, the values of the list's fields (`values`, by field key),
--   whether it is checked off, who added it and when (the record the list shows; history goes to versions). Its
--   photos are core documents (`documents.source_table = 'list_entries'`), removed with it by the code.
-- Times are written by the code (clock.ts), never a column's DEFAULT now().

--changeset worktime:190-lists
CREATE TABLE lists (
    id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_id  UUID     NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    owner_user_id    UUID     REFERENCES users(id) ON DELETE CASCADE,
    name             TEXT     NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
    description      TEXT     NOT NULL DEFAULT '',
    icon             TEXT     NOT NULL DEFAULT 'checklist',
    department_ids   UUID[]   NOT NULL DEFAULT '{}',
    entries_by       TEXT     NOT NULL DEFAULT 'viewers' CHECK (entries_by IN ('viewers', 'managers')),
    fields           JSONB    NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(fields) = 'array'),
    categories       JSONB    NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(categories) = 'array'),
    functions        JSONB    NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(functions) = 'object'),
    template         TEXT
);
CREATE INDEX idx_lists_org ON lists (organization_id, owner_user_id);

CREATE TABLE list_entries (
    id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_id  UUID         NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    list_id          UUID         NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
    title            TEXT         NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
    body             TEXT         NOT NULL DEFAULT '',
    category         TEXT,
    "values"         JSONB        NOT NULL DEFAULT '{}' CHECK (jsonb_typeof("values") = 'object'),
    done             BOOLEAN      NOT NULL DEFAULT false,
    added_by         UUID         REFERENCES users(id) ON DELETE SET NULL,
    added_at         TIMESTAMPTZ  NOT NULL
);
CREATE INDEX idx_list_entries_list ON list_entries (list_id, added_at DESC);
CREATE INDEX idx_list_entries_org ON list_entries (organization_id);

SELECT org_isolation('lists');
SELECT org_isolation('list_entries');
--rollback DROP TABLE list_entries; DROP TABLE lists;
