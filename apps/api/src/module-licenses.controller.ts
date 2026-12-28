import { Body, Controller, Param, Post, Req } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { MODULES, offeredIn } from '@apensum/shared/modules';
import { orgCountry } from './country';
import { OPERATOR_ORG_ID } from '@apensum/shared/operator';
import { callerUserId, can, type Executor } from './access';
import { AuditService } from './audit.service';
import { DbService, type Db } from './db.service';
import { organizations, users } from './db/schema';
import type { AuthenticatedRequest } from './jwt.guard';
import { validLicenses } from './licenses';
import { NotificationsService } from './notifications.service';
import { pushToOperator } from './operator-push';
import { SUPPORT_CONVERSATIONS_PER_HOUR, SupportService } from './support.service';
import { CORE_LICENSE, coreLicenseEntry } from './seats';

/** How long a trial lasts, in days (today included). */
export const TRIAL_DAYS = 30;
const MAX_ORDER_NOTE = 2000;

/** A licensed module of this instance, or null; with a seat limit also `core`, more people than the limit (seats.ts). */
export function licensedModule(moduleId: string): { id: string; caption: string } | null {
  if (moduleId === CORE_LICENSE) return coreLicenseEntry();
  return MODULES.find((m) => m.id === moduleId && m.licensed) ?? null;
}

/** The text of an order as the operators read it (Super Admin -> Support): the module, the organization, a note. */
export function orderMessage(moduleId: string, organization: string, note: string): string {
  return [`Lizenz bestellen: Modul «${moduleId}» für «${organization}».`, ...(note ? ['', note] : [])].join('\n');
}

/**
 * Organization settings -> Modules (docs/dev/FEATURES.md "Licenses"), for whoever edits the organization's settings:
 * a licensed module tried for TRIAL_DAYS once (141: the trial is remembered, its license written and the module
 * switched on), and a license ordered, which reaches the operators as a support conversation (channel `order`) whose
 * answers show in the person's assistant and by mail. An operator's grant (CLI, Super Admin -> Licenses) replaces a
 * trial's license as any other. Licenses are contracts in real time, not the business clock.
 */
@Controller('organizations/:orgId/modules')
export class ModuleLicensesController {
  constructor(
    private readonly dbService: DbService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly support: SupportService,
  ) {}

  /** The caller when they may manage the organization's modules (not in the Admin organization), else null. */
  private async manager(db: Executor, orgId: string, req: AuthenticatedRequest): Promise<string | null> {
    const id = req.user ? await callerUserId(db, req.user) : null;
    if (!id || orgId === OPERATOR_ORG_ID || !(await can(db, orgId, id, 'nav.orgSettings', 'edit'))) return null;
    return id;
  }

  /** Whether the module is made for the organization's country (modules.ts `countries`). */
  private async offered(db: Db, orgId: string, moduleId: string): Promise<boolean> {
    const def = MODULES.find((m) => m.id === moduleId);
    return !def?.countries || offeredIn(def, await orgCountry(db, orgId));
  }

  @Post(':moduleId/trial')
  async trial(@Param('orgId') orgId: string, @Param('moduleId') moduleId: string, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true };
    const me = await this.manager(db, orgId, req);
    if (!me) return { ok: false, error: 'forbidden' };
    if (!licensedModule(moduleId)) return { ok: false, error: 'unknown-module' };
    if (!(await this.offered(db, orgId, moduleId))) return { ok: false, error: 'module-not-in-country' };
    if (moduleId in (await validLicenses(db, orgId))) return { ok: false, error: 'already-licensed' };
    // A module with a free plan (modules.ts freePlan) needs no trial: switching it on gives that plan.
    if (MODULES.some((m) => m.id === moduleId && m.freePlan)) return { ok: false, error: 'free-plan' };
    const startedAt = new Date().toISOString(); // real time: licenses are contracts in real time
    const until = await db.transaction(async (tx) => {
      const started = await tx.execute(sql`
        INSERT INTO organization_module_trials (organization_id, module_id, started_at, started_by, trial_until)
        VALUES (${orgId}::uuid, ${moduleId}, ${startedAt}::timestamptz, ${me}::uuid,
          (now() AT TIME ZONE 'Europe/Zurich')::date + ${TRIAL_DAYS - 1}::int) -- real time: licenses are contracts in real time
        ON CONFLICT (organization_id, module_id) DO NOTHING
        RETURNING trial_until::text AS until`);
      const day = (started.rows[0] as { until?: string } | undefined)?.until;
      if (!day) return null;
      await tx.execute(sql`
        INSERT INTO organization_licenses (organization_id, module_id, valid_until) VALUES (${orgId}::uuid, ${moduleId}, ${day}::date)
        ON CONFLICT (organization_id, module_id) DO UPDATE SET valid_until = EXCLUDED.valid_until`);
      // `core` (more people than the free test) is no module to switch on.
      if (moduleId !== CORE_LICENSE) {
        await tx.execute(sql`
          UPDATE organizations SET settings = COALESCE(settings, '{}'::jsonb)
            || jsonb_build_object('modules', COALESCE(settings->'modules', '{}'::jsonb) || jsonb_build_object(${moduleId}::text, true))
          WHERE id = ${orgId}::uuid`);
      }
      return day;
    });
    if (!until) return { ok: false, error: 'trial-used' };
    void this.audit.record(orgId, me, 'license.trial', 'organization', orgId, { moduleId, until }).catch(() => {});
    // The Admin organization's memberships and bell are outside this organization's sight (Row-Level Security).
    void this.dbService.withSystem((sys) => this.tellOperators(sys, orgId, moduleId, until)).catch(() => {});
    return { ok: true, until };
  }

  /** `{ note? }`: asks the operators for a license (or its renewal) of a licensed module. */
  @Post(':moduleId/order')
  async order(@Param('orgId') orgId: string, @Param('moduleId') moduleId: string, @Body() body: { note?: unknown }, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true };
    const me = await this.manager(db, orgId, req);
    if (!me) return { ok: false, error: 'forbidden' };
    if (!licensedModule(moduleId)) return { ok: false, error: 'unknown-module' };
    if (!(await this.offered(db, orgId, moduleId))) return { ok: false, error: 'module-not-in-country' };
    const note = typeof body?.note === 'string' ? body.note.trim().slice(0, MAX_ORDER_NOTE) : '';
    if ((await this.support.startedLastHour(me)) >= SUPPORT_CONVERSATIONS_PER_HOUR) return { ok: false, error: 'rate-limited' };
    const [user] = await db.select({ name: users.display_name, email: users.email, locale: users.locale }).from(users).where(eq(users.id, me)).limit(1);
    const [org] = await db.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, orgId)).limit(1);
    if (!user || !org) return { ok: false, error: 'forbidden' };
    const { id } = await this.support.start({
      channel: 'order', name: user.name, email: String(user.email), lang: user.locale, message: orderMessage(moduleId, org.name, note), userId: me, orgId,
    });
    void this.audit.record(orgId, me, 'license.order', 'organization', orgId, { moduleId }).catch(() => {});
    return { ok: true, id };
  }

  /** The operators' bell (with the organization, it stays in Switzerland) and the phone's push (nothing of who). */
  private async tellOperators(db: Db, orgId: string, moduleId: string, until: string): Promise<void> {
    const [org] = await db.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, orgId)).limit(1);
    const operators = (await db.execute(sql`
      SELECT u.id FROM organization_memberships m JOIN users u ON u.id = m.user_id
      WHERE m.organization_id = ${OPERATOR_ORG_ID} AND m.status = 'active' AND u.status = 'active'`)).rows as { id: string }[];
    if (operators.length) {
      await this.notifications.notifyMany({
        organizationId: OPERATOR_ORG_ID,
        recipientUserIds: operators.map((o) => o.id),
        type: 'operator.trial',
        title: 'Trial started',
        body: `${org?.name ?? ''}: ${moduleId}, ${until}`,
        sourceTable: 'organizations',
        sourceTableUuid: orgId,
        text: { key: 'notice.trialStarted', vars: { module: moduleId, organization: org?.name ?? '', until } },
      });
    }
    void pushToOperator({ title: 'Testphase gestartet', message: 'Eine Organisation testet ein lizenzpflichtiges Modul.', tags: ['test_tube'] });
  }
}
