--liquibase formatted sql

-- A license's plan (docs/dev/FEATURES.md "Licenses", plans): which of a module's plans the organization holds, e.g. a club's
-- `free` (up to 50 members) or `medium`; the module reads it and sets its own limits. NULL: the license as before, no
-- plan and so no limit. A licensed module with a free plan (`freePlan` in its definition) gets its license with that
-- plan, open-ended, when an organization switches it on. Only an addition: an API that does not know it reads as before.

--changeset worktime:214-license-plans
ALTER TABLE organization_licenses ADD COLUMN plan text CHECK (plan IS NULL OR plan ~ '^[a-z][a-z0-9-]{0,30}$');
--rollback ALTER TABLE organization_licenses DROP COLUMN plan;
