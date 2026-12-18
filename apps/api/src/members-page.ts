import { sql } from 'drizzle-orm';
import { cleanSiteLanguage, MEMBERS_PATHS } from '@apensum/shared/website';
import type { Db } from './db.service';
import { modulesOf } from './modules-of';
import { websiteAddress } from './own-domain';
import { sitesDomain } from './website.controller';

/*
 * A website's members' page (docs/dev/FEATURES.md "Website", "Members' page"): a module's public page of the app (the
 * club's helper page) at the site's own address, `<site>/mitglieder` (`membres`, `soci`, `members` by its language).
 * The edge proxy serves the app's public.html there (infra/caddy/edge/sites); without it (development, an instance
 * without SITES_DOMAIN) the app's own `/public.html?site=<name>&lang=<lang>` stands in. A module has one with
 * `ApiPlugin.membersPage`; the site's menu then shows it, and the module's links lead there (`membersPageUrl`).
 */

const MODULES = new Set<string>();

export function registerMembersPage(module: string): void {
  MODULES.add(module);
}

/** The modules on (of `modules`, as modulesOf gives them) that have a members' page. */
export function membersPageModules(modules: Record<string, boolean>): string[] {
  return [...MODULES].filter((m) => modules[m] === true);
}

/** The members' page of a site, without a slash at the end. */
export function membersPageAddress(site: { name: string; ownDomain: string | null; language: string }, env: NodeJS.ProcessEnv = process.env): string {
  const lang = cleanSiteLanguage(site.language);
  const proxied = !!(env.SITES_DOMAIN ?? '').trim();
  const address = proxied ? websiteAddress(site.name, site.ownDomain, env) : null;
  if (address) return `${address.replace(/\/+$/, '')}/${MEMBERS_PATHS[lang]}`;
  const app = (env.APP_BASE_URL ?? 'http://localhost:3001').replace(/\/+$/, '');
  return `${app}/public.html?site=${encodeURIComponent(site.name)}&lang=${lang}`;
}

/**
 * The members' page of an organization's website, for a module's links (mails, posters, QR codes): only when the site
 * is published, the website module and `module` (its page's) are on; null otherwise (the app's own page then).
 */
export async function membersPageUrl(db: Db, orgId: string, module: string, env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  if (!sitesDomain(env)) return null;
  const [w] = (await db.execute(sql`
    SELECT name, language, CASE WHEN own_domain_verified_at IS NOT NULL THEN own_domain END AS "ownDomain"
    FROM websites WHERE organization_id = ${orgId}::uuid AND published`)).rows as { name: string; language: string; ownDomain: string | null }[];
  if (!w) return null;
  const modules = await modulesOf(db, orgId);
  if (modules.website !== true || !membersPageModules(modules).includes(module)) return null;
  return membersPageAddress(w, env);
}
