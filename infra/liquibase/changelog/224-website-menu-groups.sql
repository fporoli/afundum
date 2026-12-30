--liquibase formatted sql

--changeset worktime:224-website-menu-groups
-- A page under another may stand in a group of its submenu (docs/dev/FEATURES.md "Website"): the group's title over
-- the pages that have the same one; '' = none. Only an addition; an API that does not know the column shows the
-- submenu without groups.
ALTER TABLE website_pages ADD COLUMN menu_group text NOT NULL DEFAULT '';
--rollback ALTER TABLE website_pages DROP COLUMN menu_group;
