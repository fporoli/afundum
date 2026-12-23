import { Body, Controller, Get, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { sql } from 'drizzle-orm';
import { PRODUCT } from '@apensum/shared/product';
import { OPERATOR_ORG_ID } from '@apensum/shared/operator';
import { DbService } from './db.service';
import { callerUserId, isOrgMember } from './access';
import { Public, type AuthenticatedRequest } from './jwt.guard';
import { AuditService } from './audit.service';
import { appBaseUrl } from './app-url';
import { clientIp } from './client-ip';
import { HourlyLimiter } from './password-reset';
import { dropTokens, grantState, issueTokens, orgMcpLevel, type GrantState } from './mcp-grants';
import {
  apiAddress, authorizationServerMetadata, hashSecret, MCP_CODE_SEC, MCP_REQUEST_SEC, MCP_UNUSED_CLIENT_SEC, newSecret, pkceMatches,
  protectedResourceMetadata, redirectShown, WELL_KNOWN, redirectWith, resourceMatches, scopeOf, validChallenge, validateRegistration,
} from './mcp-oauth';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REQUEST_ID = /^[A-Za-z0-9_-]{43}$/;
/** Registrations per address and hour, token requests per address and hour (in memory, per API process). */
const REGISTRATIONS_PER_IP = 20;
const TOKENS_PER_IP = 600;

type Answer = Response;

/** An OAuth error answer (RFC 6749 5.2): status 400 (401 for an unknown client), never cached. */
function oauthError(res: Answer, error: string, description?: string, status = 400) {
  res.status(status).set('Cache-Control', 'no-store').json({ error, ...(description ? { error_description: description } : {}) });
}

/** The form or JSON body of a token, registration or revocation request, as plain strings. */
function fields(body: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (body && typeof body === 'object') for (const [k, v] of Object.entries(body)) if (typeof v === 'string') out[k] = v;
  return out;
}

/**
 * KI-Clients (MCP), step 1: the OAuth 2.1 authorization server (docs/dev/AI.md "MCP"). A client registers itself,
 * sends the person to `oauth/authorize`, which keeps the request and sends them on to the app (`#/mcp-connect/<id>`);
 * signed in there, they choose the organization and allow or refuse (`oauth/requests/:id/...`), and the client gets a
 * code it exchanges for tokens (`oauth/token`). The metadata under `/.well-known` lies outside the API's prefix
 * (main.ts). These answers follow OAuth (status codes, `error`), not the app's `{ ok }`.
 */
@Controller()
export class McpOAuthController {
  private readonly registrations = new HourlyLimiter(REGISTRATIONS_PER_IP);
  private readonly tokens = new HourlyLimiter(TOKENS_PER_IP);

  constructor(private readonly db: DbService, private readonly audit: AuditService) {}

  @Public()
  @Get([WELL_KNOWN[0], WELL_KNOWN[1]])
  serverMetadata(@Req() req: Request) {
    const { origin, apiBase } = apiAddress(req.headers);
    return authorizationServerMetadata(origin, apiBase);
  }

  @Public()
  @Get([WELL_KNOWN[2], WELL_KNOWN[3]])
  resourceMetadata(@Req() req: Request) {
    const { origin, apiBase } = apiAddress(req.headers);
    return protectedResourceMetadata(origin, apiBase, PRODUCT.name);
  }

  /** Dynamic client registration (RFC 7591): public clients, no secret. */
  @Public()
  @Post('oauth/register')
  async register(@Body() body: unknown, @Req() req: Request, @Res() res: Answer) {
    const db = this.db.getDb();
    if (!db) return oauthError(res, 'temporarily_unavailable', undefined, 503);
    if (!this.registrations.allow(clientIp(req), Date.now())) return oauthError(res, 'slow_down', undefined, 429); // real time: rate limits
    const reg = validateRegistration(body);
    if (!reg.ok) return oauthError(res, reg.error, reg.description);
    const rows = await db.execute(sql`
      INSERT INTO mcp_clients (name, redirect_uris, expires_at)
      VALUES (${reg.name}, ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(reg.redirectUris)}::jsonb)), now() + make_interval(secs => ${MCP_UNUSED_CLIENT_SEC})) -- real time: registrations
      RETURNING id`);
    const id = (rows.rows[0] as { id: string }).id;
    res.status(201).set('Cache-Control', 'no-store').json({
      client_id: id,
      client_name: reg.name,
      redirect_uris: reg.redirectUris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      client_id_issued_at: Math.floor(Date.now() / 1000), // real time: registration
    });
  }

  /**
   * The start: checks the client and where it wants the person back, keeps the request (10 minutes) and sends the
   * person to the app. Without a known client and address nobody can be sent back: a plain 400.
   */
  @Public()
  @Get('oauth/authorize')
  async authorize(@Query() query: Record<string, unknown>, @Req() req: Request, @Res() res: Answer) {
    const db = this.db.getDb();
    if (!db) return res.status(503).type('text/plain').send('offline');
    const q = fields(query);
    const client = UUID.test(q.client_id ?? '')
      ? ((await db.execute(sql`SELECT id, redirect_uris FROM mcp_clients WHERE id = ${q.client_id}::uuid`)).rows[0] as { id: string; redirect_uris: string[] } | undefined)
      : undefined;
    if (!client) return res.status(400).type('text/plain').send('unknown client_id');
    if (!q.redirect_uri || !client.redirect_uris.includes(q.redirect_uri)) return res.status(400).type('text/plain').send('redirect_uri is not registered for this client');
    const back = (error: string, description: string) => res.redirect(302, redirectWith(q.redirect_uri, { error, error_description: description, state: q.state }));
    if (q.response_type !== 'code') return back('unsupported_response_type', 'response_type must be code');
    if (q.code_challenge_method !== 'S256' || !validChallenge(q.code_challenge)) return back('invalid_request', 'PKCE with S256 is required');
    const { apiBase } = apiAddress(req.headers);
    if (!resourceMatches(q.resource, apiBase)) return back('invalid_target', 'unknown resource');
    if ((q.state ?? '').length > 500) return back('invalid_request', 'state is too long');
    const id = newSecret();
    await db.execute(sql`
      INSERT INTO mcp_requests (id, client_id, redirect_uri, code_challenge, state, expires_at)
      VALUES (${id}, ${client.id}::uuid, ${q.redirect_uri}, ${q.code_challenge}, ${q.state ?? null}, now() + make_interval(secs => ${MCP_REQUEST_SEC}))`); // real time: links
    res.redirect(302, `${appBaseUrl()}/#/mcp-connect/${id}`);
  }

  /** A waiting request as the consent page shows it: the client, where it sends back to, the caller's organizations. */
  @Get('oauth/requests/:id')
  async request(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: false, error: 'offline' };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };
    const r = await this.waiting(id);
    if (!r) return { ok: false, error: 'mcp-request-expired' };
    const orgs = await db.execute(sql`
      SELECT DISTINCT o.id, o.name, o.settings FROM organization_memberships m JOIN organizations o ON o.id = m.organization_id
      WHERE m.user_id = ${callerId}::uuid AND m.status = 'active' AND o.id <> ${OPERATOR_ORG_ID}::uuid ORDER BY o.name`);
    const list = [];
    for (const o of orgs.rows as { id: string; name: string }[]) {
      if (!(await isOrgMember(db, o.id, callerId))) continue;
      list.push({ id: o.id, name: o.name, level: await orgMcpLevel(db, o.id) });
    }
    return { ok: true, client: { name: r.name, redirect: redirectShown(r.redirect_uri) }, organizations: list };
  }

  /** The person allows the client for one organization: a code for the client, back to where it waits. */
  @Post('oauth/requests/:id/approve')
  async approve(@Param('id') id: string, @Body() body: { organizationId?: unknown; write?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: false, error: 'offline' };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };
    const r = await this.waiting(id);
    if (!r) return { ok: false, error: 'mcp-request-expired' };
    const orgId = typeof body?.organizationId === 'string' && UUID.test(body.organizationId) ? body.organizationId : null;
    if (!orgId || !(await isOrgMember(db, orgId, callerId))) return { ok: false, error: 'forbidden' };
    const level = await orgMcpLevel(db, orgId);
    if (!level) return { ok: false, error: 'mcp-not-enabled' };
    const write = body?.write === true && level === 'write';
    const grant = await db.execute(sql`
      INSERT INTO mcp_grants (client_id, user_id, organization_id, write) VALUES (${r.client_id}::uuid, ${callerId}::uuid, ${orgId}::uuid, ${write})
      ON CONFLICT (client_id, user_id, organization_id) DO UPDATE SET write = EXCLUDED.write
      RETURNING id`);
    const grantId = (grant.rows[0] as { id: string }).id;
    const code = newSecret();
    await db.execute(sql`
      INSERT INTO mcp_codes (hash, grant_id, redirect_uri, code_challenge, expires_at)
      VALUES (${hashSecret(code)}, ${grantId}::uuid, ${r.redirect_uri}, ${r.code_challenge}, now() + make_interval(secs => ${MCP_CODE_SEC}))`); // real time: codes
    await db.execute(sql`UPDATE mcp_clients SET expires_at = NULL WHERE id = ${r.client_id}::uuid`);
    await db.execute(sql`DELETE FROM mcp_requests WHERE id = ${id}`);
    // The audit log says that a client was connected, never which one or what it may read.
    void this.audit.record(orgId, callerId, 'mcp.connected', 'mcp_grant', grantId, {}).catch(() => {});
    const { origin } = apiAddress(req.headers ?? {});
    return { ok: true, redirect: redirectWith(r.redirect_uri, { code, state: r.state, iss: origin }) };
  }

  /** The person refuses: back to the client with `access_denied`. */
  @Post('oauth/requests/:id/deny')
  async deny(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: false, error: 'offline' };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };
    const r = await this.waiting(id);
    if (!r) return { ok: false, error: 'mcp-request-expired' };
    await db.execute(sql`DELETE FROM mcp_requests WHERE id = ${id}`);
    return { ok: true, redirect: redirectWith(r.redirect_uri, { error: 'access_denied', state: r.state }) };
  }

  /** The token endpoint: a code for the first tokens (with the PKCE verifier), a refresh token for new ones (rotated). */
  @Public()
  @Post('oauth/token')
  async token(@Body() body: unknown, @Req() req: Request, @Res() res: Answer) {
    const db = this.db.getDb();
    if (!db) return oauthError(res, 'temporarily_unavailable', undefined, 503);
    if (!this.tokens.allow(clientIp(req), Date.now())) return oauthError(res, 'slow_down', undefined, 429); // real time: rate limits
    const f = fields(body);
    if (f.grant_type === 'authorization_code') {
      if (!f.code) return oauthError(res, 'invalid_request', 'code is missing');
      // A code is used once: taken out before anything else.
      const taken = await db.execute(sql`DELETE FROM mcp_codes WHERE hash = ${hashSecret(f.code)} RETURNING grant_id, redirect_uri, code_challenge, expires_at > now() AS fresh`); // real time: codes
      const c = taken.rows[0] as { grant_id: string; redirect_uri: string; code_challenge: string; fresh: boolean } | undefined;
      if (!c || !c.fresh) return oauthError(res, 'invalid_grant', 'the code is unknown or expired');
      if (f.redirect_uri !== c.redirect_uri) return oauthError(res, 'invalid_grant', 'redirect_uri does not match');
      if (!pkceMatches(f.code_verifier, c.code_challenge)) return oauthError(res, 'invalid_grant', 'code_verifier does not match');
      const grant = await grantState(db, c.grant_id);
      if (!grant) return oauthError(res, 'invalid_grant', 'the connection no longer holds');
      if (f.client_id && f.client_id !== grant.clientId) return oauthError(res, 'invalid_grant', 'client_id does not match');
      return this.sendTokens(res, grant);
    }
    if (f.grant_type === 'refresh_token') {
      if (!f.refresh_token) return oauthError(res, 'invalid_request', 'refresh_token is missing');
      const rows = await db.execute(sql`
        SELECT grant_id, pv, used, expires_at > now() AS fresh FROM mcp_tokens WHERE hash = ${hashSecret(f.refresh_token)} AND kind = 'refresh'`); // real time: tokens
      const t = rows.rows[0] as { grant_id: string; pv: string; used: boolean; fresh: boolean } | undefined;
      if (!t || !t.fresh) return oauthError(res, 'invalid_grant', 'the refresh token is unknown or expired');
      // Used before: someone else may hold it; every token of the connection ends.
      if (t.used) {
        await dropTokens(db, t.grant_id);
        return oauthError(res, 'invalid_grant', 'the refresh token was used before');
      }
      const marked = await db.execute(sql`UPDATE mcp_tokens SET used = true WHERE hash = ${hashSecret(f.refresh_token)} AND used = false RETURNING hash`);
      if (!marked.rowCount) return oauthError(res, 'invalid_grant', 'the refresh token was used before');
      const grant = await grantState(db, t.grant_id);
      if (!grant || grant.pv !== t.pv) return oauthError(res, 'invalid_grant', 'the connection no longer holds');
      if (f.client_id && f.client_id !== grant.clientId) return oauthError(res, 'invalid_grant', 'client_id does not match');
      return this.sendTokens(res, grant);
    }
    return oauthError(res, 'unsupported_grant_type');
  }

  /** Revocation (RFC 7009): a refresh token ends the whole connection's tokens, an access token itself. Always 200. */
  @Public()
  @Post('oauth/revoke')
  async revoke(@Body() body: unknown, @Res() res: Answer) {
    const db = this.db.getDb();
    const f = fields(body);
    if (db && f.token) {
      const rows = await db.execute(sql`DELETE FROM mcp_tokens WHERE hash = ${hashSecret(f.token)} RETURNING grant_id, kind`);
      const t = rows.rows[0] as { grant_id: string; kind: string } | undefined;
      if (t?.kind === 'refresh') await dropTokens(db, t.grant_id);
    }
    res.status(200).set('Cache-Control', 'no-store').json({});
  }

  private async sendTokens(res: Answer, grant: GrantState) {
    const db = this.db.getDb()!;
    const { access, refresh } = await issueTokens(db, grant);
    await db.execute(sql`UPDATE mcp_grants SET last_used_at = now() WHERE id = ${grant.grantId}::uuid`); // real time: last use
    res.status(200).set('Cache-Control', 'no-store').set('Pragma', 'no-cache').json({
      access_token: access,
      token_type: 'Bearer',
      expires_in: 3600,
      refresh_token: refresh,
      scope: scopeOf(grant.write),
    });
  }

  /** A request still waiting, with its client's name. */
  private async waiting(id: string) {
    if (!REQUEST_ID.test(id)) return null;
    const rows = await this.db.getDb()!.execute(sql`
      SELECT r.client_id, r.redirect_uri, r.code_challenge, r.state, c.name FROM mcp_requests r JOIN mcp_clients c ON c.id = r.client_id
      WHERE r.id = ${id} AND r.expires_at > now()`); // real time: links
    return (rows.rows[0] as { client_id: string; redirect_uri: string; code_challenge: string; state: string | null; name: string } | undefined) ?? null;
  }
}
