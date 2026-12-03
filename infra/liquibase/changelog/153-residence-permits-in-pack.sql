--liquibase formatted sql

-- The residence permits are Switzerland's (B, C, G, L, ...): they now come from the country pack of the organization's
-- country (packages/shared/src/country/ch.ts, `personalData.residencePermits`), served as a list of all organizations
-- by static-data.controller.ts. The stored list of all organizations (118, 119) goes; an organization's own copy stays.

--changeset worktime:153-residence-permits-in-pack
DELETE FROM static_data WHERE organization_id IS NULL AND entity = 'users' AND enum_name = 'residence_permits';
