--liquibase formatted sql

-- A week before a license (or a trial) ends, whoever edits the organization's settings and the operators are told
-- (apps/api/src/license-reminders.service.ts): `reminded_for` is the last day the reminder was sent for, so it goes
-- once per end, and again when a renewal sets another end. After its last day the module stays readable, nothing can
-- be changed (packages/shared/src/modules.ts readOnlyModules), until it is ordered or switched off.

--changeset worktime:142-license-reminders
ALTER TABLE organization_licenses ADD COLUMN reminded_for DATE;
--rollback ALTER TABLE organization_licenses DROP COLUMN reminded_for;
