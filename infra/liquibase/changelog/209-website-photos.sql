--liquibase formatted sql

--changeset worktime:209-website-photos
-- The photos that come with the sites as backgrounds (docs/dev/FEATURES.md "Website", `SITE_PHOTOS` in
-- @apensum/shared/website, the files in apps/api/site-photos): the background's check takes them too.
ALTER TABLE websites DROP CONSTRAINT websites_background_check;
ALTER TABLE websites ADD CONSTRAINT websites_background_check CHECK (background IS NULL OR background IN ('mountains', 'contours', 'pitch', 'dots', 'waves', 'confetti', 'linen', 'stripes', 'alps', 'peaks', 'sunset', 'snow', 'clouds', 'forest', 'stadium', 'floodlight', 'picture'));
--rollback ALTER TABLE websites DROP CONSTRAINT websites_background_check; ALTER TABLE websites ADD CONSTRAINT websites_background_check CHECK (background IS NULL OR background IN ('mountains', 'contours', 'pitch', 'dots', 'waves', 'confetti', 'linen', 'stripes', 'picture'));
