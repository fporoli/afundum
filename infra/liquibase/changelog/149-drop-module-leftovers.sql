--liquibase formatted sql

-- afundum ships without the paid modules (expenses, cases, billing, hr, hrplus, roster, whistle). Older core changesets
-- still create the expense tables in public (020, 021, 023, 031, 066, 077) and the cases schema (071, 074, 075, 076),
-- which the plugins took over later, and the core's permission catalogue lists their objects. No afundum code reads
-- any of them. What stays: the static data expenses/currency (the organization's currency list, Organization
-- settings and exchange rates) and org:billing (subscription billing of the billing_admin role).
--
-- It runs only where none of those modules is installed: their tables and rows are the modules' data. The context
-- leaves it out when the migration carries one of their changelogs (apensum-migrate.sh passes plugin-<id> for each),
-- also on a fresh database, where it would come before the modules' own changesets; the precondition marks it run
-- without running it on a database that already ran one of their changesets. Both were added after it had run on
-- the afundum test server; neither is part of its checksum.

--changeset worktime:149-drop-module-leftovers context:"!plugin-expenses and !plugin-cases and !plugin-billing and !plugin-hr and !plugin-hrplus and !plugin-roster and !plugin-whistle"
--preconditions onFail:MARK_RAN
--precondition-sql-check expectedResult:0 SELECT count(*) FROM databasechangelog WHERE filename ~ '^(expenses|cases|billing|hr|hrplus|roster|whistle)/'
DROP TABLE IF EXISTS expense_report_items CASCADE;
DROP TABLE IF EXISTS expense_reports CASCADE;
DROP TABLE IF EXISTS expenses CASCADE;
DROP SCHEMA IF EXISTS cases CASCADE;
-- role_permissions rows go with them (ON DELETE CASCADE).
DELETE FROM permissions WHERE id ~ '^nav\.(expenses|expenseReports|expenseProcessing|expensePayout|cases|casesTemplates):';
DELETE FROM static_data WHERE entity = 'expenses' AND enum_name = 'mileage_rate';
DELETE FROM organization_licenses WHERE module_id IN ('expenses', 'cases', 'billing', 'hr', 'hrplus', 'roster', 'whistle');
DELETE FROM organization_module_trials WHERE module_id IN ('expenses', 'cases', 'billing', 'hr', 'hrplus', 'roster', 'whistle');
--rollback SELECT 1;
