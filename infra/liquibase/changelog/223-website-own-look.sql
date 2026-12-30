--liquibase formatted sql

--changeset worktime:223-website-own-look
-- A website's own look (docs/dev/FEATURES.md "Website", "The old site's look"), taken from the old site by an import.
-- websites.look: colors, titles, corners, buttons and logo (SiteLook, @apensum/shared/website); NULL: the
-- organization's color and logo. look_before: the design an import replaced, to take it back.
-- website_imports.design: what the old site looks like (design, typefaces, look), for the drafts' preview and publishing.
-- More typefaces: the API checks them (SITE_FONTS), so the columns' fixed lists go.
-- Only additions; an API that does not know the columns draws the site as before.
ALTER TABLE websites ADD COLUMN look jsonb;
ALTER TABLE websites ADD COLUMN look_before jsonb;
ALTER TABLE website_imports ADD COLUMN design jsonb;
ALTER TABLE websites DROP CONSTRAINT websites_font_check;
ALTER TABLE websites DROP CONSTRAINT websites_heading_font_check;
ALTER TABLE websites ADD CONSTRAINT websites_font_check CHECK (font ~ '^[a-z0-9-]{2,40}$');
ALTER TABLE websites ADD CONSTRAINT websites_heading_font_check CHECK (heading_font ~ '^[a-z0-9-]{2,40}$');
--rollback UPDATE websites SET font = NULL WHERE font NOT IN ('lato', 'inter', 'source-sans-3', 'source-serif-4', 'montserrat'); UPDATE websites SET heading_font = NULL WHERE heading_font NOT IN ('lato', 'inter', 'source-sans-3', 'source-serif-4', 'montserrat'); ALTER TABLE websites DROP CONSTRAINT websites_font_check; ALTER TABLE websites DROP CONSTRAINT websites_heading_font_check; ALTER TABLE websites ADD CONSTRAINT websites_font_check CHECK (font IS NULL OR font IN ('lato', 'inter', 'source-sans-3', 'source-serif-4', 'montserrat')); ALTER TABLE websites ADD CONSTRAINT websites_heading_font_check CHECK (heading_font IS NULL OR heading_font IN ('lato', 'inter', 'source-sans-3', 'source-serif-4', 'montserrat')); ALTER TABLE website_imports DROP COLUMN design; ALTER TABLE websites DROP COLUMN look_before; ALTER TABLE websites DROP COLUMN look;
