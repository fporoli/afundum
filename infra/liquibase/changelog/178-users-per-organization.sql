--liquibase formatted sql

-- A person belongs to one organization: users.organization_id. Someone in two organizations is two rows with the
-- same address; the login finds them all by address (or SSO subject) and lets the person choose. How a person signs in
-- (password hash, SSO subjects, linked logins) moves into users.login (jsonb, never returned by an endpoint);
-- user_identities stays until the next deploy drops it (nothing reads it after this one).
--
-- An account in several organizations is split: it stays itself in its largest organization (by members; then the one joined first), and gets a new
-- row (id md5(user id || organization id), so the seed can name it) for each other one, with everything of that
-- organization moved to it: every column that references users(id), in a table with organization_id, or whose row
-- belongs to one through a parent with organization_id. Rows of the person alone (vault keys) are copied; the
-- second step stays with the first row (its recovery codes are bound to its id; the API looks it up by address).

--changeset worktime:178-users-per-organization splitStatements:false
ALTER TABLE users ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS login JSONB NOT NULL DEFAULT '{}';

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_email_key;

DO $$
DECLARE
  acct RECORD;
  extra RECORD;
  fk RECORD;
  parent RECORD;
  new_id UUID;
  cols TEXT;
  vals TEXT;
BEGIN
  FOR acct IN
    SELECT user_id FROM organization_memberships GROUP BY user_id HAVING count(DISTINCT organization_id) > 1
  LOOP
    FOR extra IN
      SELECT organization_id FROM (
        SELECT m.organization_id, row_number() OVER (
                 ORDER BY (SELECT count(*) FROM organization_memberships o WHERE o.organization_id = m.organization_id) DESC,
                          m.joined_at NULLS LAST, m.id) AS n
        FROM organization_memberships m WHERE m.user_id = acct.user_id
      ) m WHERE n > 1
    LOOP
      new_id := md5(acct.user_id::text || extra.organization_id::text)::uuid;
      SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position) INTO cols
        FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users' AND column_name NOT IN ('id', 'organization_id');
      EXECUTE format('INSERT INTO users (id, organization_id, %s) SELECT $1, $2, %s FROM users WHERE id = $3', cols, cols)
        USING new_id, extra.organization_id, acct.user_id;

      FOR fk IN
        SELECT cl.relname AS tbl, n.nspname AS sch, a.attname AS col
        FROM pg_constraint c
        JOIN pg_class cl ON cl.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = cl.relnamespace
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
        WHERE c.contype = 'f' AND c.confrelid = 'public.users'::regclass AND array_length(c.conkey, 1) = 1
          AND cl.relname NOT IN ('users', 'user_identities', 'user_two_factor')
      LOOP
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = fk.sch AND table_name = fk.tbl AND column_name = 'organization_id') THEN
          EXECUTE format('UPDATE %I.%I SET %I = $1 WHERE %I = $2 AND organization_id = $3', fk.sch, fk.tbl, fk.col, fk.col)
            USING new_id, acct.user_id, extra.organization_id;
          CONTINUE;
        END IF;
        -- No organization_id of its own: through the first parent that has one.
        SELECT pa.attname AS pcol, pcl.relname AS ptbl, pn.nspname AS psch, ra.attname AS rcol INTO parent
        FROM pg_constraint pc
        JOIN pg_attribute pa ON pa.attrelid = pc.conrelid AND pa.attnum = pc.conkey[1]
        JOIN pg_class pcl ON pcl.oid = pc.confrelid
        JOIN pg_namespace pn ON pn.oid = pcl.relnamespace
        JOIN pg_attribute ra ON ra.attrelid = pc.confrelid AND ra.attnum = pc.confkey[1]
        WHERE pc.contype = 'f' AND pc.conrelid = format('%I.%I', fk.sch, fk.tbl)::regclass AND array_length(pc.conkey, 1) = 1
          AND pcl.relname <> 'users'
          AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = pn.nspname AND table_name = pcl.relname AND column_name = 'organization_id')
        ORDER BY pc.conname LIMIT 1;
        IF FOUND THEN
          EXECUTE format('UPDATE %I.%I t SET %I = $1 WHERE t.%I = $2 AND EXISTS (SELECT 1 FROM %I.%I p WHERE p.%I = t.%I AND p.organization_id = $3)',
                         fk.sch, fk.tbl, fk.col, fk.col, parent.psch, parent.ptbl, parent.rcol, parent.pcol)
            USING new_id, acct.user_id, extra.organization_id;
        ELSIF fk.col = 'user_id' THEN
          -- The person's own rows (vault keys): copied, a generated id left to its default.
          SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position),
                 string_agg(CASE WHEN column_name = 'user_id' THEN '$1' ELSE quote_ident(column_name) END, ', ' ORDER BY ordinal_position)
            INTO cols, vals
            FROM information_schema.columns
            WHERE table_schema = fk.sch AND table_name = fk.tbl AND NOT (column_name = 'id' AND column_default IS NOT NULL);
          EXECUTE format('INSERT INTO %I.%I (%s) SELECT %s FROM %I.%I WHERE user_id = $2 ON CONFLICT DO NOTHING', fk.sch, fk.tbl, cols, vals, fk.sch, fk.tbl)
            USING new_id, acct.user_id;
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
END $$;

UPDATE users u SET organization_id = m.organization_id
FROM organization_memberships m
WHERE m.user_id = u.id AND u.organization_id IS NULL;

-- The logins: the password (with its last sign-in) and the SSO subjects. A split row gets the same; an SSO identity's
-- id stays the first row's (a linked login's session names it), a copy gets a new one.
UPDATE users u SET login = jsonb_strip_nulls(jsonb_build_object(
  'password', (SELECT jsonb_build_object('hash', i.password_hash, 'lastSignInAt', i.last_sign_in_at)
               FROM user_identities i JOIN users o ON o.id = i.user_id
               WHERE o.email = u.email AND i.provider = 'password' ORDER BY (o.id = u.id) DESC LIMIT 1),
  'sso', (SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
              'id', CASE WHEN o.id = u.id THEN i.id ELSE md5(i.id::text || u.id::text)::uuid END,
              'sub', i.provider_user_id,
              'email', i.metadata->>'email',
              'connector', i.metadata->>'connector',
              'linked', CASE WHEN (i.metadata->>'linked')::boolean THEN true END,
              'lastSignInAt', i.last_sign_in_at)))
          FROM user_identities i JOIN users o ON o.id = i.user_id
          WHERE o.email = u.email AND i.provider = 'oidc')))
WHERE u.login = '{}';

ALTER TABLE users ADD CONSTRAINT users_organization_email_key UNIQUE NULLS NOT DISTINCT (organization_id, email);
CREATE INDEX IF NOT EXISTS idx_users_email ON users (email);
CREATE INDEX IF NOT EXISTS idx_users_login_sso ON users USING gin ((login->'sso') jsonb_path_ops);

--changeset worktime:178-operator-rows splitStatements:false
-- An operator is the person's row in the Admin organization (098): granting makes it (with the address's password and
-- proof) unless the person is in no organization yet, whose row becomes it.
CREATE OR REPLACE FUNCTION operator_grant(p_user uuid) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
  added boolean;
  op uuid;
  src users%ROWTYPE;
BEGIN
  INSERT INTO organizations (id, slug, name, type, created_by_user_id, settings)
  VALUES ('00000000-0000-0000-0000-00000000a0a0', '_operators', 'Apensum Admin', 'enterprise', p_user,
          '{"modules": {"flows": false, "reports": false, "news": false, "expenses": false, "cases": false, "hr": false}}'::jsonb)
  ON CONFLICT (id) DO NOTHING;
  SELECT * INTO src FROM users WHERE id = p_user;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF src.organization_id = '00000000-0000-0000-0000-00000000a0a0' THEN
    op := p_user;
  ELSE
    SELECT id INTO op FROM users WHERE email = src.email AND organization_id = '00000000-0000-0000-0000-00000000a0a0';
    IF op IS NULL AND src.organization_id IS NULL AND NOT EXISTS (SELECT 1 FROM organization_memberships WHERE user_id = p_user) THEN
      UPDATE users SET organization_id = '00000000-0000-0000-0000-00000000a0a0' WHERE id = p_user;
      op := p_user;
    ELSIF op IS NULL THEN
      INSERT INTO users (organization_id, email, display_name, first_name, last_name, locale, timezone, status, email_verified_at, login)
      VALUES ('00000000-0000-0000-0000-00000000a0a0', src.email, src.display_name, src.first_name, src.last_name, src.locale, src.timezone,
              'active', src.email_verified_at, jsonb_strip_nulls(jsonb_build_object('password', src.login->'password')))
      RETURNING id INTO op;
    END IF;
  END IF;
  INSERT INTO organization_memberships (organization_id, user_id, status)
  VALUES ('00000000-0000-0000-0000-00000000a0a0', op, 'active')
  ON CONFLICT (organization_id, user_id) DO UPDATE SET status = 'active' WHERE organization_memberships.status <> 'active'
  RETURNING true INTO added;
  RETURN coalesce(added, false);
END
$$;
--rollback SELECT 1;
