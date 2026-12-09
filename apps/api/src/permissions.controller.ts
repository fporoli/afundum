import { Controller, Get, Param, Req } from '@nestjs/common';
import { DbService } from './db.service';
import { callerUserId, permissionIdsOf } from './access';
import { modulesOf } from './modules-of';
import type { AuthenticatedRequest } from './jwt.guard';

@Controller('organizations/:orgId/me')
export class PermissionsController {
  constructor(private readonly db: DbService) {}

  /**
   * The caller's permission ids in this organization (`<object>:<action>:<scope>`, see
   * packages/shared/src/permissions.ts). The web app shows a navbar entry when one of them
   * names its object. Empty for non-members; `offline` without a database.
   * With them the organization's modules that are on (`modules`): the navbar and the settings show what they need.
   */
  @Get('permissions')
  async mine(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true, permissions: [] };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: true, permissions: [], modules: [] };
    const permissions = [...(await permissionIdsOf(db, orgId, callerId))].sort();
    // A member's organization only: whoever is not one learns nothing of it.
    const modules = permissions.length ? Object.entries(await modulesOf(db, orgId)).filter(([, on]) => on).map(([id]) => id).sort() : [];
    return { ok: true, permissions, modules };
  }
}
