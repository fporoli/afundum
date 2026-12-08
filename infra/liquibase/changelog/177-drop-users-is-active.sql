--liquibase formatted sql

-- users.is_active goes: it was never written (always true), and whether someone still belongs to an organization is
-- their membership's (status, exit_at; `notExited` in the API), an account being shared by several organizations.
-- The code stopped reading it one deploy before this changeset.

--changeset worktime:177-drop-users-is-active
ALTER TABLE users DROP COLUMN IF EXISTS is_active;
