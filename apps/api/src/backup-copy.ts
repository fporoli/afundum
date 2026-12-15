import { createPrivateKey, createPublicKey, randomUUID, sign, verify, type KeyObject } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Db } from './db.service';

/**
 * The copy of one organization (docs/dev/BACKUP.md "Taking things back", docs/OPERATIONS.md "A copy of one
 * organization"): an instance copy whose database holds a single organization from its backup (`backup.sh orgcopy`
 * writes the row `copy.org` of `instance_settings`). There, nobody signs in with a password or SSO; the instance
 * the backup came from hands its owner a ticket (Ed25519, a minute, `COPY_LOGIN_KEY` there, `COPY_LOGIN_PUBLIC_KEY`
 * here) that opens a session for the same person in the copy.
 */

export interface CopyState {
  organizationId: string;
  /** The backup's stamp (YYYYMMDDTHHMMSSZ). */
  stamp: string;
  /** When the copy is emptied (ISO). */
  until: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STAMP = /^\d{8}T\d{6}Z$/;

/** The row's values as a copy state, else null (not a copy of one organization). */
export function parseCopyState(values: unknown): CopyState | null {
  if (!values || typeof values !== 'object') return null;
  const v = values as Record<string, unknown>;
  if (typeof v.organization !== 'string' || !UUID.test(v.organization)) return null;
  if (typeof v.stamp !== 'string' || !STAMP.test(v.stamp)) return null;
  if (typeof v.until !== 'string' || Number.isNaN(Date.parse(v.until))) return null;
  return { organizationId: v.organization.toLowerCase(), stamp: v.stamp, until: new Date(v.until).toISOString() };
}

let cached: { at: number; state: CopyState | null } | null = null;
const CACHE_MS = 30_000;

/** This instance's copy state (cached half a minute; the row changes only when the copy is loaded anew). */
export async function copyState(db: Db | null | undefined, now = Date.now()): Promise<CopyState | null> { // real time: a cache
  if (!db) return null;
  if (cached && now - cached.at < CACHE_MS) return cached.state;
  // A query that fails (no such table yet) is no copy; a sign-in must not fail on it.
  const res = await db.execute(sql`SELECT "values" FROM instance_settings WHERE key = 'copy.org' LIMIT 1`).catch(() => null);
  if (!res) return null;
  const state = parseCopyState((res.rows[0] as { values?: unknown } | undefined)?.values);
  cached = { at: now, state };
  return state;
}

/** For tests. */
export function forgetCopyState(): void {
  cached = null;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/** A key from the environment: a PEM, or its base64 (a GitHub variable keeps one line). */
function keyText(raw: string): string {
  const t = raw.trim();
  return t.startsWith('-----') ? t : Buffer.from(t, 'base64').toString('utf8');
}

export function copyLoginPrivateKey(raw = process.env.COPY_LOGIN_KEY): KeyObject | null {
  if (!raw?.trim()) return null;
  try { return createPrivateKey(keyText(raw)); } catch { return null; }
}

export function copyLoginPublicKey(raw = process.env.COPY_LOGIN_PUBLIC_KEY): KeyObject | null {
  if (!raw?.trim()) return null;
  try { return createPublicKey(keyText(raw)); } catch { return null; }
}

export const TICKET_SECONDS = 60;
const AUDIENCE = 'copy-login';

export interface Ticket {
  /** The person's row (the same id in the copy). */
  sub: string;
  org: string;
  jti: string;
  exp: number;
}

/** A ticket (compact JWS, EdDSA) for `userId` of `organizationId`, valid a minute. */
export function mintTicket(key: KeyObject, userId: string, organizationId: string, nowSec: number): string {
  const header = b64url(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({ aud: AUDIENCE, sub: userId, org: organizationId, jti: randomUUID(), iat: nowSec, exp: nowSec + TICKET_SECONDS }));
  const signature = sign(null, Buffer.from(`${header}.${payload}`), key);
  return `${header}.${payload}.${b64url(signature)}`;
}

/** The ticket's claims when its signature, audience and time hold, else null. */
export function readTicket(key: KeyObject, ticket: unknown, nowSec: number): Ticket | null {
  if (typeof ticket !== 'string' || ticket.length > 2000) return null;
  const parts = ticket.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as { alg?: unknown };
    if (header.alg !== 'EdDSA') return null;
    if (!verify(null, Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], 'base64url'))) return null;
    const c = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as Record<string, unknown>;
    if (c.aud !== AUDIENCE || typeof c.exp !== 'number' || c.exp < nowSec || typeof c.iat !== 'number' || c.iat > nowSec + 30) return null;
    if (typeof c.sub !== 'string' || !UUID.test(c.sub) || typeof c.org !== 'string' || !UUID.test(c.org) || typeof c.jti !== 'string') return null;
    return { sub: c.sub, org: c.org, jti: c.jti, exp: c.exp };
  } catch {
    return null;
  }
}

/** Tickets already used (each opens one session), until they expire. */
export class UsedTickets {
  private readonly used = new Map<string, number>();
  /** True the first time a ticket id is seen. */
  take(jti: string, exp: number, nowSec: number): boolean {
    for (const [k, e] of this.used) if (e < nowSec) this.used.delete(k);
    if (this.used.has(jti)) return false;
    this.used.set(jti, exp);
    return true;
  }
}
