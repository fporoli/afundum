--liquibase formatted sql

-- Five more designs for a website (docs/dev/FEATURES.md "Website", SITE_TEMPLATES): sporty, journal, dark, sidebar
-- and playful beside classic, modern and friendly. Only the check widens: what is stored stays valid, and an API that
-- does not know a new one yet draws it as the classic design (cleanTemplate).

--changeset worktime:196-website-designs
ALTER TABLE websites DROP CONSTRAINT websites_template_check;
ALTER TABLE websites ADD CONSTRAINT websites_template_check CHECK (template IN ('classic', 'modern', 'friendly', 'sporty', 'journal', 'dark', 'sidebar', 'playful'));
--rollback UPDATE websites SET template = 'classic' WHERE template NOT IN ('classic', 'modern', 'friendly'); ALTER TABLE websites DROP CONSTRAINT websites_template_check; ALTER TABLE websites ADD CONSTRAINT websites_template_check CHECK (template IN ('classic', 'modern', 'friendly'));
