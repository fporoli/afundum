--liquibase formatted sql

-- user_two_factor goes, as 180 announced: since 180 a person's second step is in users.login (logins.ts "twoFactor")
-- and no code reads the table. A second step the API before 180 still wrote while 180 migrated is copied once more
-- (only where users.login has none), then the table goes with its policy.

--changeset worktime:197-drop-user-two-factor
UPDATE users u SET login = u.login || jsonb_build_object('twoFactor', jsonb_build_object(
    'secret', t.secret_enc, 'enabled', t.enabled, 'recovery', to_jsonb(t.recovery_hashes), 'lastStep', t.last_step))
FROM user_two_factor t
WHERE t.user_id = u.id AND u.login->'twoFactor' IS NULL;
DROP TABLE user_two_factor;
--rollback SELECT 1;
