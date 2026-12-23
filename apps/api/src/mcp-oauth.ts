import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * KI-Clients (MCP): the pure parts of the OAuth 2.1 authorization server through which a person connects their own AI
 * client to one organization (docs/dev/AI.md "MCP"; the endpoints: mcp-oauth.controller.ts, the organization's switch
 * and the connections: mcp.controller.ts). Public clients only (no secret), PKCE with S256, dynamic registration
 * (RFC 7591), the metadata a client looks for (RFC 8414, RFC 9728).
 */

/** What an organization lets its people's clients do (`organizations.settings.mcp`); null: off. */
export type McpLevel = 'read' | 'write';

/** How long things last (real time: tokens and links). */
export const MCP_ACCESS_SEC = 60 * 60;
export const MCP_REFRESH_SEC = 30 * 24 * 60 * 60;
export const MCP_CODE_SEC = 5 * 60;
export const MCP_REQUEST_SEC = 10 * 60;
/** A registration nobody connected within this goes. */
export const MCP_UNUSED_CLIENT_SEC = 24 * 60 * 60;

export const MCP_SCOPE_READ = 'mcp:read';
export const MCP_SCOPE_WRITE = 'mcp:write';

/** The organization's level as stored; anything else is off. */
export function mcpLevelOf(settings: unknown): McpLevel | null {
  const v = settings && typeof settings === 'object' ? (settings as Record<string, unknown>).mcp : null;
  return v === 'read' || v === 'write' ? v : null;
}

/**
 * The most the instance allows (`MCP_MAX_LEVEL`: off, read or write); unset: read on an instance that starts over
 * (the demo, `DEMO_RESET_EVERY_HOURS`), else write.
 */
export function mcpMaxLevel(env: NodeJS.ProcessEnv = process.env): McpLevel | null {
  const v = (env.MCP_MAX_LEVEL ?? '').trim().toLowerCase();
  if (v === 'off') return null;
  if (v === 'read' || v === 'write') return v;
  return (env.DEMO_RESET_EVERY_HOURS ?? '').trim() ? 'read' : 'write';
}

/** The lower of two levels (null: off). */
export function lowerLevel(a: McpLevel | null, b: McpLevel | null): McpLevel | null {
  if (!a || !b) return null;
  return a === 'write' && b === 'write' ? 'write' : 'read';
}

/** A new secret for a code, a token or a request's id: 32 random bytes, base64url. */
export function newSecret(): string {
  return randomBytes(32).toString('base64url');
}

/** How a secret is stored: its SHA-256, hex. */
export function hashSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex');
}

const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

/** Whether a code challenge (S256) is well formed. */
export function validChallenge(challenge: unknown): challenge is string {
  return typeof challenge === 'string' && CHALLENGE.test(challenge);
}

/** Whether the verifier the client sends matches the challenge it sent at the start (PKCE, S256 only). */
export function pkceMatches(verifier: unknown, challenge: string): boolean {
  if (typeof verifier !== 'string' || !VERIFIER.test(verifier)) return false;
  const computed = Buffer.from(createHash('sha256').update(verifier, 'ascii').digest('base64url'));
  const expected = Buffer.from(challenge);
  return computed.length === expected.length && timingSafeEqual(computed, expected);
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
/** Schemes that run or read something instead of sending the person somewhere. */
const NEVER = new Set(['javascript:', 'data:', 'file:', 'vbscript:', 'about:', 'blob:', 'ftp:', 'ws:', 'wss:']);

/**
 * Whether a client may be sent back to this address: https, http only to this machine (a desktop client's local
 * listener), or an app's own scheme (RFC 8252, e.g. `cursor://`); never one that runs or reads something, never a
 * fragment, at most 500 characters.
 */
export function validRedirectUri(uri: unknown): uri is string {
  if (typeof uri !== 'string' || uri.length > 500) return false;
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }
  if (url.hash || url.username || url.password) return false;
  if (url.protocol === 'https:') return !!url.hostname;
  if (url.protocol === 'http:') return LOOPBACK.has(url.hostname);
  return !NEVER.has(url.protocol) && /^[a-z][a-z0-9+.-]*:$/.test(url.protocol);
}

/** What a page shows of where the person is sent back to: the host, else the app's scheme. */
export function redirectShown(uri: string): string {
  try {
    const url = new URL(uri);
    return url.host || url.protocol.replace(/:$/, '');
  } catch {
    return '';
  }
}

export type Registration = { ok: true; name: string; redirectUris: string[] } | { ok: false; error: 'invalid_redirect_uri' | 'invalid_client_metadata'; description: string };

/** A client's registration (RFC 7591) as it is kept: its name and the addresses it may be sent back to. */
export function validateRegistration(body: unknown): Registration {
  const b = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const uris = b.redirect_uris;
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > 10) {
    return { ok: false, error: 'invalid_redirect_uri', description: 'redirect_uris: one to ten addresses' };
  }
  if (!uris.every(validRedirectUri)) {
    return { ok: false, error: 'invalid_redirect_uri', description: 'redirect_uris: https, http on this machine, or an app scheme' };
  }
  const grants = b.grant_types;
  if (grants !== undefined && (!Array.isArray(grants) || !grants.includes('authorization_code'))) {
    return { ok: false, error: 'invalid_client_metadata', description: 'grant_types must include authorization_code' };
  }
  const types = b.response_types;
  if (types !== undefined && (!Array.isArray(types) || !types.includes('code'))) {
    return { ok: false, error: 'invalid_client_metadata', description: 'response_types must include code' };
  }
  // Without a name of its own the client is named by where it sends people back.
  const raw = typeof b.client_name === 'string' ? b.client_name.replace(/\s+/g, ' ').trim() : '';
  const name = (raw || redirectShown(uris[0] as string) || 'MCP client').slice(0, 100);
  return { ok: true, name, redirectUris: [...new Set(uris as string[])] };
}

/** The scopes a grant gives, as the token answer names them. */
export function scopeOf(write: boolean): string {
  return write ? `${MCP_SCOPE_READ} ${MCP_SCOPE_WRITE}` : MCP_SCOPE_READ;
}

/**
 * The authorization server's metadata (RFC 8414) at `<origin>/.well-known/oauth-authorization-server`: the issuer is the
 * API's origin, the endpoints under its prefix.
 */
export function authorizationServerMetadata(origin: string, apiBase: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${apiBase}/oauth/authorize`,
    token_endpoint: `${apiBase}/oauth/token`,
    registration_endpoint: `${apiBase}/oauth/register`,
    revocation_endpoint: `${apiBase}/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    scopes_supported: [MCP_SCOPE_READ, MCP_SCOPE_WRITE],
  };
}

/** The metadata paths at the API's root, outside its prefix (main.ts); the controller serves them. */
export const WELL_KNOWN = [
  '.well-known/oauth-authorization-server',
  '.well-known/openid-configuration',
  '.well-known/oauth-protected-resource',
  '.well-known/oauth-protected-resource/api/v1/mcp',
] as const;

/** The MCP server's address under the API's prefix. */
export const mcpResource = (apiBase: string) => `${apiBase}/mcp`;

/** The protected resource's metadata (RFC 9728): the MCP server and who issues its tokens. */
export function protectedResourceMetadata(origin: string, apiBase: string, name: string) {
  return {
    resource: mcpResource(apiBase),
    authorization_servers: [origin],
    scopes_supported: [MCP_SCOPE_READ, MCP_SCOPE_WRITE],
    bearer_methods_supported: ['header'],
    resource_name: name,
  };
}

/** Whether a `resource` parameter (RFC 8707) names this server; none given is fine. */
export function resourceMatches(resource: unknown, apiBase: string): boolean {
  if (resource === undefined || resource === null || resource === '') return true;
  return typeof resource === 'string' && resource.replace(/\/+$/, '') === mcpResource(apiBase);
}

/** The address the client is sent back to, with the answer's parameters added to its own. */
export function redirectWith(uri: string, params: Record<string, string | null | undefined>): string {
  const url = new URL(uri);
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== '') url.searchParams.set(k, v);
  return url.toString();
}

/** The API's origin and its base address (`<origin>/api/v1`): PUBLIC_API_URL, else what the request came in as. */
export function apiAddress(headers: Record<string, string | string[] | undefined>, env: NodeJS.ProcessEnv = process.env): { origin: string; apiBase: string } {
  const fixed = (env.PUBLIC_API_URL ?? '').trim().replace(/\/+$/, '');
  if (fixed) {
    try {
      return { origin: new URL(fixed).origin, apiBase: fixed };
    } catch { /* fall through */ }
  }
  const first = (v: string | string[] | undefined) => String(Array.isArray(v) ? v[0] : v ?? '').split(',')[0].trim();
  const proto = first(headers['x-forwarded-proto']) || 'http';
  const host = first(headers['x-forwarded-host']) || first(headers.host) || 'localhost:8001';
  const origin = `${proto === 'https' ? 'https' : 'http'}://${host}`;
  return { origin, apiBase: `${origin}/api/v1` };
}
