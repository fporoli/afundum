import { Body, Controller, Delete, Get, Param, Post, Put, Query, Req } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { DbService, type Db } from './db.service';
import { callerUserId, canManageItem, isOrgMember } from './access';
import type { AuthenticatedRequest } from './jwt.guard';
import { absence_blocks } from './db/schema';
import { AuditService } from './audit.service';
import { VersionsService } from './versions.service';
import { NotificationsService } from './notifications.service';
import { absenceNeedsApproval, resolveAbsenceTypes } from './absence-types';
import { blocksFor, blocksWithPeople, editsAllBlocks, mayEditBlock, parseBlock, strictestMode, targetInOrg } from './absence-blocks';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Vacation blocks (absence-blocks.ts): HR sets any, a department's leader, a team's or a project's manager theirs.
 * Everyone sees the blocks that reach them (calendar, absence request); HR all.
 */
@Controller()
export class AbsenceBlocksController {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly versions: VersionsService,
    private readonly notifications?: NotificationsService,
  ) {}

  /** The blocks overlapping [from, to] the caller sees, each with `editable` and `reachesMe`, and what they may set. */
  @Get('organizations/:orgId/absence-blocks')
  async list(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest, @Query('from') from?: string, @Query('to') to?: string) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true, blocks: [], targets: emptyTargets() };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await isOrgMember(db, orgId, callerId))) return { ok: false, error: 'forbidden', blocks: [], targets: emptyTargets() };
    const start = from && DATE.test(from) ? from : '0001-01-01';
    const end = to && DATE.test(to) ? to : '9999-12-31';
    const hr = await editsAllBlocks(db, orgId, callerId);
    const blocks = [];
    for (const b of await blocksWithPeople(db, orgId, start, end, [callerId])) {
      const editable = await mayEditBlock(db, orgId, callerId, b, hr);
      const reachesMe = b.user_ids.length > 0;
      if (hr || editable || reachesMe) blocks.push({ ...withoutPeople(b), editable, reachesMe });
    }
    return { ok: true, blocks, targets: await this.targets(db, orgId, callerId, hr) };
  }

  /** The blocks that reach the caller in [from, to] for an absence of `type` (none for a type without approval). */
  @Get('organizations/:orgId/absence-blocks/check')
  async check(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest, @Query('from') from?: string, @Query('to') to?: string, @Query('type') type?: string) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true, blocks: [], mode: null };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await isOrgMember(db, orgId, callerId))) return { ok: false, error: 'forbidden', blocks: [], mode: null };
    if (!from || !to || !DATE.test(from) || !DATE.test(to) || to < from) return { ok: true, blocks: [], mode: null };
    const types = await resolveAbsenceTypes(db, orgId);
    if (type && Object.hasOwn(types, type) && !absenceNeedsApproval(types, type)) return { ok: true, blocks: [], mode: null };
    const blocks = await blocksFor(db, orgId, callerId, from, to);
    return { ok: true, blocks, mode: strictestMode(blocks) };
  }

  @Post('organizations/:orgId/absence-blocks')
  async create(@Param('orgId') orgId: string, @Body() body: Record<string, unknown>, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await isOrgMember(db, orgId, callerId))) return { ok: false, error: 'forbidden' };
    const parsed = parseBlock(body ?? {});
    if (!parsed.ok) return parsed;
    if (!(await targetInOrg(db, orgId, parsed.value))) return { ok: false, error: 'not-found' };
    if (!(await mayEditBlock(db, orgId, callerId, parsed.value))) return { ok: false, error: 'forbidden' };
    const values = { organization_id: orgId, ...parsed.value, created_by_user_id: callerId };
    const [created] = await db.insert(absence_blocks).values(values).returning({ id: absence_blocks.id });
    void this.versions.record('absence_blocks', created.id, 'insert', callerId, { id: created.id, ...values }).catch(() => {});
    void this.audit.record(orgId, callerId, 'absence-block.create', 'absence_block', created.id).catch(() => {});
    void this.changed(db, orgId, created.id);
    return { ok: true, id: created.id };
  }

  @Put('organizations/:orgId/absence-blocks/:id')
  async update(@Param('orgId') orgId: string, @Param('id') id: string, @Body() body: Record<string, unknown>, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await isOrgMember(db, orgId, callerId))) return { ok: false, error: 'forbidden' };
    const existing = await this.find(db, orgId, id);
    if (!existing) return { ok: false, error: 'not-found' };
    const parsed = parseBlock(body ?? {});
    if (!parsed.ok) return parsed;
    if (!(await targetInOrg(db, orgId, parsed.value))) return { ok: false, error: 'not-found' };
    // The caller must manage both what the block was for and what it is for now.
    if (!(await mayEditBlock(db, orgId, callerId, existing)) || !(await mayEditBlock(db, orgId, callerId, parsed.value))) return { ok: false, error: 'forbidden' };
    await db.update(absence_blocks).set(parsed.value).where(and(eq(absence_blocks.id, id), eq(absence_blocks.organization_id, orgId)));
    void this.versions.record('absence_blocks', id, 'update_delta', callerId, parsed.value).catch(() => {});
    void this.audit.record(orgId, callerId, 'absence-block.update', 'absence_block', id).catch(() => {});
    void this.changed(db, orgId, id);
    return { ok: true };
  }

  @Delete('organizations/:orgId/absence-blocks/:id')
  async remove(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await isOrgMember(db, orgId, callerId))) return { ok: false, error: 'forbidden' };
    const existing = await this.find(db, orgId, id);
    if (!existing) return { ok: false, error: 'not-found' };
    if (!(await mayEditBlock(db, orgId, callerId, existing))) return { ok: false, error: 'forbidden' };
    await db.delete(absence_blocks).where(and(eq(absence_blocks.id, id), eq(absence_blocks.organization_id, orgId)));
    void this.versions.record('absence_blocks', id, 'delete', callerId, existing).catch(() => {});
    void this.audit.record(orgId, callerId, 'absence-block.delete', 'absence_block', id).catch(() => {});
    void this.changed(db, orgId, id);
    return { ok: true };
  }

  private async find(db: Db, orgId: string, id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const [row] = await db.select().from(absence_blocks).where(and(eq(absence_blocks.id, id), eq(absence_blocks.organization_id, orgId)));
    return row ?? null;
  }

  /** What the caller may set a block for: the organization (HR), departments they lead, teams and projects they manage. */
  private async targets(db: Db, orgId: string, callerId: string, hr: boolean) {
    const manageAll = hr || (await canManageItem(db, orgId, callerId, []));
    const manageOwn = manageAll || (await canManageItem(db, orgId, callerId, [callerId]));
    const departments = await db.execute(sql`SELECT id, name FROM departments WHERE organization_id = ${orgId}::uuid AND is_active
      ${hr ? sql`` : sql`AND leader_user_id = ${callerId}::uuid`} ORDER BY sort_order, name`);
    const teams = manageOwn
      ? await db.execute(sql`SELECT id, name FROM teams WHERE organization_id = ${orgId}::uuid ${manageAll ? sql`` : sql`AND lead_user_id = ${callerId}::uuid`} ORDER BY name`)
      : { rows: [] };
    const projects = manageOwn
      ? await db.execute(sql`SELECT id, name FROM projects WHERE organization_id = ${orgId}::uuid ${manageAll ? sql`` : sql`AND owner_user_id = ${callerId}::uuid`} ORDER BY name`)
      : { rows: [] };
    return { organization: hr, departments: departments.rows, teams: teams.rows, projects: projects.rows };
  }

  /** Open calendars and request forms load again (only the id goes out). */
  private async changed(db: Db, orgId: string, id: string) {
    if (!this.notifications) return;
    const rows = await db.execute(sql`SELECT user_id FROM organization_memberships WHERE organization_id = ${orgId}::uuid AND status = 'active'`).catch(() => ({ rows: [] }));
    this.notifications.changed((rows.rows as { user_id: string }[]).map((r) => r.user_id), 'absence_blocks', id);
  }
}

function emptyTargets() {
  return { organization: false, departments: [], teams: [], projects: [] };
}

function withoutPeople<T extends { user_ids: string[] }>(b: T): Omit<T, 'user_ids'> {
  const { user_ids: _ignored, ...rest } = b;
  return rest;
}
