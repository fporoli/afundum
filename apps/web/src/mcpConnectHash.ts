// `#/mcp-connect/<id>`: an AI client (MCP) sends the person here to connect it (the API's oauth/authorize keeps the
// request and names it by <id>, docs/dev/AI.md "MCP"). The app keeps the id in the tab (sessionStorage, so it outlives
// the sign-in and an SSO round trip) and, once someone is signed in, asks them which organization the client may use.
// Pure, tested in mcpConnectHash.test.mjs.

const KEY = 'worktime.mcpConnect';
/** As long as the API keeps the request. */
export const MCP_CONNECT_MAX_MS = 10 * 60 * 1000;

const ID = /^[A-Za-z0-9_-]{43}$/;

/** The request's id of such an address; null for any other. */
export function parseMcpConnectHash(hash: string): string | null {
  const m = /^#\/mcp-connect\/([A-Za-z0-9_-]+)$/.exec(hash);
  return m && ID.test(m[1]) ? m[1] : null;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function rememberMcpConnect(id: string, store: Store, now = Date.now()): void {
  try { store.setItem(KEY, JSON.stringify({ id, at: now })); } catch { /* private browsing */ }
}

/** The request kept, once: it is gone afterwards; null when there is none or it is too old. */
export function takeMcpConnect(store: Store, now = Date.now()): string | null {
  let raw: string | null = null;
  try {
    raw = store.getItem(KEY);
    store.removeItem(KEY);
  } catch { /* private browsing */ }
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { id?: unknown; at?: unknown };
    if (typeof v.id !== 'string' || !ID.test(v.id) || typeof v.at !== 'number' || now - v.at > MCP_CONNECT_MAX_MS) return null;
    return v.id;
  } catch {
    return null;
  }
}
