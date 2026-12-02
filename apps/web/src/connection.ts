// The connection to the API as the web app sees it, for ConnectionNotice.tsx: a call that could not reach the API
// (apiRequest.ts, a gateway error from the edge while the API restarts) or a dropped notifications socket
// (useNotifications.ts) reports it here; ConnectionNotice then asks `GET health` until the API answers, shows a bar
// meanwhile and reports when it is back (UpdateNotice.tsx then looks for a new version at once). The demo's waiting
// page through a scheduled reset (DemoResetNotice.tsx) says it shows, so the bar keeps out of its way.
// Pure (no React, no browser globals at import), tested in connection.test.mjs.

export type ConnectionEvent = 'unreachable' | 'back' | 'overlay';
type Listener = (event: ConnectionEvent) => void;
const listeners = new Set<Listener>();
let overlay = false;

function publish(event: ConnectionEvent): void {
  for (const l of [...listeners]) {
    try {
      l(event);
    } catch {
      /* one listener's error never stops the others */
    }
  }
}

/** Listens until the returned function is called. */
export function subscribeConnection(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** A call or the socket could not reach the API: worth asking whether it is away. */
export function reportUnreachable(): void {
  publish('unreachable');
}

/** The API answers again after it was away. */
export function reportBack(): void {
  publish('back');
}

/** The demo's waiting page shows (or no longer does). */
export function setResetOverlay(shown: boolean): void {
  if (overlay === shown) return;
  overlay = shown;
  publish('overlay');
}

export function resetOverlayShown(): boolean {
  return overlay;
}

/** The HTTP statuses the edge (Caddy) answers while the API behind it restarts. */
export function isGatewayError(status: number): boolean {
  return status === 502 || status === 503 || status === 504;
}

/** How long ConnectionNotice waits between two questions while the API is away. */
export const PROBE_EVERY_MS = 3000;
