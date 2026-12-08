--liquibase formatted sql

-- The website (module "website", website.controller.ts, public-site.controller.ts, packages/shared/src/website.ts,
-- docs/dev/FEATURES.md "Website"): an organization's pages, served as HTML at <name>.<SITES_DOMAIN>.
-- - websites: one per organization: its name (the subdomain, unique across the instance), its title and whether it is
--   published (only then does the instance answer for it, and only then does the edge proxy fetch its certificate).
-- - website_pages: its pages in order: a path ('' = the home page), a title, Markdown with blocks (`[[events]]`), shown
--   in the menu or not. Pictures are core documents of the page (`doc:<id>` in the text, as in news posts).
-- - events.on_website: a date shown on the website (title, time, place, text; never who comes).

--changeset worktime:183-website-tables
CREATE TABLE websites (
    organization_id  UUID     PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
    name             TEXT     NOT NULL UNIQUE CHECK (name ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
    title            TEXT     NOT NULL DEFAULT '',
    published        BOOLEAN  NOT NULL DEFAULT false
);

CREATE TABLE website_pages (
    id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_id  UUID     NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    path             TEXT     NOT NULL CHECK (path = '' OR path ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    title            TEXT     NOT NULL,
    body             TEXT     NOT NULL DEFAULT '',
    in_menu          BOOLEAN  NOT NULL DEFAULT true,
    sort_order       INTEGER  NOT NULL DEFAULT 0,
    CONSTRAINT uq_website_pages_path UNIQUE (organization_id, path)
);

ALTER TABLE events ADD COLUMN on_website BOOLEAN NOT NULL DEFAULT false;

SELECT org_isolation('websites');
SELECT org_isolation('website_pages');
--rollback ALTER TABLE events DROP COLUMN on_website; DROP TABLE website_pages; DROP TABLE websites;
