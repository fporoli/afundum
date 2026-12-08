import { sql } from 'drizzle-orm';
import { OPERATOR_ORG_ID } from '@apensum/shared/operator';
import { holdsHr, isPrivileged, membershipRequires, parseTwoFactorPolicy } from '@apensum/shared/twoFactor';
import { permissionIdsOf, type Executor } from './access';
import { purposeKey } from './jwt';
import { isRecoveryCodeShape, openSecret, recoveryHash, verifyTotp } from './totp';

/**
 * Two-step login, the database side (pure parts in totp.ts, the rule in packages/shared/src/twoFactor.ts).
 * Password logins only: an SSO login keeps its identity provider's own second step.
 */

/** The key the authenticator secrets are encrypted with (derived from API_JWT_SECRET). */
export const twoFactorKey = () => purposeKey('two-factor-secret');
/** Signs the short-lived "password was right, now the code" token of a login. */
export const twoFactorChallengeKey = () => purposeKey('two-factor-challenge');
export const TWO_FACTOR_CHALLENGE_SEC = 5 * 60;

export interface TwoFactorRow {
  /** The row of the address that holds it (logins.ts: a person in several organizations has one second step). */
  owner: string;
  secret_enc: string;
  enabled: boolean;
  recovery_hashes: string[];
  last_step: number;
}

/** The person's second step: the one of the row's address (whichever of its rows holds it; the enabled one first). */
export async function twoFactorRow(db: Executor, userId: string): Promise<TwoFactorRow | null> {
  const rows = await db.execute(
    sql`SELECT s.id AS owner, s.login->'twoFactor'->>'secret' AS secret_enc,
          COALESCE((s.login->'twoFactor'->>'enabled')::boolean, false) AS enabled,
          ARRAY(SELECT jsonb_array_elements_text(COALESCE(s.login->'twoFactor'->'recovery', '[]'::jsonb))) AS recovery_hashes,
          COALESCE((s.login->'twoFactor'->>'lastStep')::float, 0) AS last_step
        FROM users u JOIN users s ON s.email = u.email
        WHERE u.id = ${userId}::uuid AND s.login ? 'twoFactor'
        ORDER BY 3 DESC, (s.id = u.id) DESC, s.id LIMIT 1`,
  );
  return (rows.rows[0] as unknown as TwoFactorRow) ?? null;
}

/** Whether any organization of the person (any row of the address) requires a second step of them. */
export async function twoFactorRequiredAnywhere(db: Executor, userId: string): Promise<boolean> {
  const rows = (await db.execute(sql`SELECT s.id FROM users u JOIN users s ON s.email = u.email WHERE u.id = ${userId}::uuid`)).rows as { id: string }[];
  for (const r of rows) if (await twoFactorRequired(db, r.id)) return true;
  return false;
}

/**
 * `TWO_FACTOR=off` turns the second step off on this instance (demo and test instances, set per GitHub
 * Environment; never on production): nobody is asked for it or required to set it up. Unset = on.
 */
export const twoFactorOff = (): boolean => (process.env.TWO_FACTOR ?? '').trim().toLowerCase() === 'off';

/**
 * Whether any organization the person is an active member of requires a second step of them: the
 * Admin organization always, HR always, others by their rule (everyone, or admins and HR).
 */
export async function twoFactorRequired(db: Executor, userId: string): Promise<boolean> {
  if (twoFactorOff()) return false;
  const rows = (
    await db.execute(
      sql`SELECT o.id, o.settings->>'twoFactor' AS policy FROM organization_memberships m JOIN organizations o ON o.id = m.organization_id
          WHERE m.user_id = ${userId} AND m.status = 'active' AND o.is_active`,
    )
  ).rows as { id: string; policy: string | null }[];
  for (const r of rows) {
    if (r.id === OPERATOR_ORG_ID) return true;
    const policy = parseTwoFactorPolicy(r.policy);
    if (policy === 'all') return true;
    const held = await permissionIdsOf(db, r.id, userId);
    // HR always (personnel files, performance reviews), whatever the organization's rule.
    if (holdsHr(held)) return true;
    if (membershipRequires(policy, policy === 'privileged' && isPrivileged(held))) return true;
  }
  return false;
}

/**
 * Checks a code of an enabled second step and uses it up: an app code only once (its time step must be
 * newer than the last one used), a recovery code is removed. Returns how it was passed, or null.
 */
export async function useSecondFactor(db: Executor, userId: string, code: unknown, nowMs = Date.now()): Promise<'app' | 'recovery' | null> { // real time: TOTP codes
  if (typeof code !== 'string' || code.length > 40) return null;
  const row = await twoFactorRow(db, userId);
  if (!row?.enabled) return null;
  const owner = row.owner;
  if (isRecoveryCodeShape(code)) {
    const hash = recoveryHash(owner, code);
    const used = await db.execute(
      sql`UPDATE users SET login = jsonb_set(login, '{twoFactor,recovery}', (login->'twoFactor'->'recovery') - ${hash}::text)
          WHERE id = ${owner}::uuid AND login->'twoFactor'->'recovery' ? ${hash}::text RETURNING id`,
    );
    return used.rows.length ? 'recovery' : null;
  }
  let secret: string;
  try {
    secret = openSecret(row.secret_enc, twoFactorKey());
  } catch {
    return null;
  }
  const step = verifyTotp(secret, code, nowMs, row.last_step);
  if (step === null) return null;
  // Two requests with the same code at once: only one moves the step on.
  const moved = await db.execute(
    sql`UPDATE users SET login = jsonb_set(login, '{twoFactor,lastStep}', to_jsonb(${step}::bigint))
        WHERE id = ${owner}::uuid AND COALESCE((login->'twoFactor'->>'lastStep')::bigint, 0) < ${step}::bigint RETURNING id`,
  );
  return moved.rows.length ? 'app' : null;
}
