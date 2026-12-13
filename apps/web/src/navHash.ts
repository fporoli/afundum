/**
 * The address a page shows of itself (`#/lists?list=…`), for the navbar's own links (`PageNav.links`): a link is marked
 * while the address is its hash. A page that changes what it shows without a link (a list chosen on the page) says so
 * here: the address is replaced (no history entry) and the navbar told.
 */
export const NAV_HASH_EVENT = 'apensum:navhash';

export function setNavHash(hash: string): void {
  if (typeof window === 'undefined' || window.location.hash === hash) return;
  window.history.replaceState(null, '', hash);
  window.dispatchEvent(new Event(NAV_HASH_EVENT));
}
