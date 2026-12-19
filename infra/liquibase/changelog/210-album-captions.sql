--liquibase formatted sql

--changeset worktime:210-album-captions
-- A text for each picture of an album, optional (docs/dev/FEATURES.md "Website", the `gallery` block): by the
-- picture's document id; shown over the small picture on hover and behind an info button by the big one.
ALTER TABLE website_albums ADD COLUMN captions jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(captions) = 'object');
--rollback ALTER TABLE website_albums DROP COLUMN captions;
