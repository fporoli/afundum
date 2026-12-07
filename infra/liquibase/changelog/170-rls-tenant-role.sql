--liquibase formatted sql

-- The role Row-Level Security applies to (DbService.withOrg: SET LOCAL ROLE) gets a name without the product's
-- (`apensum_app` -> `app_tenant`; its policies follow it, a policy names the role itself, not its name), and the rights
-- on every schema of the instance's tables, the plugins' own included (hr, club, ...): a handler inside withOrg reads
-- a plugin's tables through the plugins' hooks (the documents of a person, for one). Schemas and tables made later
-- (a plugin's changelog runs after the core's) get them by default privileges. Keycloak's `auth` schema stays apart.

--changeset worktime:170-rls-tenant-role splitStatements:false
DO $$
DECLARE p record;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'apensum_app') AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_tenant') THEN
    ALTER ROLE apensum_app RENAME TO app_tenant;
  ELSIF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_tenant') THEN
    CREATE ROLE app_tenant NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
  EXECUTE format('GRANT app_tenant TO %I', current_user);
  -- Where both names exist (another database of the same server renamed it already): the policies move over.
  FOR p IN SELECT schemaname, tablename, policyname FROM pg_policies WHERE 'apensum_app' = ANY (roles) LOOP
    EXECUTE format('ALTER POLICY %I ON %I.%I TO app_tenant', p.policyname, p.schemaname, p.tablename);
  END LOOP;
END $$;
--rollback SELECT 1;

--changeset worktime:170-rls-tenant-grants splitStatements:false
DO $$
DECLARE s text;
BEGIN
  FOR s IN SELECT nspname FROM pg_namespace
           WHERE (nspowner = (SELECT oid FROM pg_roles WHERE rolname = current_user) OR nspname = 'public')
             AND nspname NOT LIKE 'pg\_%' AND nspname NOT IN ('information_schema', 'auth') LOOP
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO app_tenant', s);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA %I TO app_tenant', s);
    EXECUTE format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA %I TO app_tenant', s);
  END LOOP;
END $$;
ALTER DEFAULT PRIVILEGES GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_tenant;
ALTER DEFAULT PRIVILEGES GRANT USAGE, SELECT ON SEQUENCES TO app_tenant;
ALTER DEFAULT PRIVILEGES GRANT USAGE ON SCHEMAS TO app_tenant;
--rollback ALTER DEFAULT PRIVILEGES REVOKE USAGE ON SCHEMAS FROM app_tenant; ALTER DEFAULT PRIVILEGES REVOKE USAGE, SELECT ON SEQUENCES FROM app_tenant; ALTER DEFAULT PRIVILEGES REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM app_tenant;
