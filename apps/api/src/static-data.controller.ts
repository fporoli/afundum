import { Body, Controller, Delete, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { and, asc, eq, isNull, or } from 'drizzle-orm';
import { DbService } from './db.service';
import { VersionsService } from './versions.service';
import { callerUserId, can, isOrgMember } from './access';
import type { AuthenticatedRequest } from './jwt.guard';
import { static_data } from './db/schema';
import { cleanDescription, cleanDialogWidth } from '@apensum/shared/staticData';
import { residencePermits, type Lang } from '@apensum/shared/country';
import { orgCountry } from './country';

export interface StaticDataRowLike {
  organization_id: string | null;
  entity: string;
  enum_name: string;
}

/**
 * Collapses global (`organization_id === null`) and organization-specific rows per
 * `(entity, enum_name)`: an org row overrides any global row with the same key pair.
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
 * The lists the organization's country pack keeps (its residence permits, `users`/`residence_permits`), as rows of
 * all organizations: an organization's own row of the same list replaces them, and a country without one has none.
 * Their id names the pack: they are not stored, so nobody edits or deletes them (an organization keeps its own copy).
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

  /** All enum definitions visible in this org (org-specific + global `organization_id IS NULL`), for Admin Settings. */
  @Get()
  async listAll(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return [];
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await isOrgMember(db, orgId, callerId))) return [];
    const rows = await db
      .select()
      .from(static_data)
      .where(or(eq(static_data.organization_id, orgId), isNull(static_data.organization_id)))
      .orderBy(asc(static_data.entity), asc(static_data.enum_name), asc(static_data.organization_id));
    // The country pack's lists, where no stored row of all organizations has them.
    const stored = new Set(rows.filter((r) => r.organization_id === null).map((r) => `${r.entity}\0${r.enum_name}`));
    const fromPack = packStaticRows(await orgCountry(db, orgId)).filter((r) => !stored.has(`${r.entity}\0${r.enum_name}`));
    return [...rows, ...fromPack];
  }

  /** Effective enums for a given entity category, resolving org overrides over global rows. */
  @Get(':category')
  async get(@Param('orgId') orgId: string, @Param('category') category: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return [];
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await isOrgMember(db, orgId, callerId))) return [];
    const rows = await db
      .select()
      .from(static_data)
      .where(
        and(
          or(eq(static_data.organization_id, orgId), isNull(static_data.organization_id)),
          eq(static_data.entity, category),
        ),
      )
      .orderBy(asc(static_data.enum_name));
    // The country pack's lists come after the stored rows: a stored one of the same list wins.
    const fromPack = packStaticRows(await orgCountry(db, orgId)).filter((r) => r.entity === category);
    return resolveEffectiveStaticData([...rows, ...fromPack], orgId);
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
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };

    // Always the org's own row: rows for all organizations come only from migrations.
    if (!(await can(db, orgId, callerId, 'nav.admin', 'edit'))) return { ok: false, error: 'forbidden' };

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
    try {
      const [row] = await db.insert(static_data).values(values).returning({ id: static_data.id });
      void this.versions.record('static_data', row.id, 'insert', callerId, { id: row.id, ...values }).catch(() => {});
      return { ok: true, id: row.id };
    } catch (err) {
      if (isUniqueViolation(err)) return { ok: false, error: 'duplicate-enum' };
      throw err;
    }
  }

  @Patch(':id')
  async update(
    @Param('orgId') orgId: string,
    @Param('id') id: string,
    @Body() body: { enumName?: string; values?: unknown; translation?: unknown; description?: unknown; dialogWidth?: unknown },
    @Req() req: AuthenticatedRequest,
  ) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };

    const [existing] = await db
      .select({ id: static_data.id, organization_id: static_data.organization_id })
      .from(static_data)
      .where(eq(static_data.id, id));
    if (!existing) return { ok: false, error: 'not-found' };

    // Rows for all organizations are read-only: an org copies one (create) and edits its copy.
    if (existing.organization_id === null) return { ok: false, error: 'global-read-only' };
    if (existing.organization_id !== orgId || !(await can(db, orgId, callerId, 'nav.admin', 'edit'))) return { ok: false, error: 'forbidden' };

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

    if (Object.keys(patch).length > 0) {
      try {
        await db.update(static_data).set(patch).where(and(eq(static_data.id, id), eq(static_data.organization_id, orgId)));
        void this.versions.record('static_data', id, 'update_delta', callerId, patch).catch(() => {});
      } catch (err) {
        if (isUniqueViolation(err)) return { ok: false, error: 'duplicate-enum' };
        throw err;
      }
    }
    return { ok: true };
  }

  @Delete(':id')
  async remove(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId) return { ok: false, error: 'unauthenticated' };

    const [existing] = await db
      .select({ id: static_data.id, organization_id: static_data.organization_id })
      .from(static_data)
      .where(eq(static_data.id, id));
    if (!existing) return { ok: false, error: 'not-found' };

    // Rows for all organizations are read-only: an org copies one (create) and edits its copy.
    if (existing.organization_id === null) return { ok: false, error: 'global-read-only' };
    if (existing.organization_id !== orgId || !(await can(db, orgId, callerId, 'nav.admin', 'edit'))) return { ok: false, error: 'forbidden' };

    await db.delete(static_data).where(and(eq(static_data.id, id), eq(static_data.organization_id, orgId)));
    void this.versions.record('static_data', id, 'delete', callerId, null).catch(() => {});
    return { ok: true };
  }
}
