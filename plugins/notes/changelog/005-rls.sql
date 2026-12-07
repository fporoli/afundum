--liquibase formatted sql

-- Row-Level Security on every table of the schema that holds an organization_id (the core's changeset 172,
-- docs/dev/ACCESS.md "Row-Level Security"): an organization's request sees and writes only its own rows.

--changeset notes:005-rls
SELECT org_isolation_schema('notes');
--rollback SELECT 1;
