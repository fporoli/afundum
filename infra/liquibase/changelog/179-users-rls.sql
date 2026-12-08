--liquibase formatted sql

-- Row-Level Security on users (docs/dev/ACCESS.md "Row-Level Security"): since 178 each row is one person in one
-- organization (users.organization_id), so an organization's request sees and writes only its own people; a row without
-- an organization (an SSO login that joined none yet) is nobody's there. Logins, the switch between a person's rows, jobs
-- and the operators' pages run as the owner and still see every row. The rows below a person follow it
-- (org_isolation_via, 173): their identities (until they go), second step and vault keys.
-- organizations.created_by_user_id may be empty: an organization is not its founder's (the founder's row may go), and the
-- organization's own row is not below the person who made it.

--changeset worktime:179-users-rls
ALTER TABLE organizations ALTER COLUMN created_by_user_id DROP NOT NULL;
SELECT org_isolation('users');
SELECT org_isolation_via('user_identities', 'user_id', 'users');
SELECT org_isolation_via('user_two_factor', 'user_id', 'users');
SELECT org_isolation_via('vault_user_keys', 'user_id', 'users');
--rollback SELECT 1;
