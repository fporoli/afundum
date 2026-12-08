--liquibase formatted sql

-- A person's second step moves into users.login (logins.ts "twoFactor"), beside the password and the SSO logins:
-- { secret, enabled, recovery, lastStep } on the row that held it, so the recovery codes' hashes (bound to that row's
-- id) stay valid. user_identities goes: since 178 every login is in users.login and no code reads it.
-- user_two_factor stays until the next changeset drops it: the API that still runs while this migrates reads it.

--changeset worktime:180-login-two-factor
UPDATE users u SET login = u.login || jsonb_build_object('twoFactor', jsonb_build_object(
    'secret', t.secret_enc, 'enabled', t.enabled, 'recovery', to_jsonb(t.recovery_hashes), 'lastStep', t.last_step))
FROM user_two_factor t
WHERE t.user_id = u.id AND u.login->'twoFactor' IS NULL;
DROP TABLE user_identities;
--rollback SELECT 1;
