import { allowedOrigins } from './site-contact.controller';

/**
 * Which browser origins may call the API (CORS): the web app (APP_BASE_URL) and the website (CONTACT_SITE_ORIGINS:
 * its chat, news and newsletter), plus CORS_EXTRA_ORIGINS (comma-separated) when an instance needs more. Requests
 * without an Origin (calendar apps, curl, the server itself) are not affected. Without APP_BASE_URL every origin stays
 * allowed, as before, so an instance that never set it keeps working. The session is a bearer token, never a cookie,
 * so this narrows who may read answers in a browser; it is not what keeps anyone out.
 */
export function corsOrigins(env: NodeJS.ProcessEnv = process.env): true | string[] {
  if (!env.APP_BASE_URL?.trim()) return true;
  const origin = (url: string) => {
    try { return new URL(url.trim()).origin; } catch { return null; }
  };
  const list = [
    origin(env.APP_BASE_URL),
    ...allowedOrigins(env.CONTACT_SITE_ORIGINS).map(origin),
    ...(env.CORS_EXTRA_ORIGINS ?? '').split(',').filter((s) => s.trim()).map(origin),
  ].filter((o): o is string => !!o);
  return [...new Set(list)];
}

/**
 * What an AI client may call from any origin (MCP, mcp-oauth.controller.ts): the metadata, registration, tokens and
 * revocation; answers without credentials, as an OAuth client in a browser (an MCP inspector) needs them.
 */
const OAUTH_PUBLIC = ['/.well-known/oauth-authorization-server', '/.well-known/openid-configuration', '/.well-known/oauth-protected-resource', '/api/v1/oauth/register', '/api/v1/oauth/token', '/api/v1/oauth/revoke', '/api/v1/mcp'];

/**
 * The origins for one request: any for the public paths (`/api/v1/public/...`: what anyone may ask without signing in,
 * e.g. a website's members' page at the site's own address, publicMain.tsx, and the pieces other websites show),
 * `corsOrigins` for everything else. Never credentials: a public answer is the same for every origin.
 */
export function corsOriginsFor(path: string | undefined, origins: true | string[] = corsOrigins()): true | string[] {
  const p = path ?? '';
  return p.startsWith('/api/v1/public/') || OAUTH_PUBLIC.some((x) => p === x || p.startsWith(`${x}?`) || p.startsWith(`${x}/`)) ? true : origins;
}
