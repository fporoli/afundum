import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { OPERATOR_ORG_ID } from '@apensum/shared/operator';
import type { Executor } from './access';
import { DbService, type Db } from './db.service';
import { seedDefaultExchangeRatesOnSetup } from './exchange-rates';
import { syncOrganizationRoles } from './role-templates';
import { applyStaticDataDefaults } from './static-data-templates';

/**
 * Brings one organization up to the templates (apps/api/templates and the plugins' manifests):
 * - its roles (syncOrganizationRoles: the template roles it lacks, what a template gained for the copies nobody changed);
 * - an organization that has never had the static data lists (no `knownStaticDataTemplates`: the demo seed's, or one
 *   registered by the API version before during a deploy) gets them, its own values kept; every other is offered
 *   what is new (Admin settings);
 * - the exchange rates of its currency once (seedDefaultExchangeRatesOnSetup).
 */
export async function syncOrganizationTemplates(db: Executor, orgId: string): Promise<{ rolesCreated: number; rolesUpdated: number; lists: number; rates: number }> {
  const roles = await syncOrganizationRoles(db, orgId);
  const seen = (await db.execute(sql`SELECT settings ? 'knownStaticDataTemplates' AS seen FROM organizations WHERE id = ${orgId}::uuid`)).rows[0] as { seen?: boolean } | undefined;
  const lists = seen?.seen ? 0 : (await applyStaticDataDefaults(db, orgId)).applied;
  const rates = await seedDefaultExchangeRatesOnSetup(db, orgId);
  return { rolesCreated: roles.created, rolesUpdated: roles.updated, lists, rates };
}

/** Every organization but the Admin one (whose members hold only the Super Admin pages), each in its own transaction. */
export async function syncAllTemplates(db: Db, log: (line: string) => void = () => {}): Promise<number> {
  const orgs = (await db.execute(sql`SELECT id, name FROM organizations WHERE id <> ${OPERATOR_ORG_ID}::uuid ORDER BY name`)).rows as { id: string; name: string }[];
  for (const org of orgs) {
    const r = await db.transaction((tx) => syncOrganizationTemplates(tx as unknown as Db, org.id));
    if (r.rolesCreated || r.rolesUpdated || r.lists || r.rates) {
      log(`${org.name}: ${r.rolesCreated} roles made, ${r.rolesUpdated} brought to their template, ${r.lists} static data lists, ${r.rates} exchange rates`);
    }
  }
  return orgs.length;
}

/** At every start: a deploy's new templates reach the organizations (system context: across all of them). */
@Injectable()
export class TemplatesSyncService implements OnApplicationBootstrap {
  private readonly logger = new Logger('Templates');

  constructor(private readonly db: DbService) {}

  onApplicationBootstrap(): void {
    const db = this.db.getDb();
    if (!db) return;
    void syncAllTemplates(db, (line) => this.logger.log(line)).catch((e) => this.logger.error(`templates sync failed: ${(e as Error).message}`));
  }
}
