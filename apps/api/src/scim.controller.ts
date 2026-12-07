import { seatLimit, seatState, seatsFit } from './seats';
import { Body, Controller, Delete, Get, Optional, Param, Patch, Post, Put, Query, Req, Res } from '@nestjs/common';
import { CoreEventsService } from './core-events.service';
import type { Request, Response } from 'express';
import { sql } from 'drizzle-orm';
import { timingSafeEqual } from 'node:crypto';
import { callerUserId, can, forgetAccess } from './access';
import { AuditService } from './audit.service';
import { isValidEmail } from './auth.controller';
import { clock, sqlNow, sqlToday } from './clock';
import { DbService, runInOrg, type Db } from './db.service';
import { orgRoleIdByName } from './role-templates';
import { Public, type AuthenticatedRequest } from './jwt.guard';
import { publicApiRoot } from './news-newsletter';
import {
  SCIM_CONTENT_TYPE, SCIM_CORE_USER_SCHEMA, SCIM_ENTERPRISE_USER_SCHEMA, SCIM_LIST_SCHEMA,
  generateScimToken, hashScimToken, parseScimFilter, parseScimPatchBody, parseScimUserBody, scimError, toScimUser,
  type ParsedScimUserInput, type ScimUserRecord,
} from './scim';
import { forgetSessions } from './session-state';
import { VersionsService } from './versions.service';
import { PRODUCT } from '@apensum/shared/product';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Organization-scoped SCIM 2.0 (RFC 7643/7644) provisioning for Microsoft Entra ID / Okta plus JWT-authenticated
 * management of scoped SCIM bearer tokens under Organization settings.
 * - Protocol endpoints (`/scim/v2/...`) are `@Public()` to JwtAuthGuard and validate a per-organization SHA-256
 *   bearer token (`scim_tokens`, shown once on creation).
 * - Provisioned memberships default to `member` (never admin/owner). Deactivating (`active: false` or `DELETE`) sets
 *   `organization_memberships.status = 'suspended'`, `is_active = false`, sets `exit_at` if open, and revokes sessions.
 */
@Controller('organizations/:orgId/scim')
export class ScimController {
  constructor(
    private readonly dbService: DbService,
    private readonly audit: AuditService,
    private readonly versions: VersionsService,
    @Optional() private readonly events?: CoreEventsService,
  ) {}

  // ------------------------------------------------------------------ Admin management (JWT + nav.orgSettings)

  @Get('tokens')
  async listTokens(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    if (!UUID.test(orgId)) return { ok: false, error: 'not-found' };
    return (await runInOrg(this.dbService, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId || !(await can(tx, orgId, callerId, 'nav.orgSettings', 'see'))) return { ok: false, error: 'forbidden' };
      const rows = await tx.execute(sql`SELECT id, name, token_prefix, created_at::text AS created_at,
        last_used_at::text AS last_used_at, revoked_at::text AS revoked_at
        FROM scim_tokens WHERE organization_id = ${orgId}::uuid ORDER BY created_at DESC LIMIT 50`);
      const tokens = (rows.rows as { id: string; name: string; token_prefix: string; created_at: string; last_used_at: string | null; revoked_at: string | null }[]).map((r) => ({
        id: r.id, name: r.name, prefix: r.token_prefix, createdAt: r.created_at, lastUsedAt: r.last_used_at, revokedAt: r.revoked_at,
      }));
      return {
        ok: true,
        baseUrl: `${publicApiRoot(req as unknown as Request)}/organizations/${orgId}/scim/v2`,
        editable: await can(tx, orgId, callerId, 'nav.orgSettings', 'edit'),
        tokens,
      };
    })) ?? { ok: true, offline: true, tokens: [] };
  }

  @Post('tokens')
  async createToken(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest, @Body() body: { name?: unknown }) {
    if (!UUID.test(orgId)) return { ok: false, error: 'not-found' };
    const result = await runInOrg(this.dbService, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId || !(await can(tx, orgId, callerId, 'nav.orgSettings', 'edit'))) return { ok: false as const, error: 'forbidden' };
      const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 100) : '';
      if (!name) return { ok: false as const, error: 'scim-token-name-required' };
      const { token, hash, prefix } = generateScimToken();
      const row = (await tx.execute(sql`INSERT INTO scim_tokens (organization_id, name, token_hash, token_prefix, created_by_user_id, created_at)
        VALUES (${orgId}::uuid, ${name}, ${hash}, ${prefix}, ${callerId}::uuid, now()) -- real time: a token's life
        RETURNING id, created_at::text AS created_at`)).rows[0] as { id: string; created_at: string };
      return { ok: true as const, callerId, name, token, prefix, row };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.audit.record(orgId, result.callerId, 'scim.token.create', 'scim_tokens', result.row.id, { name: result.name }).catch(() => {});
    return {
      ok: true,
      token: result.token,
      record: { id: result.row.id, name: result.name, prefix: result.prefix, createdAt: result.row.created_at, lastUsedAt: null, revokedAt: null },
    };
  }

  @Delete('tokens/:tokenId')
  async revokeToken(@Param('orgId') orgId: string, @Param('tokenId') tokenId: string, @Req() req: AuthenticatedRequest) {
    if (!UUID.test(orgId) || !UUID.test(tokenId)) return { ok: false, error: 'not-found' };
    const result = await runInOrg(this.dbService, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId || !(await can(tx, orgId, callerId, 'nav.orgSettings', 'edit'))) return { ok: false as const, error: 'forbidden' };
      const res = await tx.execute(sql`UPDATE scim_tokens SET revoked_at = now() -- real time: a token's life
        WHERE id = ${tokenId}::uuid AND organization_id = ${orgId}::uuid AND revoked_at IS NULL RETURNING id`);
      if (!res.rows.length) return { ok: false as const, error: 'not-found' };
      return { ok: true as const, callerId };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.audit.record(orgId, result.callerId, 'scim.token.revoke', 'scim_tokens', tokenId).catch(() => {});
    return { ok: true };
  }

  // ------------------------------------------------------------------ SCIM 2.0 Bearer Auth

  private async authScim(orgId: string, req: Request, res: Response): Promise<{ db: Db; tokenId: string } | null> {
    const db = this.dbService.getDb();
    if (!db || !UUID.test(orgId)) {
      res.status(404).set('Content-Type', SCIM_CONTENT_TYPE).json(scimError(404, 'Organization not found'));
      return null;
    }
    const header = req.headers?.authorization;
    const raw = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!raw) {
      res.status(401).set('Content-Type', SCIM_CONTENT_TYPE).json(scimError(401, 'Missing bearer token'));
      return null;
    }
    const hash = hashScimToken(raw);
    const match = await runInOrg(this.dbService, orgId, async (tx) => {
      const rows = (await tx.execute(sql`SELECT id, token_hash FROM scim_tokens
        WHERE organization_id = ${orgId}::uuid AND token_hash = ${hash} AND revoked_at IS NULL LIMIT 1`)).rows as { id: string; token_hash: string }[];
      return rows[0] ?? null;
    });
    if (!match || Buffer.byteLength(match.token_hash) !== Buffer.byteLength(hash)
      || !timingSafeEqual(Buffer.from(match.token_hash), Buffer.from(hash))) {
      res.status(401).set('Content-Type', SCIM_CONTENT_TYPE).json(scimError(401, 'Invalid or revoked SCIM token'));
      return null;
    }
    void runInOrg(this.dbService, orgId, (tx) =>
      tx.execute(sql`UPDATE scim_tokens SET last_used_at = now() WHERE id = ${match.id}::uuid`), // real time: a token's use
    ).catch(() => {});
    return { db, tokenId: match.id };
  }

  private scimBase(req: Request, orgId: string): string {
    return `${publicApiRoot(req)}/organizations/${orgId}/scim/v2`;
  }

  private sendScim(res: Response, status: number, body: unknown) {
    res.status(status).set('Content-Type', SCIM_CONTENT_TYPE).json(body);
  }

  // ------------------------------------------------------------------ Discovery endpoints

  @Public()
  @Get('v2/ServiceProviderConfig')
  async serviceProviderConfig(@Param('orgId') orgId: string, @Req() req: Request, @Res() res: Response) {
    if (!(await this.authScim(orgId, req, res))) return;
    this.sendScim(res, 200, {
      schemas: ['urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig'],
      patch: { supported: true },
      bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
      filter: { supported: true, maxResults: 200 },
      changePassword: { supported: false },
      sort: { supported: false },
      etag: { supported: false },
      authenticationSchemes: [{ type: 'oauthbearertoken', name: 'OAuth Bearer Token', description: 'Organization-scoped SCIM Bearer Token' }],
    });
  }

  @Public()
  @Get('v2/ResourceTypes')
  async resourceTypes(@Param('orgId') orgId: string, @Req() req: Request, @Res() res: Response) {
    if (!(await this.authScim(orgId, req, res))) return;
    const base = this.scimBase(req, orgId);
    this.sendScim(res, 200, {
      schemas: [SCIM_LIST_SCHEMA],
      totalResults: 1,
      itemsPerPage: 1,
      startIndex: 1,
      Resources: [{
        schemas: ['urn:ietf:params:scim:schemas:core:2.0:ResourceType'],
        id: 'User',
        name: 'User',
        endpoint: '/Users',
        schema: SCIM_CORE_USER_SCHEMA,
        schemaExtensions: [{ schema: SCIM_ENTERPRISE_USER_SCHEMA, required: false }],
        meta: { resourceType: 'ResourceType', location: `${base}/ResourceTypes/User` },
      }],
    });
  }

  @Public()
  @Get('v2/Schemas')
  async schemas(@Param('orgId') orgId: string, @Req() req: Request, @Res() res: Response) {
    if (!(await this.authScim(orgId, req, res))) return;
    this.sendScim(res, 200, {
      schemas: [SCIM_LIST_SCHEMA],
      totalResults: 2,
      itemsPerPage: 2,
      startIndex: 1,
      Resources: [
        { id: SCIM_CORE_USER_SCHEMA, name: 'User', description: 'Core User Account' },
        { id: SCIM_ENTERPRISE_USER_SCHEMA, name: 'EnterpriseUser', description: 'Enterprise User Extension' },
      ],
    });
  }

  // ------------------------------------------------------------------ User queries & mutations

  private async loadUsers(db: Db, orgId: string, opts: { userId?: string; filter?: { field: 'email' | 'externalId'; value: string } | null; startIndex?: number; count?: number }) {
    const conds = [sql`m.organization_id = ${orgId}::uuid`];
    if (opts.userId) conds.push(sql`u.id = ${opts.userId}::uuid`);
    if (opts.filter?.field === 'email') conds.push(sql`lower(u.email) = ${opts.filter.value}`);
    if (opts.filter?.field === 'externalId') conds.push(sql`m.scim_external_id = ${opts.filter.value}`);
    const limit = Math.max(1, Math.min(200, opts.count ?? 100));
    const offset = Math.max(0, (opts.startIndex ?? 1) - 1);
    const where = sql.join(conds, sql` AND `);

    const rows = (await db.execute(sql`
      SELECT u.id AS user_id, u.email, coalesce(nullif(u.display_name, ''), u.email) AS display_name,
        u.first_name, u.last_name, (m.status = 'active' AND m.is_active) AS active,
        m.scim_external_id AS external_id, d.name AS department_name,
        a.manager_user_id, coalesce(nullif(mu.display_name, ''), mu.email) AS manager_display_name
      FROM organization_memberships m
      JOIN users u ON u.id = m.user_id
      LEFT JOIN (
        SELECT DISTINCT ON (ea.user_id) ea.user_id, ea.department_id, ea.manager_user_id
        FROM employee_assignments ea
        WHERE ea.organization_id = ${orgId}::uuid AND ea.valid_from <= ${sqlToday(orgId)}
        ORDER BY ea.user_id, ea.valid_from DESC
      ) a ON a.user_id = u.id
      LEFT JOIN departments d ON d.id = a.department_id
      LEFT JOIN users mu ON mu.id = a.manager_user_id
      WHERE ${where}
      ORDER BY lower(u.email)
      LIMIT ${limit} OFFSET ${offset}
    `)).rows as Record<string, unknown>[];

    return rows.map((r): ScimUserRecord => ({
      userId: String(r.user_id),
      email: String(r.email),
      displayName: String(r.display_name),
      firstName: (r.first_name as string | null) ?? null,
      lastName: (r.last_name as string | null) ?? null,
      active: Boolean(r.active),
      externalId: (r.external_id as string | null) ?? null,
      departmentName: (r.department_name as string | null) ?? null,
      managerUserId: (r.manager_user_id as string | null) ?? null,
      managerDisplayName: (r.manager_display_name as string | null) ?? null,
    }));
  }

  @Public()
  @Get('v2/Users')
  async listUsers(@Param('orgId') orgId: string, @Req() req: Request, @Res() res: Response,
    @Query('filter') filterRaw?: string, @Query('startIndex') startRaw?: string, @Query('count') countRaw?: string) {
    const auth = await this.authScim(orgId, req, res);
    if (!auth) return;
    const filter = filterRaw ? parseScimFilter(filterRaw) : null;
    if (filterRaw && !filter) {
      this.sendScim(res, 400, scimError(400, 'Unsupported SCIM filter (only userName eq, emails.value eq, externalId eq supported)', 'invalidFilter'));
      return;
    }
    const startIndex = Math.max(1, Number(startRaw) || 1);
    const count = Math.max(1, Math.min(200, Number(countRaw) || 100));
    const list = await this.loadUsers(auth.db, orgId, { filter, startIndex, count });
    const base = this.scimBase(req, orgId);
    this.sendScim(res, 200, {
      schemas: [SCIM_LIST_SCHEMA],
      totalResults: list.length,
      startIndex,
      itemsPerPage: list.length,
      Resources: list.map((u) => toScimUser(u, base)),
    });
  }

  @Public()
  @Get('v2/Users/:id')
  async getUser(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: Request, @Res() res: Response) {
    const auth = await this.authScim(orgId, req, res);
    if (!auth) return;
    if (!UUID.test(id)) { this.sendScim(res, 404, scimError(404, 'User not found')); return; }
    const [found] = await this.loadUsers(auth.db, orgId, { userId: id });
    if (!found) { this.sendScim(res, 404, scimError(404, 'User not found')); return; }
    this.sendScim(res, 200, toScimUser(found, this.scimBase(req, orgId)));
  }

  private async applyOrgAssignment(db: Db, orgId: string, userId: string, delta: ParsedScimUserInput) {
    if (delta.department === undefined && delta.managerValue === undefined) return;
    const today = clock.now().toISOString().slice(0, 10);
    const [current] = (await db.execute(sql`SELECT id, valid_from::text AS valid_from, department_id, manager_user_id
      FROM employee_assignments WHERE organization_id = ${orgId}::uuid AND user_id = ${userId}::uuid AND valid_from <= ${today}::date
      ORDER BY valid_from DESC LIMIT 1`)).rows as { id: string; valid_from: string; department_id: string | null; manager_user_id: string | null }[];

    let deptId = current?.department_id ?? null;
    if (delta.department !== undefined) {
      if (!delta.department) deptId = null;
      else {
        const [d] = (await db.execute(sql`SELECT id FROM departments WHERE organization_id = ${orgId}::uuid AND lower(name) = lower(${delta.department}) LIMIT 1`)).rows as { id: string }[];
        if (d) deptId = d.id;
      }
    }

    let managerId = current?.manager_user_id ?? null;
    if (delta.managerValue !== undefined) {
      if (!delta.managerValue) managerId = null;
      else {
        const val = delta.managerValue;
        const [m] = (await db.execute(sql`SELECT user_id FROM organization_memberships WHERE organization_id = ${orgId}::uuid
          AND (scim_external_id = ${val} ${UUID.test(val) ? sql`OR user_id = ${val}::uuid` : sql``}) LIMIT 1`)).rows as { user_id: string }[];
        if (m && m.user_id !== userId) managerId = m.user_id;
      }
    }

    if (current && current.valid_from === today) {
      await db.execute(sql`UPDATE employee_assignments SET department_id = ${deptId}, manager_user_id = ${managerId} WHERE id = ${current.id}::uuid`);
    } else if (current || deptId || managerId) {
      await db.execute(sql`INSERT INTO employee_assignments (organization_id, user_id, valid_from, department_id, manager_user_id)
        VALUES (${orgId}::uuid, ${userId}::uuid, ${today}::date, ${deptId}, ${managerId})
        ON CONFLICT (organization_id, user_id, valid_from) DO UPDATE SET department_id = EXCLUDED.department_id, manager_user_id = EXCLUDED.manager_user_id`);
    }
  }

  @Public()
  @Post('v2/Users')
  async createUser(@Param('orgId') orgId: string, @Req() req: Request, @Res() res: Response, @Body() body: unknown) {
    const auth = await this.authScim(orgId, req, res);
    if (!auth) return;
    const input = parseScimUserBody(body);
    if (!input?.email || !isValidEmail(input.email)) {
      this.sendScim(res, 400, scimError(400, 'userName or primary email must be a valid e-mail address', 'invalidValue'));
      return;
    }

    const email = input.email;
    const active = input.active !== false;
    const displayName = input.displayName || [input.firstName, input.lastName].filter(Boolean).join(' ').trim() || email.split('@')[0];

    if (active && (await this.seatsFull(auth.db, orgId, { email }))) {
      this.sendScim(res, 403, scimError(403, `This organization's free test allows ${seatLimit()} active people; order a license in ${PRODUCT.name} (Organization settings -> Modules).`));
      return;
    }
    const createdId = await auth.db.transaction(async (tx) => {
      let [user] = (await tx.execute(sql`SELECT id FROM users WHERE lower(email) = ${email} LIMIT 1`)).rows as { id: string }[];
      if (!user) {
        const ins = await tx.execute(sql`
          INSERT INTO users (email, display_name, first_name, last_name, email_verified_at)
          VALUES (${email}, ${displayName}, ${input.firstName ?? null}, ${input.lastName ?? null}, ${sqlNow()})
          RETURNING id`);
        user = ins.rows[0] as { id: string };
      } else {
        const otherOrgs = await tx.execute(sql`SELECT 1 FROM organization_memberships WHERE user_id = ${user.id}::uuid AND organization_id <> ${orgId}::uuid AND status = 'active' LIMIT 1`);
        if (!otherOrgs.rows.length) {
          await tx.execute(sql`UPDATE users SET display_name = ${displayName},
            first_name = COALESCE(${input.firstName ?? null}, first_name),
            last_name = COALESCE(${input.lastName ?? null}, last_name)
            WHERE id = ${user.id}::uuid`);
        }
      }

      const [existingMem] = (await tx.execute(sql`SELECT id FROM organization_memberships WHERE organization_id = ${orgId}::uuid AND user_id = ${user.id}::uuid`)).rows as { id: string }[];
      if (existingMem) {
        await tx.execute(sql`UPDATE organization_memberships SET status = ${active ? 'active' : 'suspended'}::membership_status,
          is_active = ${active}, scim_external_id = COALESCE(${input.externalId ?? null}, scim_external_id),
          exit_at = ${active ? null : sqlNow()} WHERE id = ${existingMem.id}::uuid`);
      } else {
        const [mem] = (await tx.execute(sql`
          INSERT INTO organization_memberships (organization_id, user_id, status, is_active, scim_external_id, joined_at, exit_at)
          VALUES (${orgId}::uuid, ${user.id}::uuid, ${active ? 'active' : 'suspended'}::membership_status, ${active}, ${input.externalId ?? null}, ${sqlNow()}, ${active ? null : sqlNow()})
          RETURNING id`)).rows as { id: string }[];
        const memberRoleId = await orgRoleIdByName(tx as unknown as Db, orgId, 'member');
        if (memberRoleId) {
          await tx.execute(sql`INSERT INTO membership_roles (membership_id, role_id, granted_at)
            VALUES (${mem.id}::uuid, ${memberRoleId}::uuid, ${sqlNow()}) ON CONFLICT DO NOTHING`);
        }
        if (active) await this.events?.emit(tx as unknown as Db, { type: 'member.joined', organizationId: orgId, recordId: mem.id, userId: user.id, actorUserId: null });
      }
      await this.applyOrgAssignment(tx as unknown as Db, orgId, user.id, input);
      return user.id;
    });

    forgetAccess();
    if (!active) forgetSessions(createdId);
    void this.audit.record(orgId, null, 'scim.user.create', 'users', createdId, { email, active }).catch(() => {});
    void this.versions.record('organization_memberships', createdId, 'insert', null, { scim: true, active }).catch(() => {});
    const [record] = await this.loadUsers(auth.db, orgId, { userId: createdId });
    this.sendScim(res, 201, toScimUser(record, this.scimBase(req, orgId)));
  }

  /**
   * Whether making this person active would go beyond a hosted instance's free test (seats.ts): not when they are
   * active in the organization already.
   */
  private async seatsFull(db: Db, orgId: string, who: { email?: string; userId?: string }): Promise<boolean> {
    if (seatLimit() === null) return false;
    const rows = (await db.execute(sql`
      SELECT m.status::text AS status FROM organization_memberships m JOIN users u ON u.id = m.user_id
      WHERE m.organization_id = ${orgId}::uuid AND ${who.userId ? sql`u.id = ${who.userId}::uuid` : sql`lower(u.email) = ${who.email ?? ''}`}`)).rows as { status: string }[];
    if (rows[0]?.status === 'active') return false;
    return !seatsFit(await seatState(db, orgId), 1);
  }

  private async updateUserDelta(db: Db, orgId: string, userId: string, delta: ParsedScimUserInput): Promise<ScimUserRecord | null> {
    const [current] = await this.loadUsers(db, orgId, { userId });
    if (!current) return null;

    await db.transaction(async (tx) => {
      const otherOrgs = await tx.execute(sql`SELECT 1 FROM organization_memberships WHERE user_id = ${userId}::uuid AND organization_id <> ${orgId}::uuid AND status = 'active' LIMIT 1`);
      if (!otherOrgs.rows.length) {
        const nextFirst = delta.firstName !== undefined ? delta.firstName : current.firstName;
        const nextLast = delta.lastName !== undefined ? delta.lastName : current.lastName;
        const nextDisplay = delta.displayName ?? (delta.firstName !== undefined || delta.lastName !== undefined ? [nextFirst, nextLast].filter(Boolean).join(' ').trim() || current.displayName : current.displayName);
        await tx.execute(sql`UPDATE users SET display_name = ${nextDisplay}, first_name = ${nextFirst}, last_name = ${nextLast} WHERE id = ${userId}::uuid`);
      }

      const nextActive = delta.active !== undefined ? delta.active : current.active;
      const nextExt = delta.externalId !== undefined ? delta.externalId : current.externalId;
      await tx.execute(sql`UPDATE organization_memberships
        SET status = ${nextActive ? 'active' : 'suspended'}::membership_status,
            is_active = ${nextActive},
            scim_external_id = ${nextExt},
            exit_at = ${nextActive ? null : sql`COALESCE(exit_at, ${sqlNow()})`}
        WHERE organization_id = ${orgId}::uuid AND user_id = ${userId}::uuid`);

      await this.applyOrgAssignment(tx as unknown as Db, orgId, userId, delta);
    });

    forgetAccess();
    if (delta.active === false) forgetSessions(userId);
    void this.audit.record(orgId, null, delta.active === false ? 'scim.user.deactivate' : 'scim.user.update', 'users', userId).catch(() => {});
    const [updated] = await this.loadUsers(db, orgId, { userId });
    return updated ?? null;
  }

  @Public()
  @Put('v2/Users/:id')
  async putUser(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: Request, @Res() res: Response, @Body() body: unknown) {
    const auth = await this.authScim(orgId, req, res);
    if (!auth) return;
    if (!UUID.test(id)) { this.sendScim(res, 404, scimError(404, 'User not found')); return; }
    const input = parseScimUserBody(body);
    if (!input) { this.sendScim(res, 400, scimError(400, 'Invalid SCIM User body', 'invalidSyntax')); return; }
    if (input.active !== false && (await this.seatsFull(auth.db, orgId, { userId: id }))) {
      this.sendScim(res, 403, scimError(403, `This organization's free test allows ${seatLimit()} active people; order a license in ${PRODUCT.name} (Organization settings -> Modules).`));
      return;
    }
    const updated = await this.updateUserDelta(auth.db, orgId, id, input);
    if (!updated) { this.sendScim(res, 404, scimError(404, 'User not found')); return; }
    this.sendScim(res, 200, toScimUser(updated, this.scimBase(req, orgId)));
  }

  @Public()
  @Patch('v2/Users/:id')
  async patchUser(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: Request, @Res() res: Response, @Body() body: unknown) {
    const auth = await this.authScim(orgId, req, res);
    if (!auth) return;
    if (!UUID.test(id)) { this.sendScim(res, 404, scimError(404, 'User not found')); return; }
    const delta = parseScimPatchBody(body);
    if (!delta) { this.sendScim(res, 400, scimError(400, 'Invalid SCIM PatchOp body', 'invalidSyntax')); return; }
    if (delta.active === true && (await this.seatsFull(auth.db, orgId, { userId: id }))) {
      this.sendScim(res, 403, scimError(403, `This organization's free test allows ${seatLimit()} active people; order a license in ${PRODUCT.name} (Organization settings -> Modules).`));
      return;
    }
    const updated = await this.updateUserDelta(auth.db, orgId, id, delta);
    if (!updated) { this.sendScim(res, 404, scimError(404, 'User not found')); return; }
    this.sendScim(res, 200, toScimUser(updated, this.scimBase(req, orgId)));
  }

  @Public()
  @Delete('v2/Users/:id')
  async deleteUser(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: Request, @Res() res: Response) {
    const auth = await this.authScim(orgId, req, res);
    if (!auth) return;
    if (!UUID.test(id)) { this.sendScim(res, 404, scimError(404, 'User not found')); return; }
    const deactivated = await this.updateUserDelta(auth.db, orgId, id, { active: false });
    if (!deactivated) { this.sendScim(res, 404, scimError(404, 'User not found')); return; }
    res.status(204).end();
  }
}
