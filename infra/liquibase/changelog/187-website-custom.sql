--liquibase formatted sql

-- A website's own look for those who write CSS and HTML (docs/dev/FEATURES.md "Website"):
-- - websites.custom_css: appended to the design's stylesheet.
-- - websites.custom_html: the page's body as the organization writes it, with placeholders ({{menu}}, {{content}}, ...);
--   empty: the design's own (DEFAULT_FRAME). Nothing that runs or loads from elsewhere passes (frameProblem, the site's CSP).

--changeset worktime:187-website-custom
ALTER TABLE websites ADD COLUMN custom_css TEXT NOT NULL DEFAULT '';
ALTER TABLE websites ADD COLUMN custom_html TEXT NOT NULL DEFAULT '';
--rollback ALTER TABLE websites DROP COLUMN custom_html; ALTER TABLE websites DROP COLUMN custom_css;
