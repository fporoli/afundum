--liquibase formatted sql

--changeset worktime:205-website-moving
-- Moving a website here without losses: a page's own title and description for search engines (empty: its title and
-- the start of its text), and the old site's addresses with the page each now leads to (a 301; at most 500,
-- `parseRedirects`).
ALTER TABLE website_pages ADD COLUMN seo_title text NOT NULL DEFAULT '' CHECK (length(seo_title) <= 70);
ALTER TABLE website_pages ADD COLUMN seo_description text NOT NULL DEFAULT '' CHECK (length(seo_description) <= 300);
ALTER TABLE websites ADD COLUMN redirects jsonb NOT NULL DEFAULT '[]';
--rollback ALTER TABLE websites DROP COLUMN redirects; ALTER TABLE website_pages DROP COLUMN seo_description; ALTER TABLE website_pages DROP COLUMN seo_title;
