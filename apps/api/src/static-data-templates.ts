import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { and, eq, sql } from 'drizzle-orm';
import { countryOf } from '@apensum/shared/country';
import { OPERATOR_ORG_ID } from '@apensum/shared/operator';
import { can, type Executor } from './access';
import { runInOrg, type DbService } from './db.service';
import type { NotificationsService } from './notifications.service';
import { static_data } from './db/schema';

export interface StaticDataTemplate {
  entity: string;
  enum_name: string;
  values: Record<string, unknown>;
  translation: Record<string, Record<string, string>>;
  description: Record<string, string>;
  dialog_width: number | null;
  /** The values an organization in a country starts with instead of `values` (the same keys, or more), by country code. */
  countries?: Record<string, Record<string, unknown>>;
}

export interface PendingStaticDataDefault {
  entity: string;
  enum_name: string;
  isNewList: boolean;
  keys: string[];
  values: Record<string, unknown>;
  translation: Record<string, Record<string, string>>;
  description: Record<string, string>;
  dialog_width: number | null;
}

const TEMPLATE_PATH = join(__dirname, '..', 'templates', 'static-data.json');
let cachedTemplates: readonly StaticDataTemplate[] | null = null;
let cachedDigest: string | null = null;
/** The plugins' lists (registerStaticDataTemplates), by plugin id, with their raw text for the digest. */
const MODULE_TEMPLATES = new Map<string, { rows: StaticDataTemplate[]; raw: string }>();

function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function templateOf(row: Record<string, unknown>): StaticDataTemplate {
  return {
    entity: String(row.entity),
    enum_name: String(row.enum_name),
    values: isObject(row.values) ? row.values : {},
    translation: isObject(row.translation) ? (row.translation as Record<string, Record<string, string>>) : {},
    description: isObject(row.description) ? (row.description as Record<string, string>) : {},
    dialog_width: typeof row.dialog_width === 'number' ? row.dialog_width : null,
    ...(isObject(row.countries) ? { countries: row.countries as Record<string, Record<string, unknown>> } : {}),
  };
}

/** The organization's country, on an executor that only runs SQL (a transaction). */
async function countryIn(db: Executor, orgId: string): Promise<string> {
  const rows = (await db.execute(sql`SELECT country FROM organizations WHERE id = ${orgId}::uuid`)).rows as { country?: string }[];
  return countryOf(rows[0]?.country);
}

/** A list as an organization in `country` starts with it: the country's own values where the template has some. */
export function templateForCountry(tpl: StaticDataTemplate, country: string): StaticDataTemplate {
  const values = tpl.countries?.[country];
  return values ? { ...tpl, values } : tpl;
}

/**
 * Adds a plugin's static data lists (its package.json `apensum.staticData`, plugins.ts). Their entity is one of
 * `entities` (the plugin's id or its module's); a list the core or another plugin has already is refused.
 */
export function registerStaticDataTemplates(pluginId: string, entities: readonly string[], rows: unknown): void {
  if (!Array.isArray(rows)) throw new Error(`Plugin ${pluginId}: apensum.staticData must hold a list`);
  const parsed = rows.map((r) => {
    if (!isObject(r) || typeof r.entity !== 'string' || typeof r.enum_name !== 'string') throw new Error(`Plugin ${pluginId}: a static data list needs entity and enum_name`);
    if (!entities.includes(r.entity)) throw new Error(`Plugin ${pluginId}: static data entity ${r.entity} is not ${entities.join(' or ')}`);
    return templateOf(r);
  });
  const taken = new Set([...coreTemplates(), ...[...MODULE_TEMPLATES].filter(([id]) => id !== pluginId).flatMap(([, m]) => m.rows)].map((t) => `${t.entity}/${t.enum_name}`));
  for (const t of parsed) if (taken.has(`${t.entity}/${t.enum_name}`)) throw new Error(`Plugin ${pluginId}: static data list ${t.entity}/${t.enum_name} exists already`);
  MODULE_TEMPLATES.set(pluginId, { rows: parsed, raw: JSON.stringify(rows) });
  cachedTemplates = null;
  cachedDigest = null;
}

let coreRaw: string | null = null;
let coreParsed: StaticDataTemplate[] | null = null;
function coreTemplates(): StaticDataTemplate[] {
  if (!coreParsed) {
    coreRaw = readFileSync(TEMPLATE_PATH, 'utf8');
    const parsed = JSON.parse(coreRaw) as unknown;
    if (!Array.isArray(parsed)) throw new Error('static-data.json must be an array');
    coreParsed = parsed.map((row) => templateOf(row as Record<string, unknown>));
  }
  return coreParsed;
}

/** Default static data lists: the core's (`apps/api/templates/static-data.json`) and the installed plugins'. */
export function defaultStaticDataTemplates(): readonly StaticDataTemplate[] {
  if (!cachedTemplates) {
    cachedTemplates = [...coreTemplates(), ...[...MODULE_TEMPLATES.values()].flatMap((m) => m.rows)];
    const hash = createHash('sha256').update(coreRaw ?? '');
    for (const id of [...MODULE_TEMPLATES.keys()].sort()) hash.update(`\0${id}\0${MODULE_TEMPLATES.get(id)!.raw}`);
    cachedDigest = hash.digest('hex').slice(0, 16);
  }
  return cachedTemplates;
}

/** Short content hash of `templates/static-data.json` used to notify org admins once per Git update. */
export function staticDataTemplateDigest(): string {
  defaultStaticDataTemplates();
  return cachedDigest!;
}

export function staticDataTemplateOf(entity: string, enumName: string): StaticDataTemplate | null {
  return defaultStaticDataTemplates().find((t) => t.entity === entity && t.enum_name === enumName) ?? null;
}

export function staticDataItemKey(entity: string, enumName: string, key?: string): string {
  return key !== undefined ? `${entity}/${enumName}:${key}` : `${entity}/${enumName}`;
}

export function staticDataTemplateKeysFor(tpl: Pick<StaticDataTemplate, 'entity' | 'enum_name' | 'values'>): string[] {
  const keys = Object.keys(tpl.values);
  return keys.length > 0
    ? keys.map((k) => staticDataItemKey(tpl.entity, tpl.enum_name, k))
    : [staticDataItemKey(tpl.entity, tpl.enum_name)];
}

export function allStaticDataTemplateKeys(): string[] {
  return defaultStaticDataTemplates().flatMap(staticDataTemplateKeysFor);
}

function pickValues(source: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (k in source) out[k] = source[k];
  return out;
}

function pickTranslations(source: Record<string, Record<string, string>>, keys: readonly string[]): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const [lang, entries] of Object.entries(source)) {
    if (!isObject(entries)) continue;
    const picked: Record<string, string> = {};
    for (const k of keys) {
      if (typeof entries[k] === 'string') picked[k] = entries[k];
    }
    if (Object.keys(picked).length > 0) out[lang] = picked;
  }
  return out;
}

/** Pure diff between Git templates and an organization's current `static_data` + seen/dismissed keys. */
export function diffStaticDataTemplates(
  templates: readonly StaticDataTemplate[],
  orgRows: readonly { entity: string; enum_name: string; values: unknown }[],
  known: ReadonlySet<string>,
): PendingStaticDataDefault[] {
  const byList = new Map(orgRows.map((r) => [`${r.entity}\0${r.enum_name}`, r]));
  const pending: PendingStaticDataDefault[] = [];
  for (const tpl of templates) {
    const existing = byList.get(`${tpl.entity}\0${tpl.enum_name}`);
    const existingValues = existing && isObject(existing.values) ? existing.values : {};
    const templateKeys = Object.keys(tpl.values);
    if (!existing) {
      if (templateKeys.length === 0) {
        if (!known.has(staticDataItemKey(tpl.entity, tpl.enum_name))) {
          pending.push({
            entity: tpl.entity,
            enum_name: tpl.enum_name,
            isNewList: true,
            keys: [],
            values: {},
            translation: tpl.translation,
            description: tpl.description,
            dialog_width: tpl.dialog_width,
          });
        }
        continue;
      }
      const missingKeys = templateKeys.filter((k) => !known.has(staticDataItemKey(tpl.entity, tpl.enum_name, k)));
      if (missingKeys.length > 0) {
        pending.push({
          entity: tpl.entity,
          enum_name: tpl.enum_name,
          isNewList: true,
          keys: missingKeys,
          values: pickValues(tpl.values, missingKeys),
          translation: pickTranslations(tpl.translation, missingKeys),
          description: tpl.description,
          dialog_width: tpl.dialog_width,
        });
      }
      continue;
    }

    const newKeys = templateKeys.filter(
      (k) => !(k in existingValues) && !known.has(staticDataItemKey(tpl.entity, tpl.enum_name, k)),
    );
    if (newKeys.length > 0) {
      pending.push({
        entity: tpl.entity,
        enum_name: tpl.enum_name,
        isNewList: false,
        keys: newKeys,
        values: pickValues(tpl.values, newKeys),
        translation: pickTranslations(tpl.translation, newKeys),
        description: tpl.description,
        dialog_width: tpl.dialog_width,
      });
    }
  }
  return pending;
}

export async function knownStaticDataOf(db: Executor, orgId: string): Promise<Set<string>> {
  const rows = await db.execute(sql`SELECT settings->'knownStaticDataTemplates' AS known FROM organizations WHERE id = ${orgId}::uuid`);
  const raw = (rows.rows[0] as { known?: unknown } | undefined)?.known;
  if (!Array.isArray(raw)) return new Set();
  return new Set(raw.filter((x): x is string => typeof x === 'string'));
}

export async function markKnownStaticData(db: Executor, orgId: string, keys: readonly string[], digest?: string): Promise<void> {
  if (keys.length === 0 && !digest) return;
  const known = await knownStaticDataOf(db, orgId);
  for (const k of keys) known.add(k);
  const patch: Record<string, unknown> = { knownStaticDataTemplates: [...known].sort() };
  if (digest) patch.notifiedStaticDataDigest = digest;
  await db.execute(sql`UPDATE organizations SET settings = COALESCE(settings, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb WHERE id = ${orgId}::uuid`);
}

export async function pendingStaticDataDefaults(db: Executor, orgId: string): Promise<PendingStaticDataDefault[]> {
  const rows = (
    await db.execute(sql`SELECT entity, enum_name, "values" FROM static_data WHERE organization_id = ${orgId}::uuid`)
  ).rows as { entity: string; enum_name: string; values: unknown }[];
  const known = await knownStaticDataOf(db, orgId);
  const country = await countryIn(db, orgId);
  return diffStaticDataTemplates(defaultStaticDataTemplates().map((t) => templateForCountry(t, country)), rows, known);
}

/** Seeds all Git static data lists into a new organization (at registration or demo setup). */
export async function seedDefaultStaticData(db: Executor, orgId: string): Promise<number> {
  const country = await countryIn(db, orgId);
  const templates = defaultStaticDataTemplates().map((t) => templateForCountry(t, country));
  for (const tpl of templates) {
    await db.execute(sql`
      INSERT INTO static_data (organization_id, entity, enum_name, "values", translation, description, dialog_width)
      VALUES (${orgId}::uuid, ${tpl.entity}, ${tpl.enum_name}, ${JSON.stringify(tpl.values)}::jsonb,
              ${JSON.stringify(tpl.translation)}::jsonb, ${JSON.stringify(tpl.description)}::jsonb, ${tpl.dialog_width})
      ON CONFLICT (organization_id, entity, enum_name) DO NOTHING`);
  }
  await markKnownStaticData(db, orgId, allStaticDataTemplateKeys(), staticDataTemplateDigest());
  return templates.length;
}

/**
 * The organization moved to another country: a list whose template has values per country gets the new country's, as
 * long as it still holds a template's values (the default's or a country's); one the organization changed stays.
 */
export async function followCountryStaticData(db: Executor, orgId: string, country: string): Promise<void> {
  for (const tpl of defaultStaticDataTemplates()) {
    if (!tpl.countries) continue;
    const target = JSON.stringify(templateForCountry(tpl, country).values);
    const untouched = [tpl.values, ...Object.values(tpl.countries)].map((v) => sql`${JSON.stringify(v)}::jsonb`);
    await db.execute(sql`UPDATE static_data SET "values" = ${target}::jsonb
      WHERE organization_id = ${orgId}::uuid AND entity = ${tpl.entity} AND enum_name = ${tpl.enum_name}
        AND "values" IN (${sql.join(untouched, sql`, `)})`);
  }
}

/** Applies pending Git static data additions to an org without overwriting existing values or translations. */
export async function applyStaticDataDefaults(
  db: Executor,
  orgId: string,
): Promise<{ applied: number; items: { id: string; entity: string; enum_name: string; isNewList: boolean; keys: string[] }[] }> {
  const pending = await pendingStaticDataDefaults(db, orgId);
  const items: { id: string; entity: string; enum_name: string; isNewList: boolean; keys: string[] }[] = [];
  const appliedKeys: string[] = [];

  for (const p of pending) {
    const existingRows = (
      await db.execute(sql`
        SELECT id, "values", translation, description, dialog_width
        FROM static_data
        WHERE organization_id = ${orgId}::uuid AND entity = ${p.entity} AND enum_name = ${p.enum_name}
        LIMIT 1`)
    ).rows as {
      id: string;
      values: Record<string, unknown> | null;
      translation: Record<string, Record<string, string>> | null;
      description: Record<string, string> | null;
      dialog_width: number | null;
    }[];

    if (existingRows.length === 0) {
      const inserted = await db.execute(sql`
        INSERT INTO static_data (organization_id, entity, enum_name, "values", translation, description, dialog_width)
        VALUES (${orgId}::uuid, ${p.entity}, ${p.enum_name}, ${JSON.stringify(p.values)}::jsonb,
                ${JSON.stringify(p.translation)}::jsonb, ${JSON.stringify(p.description)}::jsonb, ${p.dialog_width})
        ON CONFLICT (organization_id, entity, enum_name) DO NOTHING
        RETURNING id`);
      const id = (inserted.rows[0] as { id?: string } | undefined)?.id;
      if (id) items.push({ id, entity: p.entity, enum_name: p.enum_name, isNewList: true, keys: p.keys });
    } else {
      const cur = existingRows[0];
      const mergedValues = { ...p.values, ...(isObject(cur.values) ? cur.values : {}) };
      const curTrans = isObject(cur.translation) ? (cur.translation as Record<string, Record<string, string>>) : {};
      const mergedTrans: Record<string, Record<string, string>> = { ...curTrans };
      for (const [lang, added] of Object.entries(p.translation)) {
        mergedTrans[lang] = { ...added, ...(isObject(curTrans[lang]) ? curTrans[lang] : {}) };
      }
      const mergedDesc = isObject(cur.description) && Object.keys(cur.description).length > 0 ? cur.description : p.description;
      await db.execute(sql`
        UPDATE static_data
        SET "values" = ${JSON.stringify(mergedValues)}::jsonb,
            translation = ${JSON.stringify(mergedTrans)}::jsonb,
            description = ${JSON.stringify(mergedDesc)}::jsonb,
            dialog_width = COALESCE(dialog_width, ${p.dialog_width})
        WHERE id = ${cur.id}::uuid AND organization_id = ${orgId}::uuid`);
      items.push({ id: cur.id, entity: p.entity, enum_name: p.enum_name, isNewList: false, keys: p.keys });
    }

    if (p.keys.length > 0) {
      for (const k of p.keys) appliedKeys.push(staticDataItemKey(p.entity, p.enum_name, k));
    } else {
      appliedKeys.push(staticDataItemKey(p.entity, p.enum_name));
    }
  }

  await markKnownStaticData(db, orgId, appliedKeys, staticDataTemplateDigest());
  return { applied: items.length, items };
}

export async function dismissStaticDataDefaults(db: Executor, orgId: string): Promise<number> {
  const pending = await pendingStaticDataDefaults(db, orgId);
  const keys = pending.flatMap((p) =>
    p.keys.length > 0 ? p.keys.map((k) => staticDataItemKey(p.entity, p.enum_name, k)) : [staticDataItemKey(p.entity, p.enum_name)],
  );
  await markKnownStaticData(db, orgId, keys, staticDataTemplateDigest());
  return pending.length;
}

/** Used cleanly when updating or deleting a single org list row to suppress re-offering deleted template items. */
export async function suppressRemovedTemplateKeys(
  db: Executor,
  orgId: string,
  entity: string,
  enumName: string,
  remainingValues?: Record<string, unknown>,
): Promise<void> {
  const tpl = staticDataTemplateOf(entity, enumName);
  if (!tpl) return;
  const keys = Object.keys(tpl.values);
  if (!remainingValues) {
    await markKnownStaticData(db, orgId, staticDataTemplateKeysFor(tpl));
    return;
  }
  const removed = keys.filter((k) => !(k in remainingValues)).map((k) => staticDataItemKey(entity, enumName, k));
  if (removed.length > 0) await markKnownStaticData(db, orgId, removed);
}

/** Convenience Drizzle query helper for callers inside or outside `runInOrg`. */
export async function loadOrgStaticDataRow(
  db: { select: any },
  orgId: string,
  entity: string,
  enumName: string,
) {
  const [row] = await db
    .select()
    .from(static_data)
    .where(and(eq(static_data.organization_id, orgId), eq(static_data.entity, entity), eq(static_data.enum_name, enumName)))
    .limit(1);
  return row ?? null;
}

const checkedOrgDigests = new Map<string, string>();

/**
 * Checks once per server process & Git template digest whether an admin's org has unseen Git template updates,
 * and emits one notification per org admin (`nav.admin:edit:all`) linking to Admin settings.
 */
export async function ensureStaticDataNotifications(
  dbService: DbService,
  notifications: NotificationsService,
  callerId: string,
): Promise<void> {
  if (typeof dbService.withOrg !== 'function') return;
  const db = dbService.getDb();
  if (!db) return;
  const digest = staticDataTemplateDigest();
  const memberships = (await db.execute(sql`
    SELECT organization_id FROM organization_memberships
    WHERE user_id = ${callerId}::uuid AND status = 'active'`)).rows as { organization_id: string }[];

  for (const m of memberships) {
    const orgId = m.organization_id;
    if (orgId === OPERATOR_ORG_ID || checkedOrgDigests.get(orgId) === digest) continue;
    if (!(await can(db, orgId, callerId, 'nav.admin', 'edit'))) continue;

    const result = await runInOrg(dbService, orgId, async (tx) => {
      const sRow = (await tx.execute(sql`SELECT settings->>'notifiedStaticDataDigest' AS digest FROM organizations WHERE id = ${orgId}::uuid`)).rows[0] as { digest?: string | null } | undefined;
      if (sRow?.digest === digest) return { notify: false as const, count: 0, admins: [] as string[] };
      const pending = await pendingStaticDataDefaults(tx, orgId);
      await markKnownStaticData(tx, orgId, [], digest);
      if (pending.length === 0) return { notify: false as const, count: 0, admins: [] as string[] };
      const adminRows = (await tx.execute(sql`
        SELECT DISTINCT m.user_id
        FROM organization_memberships m
        JOIN membership_roles mr ON mr.membership_id = m.id
        JOIN roles r ON r.id = mr.role_id
        LEFT JOIN role_permissions rp ON rp.role_id = r.id AND rp.permission_id = 'nav.admin:edit:all'
        WHERE m.organization_id = ${orgId}::uuid AND m.status = 'active'
          AND (r.name = 'owner' OR rp.permission_id IS NOT NULL)`))
        .rows as { user_id: string }[];
      return { notify: true as const, count: pending.length, admins: adminRows.map((a) => a.user_id) };
    });

    checkedOrgDigests.set(orgId, digest);
    if (result?.notify && result.admins.length > 0) {
      await notifications.notifyMany({
        organizationId: orgId,
        recipientUserIds: result.admins,
        type: 'static-data-defaults',
        title: `New static data defaults available (${result.count})`,
        text: { key: 'notice.staticData.defaults', vars: { count: String(result.count) } },
        sourceTable: 'organizations',
        sourceTableUuid: orgId,
        data: { href: '#/admin', count: result.count },
      });
    }
  }
}
