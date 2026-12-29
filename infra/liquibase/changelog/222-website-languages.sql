--liquibase formatted sql

--changeset worktime:222-website-languages
-- A website in several languages (docs/dev/FEATURES.md "Website", "Languages").
-- website_pages.language: NULL is the site's main language (websites.language), its pages at the root; another one's
-- pages are under its code (/fr/equipe). translation_of: the page of the main language it is the translation of.
-- The path is unique per language, among the live pages and among the drafts.
-- website_imports.footer: what the old site's footer said (text, social links, legal notice), for the drafts' publishing.
-- Only additions; an API that does not know the columns writes pages of the main language.
ALTER TABLE website_pages ADD COLUMN language text CHECK (language IS NULL OR language IN ('de', 'fr', 'it', 'en'));
ALTER TABLE website_pages ADD COLUMN translation_of uuid REFERENCES website_pages(id) ON DELETE SET NULL;
CREATE INDEX idx_website_pages_translation ON website_pages (translation_of) WHERE translation_of IS NOT NULL;
DROP INDEX uq_website_pages_path;
DROP INDEX uq_website_pages_draft_path;
CREATE UNIQUE INDEX uq_website_pages_path ON website_pages (organization_id, (coalesce(language, '')), path) WHERE NOT draft;
CREATE UNIQUE INDEX uq_website_pages_draft_path ON website_pages (organization_id, (coalesce(language, '')), path) WHERE draft;
ALTER TABLE website_imports ADD COLUMN footer jsonb;
--rollback ALTER TABLE website_imports DROP COLUMN footer; DELETE FROM website_pages WHERE language IS NOT NULL; DROP INDEX uq_website_pages_path; DROP INDEX uq_website_pages_draft_path; CREATE UNIQUE INDEX uq_website_pages_path ON website_pages (organization_id, path) WHERE NOT draft; CREATE UNIQUE INDEX uq_website_pages_draft_path ON website_pages (organization_id, path) WHERE draft; ALTER TABLE website_pages DROP COLUMN translation_of; ALTER TABLE website_pages DROP COLUMN language;
