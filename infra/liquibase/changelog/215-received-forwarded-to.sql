--liquibase formatted sql

-- Whom an incoming mail was forwarded to (docs/dev/FEATURES.md "Incoming mail"): the users it reached, so its page names
-- them (`forwarded` keeps the count; older mails have only that). Only an addition: an API that does not know it reads as before.

--changeset worktime:215-received-forwarded-to
ALTER TABLE received_mails ADD COLUMN forwarded_to uuid[];
--rollback ALTER TABLE received_mails DROP COLUMN forwarded_to;
