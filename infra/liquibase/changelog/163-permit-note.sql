--liquibase formatted sql

-- HR's internal note on a person's work permit (docs/dev/FEATURES.md "Employment"): kept
-- at the employment, read and written only by whoever edits other people's employment (HR), never shown to the
-- person. Sealed with the organization's key where the instance seals (`sealValue`, a JSON string otherwise). The HR
-- module's notes (`hr.work_permits.note`) move here with its changeset 014.

--changeset worktime:163-permit-note
ALTER TABLE organization_memberships ADD COLUMN permit_note JSONB;
--rollback ALTER TABLE organization_memberships DROP COLUMN permit_note;
