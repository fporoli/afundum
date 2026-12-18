/**
 * Visitor counts of an organization's website (docs/dev/FEATURES.md "Website", website-views.service.ts): the pure
 * parts. Which request counts as a visit (`isVisit`) and the ranges the Website page shows (`viewsRange`).
 */

/** Programs that read pages without a person: search engines, link previews, monitors, scripts, our own import. */
const NOT_A_PERSON = /bot\b|bot\/|crawl|spider|slurp|scrape|facebookexternalhit|facebookcatalog|embedly|preview|whatsapp|telegram|skype|discord|slack|pinterest|bingpreview|curl|wget|python|httpclient|http-client|java\/|go-http|okhttp|axios|node-fetch|undici|headless|phantom|lighthouse|pagespeed|pingdom|uptime|monitor|statuscake|gtmetrix|check_http|libwww|perl|ruby|php\/|feed|rss|website-import/i;

/**
 * Whether a request for a page is a visit to count: a GET (no HEAD), by a browser (not a program, not without a
 * user agent), not a prefetch or preview the browser makes before anyone asked for the page.
 */
export function isVisit(method: string, headers: Record<string, string | string[] | undefined>): boolean {
  if (method.toUpperCase() !== 'GET') return false;
  const one = (name: string) => {
    const v = headers[name];
    return (Array.isArray(v) ? v.join(',') : v ?? '').toLowerCase();
  };
  if (/prefetch|prerender|preview/.test(`${one('sec-purpose')} ${one('purpose')} ${one('x-purpose')} ${one('x-moz')}`)) return false;
  const agent = one('user-agent').trim();
  if (!agent || !/^mozilla\//.test(agent)) return false;
  return !NOT_A_PERSON.test(agent);
}

export type ViewsRange = '30d' | '12m';

/** The range asked for: the last 30 days by day (the default), or the last 12 months by month. */
export function viewsRange(v: unknown): ViewsRange {
  return v === '12m' ? '12m' : '30d';
}

/** How long the counts are kept: two years and the current month, for a year's comparison with the one before. */
export const VIEWS_KEPT_MONTHS = 25;
/** The pages listed with their views (the most viewed first). */
export const VIEWS_TOP_PAGES = 15;
