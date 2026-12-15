--liquibase formatted sql

-- A website's footer (docs/dev/FEATURES.md "Website"): websites.footer holds a short Markdown text (address, contact),
-- links to its social networks (https only) and the path of its legal notice page
-- ({"text": "...", "links": {"instagram": "https://..."}, "imprint": "impressum"}; cleanFooter, readFooter).

--changeset worktime:195-website-footer
ALTER TABLE websites ADD COLUMN footer JSONB NOT NULL DEFAULT '{}'::jsonb;
--rollback ALTER TABLE websites DROP COLUMN footer;
