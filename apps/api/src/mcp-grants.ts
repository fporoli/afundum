import { sql } from 'drizzle-orm';
import { OPERATOR_ORG_ID } from '@apensum/shared/operator';
import type { Db } from './db.service';
import { isOrgMember } from './access';
import { activeStamp } from './session-state';
import { hashSecret, lowerLevel, MCP_ACCESS_SEC, MCP_REFRESH_SEC, mcpLevelOf, mcpMaxLevel, newSecret, type McpLevel } from './mcp-oauth';

/**
 * KI-Clients (MCP): a person's consent for one client and one organization (`mcp_grants`), the tokens issued on it
 * (`mcp_tokens`, only their hashes) and the check every MCP request makes (docs/dev/AI.md "MCP").
 */

/** What an organization lets clients do now: its own level, capped by the instance's (mcpMaxLevel); never the Admin organization. */
export async function orgMcpLevel(db: Db, orgId: string): Promise<McpLevel | null> {
  if (orgId === OPERATOR_ORG_ID) return null;
  const rows = await db.execute(sql`SELECT settings FROM organizations WHERE id = ${orgId}::uuid`);
  const row = rows.rows[0] as { settings: unknown } | undefined;
  return row ? lowerLevel(mcpLevelOf(row.settings), mcpMaxLevel()) : null;
}

export interface GrantState {
  grantId: string;
  clientId: string;
  userId: string;
  orgId: string;
  /** May the client change data: the person allowed it and the organization allows it now. */
  write: boolean;
  /** The person's password stamp now (session-state.ts). */
  pv: string;
}

/**
 * A grant as it holds now: the organization still allows clients, the person is active and still a member; null when
 * any of that no longer holds (the client then has to be connected again).
 */
export async function grantState(db: Db, grantId: string): Promise<GrantState | null> {
  const rows = await db.execute(sql`SELECT id, client_id, user_id, organization_id, write FROM mcp_grants WHERE id = ${grantId}::uuid`);
  const g = rows.rows[0] as { id: string; client_id: string; user_id: string; organization_id: string; write: boolean } | undefined;
  if (!g) return null;
  const level = await orgMcpLevel(db, g.organization_id);
  if (!level) return null;
  const pv = await activeStamp(db, g.user_id);
  if (pv === null || !(await isOrgMember(db, g.organization_id, g.user_id))) return null;
  return { grantId: g.id, clientId: g.client_id, userId: g.user_id, orgId: g.organization_id, write: g.write && level === 'write', pv };
}

/** A new access token and refresh token on a grant, for the person's password as it is now. */
export async function issueTokens(db: Db, grant: GrantState): Promise<{ access: string; refresh: string }> {
  const access = newSecret();
  const refresh = newSecret();
  await db.execute(sql`
    INSERT INTO mcp_tokens (hash, grant_id, kind, pv, expires_at) VALUES
      (${hashSecret(access)}, ${grant.grantId}::uuid, 'access', ${grant.pv}, now() + make_interval(secs => ${MCP_ACCESS_SEC})), -- real time: tokens
      (${hashSecret(refresh)}, ${grant.grantId}::uuid, 'refresh', ${grant.pv}, now() + make_interval(secs => ${MCP_REFRESH_SEC}))`); // real time: tokens
  return { access, refresh };
}

/** Ends every token of a grant (a refresh token used twice, a revocation, a disconnection). */
export async function dropTokens(db: Db, grantId: string): Promise<void> {
  await db.execute(sql`DELETE FROM mcp_tokens WHERE grant_id = ${grantId}::uuid`);
}

/** Who an MCP request acts as: the person, the organization, whether the client may write. */
export interface McpPrincipal {
  userId: string;
  orgId: string;
  grantId: string;
  write: boolean;
}

/**
 * The check of every MCP request: an access token that exists, has not expired and was issued for the person's
 * password as it is now, on a grant that still holds (grantState). Marks the grant as used (at most once a minute).
 */
export async function mcpPrincipal(db: Db, token: string): Promise<McpPrincipal | null> {
  if (!token || token.length > 200) return null;
  const rows = await db.execute(sql`
    SELECT grant_id, pv FROM mcp_tokens
    WHERE hash = ${hashSecret(token)} AND kind = 'access' AND expires_at > now()`); // real time: tokens
  const t = rows.rows[0] as { grant_id: string; pv: string } | undefined;
  if (!t) return null;
  const grant = await grantState(db, t.grant_id);
  if (!grant || grant.pv !== t.pv) return null;
  // real time: when a client was last used, for the lists in Security and Organization settings.
  await db.execute(sql`UPDATE mcp_grants SET last_used_at = now() WHERE id = ${grant.grantId}::uuid AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute')`); // real time: last use
  return { userId: grant.userId, orgId: grant.orgId, grantId: grant.grantId, write: grant.write };
}

/** Removes what has expired: requests, codes, tokens, and registrations nobody connected. */
export async function cleanupMcp(db: Db): Promise<number> {
  let n = 0;
  for (const q of [
    sql`DELETE FROM mcp_requests WHERE expires_at < now()`, // real time: links
    sql`DELETE FROM mcp_codes WHERE expires_at < now()`, // real time: codes
    sql`DELETE FROM mcp_tokens WHERE expires_at < now()`, // real time: tokens
    sql`DELETE FROM mcp_clients c WHERE c.expires_at < now() AND NOT EXISTS (SELECT 1 FROM mcp_grants g WHERE g.client_id = c.id)`, // real time: registrations
  ]) {
    const r = await db.execute(q);
    n += r.rowCount ?? 0;
  }
  return n;
}
