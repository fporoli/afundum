--liquibase formatted sql

-- Salary continuation in sickness and protection against dismissal are the law's (docs/dev/COUNTRIES.md "Incapacity"):
-- the core works them out from the country's pack. An organization's scale and daily sickness allowance insurance
-- move from the HR module's settings (`settings.hr.scale`, `settings.hr.ktg`) to `settings.incapacity` (`scale`,
-- `insurance`). The module's keys stay until it no longer reads them.

--changeset worktime:162-incapacity-settings
UPDATE organizations
SET settings = settings || jsonb_build_object('incapacity', jsonb_strip_nulls(jsonb_build_object(
    'scale', settings -> 'hr' ->> 'scale',
    'insurance', CASE WHEN jsonb_typeof(settings -> 'hr' -> 'ktg') = 'object' THEN settings -> 'hr' -> 'ktg' END)))
WHERE jsonb_typeof(settings -> 'hr') = 'object' AND settings -> 'incapacity' IS NULL;
--rollback UPDATE organizations SET settings = settings - 'incapacity';
