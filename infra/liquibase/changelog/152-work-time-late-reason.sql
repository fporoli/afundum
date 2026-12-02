--liquibase formatted sql

-- Record keeping (docs/dev/COUNTRIES.md): where the organization's country sets a deadline for entering working time
-- (Germany: seven days, §17 MiLoG), a session added, changed or deleted after it needs a reason. The last one is kept
-- with the session (shown with it as "entered late"); each one is also in the session's history (versions).

--changeset worktime:152-work-time-late-reason
ALTER TABLE work_times ADD COLUMN late_reason TEXT;
ALTER TABLE work_times ADD CONSTRAINT chk_work_times_late_reason CHECK (late_reason IS NULL OR char_length(late_reason) BETWEEN 1 AND 500);
--rollback ALTER TABLE work_times DROP COLUMN late_reason;
