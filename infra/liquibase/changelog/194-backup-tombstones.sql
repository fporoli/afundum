--liquibase formatted sql

-- What must not come back from an organization's backup (docs/dev/BACKUP.md "Taking things back"): a row erased for
-- good (a person's data deleted on request, a dossier purged after its time) is written here by what erases it, and
-- taking things back from the backup (backup-restore.service.ts) leaves out every row named here.
-- erased_on is written by the code (clock.ts), never a column's DEFAULT.

--changeset worktime:194-backup-tombstones
CREATE TABLE backup_tombstones (
    organization_id  UUID  NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    table_name       TEXT  NOT NULL CHECK (table_name ~ '^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$'),
    row_id           UUID  NOT NULL,
    erased_on        DATE  NOT NULL,
    PRIMARY KEY (organization_id, table_name, row_id)
);

SELECT org_isolation('backup_tombstones');
--rollback DROP TABLE backup_tombstones;
