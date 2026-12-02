--liquibase formatted sql

-- afundum ships without the paid modules (expenses, cases, billing, hr, hrplus, roster, whistle). Older core changesets
-- still create the expense tables in public (020, 021, 023, 031, 066, 077) and the cases schema (071, 074, 075, 076),
-- which the plugins took over later, and the core's permission catalogue lists their objects. No afundum code reads
-- any of them. What stays: the static data expenses/currency (the organization's currency list, Organization
-- settings and exchange rates) and org:billing (subscription billing of the billing_admin role).

--changeset worktime:149-drop-module-leftovers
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
