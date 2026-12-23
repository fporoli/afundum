import { Body, Controller, Delete, Get, Param, Put, Req } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { OPERATOR_ORG_ID } from '@apensum/shared/operator';
import { DbService } from './db.service';
import { organizations } from './db/schema';
import { callerUserId, isOrgMember, isOrgOwner } from './access';
import type { AuthenticatedRequest } from './jwt.guard';
import { AuditService } from './audit.service';
import { VersionsService } from './versions.service';
import { mcpLevelOf, mcpMaxLevel, type McpLevel } from './mcp-oauth';
import { apiAddress, mcpResource } from './mcp-oauth';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A connection as the lists show it. */
interface GrantRow {
  id: string;
  client: string;
  user_id: string;
  user_name: string | null;
  organization_id: string;
  organization_name: string;
  write: boolean;
  last_used_at: string | null;
}

const shown = (r: GrantRow, withPerson: boolean) => ({
  id: r.id,
  client: r.client,
  organizationId: r.organization_id,
  organization: r.organization_name,
  write: r.write,
  lastUsedAt: r.last_used_at,
  ...(withPerson ? { userId: r.user_id, person: r.user_name ?? '' } : {}),
});

/**
 * KI-Clients (MCP): the organization's switch (`settings.mcp`: off, read, write; only an owner changes it, since it lets
 * the organization's data go to AI services the people choose) and the connections (docs/dev/AI.md "MCP"). Every
 * member sees the switch and their own connections; an owner sees and ends everyone's. Switching off ends every
 * connection; going down to reading takes writing back from them.
 */
@Controller()
export class McpController {
  constructor(private readonly db: DbService, private readonly audit: AuditService, private readonly versions: VersionsService) {}

  @Get('organizations/:orgId/mcp')
  async get(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true, level: null, max: null, owner: false, connections: [] };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await isOrgMember(db, orgId, callerId))) return { ok: true, level: null, max: null, owner: false, connections: [] };
    const owner = orgId !== OPERATOR_ORG_ID && (await isOrgOwner(db, orgId, callerId));
    const [org] = await db.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, orgId));
    const rows = await this.grants(sql`g.organization_id = ${orgId}::uuid ${owner ? sql`` : sql`AND g.user_id = ${callerId}::uuid`}`);
    return {
      ok: true,
      level: orgId === OPERATOR_ORG_ID ? null : mcpLevelOf(org?.settings),
      max: orgId === OPERATOR_ORG_ID ? null : mcpMaxLevel(),
      owner,
      server: mcpResource(apiAddress(req.headers ?? {}).apiBase),
      connections: rows.map((r) => shown(r, owner)),
    };
  }

  @Put('organizations/:orgId/mcp')
  async set(@Param('orgId') orgId: string, @Body() body: { level?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };
    if (orgId === OPERATOR_ORG_ID || !(await isOrgOwner(db, orgId, callerId))) return { ok: false, error: 'forbidden' };
    const wanted = body?.level;
    if (wanted !== 'off' && wanted !== 'read' && wanted !== 'write') return { ok: false, error: 'invalid-level' };
    const level: McpLevel | null = wanted === 'off' ? null : wanted;
    const max = mcpMaxLevel();
    if (level && (!max || (level === 'write' && max !== 'write'))) return { ok: false, error: 'mcp-level-not-offered' };
    const settings = level
      ? sql`${organizations.settings} || ${JSON.stringify({ mcp: level })}::jsonb`
      : sql`${organizations.settings} - 'mcp'`;
    const updated = await db.update(organizations).set({ settings }).where(eq(organizations.id, orgId)).returning({ id: organizations.id });
    if (updated.length === 0) return { ok: false, error: 'not-found' };
    if (!level) await db.execute(sql`DELETE FROM mcp_grants WHERE organization_id = ${orgId}::uuid`);
    else if (level === 'read') await db.execute(sql`UPDATE mcp_grants SET write = false WHERE organization_id = ${orgId}::uuid AND write`);
    void this.audit.record(orgId, callerId, 'organization.mcp', 'organization', orgId, { level: wanted }).catch(() => {});
    void this.versions.record('organizations', orgId, 'update_delta', callerId, { settings: { mcp: level } }).catch(() => {});
    return { ok: true, level };
  }

  /** Ends a connection: the person's own, or any of the organization's for an owner. */
  @Delete('organizations/:orgId/mcp/connections/:id')
  async drop(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };
    if (!UUID.test(id) || !(await isOrgMember(db, orgId, callerId))) return { ok: false, error: 'not-found' };
    const owner = await isOrgOwner(db, orgId, callerId);
    const removed = await db.execute(sql`
      DELETE FROM mcp_grants WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid ${owner ? sql`` : sql`AND user_id = ${callerId}::uuid`}
      RETURNING id`);
    if (!removed.rowCount) return { ok: false, error: 'not-found' };
    void this.audit.record(orgId, callerId, 'mcp.disconnected', 'mcp_grant', id, {}).catch(() => {});
    return { ok: true };
  }

  /** The caller's own connections, in every organization (Security). */
  @Get('me/mcp-connections')
  async mine(@Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true, connections: [] };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: true, connections: [] };
    const rows = await this.grants(sql`g.user_id = ${callerId}::uuid`);
    return { ok: true, connections: rows.map((r) => shown(r, false)) };
  }

  @Delete('me/mcp-connections/:id')
  async dropMine(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };
    if (!UUID.test(id)) return { ok: false, error: 'not-found' };
    const removed = await db.execute(sql`DELETE FROM mcp_grants WHERE id = ${id}::uuid AND user_id = ${callerId}::uuid RETURNING organization_id`);
    const row = removed.rows[0] as { organization_id: string } | undefined;
    if (!row) return { ok: false, error: 'not-found' };
    void this.audit.record(row.organization_id, callerId, 'mcp.disconnected', 'mcp_grant', id, {}).catch(() => {});
    return { ok: true };
  }

  private async grants(where: ReturnType<typeof sql>): Promise<GrantRow[]> {
    const rows = await this.db.getDb()!.execute(sql`
      SELECT g.id, c.name AS client, g.user_id, u.display_name AS user_name, g.organization_id, o.name AS organization_name, g.write, to_jsonb(g.last_used_at) #>> '{}' AS last_used_at
      FROM mcp_grants g JOIN mcp_clients c ON c.id = g.client_id JOIN organizations o ON o.id = g.organization_id LEFT JOIN users u ON u.id = g.user_id
      WHERE ${where} ORDER BY g.last_used_at DESC NULLS LAST, c.name`);
    return rows.rows as unknown as GrantRow[];
  }
}
