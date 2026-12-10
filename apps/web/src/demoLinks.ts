// The links between instances' demo start pages (DemoStart.tsx): production's lists the demo's shared organizations,
// and picking a person opens the demo signed in as them. Plain TypeScript without imports (demoLinks.test.mjs).

/**
 * A link that signs in as one of the shared demo accounts (from another instance's start page, production's):
 * `#/demo-as/<address>` or `#/demo-as/<address>/<organization slug>`.
 */
export function demoAsOfHash(hash: string): { user: string; org?: string } | null {
  let plain = hash;
  try {
    plain = decodeURIComponent(hash);
  } catch {
    return null;
  }
  const m = /^#\/demo-as\/([^/@\s]+@[^/@\s]+)(?:\/([a-z0-9-]+))?\/?$/i.exec(plain);
  return m ? { user: m[1].toLowerCase(), ...(m[2] ? { org: m[2].toLowerCase() } : {}) } : null;
}

/** The link on another instance that signs in as that account there. */
export const demoAsLink = (url: string, a: { user: string; org?: string }) => `${url}/#/demo-as/${encodeURIComponent(a.user)}${a.org ? `/${a.org}` : ''}`;

