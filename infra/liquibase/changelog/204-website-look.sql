--liquibase formatted sql

--changeset worktime:204-website-look
-- A website's typefaces (null: its design's own; SITE_FONTS), its members' page in the menu or not and that entry's own
-- title (null: the language's), and two designs: landing and elegant.
ALTER TABLE websites ADD COLUMN font text CHECK (font IS NULL OR font IN ('lato', 'inter', 'source-sans-3', 'source-serif-4', 'montserrat'));
ALTER TABLE websites ADD COLUMN heading_font text CHECK (heading_font IS NULL OR heading_font IN ('lato', 'inter', 'source-sans-3', 'source-serif-4', 'montserrat'));
ALTER TABLE websites ADD COLUMN members_menu boolean NOT NULL DEFAULT true;
ALTER TABLE websites ADD COLUMN members_title text CHECK (members_title IS NULL OR length(members_title) <= 40);
ALTER TABLE websites DROP CONSTRAINT websites_template_check;
ALTER TABLE websites ADD CONSTRAINT websites_template_check CHECK (template IN ('classic', 'modern', 'friendly', 'sporty', 'journal', 'dark', 'sidebar', 'playful', 'bold', 'landing', 'elegant'));
--rollback UPDATE websites SET template = 'classic' WHERE template IN ('landing', 'elegant'); ALTER TABLE websites DROP CONSTRAINT websites_template_check; ALTER TABLE websites ADD CONSTRAINT websites_template_check CHECK (template IN ('classic', 'modern', 'friendly', 'sporty', 'journal', 'dark', 'sidebar', 'playful', 'bold')); ALTER TABLE websites DROP COLUMN members_title; ALTER TABLE websites DROP COLUMN members_menu; ALTER TABLE websites DROP COLUMN heading_font; ALTER TABLE websites DROP COLUMN font;
