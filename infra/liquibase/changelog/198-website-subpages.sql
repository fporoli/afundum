--liquibase formatted sql

-- A website's pages may stand under another (docs/dev/FEATURES.md "Website"): `parent_id`, one level, shown as a submenu
-- and as tiles by the block [[subpages]]; a page whose parent goes stands on its own again. A ninth design, bold (a deep
-- bar in the organization's color, wide capitals, cards with pictures). Only additions: an API that does not know them
-- yet shows every page on its own and draws an unknown design as the classic one (cleanTemplate).

--changeset worktime:198-website-subpages
ALTER TABLE website_pages ADD COLUMN parent_id uuid REFERENCES website_pages(id) ON DELETE SET NULL;
CREATE INDEX website_pages_parent_id_idx ON website_pages (parent_id);
ALTER TABLE websites DROP CONSTRAINT websites_template_check;
ALTER TABLE websites ADD CONSTRAINT websites_template_check CHECK (template IN ('classic', 'modern', 'friendly', 'sporty', 'journal', 'dark', 'sidebar', 'playful', 'bold'));
--rollback UPDATE websites SET template = 'classic' WHERE template = 'bold'; ALTER TABLE websites DROP CONSTRAINT websites_template_check; ALTER TABLE websites ADD CONSTRAINT websites_template_check CHECK (template IN ('classic', 'modern', 'friendly', 'sporty', 'journal', 'dark', 'sidebar', 'playful')); DROP INDEX website_pages_parent_id_idx; ALTER TABLE website_pages DROP COLUMN parent_id;
