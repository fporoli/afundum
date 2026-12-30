import { MAX_PAGES } from '@apensum/shared/website';

/** The most pages any installation may allow a website per language. */
const MOST_PAGES = 5000;

/**
 * How many pages a website holds per language on this installation: `WEBSITE_MAX_PAGES` (1 to 5000), else MAX_PAGES.
 * Raising it also raises what one import of an old site brings along (`importLimits`); lowering it later takes no page
 * away, it only allows no new ones.
 */
export function maxWebsitePages(raw: string | undefined = process.env.WEBSITE_MAX_PAGES): number {
  const n = /^\d{1,6}$/.test((raw ?? '').trim()) ? Number(raw) : 0;
  return n >= 1 ? Math.min(MOST_PAGES, n) : MAX_PAGES;
}

/**
 * The hint to search engines for an answer of the websites on this installation: with `SITES_NOINDEX=on` (a test
 * instance) none of its websites' pages, pictures and files are to be found; null elsewhere and for other addresses.
 * Only a header: `robots.txt` still lets them read, as one that may not read a page never sees that it is not to be listed.
 */
export function siteRobotsTag(url: string, raw: string | undefined = process.env.SITES_NOINDEX): string | null {
  return (raw ?? '').trim().toLowerCase() === 'on' && /^\/api\/v1\/public\/site(\/|$|\?)/.test(url) ? 'noindex, nofollow' : null;
}
