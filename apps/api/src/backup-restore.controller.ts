import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { DbService, runInOrg, type Db } from './db.service';
import { type AuthenticatedRequest } from './jwt.guard';
import { callerUserId, reachesAll } from './access';
import { BackupRestoreService, RestoreRefusal } from './backup-restore.service';
import { askedIds, restoreKind, restoreKinds, type RestoreKind } from './backup-restore';

/** The kinds the caller takes back: those they may edit for everyone (their module on, its license not lapsed). */
async function kindsFor(db: Db, orgId: string, callerId: string): Promise<RestoreKind[]> {
  const kinds: RestoreKind[] = [];
  for (const k of restoreKinds()) if (await reachesAll(db, orgId, callerId, k.object, 'edit')) kinds.push(k);
  return kinds;
}

/**
 * Taking things back from the organization's loaded backup (docs/dev/BACKUP.md "Taking things back"): what is loaded,
 * what a kind holds there, what taking some back would write, and taking them back. A kind only for who may edit it for
 * everyone: a project who manages all projects, a case who handles all cases (HR), a club member the club's board.
 */
@Controller('organizations/:orgId/backup-restore')
export class BackupRestoreController {
  constructor(
    private readonly db: DbService,
    private readonly restores: BackupRestoreService,
  ) {}

  /** The kinds the caller takes back (none: the page says so), and the loaded backup (its stamp, until when) or null. */
  @Get()
  async status(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { allowed: false, loaded: null, kinds: [] };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    const kinds = callerId ? await kindsFor(db, orgId, callerId) : [];
    if (!kinds.length) return { allowed: false, loaded: null, kinds: [] };
    return { allowed: true, loaded: await this.restores.loaded(db, orgId), kinds: kinds.map((k) => ({ id: k.id, caption: k.caption })) };
  }

  /** The kind's things in the loaded backup: id, name, and missing today, changed since, or the same. */
  @Get(':kind')
  async list(@Param('orgId') orgId: string, @Param('kind') kindId: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: false, error: 'backup-not-loaded', items: [] };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    const kind = restoreKind(kindId);
    if (!kind) return { ok: false, error: 'invalid-input', items: [] };
    if (!callerId || !(await reachesAll(db, orgId, callerId, kind.object, 'edit'))) return { ok: false, error: 'forbidden', items: [] };
    if (!(await this.restores.loaded(db, orgId))) return { ok: false, error: 'backup-not-loaded', items: [] };
    return this.refusals(async () => ({ ok: true, items: await this.restores.list(db, orgId, kind) }));
  }

  /** What taking these things back would write (nothing is written). */
  @Post(':kind/preview')
  async preview(@Param('orgId') orgId: string, @Param('kind') kindId: string, @Body() body: { ids?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: false, error: 'backup-not-loaded' };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    const kind = restoreKind(kindId);
    const ids = askedIds(body?.ids);
    if (!kind || !ids) return { ok: false, error: 'invalid-input' };
    if (!callerId || !(await reachesAll(db, orgId, callerId, kind.object, 'edit'))) return { ok: false, error: 'forbidden' };
    if (!(await this.restores.loaded(db, orgId))) return { ok: false, error: 'backup-not-loaded' };
    return this.refusals(async () => ({ ok: true, ...(await this.restores.preview(db, orgId, kind, ids)) }));
  }

  /** Takes these things back: what is missing today is written, what is there stays as it is. */
  @Post(':kind')
  async restore(@Param('orgId') orgId: string, @Param('kind') kindId: string, @Body() body: { ids?: unknown }, @Req() req: AuthenticatedRequest) {
    const kind = restoreKind(kindId);
    const ids = askedIds(body?.ids);
    if (!kind || !ids) return { ok: false, error: 'invalid-input' };
    const allowed = await runInOrg(this.db, orgId, async (db) => {
      const callerId = req.user ? await callerUserId(db, req.user) : null;
      if (!callerId || !(await reachesAll(db, orgId, callerId, kind.object, 'edit'))) return { error: 'forbidden' };
      if (!(await this.restores.loaded(db, orgId))) return { error: 'backup-not-loaded' };
      return { callerId };
    });
    if (!allowed) return { ok: false, error: 'backup-not-loaded' };
    if ('error' in allowed) return { ok: false, error: allowed.error };
    return this.refusals(async () => ({ ok: true, ...(await this.restores.restore(orgId, allowed.callerId, kind, ids)) }));
  }

  private async refusals<T>(fn: () => Promise<T>): Promise<T | { ok: false; error: string }> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof RestoreRefusal) return { ok: false, error: e.message };
      throw e;
    }
  }
}
