--liquibase formatted sql

-- An organization's time zone (docs/dev/COUNTRIES.md): its business date follows it (what "today" is for its people,
-- flows, dues and lists), instead of Zurich's for every organization. A new organization starts with its country
-- pack's (`defaults.timeZone`), and changing the country changes it unless one is given; Organization settings shows it.
-- The default mirrors the country's (151: CH): an organization created without either is in Switzerland.

--changeset worktime:154-organization-time-zone
ALTER TABLE organizations ADD COLUMN time_zone TEXT NOT NULL DEFAULT 'Europe/Zurich';
ALTER TABLE organizations ADD CONSTRAINT chk_organizations_time_zone CHECK (char_length(time_zone) BETWEEN 1 AND 64);
UPDATE organizations SET time_zone = 'Europe/Berlin' WHERE country = 'DE';
UPDATE organizations SET time_zone = 'UTC' WHERE country NOT IN ('CH', 'DE');
--rollback ALTER TABLE organizations DROP COLUMN time_zone;
