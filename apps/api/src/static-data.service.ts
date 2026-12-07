import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Db } from './db.service';
import { staticDataTemplateOf } from './static-data-templates';

/** A static data entry as plugins read it: the organization's own row. */
export interface StaticDataEntry { id: string; own: boolean; values: Record<string, unknown>; translation: Record<string, Record<string, string>> }

/**
 * Static data for plugins (the plugin contract): the organization's row in `static_data`
 * (`organization_id NOT NULL`), seeding from the Git template first if missing on write.
 */
@Injectable()
export class StaticDataService {
  async entry(db: Db, orgId: string, entity: string, enumName: string): Promise<StaticDataEntry | null> {
    const [row] = (await db.execute(sql`
      SELECT id, true AS own, "values", translation FROM static_data
      WHERE organization_id = ${orgId}::uuid AND entity = ${entity} AND enum_name = ${enumName}
      LIMIT 1`)).rows as { id: string; own: boolean; values: Record<string, unknown> | null; translation: Record<string, Record<string, string>> | null }[];
    return row ? { id: row.id, own: row.own, values: row.values ?? {}, translation: row.translation ?? {} } : null;
  }

  /**
   * Sets the values of the organization's row (seeding from Git templates if the org does not have it yet);
   * returns its id and values, null when no such list exists. The caller authorized it and records the change.
   */
  async setOwnValues(db: Db, orgId: string, entity: string, enumName: string, change: (values: Record<string, unknown>) => Record<string, unknown>):
    Promise<{ id: string; values: Record<string, unknown> } | null> {
    let own = await this.entry(db, orgId, entity, enumName);
    if (!own) {
      const tpl = staticDataTemplateOf(entity, enumName);
      if (tpl) {
        await db.execute(sql`
          INSERT INTO static_data (organization_id, entity, enum_name, "values", translation, description, dialog_width)
          VALUES (${orgId}::uuid, ${tpl.entity}, ${tpl.enum_name}, ${JSON.stringify(tpl.values)}::jsonb,
                  ${JSON.stringify(tpl.translation)}::jsonb, ${JSON.stringify(tpl.description)}::jsonb, ${tpl.dialog_width})
          ON CONFLICT (organization_id, entity, enum_name) DO NOTHING`);
        own = await this.entry(db, orgId, entity, enumName);
      }
    }
    if (!own) return null;
    const values = change(own.values);
    await db.execute(sql`UPDATE static_data SET "values" = ${JSON.stringify(values)}::jsonb WHERE id = ${own.id}::uuid AND organization_id = ${orgId}::uuid`);
    return { id: own.id, values };
  }
}
