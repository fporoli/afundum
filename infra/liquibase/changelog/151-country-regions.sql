--liquibase formatted sql

-- Country packs (docs/dev/COUNTRIES.md): an organization's country picks the pack its holidays come from.
-- Organizations from before have Switzerland's (the only pack then); a new one starts there too until it chooses.
-- A location's region (the column keeps its name `canton`) is any ISO 3166-2 subdivision code after the country
-- (ZH, BY, 9, IDF), and none where the country has no pack (its holidays are only the organization's own days).

--changeset worktime:151-country-regions
UPDATE organizations SET country = 'CH' WHERE country IS NULL;
ALTER TABLE organizations ALTER COLUMN country SET DEFAULT 'CH';
ALTER TABLE locations ALTER COLUMN canton TYPE VARCHAR(3);
ALTER TABLE locations ALTER COLUMN canton DROP NOT NULL;
ALTER TABLE locations DROP CONSTRAINT chk_locations_canton;
ALTER TABLE locations ADD CONSTRAINT chk_locations_canton CHECK (canton IS NULL OR canton ~ '^[A-Z0-9]{1,3}$');
--rollback ALTER TABLE locations DROP CONSTRAINT chk_locations_canton;
--rollback ALTER TABLE locations ALTER COLUMN canton SET NOT NULL;
--rollback ALTER TABLE locations ALTER COLUMN canton TYPE VARCHAR(2);
--rollback ALTER TABLE locations ADD CONSTRAINT chk_locations_canton CHECK (canton ~ '^[A-Z]{2}$');
--rollback ALTER TABLE organizations ALTER COLUMN country DROP DEFAULT;
