import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { formById, GROUPS_KEY, mergeForm, type CustomFieldDef, type FormLayer, type GroupOverride, type FieldOverride, type ResolvedForm } from '@apensum/shared/fields';
import { DbService, runInOrg, type Db } from './db.service';
import type { Executor } from './access';

/** The layers of one form as stored, for the design panel and for merging. */
export interface FormLayers {
  global: FormLayer;
  org: FormLayer;
}

function emptyLayer(): FormLayer {
  return { fields: {}, groups: {}, custom: {} };
}

/** Reads the organization's overrides/custom fields of a form from `field_config` (`organization_id NOT NULL`). */
export async function loadLayers(db: Executor, organizationId: string, formId: string): Promise<FormLayers> {
  const rows = await db.execute(
    sql`SELECT organization_id, field_key, is_custom, config FROM field_config
        WHERE form_id = ${formId} AND organization_id = ${organizationId}`,
  );
  const org = emptyLayer();
  for (const row of rows.rows as Record<string, unknown>[]) {
    const key = row.field_key as string;
    if (key === GROUPS_KEY) org.groups = ((row.config as { groups?: Record<string, GroupOverride> }).groups ?? {});
    else if (row.is_custom) org.custom![key] = row.config as CustomFieldDef;
    else org.fields[key] = row.config as FieldOverride;
  }
  return { global: emptyLayer(), org };
}

/**
 * Merged form templates (Git code defaults + org overrides in `field_config`), cached per org and form.
 * Writes go through `saveOverride` / `removeOverride`, which clear the cache.
 */
@Injectable()
export class FieldsService {
  private readonly cache = new Map<string, ResolvedForm>();

  constructor(private readonly db: DbService) {}

  /** The merged form for an org; the code defaults when offline. Null for an unknown form. */
  async resolved(organizationId: string, formId: string, executor?: Executor): Promise<ResolvedForm | null> {
    const form = formById(formId);
    if (!form) return null;
    const cacheKey = `${organizationId}/${formId}`;
    const cached = this.cache.get(cacheKey);
    if (cached) return cached;
    const layers = executor
      ? await loadLayers(executor, organizationId, formId)
      : await runInOrg(this.db, organizationId, (tx) => loadLayers(tx, organizationId, formId));
    if (!layers) return mergeForm(form);
    const merged = mergeForm(form, layers.global, layers.org);
    this.cache.set(cacheKey, merged);
    return merged;
  }

  /**
   * Inserts or replaces the org's config for a field (or `$groups`). `isCustom` marks the row as
   * a custom field's definition rather than an override. Returns the row id.
   */
  async saveOverride(db: Db, organizationId: string, formId: string, fieldKey: string, config: unknown, isCustom = false): Promise<string> {
    const json = JSON.stringify(config);
    const rows = await db.execute(
      sql`INSERT INTO field_config (organization_id, form_id, field_key, is_custom, config)
          VALUES (${organizationId}, ${formId}, ${fieldKey}, ${isCustom}, ${json}::jsonb)
          ON CONFLICT (organization_id, form_id, field_key)
          DO UPDATE SET config = EXCLUDED.config, is_custom = EXCLUDED.is_custom
          RETURNING id`,
    );
    this.invalidate(organizationId, formId);
    return rows.rows[0].id as string;
  }

  /** Deletes the org's override for a field, so it inherits code defaults again. Returns the deleted row id, if any. */
  async removeOverride(db: Db, organizationId: string, formId: string, fieldKey: string): Promise<string | null> {
    const rows = await db.execute(
      sql`DELETE FROM field_config
          WHERE organization_id = ${organizationId} AND form_id = ${formId} AND field_key = ${fieldKey}
          RETURNING id`,
    );
    this.invalidate(organizationId, formId);
    return (rows.rows[0]?.id as string) ?? null;
  }

  /** Drops cached merges: one org's for an org write, or every org's if `organizationId` is null. */
  invalidate(organizationId: string | null, formId: string) {
    if (organizationId) {
      this.cache.delete(`${organizationId}/${formId}`);
      return;
    }
    for (const key of [...this.cache.keys()]) if (key.endsWith(`/${formId}`)) this.cache.delete(key);
  }
}
