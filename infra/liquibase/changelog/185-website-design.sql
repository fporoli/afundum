--liquibase formatted sql

-- The website's look (docs/dev/FEATURES.md "Website"):
-- - websites.template: the design the site is drawn in (classic, modern, friendly; packages/shared/src/website.ts).
-- - website_pages.hero_document_id / hero_text: a page's title picture (one of its own pictures, a core document),
--   shown wide at the top with the page's title and a line of text over it.

--changeset worktime:185-website-design
ALTER TABLE websites ADD COLUMN template TEXT NOT NULL DEFAULT 'classic' CHECK (template IN ('classic', 'modern', 'friendly'));
ALTER TABLE website_pages ADD COLUMN hero_document_id UUID REFERENCES documents(id) ON DELETE SET NULL;
ALTER TABLE website_pages ADD COLUMN hero_text TEXT NOT NULL DEFAULT '';
--rollback ALTER TABLE website_pages DROP COLUMN hero_text; ALTER TABLE website_pages DROP COLUMN hero_document_id; ALTER TABLE websites DROP COLUMN template;
