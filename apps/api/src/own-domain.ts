import { randomBytes } from 'node:crypto';
import { Resolver } from 'node:dns/promises';
import { ownDomainRecord } from '@apensum/shared/website';
import { sitesDomain, siteAddress } from './website.controller';
import type { Db } from './db.service';

/*
 * A website's own domain (docs/dev/FEATURES.md "Website", "Own domain"; changeset 201): `www.<domain>` points to the
 * site by a CNAME to its own address `<name>.<SITES_DOMAIN>`, and a TXT record `_site-verify.www.<domain>` holds the
 * site's token. Both found, the domain is verified: the site answers there, the edge fetches its certificate
 * (`public/site-ask`), its links and mails use it, and its old address forwards to it.
 * On a server several instances share one edge, which can send hosts it does not know to only one of them: the
 * instance with `SITES_OWN_DOMAINS=on` (docs/OPERATIONS.md "Organizations' websites").
 */

/** Whether this instance serves own domains: `SITES_OWN_DOMAINS=on` and websites at all; in development always. */
export function ownDomainsOn(env: NodeJS.ProcessEnv = process.env): boolean {
  const domain = sitesDomain(env);
  if (!domain) return false;
  return domain === 'localhost' || (env.SITES_OWN_DOMAINS ?? '').trim() === 'on';
}

/** A new token for the TXT record. */
export function newOwnDomainToken(): string {
  return randomBytes(18).toString('base64url');
}

/** A website's address: its own domain once verified, else `<name>.<SITES_DOMAIN>` (development: on the API's port). */
export function websiteAddress(name: string, ownDomain: string | null | undefined, env: NodeJS.ProcessEnv = process.env): string | null {
  if (ownDomain && ownDomainsOn(env)) {
    return sitesDomain(env) === 'localhost' ? `http://${ownDomain}:${env.API_PORT ?? env.PORT ?? '8001'}/api/v1/public/site/` : `https://${ownDomain}/`;
  }
  return siteAddress(name, env);
}

/** Whether a domain is this instance's own or below its websites' domain (never a website's own domain). */
export function instanceDomain(domain: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const own = [env.DOMAIN, sitesDomain(env)].filter((d): d is string => !!d && d !== 'localhost').map((d) => d.toLowerCase());
  for (const url of [env.APP_BASE_URL, env.PUBLIC_API_URL]) {
    try {
      if (url) own.push(new URL(url).hostname.toLowerCase());
    } catch {
      /* not a URL */
    }
  }
  return own.some((d) => domain === d || domain.endsWith(`.${d}`));
}

/**
 * What DNS says about an own domain: the TXT record holds the token, the domain points to the site, and resolvers that
 * check DNSSEC (as Let's Encrypt does) find it (`secure` false: they answer SERVFAIL, so no certificate comes).
 */
export interface OwnDomainCheck { txt: boolean; points: boolean; secure: boolean }

/** The lookups a check makes (replaceable in tests). */
export interface DnsLookups {
  txt(name: string): Promise<string[][]>;
  cname(name: string): Promise<string[]>;
  a(name: string): Promise<string[]>;
  /** The domain's addresses through a resolver that checks DNSSEC: 'servfail' when it refuses to answer. */
  validated(name: string): Promise<'ok' | 'servfail' | 'unknown'>;
}

/**
 * Quad9 (a Swiss foundation) checks DNSSEC; the system's resolver may not, and found a domain whose signatures are
 * broken (a `www` zone of its own below a signed domain) that Let's Encrypt then refused.
 */
const VALIDATING_RESOLVERS = ['9.9.9.9', '149.112.112.112'];

function systemDns(): DnsLookups {
  const r = new Resolver({ timeout: 4000, tries: 2 });
  const v = new Resolver({ timeout: 4000, tries: 2 });
  v.setServers(VALIDATING_RESOLVERS);
  return {
    txt: (n) => r.resolveTxt(n), cname: (n) => r.resolveCname(n), a: (n) => r.resolve4(n),
    validated: (n) => v.resolve4(n).then(() => 'ok' as const, (e: { code?: string }) => (e?.code === 'ESERVFAIL' ? 'servfail' : e?.code === 'ENODATA' || e?.code === 'ENOTFOUND' ? 'ok' : 'unknown')),
  };
}

const none = <T>(p: Promise<T[]>): Promise<T[]> => p.catch(() => []);

/**
 * Looks the domain up: its TXT record `_site-verify.<domain>` must hold `site-verify=<token>`; the domain must be a
 * CNAME to the site's address, or (a provider that flattens it) have the same IPv4 addresses; and a resolver that
 * checks DNSSEC must not refuse it (`secure`). In development (websites on localhost) nothing can be looked up: all
 * count as found.
 */
export async function checkOwnDomain(domain: string, token: string, siteHost: string, dns: DnsLookups = systemDns(), env: NodeJS.ProcessEnv = process.env): Promise<OwnDomainCheck> {
  if (sitesDomain(env) === 'localhost') return { txt: true, points: true, secure: true };
  const record = ownDomainRecord(domain, token);
  const txts = await none(dns.txt(record.name));
  const txt = txts.some((parts) => parts.join('').trim() === record.value);
  const cnames = (await none(dns.cname(domain))).map((c) => c.toLowerCase().replace(/\.$/, ''));
  let points = cnames.includes(siteHost);
  if (!points) {
    const [mine, ours] = await Promise.all([none(dns.a(domain)), none(dns.a(siteHost))]);
    points = mine.length > 0 && mine.every((ip) => ours.includes(ip));
  }
  // Only a clear SERVFAIL counts: Quad9 out of reach must not hold a domain back.
  const secure = (await dns.validated(domain).catch(() => 'unknown' as const)) !== 'servfail';
  return { txt, points, secure };
}

/**
 * Whether an organization may give its website an own domain, asked of a plugin (`ApiPlugin.ownDomain`), e.g. a
 * club's only from a plan of its size: every module's answer counts, whether the module is on or not (an organization
 * without the module's license answers yes). A domain already verified stays; only a new one is refused.
 */
export type OwnDomainRule = (db: Db, orgId: string) => Promise<boolean>;

const OWN_DOMAIN_CHECKS = new Map<string, OwnDomainRule>();

/** A module's check (plugins.ts, from `ApiPlugin.ownDomain`); a module registers one. */
export function registerOwnDomainRule(module: string, check: OwnDomainRule): void {
  if (OWN_DOMAIN_CHECKS.has(module)) throw new Error(`own domain check already registered: ${module}`);
  OWN_DOMAIN_CHECKS.set(module, check);
}

/** Whether every module's check lets the organization have an own domain (none registered: yes). */
export async function ownDomainAllowed(db: Db, orgId: string): Promise<boolean> {
  for (const check of OWN_DOMAIN_CHECKS.values()) if (!(await check(db, orgId))) return false;
  return true;
}

