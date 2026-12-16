--liquibase formatted sql

-- A website only for the organization's members (docs/dev/FEATURES.md "Website", "Only for members"): who opens it
-- signs in through the app, which hands the site a one-time ticket; the site then keeps a cookie of its own. Only an
-- addition, false for every site: an API that does not know it yet shows the site to everyone, as before.

--changeset worktime:199-website-members-only
ALTER TABLE websites ADD COLUMN members_only boolean NOT NULL DEFAULT false;
--rollback ALTER TABLE websites DROP COLUMN members_only;
