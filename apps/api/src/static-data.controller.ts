import { Body, Controller, Delete, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import { DbService, runInOrg } from './db.service';
import { VersionsService } from './versions.service';
import { callerUserId, can, isOrgMember } from './access';
import type { AuthenticatedRequest } from './jwt.guard';
import { organizations, static_data } from './db/schema';
import { JOB_FUNCTIONS_LIST, jobFunctionsOf, cleanDescription, cleanDialogWidth } from '@apensum/shared/staticData';
import { residencePermits, type Lang } from '@apensum/shared/country';
import { orgCountry } from './country';
import {
  applyStaticDataDefaults,
  dismissStaticDataDefaults,
  pendingStaticDataDefaults,
  suppressRemovedTemplateKeys,
} from './static-data-templates';

export interface StaticDataRowLike {
  organization_id: string | null;
  entity: string;
  enum_name: string;
}

/**
 * Collapses country-pack fallback (`organization_id === null`) and organization-specific rows per
 * `(entity, enum_name)`: an org row overrides any fallback row with the same key pair.
 */
export function resolveEffectiveStaticData<T extends StaticDataRowLike>(rows: T[], orgId: string): T[] {
  const byKey = new Map<string, T>();
  for (const row of rows) {
    const key = `${row.entity}\0${row.enum_name}`;
    const existing = byKey.get(key);
    if (!existing || (row.organization_id === orgId && existing.organization_id !== orgId)) {
      byKey.set(key, row);
    }
  }
  return [...byKey.values()];
}

const LANGS: readonly Lang[] = ['en', 'de', 'fr', 'it'];
const OTHER = { en: 'Other', de: 'Andere', fr: 'Autre', it: 'Altro' };

/**
 * The lists the organization's country pack keeps (its residence permits, `users`/`residence_permits`), when the
 * organization has not customized its own row yet.
 */
export function packStaticRows(country: string) {
  const permits = residencePermits(country);
  if (!permits) return [];
  const entries = { ...permits, other: OTHER };
  return [{
    id: `pack:${country}:users:residence_permits`,
    organization_id: null,
    entity: 'users',
    entity_uuid: null,
    enum_name: 'residence_permits',
    values: Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, v.en])),
    translation: Object.fromEntries(LANGS.map((l) => [l, Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, v[l]]))])),
    operator_keys: [] as string[],
    description: {},
    dialog_width: null,
  }];
}

/**
 * The lists a kind of organization starts with, when it has not customized its own row yet: its functions
 * (`users`/`job_functions`, `jobFunctionsOf`: a club's board and coaches, a company's levels and side tasks),
 * offered next to an assignment's «Funktion».
 */
export function kindStaticRows(kind: string | null | undefined) {
  const functions = jobFunctionsOf(kind);
  return [{
    id: `kind:${kind === 'club' ? 'club' : 'company'}:${JOB_FUNCTIONS_LIST.entity}:${JOB_FUNCTIONS_LIST.enumName}`,
    organization_id: null,
    entity: JOB_FUNCTIONS_LIST.entity,
    entity_uuid: null,
    enum_name: JOB_FUNCTIONS_LIST.enumName,
    values: Object.fromEntries(Object.entries(functions).map(([k, v]) => [k, v.en])),
    translation: Object.fromEntries(LANGS.map((l) => [l, Object.fromEntries(Object.entries(functions).map(([k, v]) => [k, v[l]]))])),
    operator_keys: [] as string[],
    description: {
      de: 'Die Funktionen, die man in der Anstellung beim Feld «Funktion» mit «…» auswählt; eine Person kann mehrere haben.',
      en: 'The functions picked with «…» next to an assignment\'s «Function»; a person may hold several.',
      fr: 'Les fonctions choisies avec «…» à côté de la «Fonction» d’une affectation ; une personne peut en avoir plusieurs.',
      it: 'Le funzioni scelte con «…» accanto alla «Funzione» di un’assegnazione; una persona può averne diverse.',
    },
    dialog_width: null,
  }];
}

/** The lists the organization starts with from its country pack and its kind (`packStaticRows`, `kindStaticRows`). */
async function startingRows(tx: Parameters<typeof orgCountry>[0], orgId: string) {
  const [org] = await tx.select({ type: organizations.type }).from(organizations).where(eq(organizations.id, orgId));
  return [...packStaticRows(await orgCountry(tx, orgId)), ...kindStaticRows(org?.type)];
}

function isUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; cause?: { code?: unknown } };
  return e.code === '23505' || e.cause?.code === '23505';
}

@Controller('organizations/:orgId/static-data')
export class StaticDataController {
  constructor(
    private readonly db: DbService,
    private readonly versions: VersionsService,
  ) {}

  /** All enum definitions owned by this org (+ virtual country-pack and kind fallbacks if not copied yet). */
  @Get()
  async listAll(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId || !(await isOrgMember(tx, orgId, callerId))) return [];
      const rows = await tx
        .select()
        .from(static_data)
        .where(eq(static_data.organization_id, orgId))
        .orderBy(asc(static_data.entity), asc(static_data.enum_name));
      const stored = new Set(rows.map((r) => `${r.entity}\0${r.enum_name}`));
      const fromPack = (await startingRows(tx, orgId)).filter((r) => !stored.has(`${r.entity}\0${r.enum_name}`));
      return [...rows, ...fromPack];
    });
    return out ?? [];
  }

  /** Pending Git template lists/items not yet adopted or dismissed by this org. */
  @Get('pending-defaults')
  async pendingDefaults(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId || !(await can(tx, orgId, callerId, 'nav.admin', 'edit'))) return { ok: true, pending: [] };
      return { ok: true, pending: await pendingStaticDataDefaults(tx, orgId) };
    });
    return out ?? { ok: true, offline: true, pending: [] };
  }

  /** Applies pending Git static data additions into this organization without overwriting custom values. */
  @Post('apply-defaults')
  async applyDefaults(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId) return { ok: false as const, error: 'unauthenticated' };
      if (!(await can(tx, orgId, callerId, 'nav.admin', 'edit'))) return { ok: false as const, error: 'forbidden' };
      const res = await applyStaticDataDefaults(tx, orgId);
      return { ok: true as const, callerId, ...res };
    });
    if (!out) return { ok: true, offline: true, applied: 0 };
    if (!out.ok) return out;
    for (const item of out.items) {
      void this.versions.record('static_data', item.id, item.isNewList ? 'insert' : 'update_delta', out.callerId, {
        organization_id: orgId, entity: item.entity, enum_name: item.enum_name, keys: item.keys,
      }).catch(() => {});
    }
    return { ok: true, applied: out.applied };
  }

  /** Marks currently pending Git static data additions as dismissed so they are not offered again. */
  @Post('dismiss-defaults')
  async dismissDefaults(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId) return { ok: false as const, error: 'unauthenticated' };
      if (!(await can(tx, orgId, callerId, 'nav.admin', 'edit'))) return { ok: false as const, error: 'forbidden' };
      const dismissed = await dismissStaticDataDefaults(tx, orgId);
      return { ok: true as const, dismissed };
    });
    return out ?? { ok: true, offline: true, dismissed: 0 };
  }

  /** Effective enums for a given entity category. */
  @Get(':category')
  async get(@Param('orgId') orgId: string, @Param('category') category: string, @Req() req: AuthenticatedRequest) {
    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId || !(await isOrgMember(tx, orgId, callerId))) return [];
      const rows = await tx
        .select()
        .from(static_data)
        .where(and(eq(static_data.organization_id, orgId), eq(static_data.entity, category)))
        .orderBy(asc(static_data.enum_name));
      const fromPack = (await startingRows(tx, orgId)).filter((r) => r.entity === category);
      return resolveEffectiveStaticData([...rows, ...fromPack], orgId);
    });
    return out ?? [];
  }

  @Post()
  async create(
    @Param('orgId') orgId: string,
    @Body()
    body: {
      entity: string;
      entityUuid?: string;
      enumName: string;
      values: unknown;
      translation?: unknown;
      description?: unknown;
      dialogWidth?: unknown;
    },
    @Req() req: AuthenticatedRequest,
  ) {
    if (!body.entity?.trim() || !body.enumName?.trim()) return { ok: false, error: 'entity-and-enum-name-required' };
    const description = cleanDescription(body.description);
    if (!description) return { ok: false, error: 'invalid-description' };
    const dialogWidth = cleanDialogWidth(body.dialogWidth);
    if (dialogWidth === undefined) return { ok: false, error: 'invalid-dialog-width' };
    const values = {
      organization_id: orgId,
      entity: body.entity.trim(),
      entity_uuid: body.entityUuid ?? null,
      enum_name: body.enumName.trim(),
      values: body.values ?? {},
      translation: body.translation ?? {},
      description,
      dialog_width: dialogWidth,
    };

    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId) return { ok: false as const, error: 'unauthenticated' };
      if (!(await can(tx, orgId, callerId, 'nav.admin', 'edit'))) return { ok: false as const, error: 'forbidden' };
      try {
        const [row] = await tx.insert(static_data).values(values).returning({ id: static_data.id });
        return { ok: true as const, id: row.id, callerId };
      } catch (err) {
        if (isUniqueViolation(err)) return { ok: false as const, error: 'duplicate-enum' };
        throw err;
      }
    });
    if (!out) return { ok: true, offline: true };
    if (!out.ok) return out;
    void this.versions.record('static_data', out.id, 'insert', out.callerId, { id: out.id, ...values }).catch(() => {});
    return { ok: true, id: out.id };
  }

  @Patch(':id')
  async update(
    @Param('orgId') orgId: string,
    @Param('id') id: string,
    @Body() body: { enumName?: string; values?: unknown; translation?: unknown; description?: unknown; dialogWidth?: unknown },
    @Req() req: AuthenticatedRequest,
  ) {
    const patch: Partial<typeof static_data.$inferInsert> = {};
    if (body.enumName !== undefined) patch.enum_name = body.enumName.trim();
    if (body.values !== undefined) patch.values = body.values;
    if (body.translation !== undefined) patch.translation = body.translation;
    if (body.description !== undefined) {
      const description = cleanDescription(body.description);
      if (!description) return { ok: false, error: 'invalid-description' };
      patch.description = description;
    }
    if (body.dialogWidth !== undefined) {
      const dialogWidth = cleanDialogWidth(body.dialogWidth);
      if (dialogWidth === undefined) return { ok: false, error: 'invalid-dialog-width' };
      patch.dialog_width = dialogWidth;
    }

    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId) return { ok: false as const, error: 'unauthenticated' };
      const [existing] = await tx
        .select({ id: static_data.id, organization_id: static_data.organization_id, entity: static_data.entity, enum_name: static_data.enum_name })
        .from(static_data)
        .where(eq(static_data.id, id));
      if (!existing) return { ok: false as const, error: 'not-found' };
      if (existing.organization_id !== orgId || !(await can(tx, orgId, callerId, 'nav.admin', 'edit'))) {
        return { ok: false as const, error: 'forbidden' };
      }

      if (Object.keys(patch).length > 0) {
        try {
          await tx.update(static_data).set(patch).where(and(eq(static_data.id, id), eq(static_data.organization_id, orgId)));
          if (body.values && typeof body.values === 'object' && !Array.isArray(body.values)) {
            await suppressRemovedTemplateKeys(tx, orgId, existing.entity, existing.enum_name, body.values as Record<string, unknown>);
          }
        } catch (err) {
          if (isUniqueViolation(err)) return { ok: false as const, error: 'duplicate-enum' };
          throw err;
        }
      }
      return { ok: true as const, callerId };
    });
    if (!out) return { ok: true, offline: true };
    if (!out.ok) return out;
    if (Object.keys(patch).length > 0) {
      void this.versions.record('static_data', id, 'update_delta', out.callerId, patch).catch(() => {});
    }
    return { ok: true };
  }

  @Delete(':id')
  async remove(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId) return { ok: false as const, error: 'unauthenticated' };
      const [existing] = await tx
        .select({ id: static_data.id, organization_id: static_data.organization_id, entity: static_data.entity, enum_name: static_data.enum_name })
        .from(static_data)
        .where(eq(static_data.id, id));
      if (!existing) return { ok: false as const, error: 'not-found' };
      if (existing.organization_id !== orgId || !(await can(tx, orgId, callerId, 'nav.admin', 'edit'))) {
        return { ok: false as const, error: 'forbidden' };
      }
      await tx.delete(static_data).where(and(eq(static_data.id, id), eq(static_data.organization_id, orgId)));
      await suppressRemovedTemplateKeys(tx, orgId, existing.entity, existing.enum_name);
      return { ok: true as const, callerId };
    });
    if (!out) return { ok: true, offline: true };
    if (!out.ok) return out;
    void this.versions.record('static_data', id, 'delete', out.callerId, null).catch(() => {});
    return { ok: true };
  }
}
