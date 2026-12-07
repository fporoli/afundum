import { Injectable } from '@nestjs/common';
import { DbService, runInOrg } from './db.service';
import { audit_logs } from './db/schema';
import { clock } from './clock';

@Injectable()
export class AuditService {
  constructor(private readonly db: DbService) {}

  async record(orgId: string, actorId: string | null, action: string, targetType: string, targetId: string, metadata: unknown = {}) {
    await runInOrg(this.db, orgId, async (tx) => {
      await tx.insert(audit_logs).values({
        organization_id: orgId,
        actor_user_id: actorId,
        action,
        target_type: targetType,
        target_id: targetId,
        metadata,
        created_at: clock.now().toISOString(),
      });
    });
  }
}
