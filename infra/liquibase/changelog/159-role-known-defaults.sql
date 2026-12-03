--liquibase formatted sql

-- An organization's copy of a role remembers the defaults it has seen (`roles.settings.knownDefaults`), so what its
-- default gains later (e.g. a module's new right) is offered to the owner instead of being missed or added silently
-- (roles.controller.ts, `newDefaults`). Copies made before this have seen their default as it is now.

--changeset worktime:159-role-known-defaults
UPDATE roles c
SET settings = c.settings || jsonb_build_object('knownDefaults', COALESCE((
    SELECT jsonb_agg(rp.permission_id ORDER BY rp.permission_id)
    FROM role_permissions rp JOIN roles g ON g.id = rp.role_id
    WHERE g.organization_id IS NULL AND g.name = c.name), '[]'::jsonb))
WHERE c.organization_id IS NOT NULL
  AND NOT jsonb_exists(c.settings, 'knownDefaults')
  AND EXISTS (SELECT 1 FROM roles g WHERE g.organization_id IS NULL AND g.name = c.name);
--rollback UPDATE roles SET settings = settings - 'knownDefaults' WHERE organization_id IS NOT NULL;
