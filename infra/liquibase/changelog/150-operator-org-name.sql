--liquibase formatted sql

-- The operators' organization (098, OPERATOR_ORG_ID in packages/shared/src/operator.ts) carries the product's name:
-- "afundum Admin" instead of apensum's; only while it still has the old one, so a name an operator chose stays.
-- Not on apensum (afundum with its modules), which keeps "Apensum Admin": the same context and precondition as
-- 149-drop-module-leftovers (added later; neither is part of the checksum).

--changeset worktime:150-operator-org-name context:"!plugin-expenses and !plugin-cases and !plugin-billing and !plugin-hr and !plugin-hrplus and !plugin-roster and !plugin-whistle"
--preconditions onFail:MARK_RAN
--precondition-sql-check expectedResult:0 SELECT count(*) FROM databasechangelog WHERE filename ~ '^(expenses|cases|billing|hr|hrplus|roster|whistle)/'
UPDATE organizations SET name = 'afundum Admin' WHERE id = '00000000-0000-0000-0000-00000000a0a0' AND name = 'Apensum Admin';
--rollback UPDATE organizations SET name = 'Apensum Admin' WHERE id = '00000000-0000-0000-0000-00000000a0a0' AND name = 'afundum Admin';
