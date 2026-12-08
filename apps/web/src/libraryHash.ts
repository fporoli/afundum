// The library's public link (Library.tsx, PublicLibrary.tsx): `#/library/<slug>` opens an organization's public
// folders without signing in; `#/library` alone is the page inside the app. Pure, tested in libraryHash.test.mjs.

const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;

/** The organization's slug of a public library link, else null. */
export function parseLibraryHash(hash: string): { slug: string } | null {
  const m = /^#\/library\/([^/?#]+)\/?$/.exec(hash);
  const slug = m ? decodeURIComponent(m[1]).toLowerCase() : '';
  return SLUG.test(slug) ? { slug } : null;
}

/** The public link of an organization's library, on this app's address. */
export function libraryPublicUrl(location: { origin: string; pathname: string }, slug: string): string {
  return `${location.origin}${location.pathname}#/library/${encodeURIComponent(slug)}`;
}
