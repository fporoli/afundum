// `#/site-login/<name>?to=<path>`: a website only for members sends someone not signed in there (API
// public-site.controller.ts). The app keeps the request in the tab (sessionStorage, so it outlives the sign-in and an
// SSO round trip) and, once someone is signed in, asks the API for a ticket and goes back to the site with it.
// Pure, tested in siteLoginHash.test.mjs.

export interface SiteLogin { site: string; to: string; at: number }

const KEY = 'worktime.siteLogin';
/** A request older than this is forgotten: the person went elsewhere. */
export const SITE_LOGIN_MAX_MS = 15 * 60 * 1000;

const PATH = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The site and the page to come back to of such a link; null for any other address. */
export function parseSiteLoginHash(hash: string, now = Date.now()): SiteLogin | null {
  const m = /^#\/site-login\/([a-z0-9][a-z0-9-]{1,38}[a-z0-9])(?:\?(.*))?$/.exec(hash);
  if (!m) return null;
  const to = new URLSearchParams(m[2] ?? '').get('to') ?? '';
  return { site: m[1], to: to.length <= 60 && PATH.test(to) ? to : '', at: now };
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function rememberSiteLogin(login: SiteLogin, store: Store): void {
  try { store.setItem(KEY, JSON.stringify(login)); } catch { /* private browsing */ }
}

/** The request kept, once: it is gone afterwards; null when there is none or it is too old. */
export function takeSiteLogin(store: Store, now = Date.now()): SiteLogin | null {
  let raw: string | null = null;
  try {
    raw = store.getItem(KEY);
    store.removeItem(KEY);
  } catch { /* private browsing */ }
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<SiteLogin>;
    if (typeof v.site !== 'string' || typeof v.to !== 'string' || typeof v.at !== 'number' || now - v.at > SITE_LOGIN_MAX_MS) return null;
    return parseSiteLoginHash(`#/site-login/${v.site}${v.to ? `?to=${v.to}` : ''}`, v.at);
  } catch {
    return null;
  }
}
