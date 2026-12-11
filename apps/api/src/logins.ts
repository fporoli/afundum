import { randomUUID } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import type { Executor } from './access';

/**
 * How a person signs in (docs/dev/ACCESS.md "Logins"): `users.login`, a JSON field of the person's row, never returned
 * by an endpoint. A person belongs to one organization (`users.organization_id`); someone in two is two rows with the
 * same address. The password is the address's: it is set on every row of it at once, so it stays one. SSO subjects
 * are the row's (a linked login is one organization's, by its rule).
 *
 * A login finds the rows by address (password, an SSO login of a verified address) or by SSO subject, and the person
 * picks the organization; a session is one row's, and switching takes a session for another row of the same person
 * (`reachableRows`).
 */

export interface SsoLogin {
  /** Stable per row: a linked login's session names it (`lk`). */
  id: string;
  sub: string;
  email?: string;
  connector?: string | null;
  /** Another address's login that opens this row (linked-logins.ts). */
  linked?: boolean;
  lastSignInAt?: string;
}

export interface Login {
  /** Present when the row has a password login; `hash` null while none is set. */
  password?: { hash: string | null; lastSignInAt?: string };
  sso?: SsoLogin[];
  /**
   * The second step (two-factor.ts reads and writes it in SQL, never through parseLogin): on one row of the
   * address, `secret` sealed with twoFactorKey, `recovery` the codes' hashes (bound to this row's id), `lastStep`
   * the last TOTP step used.
   */
  twoFactor?: { secret: string; enabled: boolean; recovery: string[]; lastStep: number };
}

/** The login of a row, read defensively (an old or hand-written value never breaks a sign-in). */
export function parseLogin(value: unknown): Login {
  const v = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const out: Login = {};
  const pw = v.password;
  if (pw && typeof pw === 'object' && !Array.isArray(pw)) {
    const hash = (pw as { hash?: unknown }).hash;
    const at = (pw as { lastSignInAt?: unknown }).lastSignInAt;
    out.password = { hash: typeof hash === 'string' && hash ? hash : null, ...(typeof at === 'string' ? { lastSignInAt: at } : {}) };
  }
  if (Array.isArray(v.sso)) {
    out.sso = v.sso
      .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object' && typeof (s as { id?: unknown }).id === 'string' && typeof (s as { sub?: unknown }).sub === 'string')
      .map((s) => ({
        id: s.id as string,
        sub: s.sub as string,
        ...(typeof s.email === 'string' ? { email: s.email } : {}),
        ...(typeof s.connector === 'string' ? { connector: s.connector } : {}),
        ...(s.linked === true ? { linked: true } : {}),
        ...(typeof s.lastSignInAt === 'string' ? { lastSignInAt: s.lastSignInAt } : {}),
      }));
  }
  return out;
}

export async function loginOf(db: Executor, userId: string): Promise<Login | null> {
  const rows = (await db.execute(sql`SELECT login FROM users WHERE id = ${userId}::uuid`)).rows as { login: unknown }[];
  return rows[0] ? parseLogin(rows[0].login) : null;
}

/** The row's password hash: undefined without a password login, null while none is set. */
export async function passwordHashOf(db: Executor, userId: string): Promise<string | null | undefined> {
  const login = await loginOf(db, userId);
  return login?.password ? login.password.hash : undefined;
}

/** The password of an address, on every row of it (`where`: only if the given row's hash is still `ifHash`). */
export async function setPassword(db: Executor, userId: string, hash: string, ifHash?: string | null): Promise<boolean> {
  const guard = ifHash === undefined ? sql`true` : ifHash === null ? sql`(o.login->'password'->>'hash') IS NULL` : sql`(o.login->'password'->>'hash') = ${ifHash}`;
  const rows = await db.execute(sql`
    UPDATE users u SET login = u.login || jsonb_build_object('password', jsonb_build_object('hash', ${hash}::text))
    FROM users o
    WHERE o.id = ${userId}::uuid AND ${guard} AND u.email = o.email
    RETURNING u.id`);
  return rows.rows.length > 0;
}

/** Takes the password login away from every row of the row's address (an SSO login proved the address). */
export async function dropPassword(db: Executor, userId: string): Promise<string[]> {
  const rows = await db.execute(sql`
    UPDATE users u SET login = u.login - 'password' FROM users o
    WHERE o.id = ${userId}::uuid AND u.email = o.email AND u.login ? 'password'
    RETURNING u.id`);
  return (rows.rows as { id: string }[]).map((r) => r.id);
}

const nowIso = () => new Date().toISOString(); // real time: the last sign-in

/** Notes a password sign-in on the row. */
export async function notePasswordSignIn(db: Executor, userId: string): Promise<void> {
  await db.execute(sql`
    UPDATE users SET login = jsonb_set(login, '{password,lastSignInAt}', to_jsonb(${nowIso()}::text))
    WHERE id = ${userId}::uuid AND login ? 'password'`);
}

/** Notes an SSO sign-in on the row's login of that subject. */
export async function noteSsoSignIn(db: Executor, userId: string, sub: string): Promise<void> {
  const login = await loginOf(db, userId);
  if (!login?.sso?.some((s) => s.sub === sub)) return;
  const sso = login.sso.map((s) => (s.sub === sub ? { ...s, lastSignInAt: nowIso() } : s));
  await db.execute(sql`UPDATE users SET login = jsonb_set(login, '{sso}', ${JSON.stringify(sso)}::jsonb) WHERE id = ${userId}::uuid`);
}

/** Adds an SSO login to the row (none twice for one subject); returns its id. */
export async function addSso(db: Executor, userId: string, entry: Omit<SsoLogin, 'id'>): Promise<string | null> {
  const login = await loginOf(db, userId);
  if (!login) return null;
  const had = login.sso?.find((s) => s.sub === entry.sub);
  if (had) return had.id;
  const id = randomUUID();
  const sso = [...(login.sso ?? []), { id, ...entry }];
  await db.execute(sql`UPDATE users SET login = jsonb_set(login, '{sso}', ${JSON.stringify(sso)}::jsonb) WHERE id = ${userId}::uuid`);
  return id;
}

/** Removes SSO logins of the row; returns how many went. */
export async function removeSso(db: Executor, userId: string, keep: (s: SsoLogin) => boolean): Promise<number> {
  const login = await loginOf(db, userId);
  if (!login?.sso?.length) return 0;
  const sso = login.sso.filter(keep);
  if (sso.length === login.sso.length) return 0;
  await db.execute(sql`UPDATE users SET login = jsonb_set(login, '{sso}', ${JSON.stringify(sso)}::jsonb) WHERE id = ${userId}::uuid`);
  return login.sso.length - sso.length;
}

/** The rows that have an SSO login of the subject. */
export const ssoMatch = (sub: string): SQL => sql`(login->'sso') @> ${JSON.stringify([{ sub }])}::jsonb`;

/**
 * The rows a session of `userId` may switch to (itself included): the rows of its address; a session through an SSO
 * login (`lk`, the row's entry it came through) also every row that login opens, its own address's or linked (one
 * login may be linked to the accounts of several addresses, e.g. fporoli+crm@ and fporoli+club@ beside fporoli@).
 * Through a linked login only the rows that login opens, never the other rows of the account's address. Each
 * organization's rule is checked when the session is taken (`switchLogin`).
 */
export function reachableRows(userId: string, lk?: string): SQL {
  if (lk && /^[0-9a-f-]{36}$/i.test(lk)) {
    return sql`(SELECT r.id FROM users u, jsonb_array_elements(u.login->'sso') e, users r
               WHERE u.id = ${userId}::uuid AND e->>'id' = ${lk}
                 AND ((r.login->'sso') @> jsonb_build_array(jsonb_build_object('sub', e->>'sub'))
                   OR (COALESCE(e->>'linked', 'false') <> 'true' AND r.email = u.email)))`;
  }
  return sql`(SELECT r.id FROM users u JOIN users r ON r.email = u.email WHERE u.id = ${userId}::uuid)`;
}

/**
 * Switching a session that came through an SSO login (`from`: the caller's entry of it, and the caller's address) to
 * another row: that row's entry of the same login (`lk` its id; a linked one only while the row's organization allows
 * linked logins, checked by the caller), else, through a login of the own address, a row of the same address
 * without it (a session without `lk`). Anything else is no row of this session's.
 */
export function switchLogin(
  from: { sub: string; linked: boolean; email: string },
  target: { email: string; login: unknown },
): { lk?: string; checkLinked: boolean } | null {
  const entry = parseLogin(target.login).sso?.find((e) => e.sub === from.sub);
  if (entry) return { lk: entry.id, checkLinked: entry.linked === true };
  if (!from.linked && from.email.toLowerCase() === target.email.toLowerCase()) return { checkLinked: false };
  return null;
}

/** The SSO login of `sub` on a row, if any. */
export async function ssoOf(db: Executor, userId: string, sub: string): Promise<SsoLogin | null> {
  return (await loginOf(db, userId))?.sso?.find((s) => s.sub === sub) ?? null;
}
