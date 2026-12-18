--liquibase formatted sql

--changeset worktime:206-website-import
-- Bringing the old website along (website-import.service.ts, docs/dev/FEATURES.md "Website"): its pages are read into
-- drafts, which the site does not show (`draft`), with the old address each came from (`imported_from`, for the
-- redirects once they are published). A draft may have the path of a page that is live (the site that replaces it),
-- so the path is unique among the live pages and among the drafts.
-- website_imports: an organization's last import, where it stands (one at a time; `heartbeat_at` real time, so one
-- the API's restart broke off is seen as such) and what could not be brought along (addresses and error codes).
ALTER TABLE website_pages ADD COLUMN draft boolean NOT NULL DEFAULT false;
ALTER TABLE website_pages ADD COLUMN imported_from text CHECK (imported_from IS NULL OR length(imported_from) <= 2000);
ALTER TABLE website_pages DROP CONSTRAINT uq_website_pages_path;
CREATE UNIQUE INDEX uq_website_pages_path ON website_pages (organization_id, path) WHERE NOT draft;
CREATE UNIQUE INDEX uq_website_pages_draft_path ON website_pages (organization_id, path) WHERE draft;

CREATE TABLE website_imports (
    organization_id  uuid PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
    address          text NOT NULL CHECK (length(address) <= 2000),
    status           text NOT NULL CHECK (status IN ('running', 'done', 'failed')),
    started_by       uuid REFERENCES users(id) ON DELETE SET NULL,
    started_at       timestamptz NOT NULL,
    finished_at      timestamptz,
    heartbeat_at     timestamptz NOT NULL,
    step             text NOT NULL DEFAULT 'read' CHECK (step IN ('read', 'pictures', 'tidy', 'done')),
    pages_found      integer NOT NULL DEFAULT 0,
    pages_done       integer NOT NULL DEFAULT 0,
    pictures         integer NOT NULL DEFAULT 0,
    tidied           boolean NOT NULL DEFAULT false,
    error            text,
    problems         jsonb NOT NULL DEFAULT '[]'
);
SELECT org_isolation('website_imports');
--rollback DROP TABLE website_imports; DROP INDEX uq_website_pages_draft_path; DROP INDEX uq_website_pages_path; DELETE FROM website_pages WHERE draft; ALTER TABLE website_pages ADD CONSTRAINT uq_website_pages_path UNIQUE (organization_id, path); ALTER TABLE website_pages DROP COLUMN imported_from; ALTER TABLE website_pages DROP COLUMN draft;
