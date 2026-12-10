/* eslint-disable @typescript-eslint/no-explicit-any */
import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { callerUserId, isOrgMember } from './access';
import { existingDemoAccounts, issueSession, parseDemoAccounts } from './auth.controller';
import { clientIp } from './client-ip';
import { DbService } from './db.service';
import { DemoPoolService } from './demo-pool.service';
import { demoDomain } from './demo-company';
import { demoPeopleOf, withAvatarUrls } from './demo-switch';
import { publicApiRoot } from './news-newsletter';
import { Public, type AuthenticatedRequest } from './jwt.guard';
import { HourlyLimiter } from './password-reset';

/** New demo companies per address and hour; tries of a name per address and hour (4000 names: no guessing). */
const STARTS_PER_IP = 10;
const RESUMES_PER_IP = 10;

/**
 * The demo instance's companies (docs/dev/DEMO_DATA.md "Demo companies", `DEMO_POOL`): "Demo starten" hands the visitor a
 * company of their own and signs them in as Ueli (its user); "Demo fortsetzen" finds it again by its name (BlueBird9);
 * the user menu's switcher lists the people of the visitor's company. Each sign-in is an ordinary session of that
 * company's account; nothing reaches another company. Off (`demo-off`) where the instance has no pool.
 */
@Controller()
export class DemoController {
  private readonly startsPerIp = new HourlyLimiter(STARTS_PER_IP);
  private readonly resumesPerIp = new HourlyLimiter(RESUMES_PER_IP);

  constructor(private readonly db: DbService, private readonly pool: DemoPoolService) {}

  /**
   * What the start page offers (DemoStart.tsx): `enabled`, demo companies of one's own (the pool); `shared`, the shared
   * demo organizations are here (the seed's demo accounts); `elsewhere`, those of another instance to go to instead
   * (`DEMO_INSTANCE_WEB` / `DEMO_INSTANCE_API`, production pointing to the demo), its accounts without passwords.
   */
  @Public()
  @Get('demo/status')
  async status() {
    const db = this.db.getDb();
    // An instance that names another for its demo (production) offers that one's, whatever demo accounts it holds itself.
    const elsewhere = await demoElsewhere();
    const shared = !elsewhere && db ? (await existingDemoAccounts(db)).length > 0 : false;
    return { ok: true, enabled: this.pool.enabled(), shared, elsewhere };
  }

  @Public()
  @Post('demo/start')
  async start(@Req() req: { headers?: Record<string, string | string[] | undefined>; socket?: { remoteAddress?: string } }) {
    const db = this.db.getDb();
    if (!db || !this.pool.enabled()) return { ok: false, error: 'demo-off' };
    if (!this.startsPerIp.allow(clientIp(req), Date.now())) return { ok: false, error: 'too-many-attempts' }; // real time: rate limits
    const company = await this.pool.claim();
    if (!company) return { ok: false, error: 'demo-full' };
    return this.signIn(company);
  }

  @Public()
  @Post('demo/resume')
  async resume(@Body() body: { name?: unknown }, @Req() req: { headers?: Record<string, string | string[] | undefined>; socket?: { remoteAddress?: string } }) {
    const db = this.db.getDb();
    if (!db || !this.pool.enabled()) return { ok: false, error: 'demo-off' };
    if (!this.resumesPerIp.allow(clientIp(req), Date.now())) return { ok: false, error: 'too-many-attempts' }; // real time: rate limits
    // "Acme": the shared demo company of the seed, as Ueli.
    if (typeof body?.name === 'string' && body.name.trim().toLowerCase() === 'acme') {
      const acme = await this.sharedAcme();
      return acme ? this.signIn(acme) : { ok: false, error: 'demo-unknown' };
    }
    const company = await this.pool.find(body?.name);
    if (!company) return { ok: false, error: 'demo-unknown' };
    return this.signIn(company);
  }

  /**
   * The people of the caller's organization to switch to (with their demo password), for a member of it: on the demo
   * instance (a pool) those of their demo company; on another seeded instance (dev, local, test: the seed's demo
   * accounts exist) those of the organization they are in (Acme's, Social's, ...). Only accounts whose password is
   * the published demo one (the address's local part) are listed.
   */
  @Get('organizations/:orgId/demo-people')
  async people(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, people: [] };
    if (!this.pool.enabled()) {
      const seeded = (await db.execute(sql`SELECT 1 FROM instance_settings WHERE key = 'login.demo_accounts'`)).rows.length > 0;
      if (!seeded || !/^[0-9a-f-]{36}$/i.test(orgId)) return { ok: true, people: [] };
      const userId = req.user ? await callerUserId(db, req.user) : null;
      if (!userId || !(await isOrgMember(db, orgId, userId))) return { ok: true, people: [] };
      return { ok: true, name: null, people: withAvatarUrls(await demoPeopleOf(db, orgId), publicApiRoot(req)) };
    }
    const demo = await this.demoOf(orgId, req);
    if (!demo) return { ok: true, people: [] };
    await this.pool.touch(orgId);
    // shared: a shared demo organization (Acme, Social, ...), which starts over on the instance's schedule.
    return { ok: true, name: demo.name, shared: demo.shared, people: withAvatarUrls(await demoPeopleOf(db, orgId), publicApiRoot(req)) };
  }

  /** The seed's shared Acme (organization slug `acme`) and its Ueli, whom a visitor gets there, or null. */
  private async sharedAcme(): Promise<{ name: string; organizationId: string; email: string } | null> {
    const db = this.db.getDb();
    if (!db) return null;
    const email = 'ueli@acme.com';
    const [row] = (await db.execute(sql`SELECT o.id FROM organizations o JOIN organization_memberships m ON m.organization_id = o.id AND m.status = 'active'
      JOIN users u ON u.id = m.user_id WHERE o.slug = 'acme' AND lower(u.email) = ${email} LIMIT 1`)).rows as { id: string }[];
    return row ? { name: 'Acme', organizationId: row.id, email } : null;
  }

  /** The demo company of the caller (a member of it), or null. */
  private async demoOf(orgId: string, req: AuthenticatedRequest): Promise<{ name: string; domain: string; shared: boolean } | null> {
    const db = this.db.getDb();
    if (!db || !this.pool.enabled() || !/^[0-9a-f-]{36}$/i.test(orgId)) return null;
    const userId = req.user ? await callerUserId(db, req.user) : null;
    if (!userId || !(await isOrgMember(db, orgId, userId))) return null;
    const [demo] = (await db.execute(sql`SELECT name FROM demo_companies WHERE organization_id = ${orgId}::uuid AND status = 'claimed'`)).rows as { name: string }[];
    if (demo) return { name: demo.name, domain: demoDomain(demo.name), shared: false };
    // The seed's shared Acme (its people are @acme.com).
    const [acme] = (await db.execute(sql`SELECT 1 FROM organizations WHERE id = ${orgId}::uuid AND slug = 'acme'`)).rows;
    if (acme) return { name: 'Acme', domain: 'acme.com', shared: true };
    const shared = await this.sharedDemoOf(orgId);
    return shared ? { ...shared, shared: true } : null;
  }

  /**
   * Another shared demo organization of the seed (the start page's lists: Social, the modules' own): one of the demo
   * accounts is its active member, so its people are of that account's domain. An account that names an organization
   * (`org`) counts only for that one (Admin's entry for Globx not for Acme, whose domain his address has).
   */
  private async sharedDemoOf(orgId: string): Promise<{ name: string; domain: string } | null> {
    const db = this.db.getDb()!;
    const [setting] = (await db.execute(sql`SELECT "values" FROM instance_settings WHERE key = 'login.demo_accounts' LIMIT 1`)).rows as { values?: unknown }[];
    const [org] = (await db.execute(sql`SELECT slug FROM organizations WHERE id = ${orgId}::uuid`)).rows as { slug: string }[];
    if (!org) return null;
    const emails = parseDemoAccounts(setting?.values).filter((a) => !a.org || a.org === org.slug).map((a) => a.user.toLowerCase());
    if (!emails.length) return null;
    const [row] = (await db.execute(sql`SELECT o.name, lower(u.email) AS email FROM organizations o
      JOIN organization_memberships m ON m.organization_id = o.id AND m.status = 'active'
      JOIN users u ON u.id = m.user_id
      WHERE o.id = ${orgId}::uuid AND lower(u.email) IN (${sql.join(emails.map((e) => sql`${e}`), sql`, `)}) LIMIT 1`)).rows as { name: string; email: string }[];
    const domain = row?.email.split('@')[1];
    return row && domain ? { name: row.name, domain } : null;
  }

  /**
   * The Demo-Postfach: the mails the instance sent to the people of the caller's demo company (its Mailpit, read
   * here, `MAILPIT_URL`), newest first. Only mails all of whose recipients are of this company: nobody sees another's.
   */
  @Get('organizations/:orgId/demo-mail')
  async mails(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const demo = await this.demoOf(orgId, req);
    if (!demo) return { ok: true, mails: [] };
    const redirected = redirectedSearch(demo.domain);
    const found = await Promise.all([demo.domain, ...(redirected ? [redirected] : [])].map((to) => mailpit(`search?query=${encodeURIComponent(`to:"${to}"`)}&limit=200`)));
    if (found.every((d) => !d)) return { ok: false, error: 'mailbox-unavailable' };
    const seen = new Set<string>();
    const mine = found.flatMap((d) => (d?.messages ?? []) as MailpitSummary[])
      .filter((m) => !seen.has(m.ID) && seen.add(m.ID) && isOurs(m, demo.domain))
      .sort((a, b) => b.Created.localeCompare(a.Created));
    return {
      ok: true,
      mails: mine.map((m: MailpitSummary) => ({
        id: m.ID, from: m.From?.Name || m.From?.Address || '', to: (m.To ?? []).map((t) => t.Address), subject: m.Subject, at: m.Created, snippet: m.Snippet,
      })),
    };
  }

  /** One mail of the caller's demo company: its text (the HTML version reduced to text when there is none). */
  @Get('organizations/:orgId/demo-mail/:id')
  async mail(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const demo = await this.demoOf(orgId, req);
    if (!demo || !/^[A-Za-z0-9]{6,40}$/.test(id)) return { ok: false, error: 'not-found' };
    const m = await mailpit(`message/${id}`);
    if (!m || !isOurs(m, demo.domain)) return { ok: false, error: 'not-found' };
    const text = (m.Text as string | undefined)?.trim() || htmlToText(String(m.HTML ?? ''));
    return { ok: true, mail: { id: m.ID, from: m.From?.Name || m.From?.Address || '', to: (m.To ?? []).map((t: { Address: string }) => t.Address), subject: m.Subject, at: m.Date ?? m.Created, text } };
  }

  private async signIn(company: { name: string; organizationId: string; email: string }) {
    const db = this.db.getDb()!;
    const [user] = (await db.execute(sql`SELECT id, email, display_name FROM users WHERE email = ${company.email} AND organization_id = ${company.organizationId}::uuid AND status = 'active'`)).rows as { id: string; email: string; display_name: string }[];
    if (!user) return { ok: false, error: 'demo-unknown' };
    return { ok: true, demoName: company.name, ...(await issueSession(db, user)) };
  }
}

/** How long another instance's demo accounts are kept (they change with its seed only). */
const ELSEWHERE_MS = 10 * 60_000;
let elsewhereCache: { at: number; value: DemoElsewhere | null } | null = null;

export interface DemoElsewhere {
  /** The other instance's web app, where a person is signed in (`#/demo-as/<address>/<organization>`). */
  url: string;
  accounts: { name: string; user: string; group?: string; org?: string }[];
}

/**
 * The shared demo organizations of another instance (`DEMO_INSTANCE_WEB`, its web app, and `DEMO_INSTANCE_API`, its
 * API), for an instance without its own (production): its public demo accounts, without their passwords (the other
 * instance signs in with them), asked from here (no browser request to another origin) and kept ten minutes; null
 * when unset or when it does not answer.
 */
export async function demoElsewhere(env: NodeJS.ProcessEnv = process.env, now = Date.now(), fetcher: typeof fetch = fetch): Promise<DemoElsewhere | null> { // real time: a cache
  const web = (env.DEMO_INSTANCE_WEB ?? '').trim().replace(/\/+$/, '');
  const api = (env.DEMO_INSTANCE_API ?? '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//.test(web) || !/^https?:\/\//.test(api)) return null;
  if (elsewhereCache && now - elsewhereCache.at < ELSEWHERE_MS) return elsewhereCache.value;
  let value: DemoElsewhere | null = null;
  try {
    const res = await fetcher(`${api}/auth/demo-accounts`, { signal: AbortSignal.timeout(5000) });
    const data = res.ok ? await res.json() : null;
    const accounts = Array.isArray(data?.accounts) ? parseDemoAccounts(Object.fromEntries((data.accounts as unknown[]).map((a, i) => [String(i).padStart(4, '0'), a]))) : [];
    value = accounts.length ? { url: web, accounts: accounts.map(({ password: _password, ...a }) => a) } : null;
  } catch {
    value = null;
  }
  elsewhereCache = { at: now, value };
  return value;
}

/** Forgets the cached accounts of another instance (tests). */
export function forgetDemoElsewhere(): void {
  elsewhereCache = null;
}

interface MailpitSummary { ID: string; From?: { Name?: string; Address?: string }; To?: { Address: string }[]; Subject: string; Created: string; Snippet?: string }

/** The instance's Mailpit API (`MAILPIT_URL`, e.g. http://apensum-demo-mailpit:8025), or null when it does not answer. */
async function mailpit(path: string): Promise<any> {
  const base = (process.env.MAILPIT_URL ?? `http://localhost:${process.env.MAILPIT_UI_PORT || 8025}`).replace(/\/$/, '');
  try {
    const res = await fetch(`${base}/api/v1/${path}`, { signal: AbortSignal.timeout(5000) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/**
 * Whether every recipient of a mail is a person of this demo company: of its domain, or the address MAIL_REDIRECT
 * made of one (`info+demo+{local}+{company}@…`, redirectedAddress in mailer.ts), as the instance's Mailpit keeps it.
 */
export function isOurs(m: { To?: { Address: string }[]; Cc?: { Address: string }[] }, domain: string, rule: string | undefined = process.env.MAIL_REDIRECT): boolean {
  const to = [...(m.To ?? []), ...(m.Cc ?? [])].map((t) => t.Address.toLowerCase());
  const redirected = redirectedPattern(domain, rule);
  return to.length > 0 && to.every((a) => a.endsWith(`@${domain}`) || !!redirected?.test(a));
}

/** The addresses MAIL_REDIRECT makes of a demo domain's people, as a pattern (null without a rule with {local}). */
function redirectedPattern(domain: string, rule: string | undefined): RegExp | null {
  const target = rule?.trim().toLowerCase();
  if (!target || !target.includes('{local}')) return null;
  const company = domain.split('.')[0].toLowerCase();
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{local\\\}/g, '[^@\\s]+').replace(/\\\{company\\\}/g, company.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${escaped}$`);
}

/** What to search the Mailpit for to find the redirected mails of a demo domain: the rule's part after {local}. */
export function redirectedSearch(domain: string, rule: string | undefined = process.env.MAIL_REDIRECT): string | null {
  const target = rule?.trim().toLowerCase();
  if (!target || !target.includes('{local}')) return null;
  const after = target.split('{local}').pop()!.replace(/\{company\}/g, domain.split('.')[0].toLowerCase());
  return after.includes('@') ? after : null;
}

/** An HTML mail as plain text (tags and scripts dropped, entities of the common kind decoded). */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>(?!\n)/gi, '\n').replace(/<\/(p|div|tr|h[1-6]|li)>/gi, '\n')
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n').trim();
}
