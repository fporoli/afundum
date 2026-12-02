import { Injectable, Logger } from '@nestjs/common';
import type { Db } from './db.service';
import { modulesOf } from './modules-of';
import { AuditService } from './audit.service';
import { NotificationsService } from './notifications.service';
import type { PluginCore } from './plugin';
import { VersionsService } from './versions.service';
import { triggerRunner } from './trigger-runner';

/** How far a subproject's work is billed (docs/PLUGINS.md "Billing state"). */
export type ProjectBillingState = 'nothing' | 'open' | 'partly' | 'billed' | 'paid';
export const PROJECT_BILLING_STATES: readonly ProjectBillingState[] = ['nothing', 'open', 'partly', 'billed', 'paid'];

export interface ProjectBillingStatus {
  state: ProjectBillingState;
  /** When someone reported it as ready to bill ("Zur Verrechnung melden"), while something is still to bill. */
  requestedAt: string | null;
}

/** The module that bills (ApiPlugin.projectBilling): it alone knows invoices; others ask through ProjectBillingService. */
export interface ProjectBillingSource {
  /** The module that must be on (and licensed) in the organization. */
  module: string;
  /** The state of these subprojects of the organization (those it knows nothing about may be left out). */
  states: (db: Db, query: { orgId: string; subprojectIds: readonly string[] }) => Promise<Map<string, ProjectBillingStatus>>;
  /** The work of a subproject is done (e.g. its case was completed): the module may tell whoever bills. */
  closed?: (db: Db, query: { orgId: string; subprojectId: string; actorId: string }, core: PluginCore) => Promise<void>;
}

let SOURCE: ProjectBillingSource | null = null;

export function registerProjectBillingSource(source: ProjectBillingSource): void {
  if (SOURCE) throw new Error('a project billing source is registered twice');
  SOURCE = source;
}

/**
 * The billing state of subprojects, for any module (e.g. the cases plugin's list and its "completed, not billed"
 * filter) without knowing the module that bills: nothing when no such module is installed or it is off in the
 * organization. A source that fails is logged and answers nothing.
 */
@Injectable()
export class ProjectBillingService {
  private readonly log = new Logger('ProjectBilling');

  constructor(
    private readonly versions?: VersionsService,
    private readonly audit?: AuditService,
    private readonly notifications?: NotificationsService,
  ) {}

  private async source(db: Db, orgId: string): Promise<ProjectBillingSource | null> {
    if (!SOURCE) return null;
    return (await modulesOf(db, orgId))[SOURCE.module] === true ? SOURCE : null;
  }

  /** Whether the organization bills at all (a module that bills is installed and on). */
  async available(db: Db, orgId: string): Promise<boolean> {
    return !!(await this.source(db, orgId));
  }

  async states(db: Db, orgId: string, subprojectIds: readonly string[]): Promise<Map<string, ProjectBillingStatus>> {
    const ids = [...new Set(subprojectIds.filter(Boolean))];
    const source = ids.length ? await this.source(db, orgId) : null;
    if (!source) return new Map();
    try {
      return await source.states(db, { orgId, subprojectIds: ids });
    } catch (err) {
      this.log.error(`billing states failed: ${err instanceof Error ? err.message : err}`);
      return new Map();
    }
  }

  /** The work of a subproject is done; best-effort, never fails the caller. */
  async closed(db: Db, orgId: string, subprojectId: string, actorId: string): Promise<void> {
    const source = await this.source(db, orgId);
    if (!source?.closed || !this.versions || !this.audit || !this.notifications) return;
    try {
      await source.closed(db, { orgId, subprojectId, actorId }, { versions: this.versions, audit: this.audit, notifications: this.notifications, triggers: triggerRunner() ?? undefined });
    } catch (err) {
      this.log.error(`billing closed failed: ${err instanceof Error ? err.message : err}`);
    }
  }
}
