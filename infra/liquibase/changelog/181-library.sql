--liquibase formatted sql

-- The library (module "library", library.controller.ts, packages/shared/src/library.ts, docs/dev/FEATURES.md
-- "Library"): an organization's folders of files at three levels, e.g. a club's statutes for anyone with the link, its
-- minutes for the members and its bills for the board.
-- - library_folders: a folder at a level (public, members, board), in its order.
-- - library_files: a file in a folder: its document (encrypted at rest, DocumentsService), the name it is shown under,
--   who added it and when (the record the list shows; history goes to versions).
-- Times are written by the code (clock.ts), never a column's DEFAULT now().

--changeset worktime:181-library-tables
CREATE TABLE library_folders (
    id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_id  UUID     NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    level            TEXT     NOT NULL CHECK (level IN ('public', 'members', 'board')),
    name             TEXT     NOT NULL,
    sort_order       INTEGER  NOT NULL DEFAULT 0
);
CREATE INDEX idx_library_folders_org ON library_folders (organization_id, level, sort_order);

CREATE TABLE library_files (
    id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_id  UUID         NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    folder_id        UUID         NOT NULL REFERENCES library_folders(id) ON DELETE RESTRICT,
    document_id      UUID         NOT NULL REFERENCES documents(id) ON DELETE RESTRICT,
    name             TEXT         NOT NULL,
    added_by         UUID         REFERENCES users(id) ON DELETE SET NULL,
    added_at         TIMESTAMPTZ  NOT NULL
);
CREATE INDEX idx_library_files_folder ON library_files (folder_id);
CREATE INDEX idx_library_files_org ON library_files (organization_id);

SELECT org_isolation('library_folders');
SELECT org_isolation('library_files');
--rollback DROP TABLE library_files; DROP TABLE library_folders;
