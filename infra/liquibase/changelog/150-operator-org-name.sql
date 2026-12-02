--liquibase formatted sql

-- The operators' organization (098, OPERATOR_ORG_ID in packages/shared/src/operator.ts) carries the product's name:
-- "afundum Admin" instead of apensum's; only while it still has the old one, so a name an operator chose stays.

--changeset worktime:150-operator-org-name
UPDATE organizations SET name = 'afundum Admin' WHERE id = '00000000-0000-0000-0000-00000000a0a0' AND name = 'Apensum Admin';
--rollback UPDATE organizations SET name = 'Apensum Admin' WHERE id = '00000000-0000-0000-0000-00000000a0a0' AND name = 'afundum Admin';
