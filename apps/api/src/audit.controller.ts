import { Controller, Get, Query, Req } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { DbService, runInOrg } from './db.service';
import { callerUserId, can } from './access';
import type { AuthenticatedRequest } from './jwt.guard';
import { audit_logs, users } from './db/schema';

@Controller('audit-logs')
export class AuditController {
  constructor(private readonly db: DbService) {}

  @Get()
  async list(@Query('orgId') orgId: string | undefined, @Req() req: AuthenticatedRequest) {
    if (!orgId) return [];
    return (await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId || !(await can(tx, orgId, callerId, 'nav.audit', 'see'))) return [];
      return tx
        .select({
          id: audit_logs.id,
          action: audit_logs.action,
          target_type: audit_logs.target_type,
          target_id: audit_logs.target_id,
          metadata: audit_logs.metadata,
          created_at: audit_logs.created_at,
          actor_display_name: users.display_name,
          actor_email: users.email,
        })
        .from(audit_logs)
        .leftJoin(users, eq(users.id, audit_logs.actor_user_id))
        .where(eq(audit_logs.organization_id, orgId))
        .orderBy(desc(audit_logs.created_at))
        .limit(200);
    })) ?? [];
  }
}
