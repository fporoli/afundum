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
