import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { purposeKey } from './jwt';

/**
 * Signing in on a website only for members (docs/dev/FEATURES.md "Website", "Only for members"). The site runs no
 * script and is on a host of its own, so it never sees the app's session: the app asks the API for a ticket
 * (`POST website-login`, for a member of the site's organization), sends the browser to the site's `_login` with it, and
 * the site trades it for a cookie of its own, host-only and HttpOnly, signed with a key no other token uses. The
 * cookie carries the person's password stamp: a new password ends it, as it ends the app's sessions (session-state.ts).
 */

/** How long a ticket is good for: the browser goes straight from the app to the site. */
export const SITE_TICKET_MS = 60_000;
/** How long the site's sign-in lasts, as the app's session (jwt.ts). */
export const SITE_SESSION_MS = 12 * 60 * 60 * 1000;
/** The site's cookie. */
export const SITE_COOKIE = 'site_session';

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const unb64 = (s: string) => Buffer.from(s, 'base64url').toString('utf8');
const mac = (purpose: string, payload: string) => createHmac('sha256', purposeKey(purpose)).update(payload).digest('base64url');

function sign(purpose: string, data: Record<string, unknown>): string {
  const payload = b64(JSON.stringify(data));
  return `${payload}.${mac(purpose, payload)}`;
}

function open(purpose: string, token: unknown): Record<string, unknown> | null {
  const m = typeof token === 'string' && token.length < 2000 ? /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/.exec(token) : null;
  if (!m) return null;
  const want = Buffer.from(mac(purpose, m[1]));
  const got = Buffer.from(m[2]);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const data = JSON.parse(unb64(m[1])) as unknown;
    return data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

export interface SiteTicket { userId: string; site: string; nonce: string; expires: number }

/** A ticket for a person to one site (its name), good once and for SITE_TICKET_MS. */
export function siteTicket(userId: string, site: string, now = Date.now()): string { // real time: a sign-in link
  return sign('website-ticket', { u: userId, s: site, n: randomBytes(12).toString('base64url'), e: now + SITE_TICKET_MS });
}

/** A ticket's content when it is this site's and still good; null otherwise. Whether it was used before is the caller's. */
export function readSiteTicket(token: unknown, site: string, now = Date.now()): SiteTicket | null { // real time: a sign-in link
  const d = open('website-ticket', token);
  if (!d || typeof d.u !== 'string' || d.s !== site || typeof d.n !== 'string' || typeof d.e !== 'number' || d.e < now) return null;
  return { userId: d.u, site, nonce: d.n, expires: d.e };
}

export interface SiteSession { userId: string; site: string; pv: string; expires: number }

/** The site's cookie value for a person (their password stamp in it). */
export function siteSessionValue(userId: string, site: string, pv: string, now = Date.now()): string { // real time: sessions
  return sign('website-session', { u: userId, s: site, p: pv, e: now + SITE_SESSION_MS });
}

/** The cookie's content when it is this site's, signed and not expired; null otherwise. */
export function readSiteSession(value: unknown, site: string, now = Date.now()): SiteSession | null { // real time: sessions
  const d = open('website-session', value);
  if (!d || typeof d.u !== 'string' || d.s !== site || typeof d.p !== 'string' || typeof d.e !== 'number' || d.e < now) return null;
  return { userId: d.u, site, pv: d.p, expires: d.e };
}

/** One cookie of a request's `Cookie` header; undefined when it is not there. */
export function cookieOf(header: unknown, name: string): string | undefined {
  if (typeof header !== 'string') return undefined;
  for (const part of header.split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
}

/** The `Set-Cookie` header: host-only, HttpOnly, SameSite=Lax, Secure behind the proxy (https); empty and expired to sign out. */
export function siteCookieHeader(value: string, opts: { path: string; secure: boolean; maxAgeSec: number }): string {
  return [`${SITE_COOKIE}=${value}`, `Path=${opts.path || '/'}`, `Max-Age=${Math.max(0, Math.floor(opts.maxAgeSec))}`, 'HttpOnly', 'SameSite=Lax', ...(opts.secure ? ['Secure'] : [])].join('; ');
}

/** Tickets used, until they expire: each is taken once. */
export class UsedTickets {
  private readonly used = new Map<string, number>();
  /** True the first time a nonce comes; false when it was taken before. */
  take(t: SiteTicket, now = Date.now()): boolean { // real time: a sign-in link
    for (const [k, until] of this.used) if (until < now) this.used.delete(k);
    if (this.used.has(t.nonce)) return false;
    this.used.set(t.nonce, t.expires);
    return true;
  }
}

/** Where the app comes back to after the site's sign-in: one of the site's paths ('' = home), else home. */
export function siteReturnPath(v: unknown): string {
  return typeof v === 'string' && /^(?:(?:de|fr|it|en)(?:\/|$))?(?:[a-z0-9]+(?:-[a-z0-9]+)*)?$/.test(v) && v.length <= 63 ? v : '';
}
