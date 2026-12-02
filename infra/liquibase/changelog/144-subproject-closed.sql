--liquibase formatted sql

-- A subproject closed for booking (`closed_at`): no new project time goes on it, nor is any moved onto it; what is
-- booked stays and can still be changed (a month's lock still applies). A module closes the subproject of work that is
-- over through ProjectsService.setSubprojectClosed (the cases plugin when a case is archived, and opens it again when
-- it is restored); the project time page offers only open ones for a new entry.

--changeset worktime:144-subproject-closed
ALTER TABLE subprojects ADD COLUMN closed_at TIMESTAMPTZ;
--rollback ALTER TABLE subprojects DROP COLUMN closed_at;
