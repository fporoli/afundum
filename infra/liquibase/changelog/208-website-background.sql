--liquibase formatted sql

--changeset worktime:208-website-background
-- A website's background (docs/dev/FEATURES.md "Website", `siteBackgroundStyle` in @apensum/shared/website): one of
-- the drawn ones in the organization's color, or its own picture (`picture`, a document of the website,
-- source_table 'websites'); none: the design's own ground.
ALTER TABLE websites ADD COLUMN background text CHECK (background IS NULL OR background IN ('mountains', 'contours', 'pitch', 'dots', 'waves', 'confetti', 'linen', 'stripes', 'picture'));
ALTER TABLE websites ADD COLUMN background_document_id uuid REFERENCES documents(id) ON DELETE SET NULL;
--rollback ALTER TABLE websites DROP COLUMN background_document_id; ALTER TABLE websites DROP COLUMN background;
