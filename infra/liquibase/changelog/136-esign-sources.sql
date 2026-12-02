--liquibase formatted sql

-- What can be signed is the core's personnel documents or a module's registered kind (ApiPlugin.esignSources,
-- esign-sources.ts), checked by the API; a fixed list here would need a changeset of the core for every module.

--changeset worktime:136-esign-sources
ALTER TABLE esign_requests DROP CONSTRAINT IF EXISTS esign_requests_source_table_check;
--rollback ALTER TABLE esign_requests ADD CONSTRAINT esign_requests_source_table_check CHECK (source_table IN ('personnel_documents', 'cases.assessments'));
