import { Body, Controller, Get, Param, Patch, Put, Req } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { validateHomeLayout } from '@worktime3/shared/homeLayout';
import { DbService } from './db.service';
import { VersionsService } from './versions.service';
import { callerUserId, isOrgMember } from './access';
import type { AuthenticatedRequest } from './jwt.guard';
import { users, user_identities } from './db/schema';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USER_COLUMNS = { id: users.id, email: users.email, display_name: users.display_name, status: users.status, locale: users.locale, settings: users.settings };

@Controller('users')
export class UsersController {
  constructor(
    private readonly db: DbService,
    private readonly versions: VersionsService,
  ) {}

  /** Resolve the caller from the validated session token (the local user id). */
  @Get('me')
  async me(@Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const principal = req.user;
    if (!principal) return { ok: false, error: 'unauthenticated' };
    const rows =
      principal.kind === 'local'
        ? await db.select(USER_COLUMNS).from(users).where(eq(users.id, principal.sub))
        : await db
            .select(USER_COLUMNS)
            .from(users)
            .innerJoin(user_identities, eq(user_identities.user_id, users.id))
            .where(eq(user_identities.provider_user_id, principal.sub))
            .limit(1);
    if (rows.length === 0) return { ok: false, error: 'unknown-user' };
    return { ok: true, ...rows[0] };
  }

  @Put('me/home')
  async saveHomeLayout(
    @Body() body: { orgId?: unknown; layout?: unknown },
    @Req() req: AuthenticatedRequest,
  ) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };
    const orgId = typeof body?.orgId === 'string' && UUID.test(body.orgId) ? body.orgId : null;
    if (!orgId || !(await isOrgMember(db, orgId, callerId))) return { ok: false, error: 'forbidden' };
    const checked = validateHomeLayout(body?.layout);
    if (!checked.ok) return checked;

    const [row] = await db.select({ settings: users.settings }).from(users).where(eq(users.id, callerId));
    const current = (row?.settings && typeof row.settings === 'object' && !Array.isArray(row.settings))
      ? (row.settings as Record<string, unknown>)
      : {};
    const prevByOrg = (current.homeByOrg && typeof current.homeByOrg === 'object' && !Array.isArray(current.homeByOrg))
      ? { ...(current.homeByOrg as Record<string, unknown>) }
      : {};
    if (checked.layout === null) delete prevByOrg[orgId];
    else prevByOrg[orgId] = checked.layout;

    const nextSettings: Record<string, unknown> = { ...current };
    if (Object.keys(prevByOrg).length > 0) nextSettings.homeByOrg = prevByOrg;
    else delete nextSettings.homeByOrg;

    await db.update(users).set({ settings: nextSettings }).where(eq(users.id, callerId));
    void this.versions.record('users', callerId, 'update_delta', callerId, { settings: { homeByOrg: prevByOrg } }).catch(() => {});
    return { ok: true, settings: nextSettings, layout: checked.layout };
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() body: Record<string, unknown>, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    // One's own account only: it spans organizations, so no organization's admin changes it.
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unknown-user' };
    if (id !== callerId) return { ok: false, error: 'forbidden' };
    const allowed = ['display_name', 'first_name', 'middle_name', 'last_name', 'locale', 'timezone', 'settings'];
    const keys = Object.keys(body).filter((k) => allowed.includes(k));
    if (keys.length === 0) return { ok: true, noop: true };
    const patch: Partial<typeof users.$inferInsert> = {};
    for (const k of keys) (patch as Record<string, unknown>)[k] = body[k];
    if (body.settings && typeof body.settings === 'object' && !Array.isArray(body.settings)) {
      const [row] = await db.select({ settings: users.settings }).from(users).where(eq(users.id, id));
      const existing = (row?.settings && typeof row.settings === 'object' && !Array.isArray(row.settings))
        ? (row.settings as Record<string, unknown>)
        : {};
      patch.settings = { ...existing, ...(body.settings as Record<string, unknown>) };
    }
    await db.update(users).set(patch).where(eq(users.id, id));
    void this.versions.record('users', id, 'update_delta', callerId, patch).catch(() => {});
    return { ok: true };
  }
}
