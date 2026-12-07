import { and, eq } from 'drizzle-orm';
import { withFlowType } from '@apensum/shared/flows';
import type { Db } from './db.service';
import type { VersionsService } from './versions.service';
import { static_data } from './db/schema';
import { staticDataTemplateOf } from './static-data-templates';

/**
 * Adds or renames one of the organization's flow types (static_data flows/flow_type): creates the org row from
 * the Git template if missing, with its history.
 */
export async function saveFlowType(
  db: Db, versions: VersionsService, orgId: string, callerId: string, key: string, names: unknown, confidential: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const [own] = await db
    .select()
    .from(static_data)
    .where(and(eq(static_data.entity, 'flows'), eq(static_data.enum_name, 'flow_type'), eq(static_data.organization_id, orgId)));
  const tpl = own ? null : staticDataTemplateOf('flows', 'flow_type');
  const base = own ?? tpl;
  const next = withFlowType(base ? { values: base.values, translation: base.translation as Record<string, Record<string, string>> | null } : null, key, names, confidential);
  if ('error' in next) return { ok: false, error: next.error };
  if (own) {
    await db.update(static_data).set(next).where(and(eq(static_data.id, own.id), eq(static_data.organization_id, orgId)));
    void versions.record('static_data', own.id, 'update_delta', callerId, next).catch(() => {});
  } else {
    const row = {
      organization_id: orgId,
      entity: 'flows',
      enum_name: 'flow_type',
      ...(tpl ? { description: tpl.description, dialog_width: tpl.dialog_width } : {}),
      ...next,
    };
    const [created] = await db.insert(static_data).values(row).returning({ id: static_data.id });
    void versions.record('static_data', created.id, 'insert', callerId, { id: created.id, ...row }).catch(() => {});
  }
  return { ok: true };
}
