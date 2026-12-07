import { Body, Controller, Delete, Get, Param, Put, Req } from '@nestjs/common';
import { formById, GROUPS_KEY, checkCustomField, checkCustomKey, checkFieldOverride, checkGroupsOverride, formWithCustom, mergeForm } from '@apensum/shared/fields';
import { DbService, runInOrg, type Db } from './db.service';
import { callerUserId, isOrgDeveloper, isOrgMember } from './access';
import type { AuthenticatedRequest } from './jwt.guard';
import { AuditService } from './audit.service';
import { VersionsService } from './versions.service';
import { FieldsService, loadLayers } from './fields.service';

/**
 * Form templates (docs/FIELD_CONFIG.md): every member reads the merged template of their org;
 * an org's developer edits the org layer (`field_config`, organization_id NOT NULL). Global defaults
 * come from Git (`@apensum/shared/fields`). Every write is checked against the code registry.
 */
@Controller()
export class FieldsController {
  constructor(
    private readonly db: DbService,
    private readonly fields: FieldsService,
    private readonly audit: AuditService,
    private readonly versionsService: VersionsService,
  ) {}

  /** Whether the caller may use design mode in this org. */
  @Get('organizations/:orgId/form-design-access')
  async designAccess(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId) return { ok: true, canDesign: false };
      return { ok: true, canDesign: await isOrgDeveloper(tx, orgId, callerId) };
    });
    return out ?? { ok: true, offline: true, canDesign: false };
  }

  @Get('organizations/:orgId/forms/:formId')
  async get(@Param('orgId') orgId: string, @Param('formId') formId: string, @Req() req: AuthenticatedRequest) {
    const form = formById(formId);
    if (!form) return { ok: false, error: 'unknown-form' };
    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId || !(await isOrgMember(tx, orgId, callerId))) return { ok: false, error: 'forbidden' };
      return { ok: true, form: await this.fields.resolved(orgId, formId, tx) };
    });
    return out ?? { ok: true, offline: true, form: mergeForm(form) };
  }

  /** The code defaults and both layers separately, so the design panel can show where each value comes from. */
  @Get('organizations/:orgId/forms/:formId/layers')
  async layers(@Param('orgId') orgId: string, @Param('formId') formId: string, @Req() req: AuthenticatedRequest) {
    const form = formById(formId);
    if (!form) return { ok: false, error: 'unknown-form' };
    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId || !(await isOrgDeveloper(tx, orgId, callerId))) return { ok: false, error: 'forbidden' };
      const layers = await loadLayers(tx, orgId, formId);
      return { ok: true, code: form, ...layers };
    });
    return out ?? { ok: true, offline: true, code: form, global: { fields: {}, groups: {} }, org: { fields: {}, groups: {} } };
  }

  @Put('organizations/:orgId/forms/:formId/fields/:fieldKey')
  async putOrg(
    @Param('orgId') orgId: string,
    @Param('formId') formId: string,
    @Param('fieldKey') fieldKey: string,
    @Body() body: { config?: unknown; custom?: boolean },
    @Req() req: AuthenticatedRequest,
  ) {
    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId || !(await isOrgDeveloper(tx, orgId, callerId))) {
        return { callerId: null, result: { ok: false as const, error: 'forbidden' } };
      }
      return { callerId, result: await this.save(tx, orgId, formId, fieldKey, body?.config, body?.custom === true) };
    });
    if (!out) return { ok: true, offline: true };
    const { callerId, result } = out;
    if (!callerId || !result.ok) return result;
    if ('stored' in result && result.stored) {
      void this.versionsService
        .record('field_config', result.versionId, 'update', callerId, { organization_id: orgId, form_id: formId, field_key: fieldKey, is_custom: result.isCustom, config: result.stored })
        .catch(() => {});
      void this.audit.record(orgId, callerId, 'fields.update', 'form', formId, { field: fieldKey }).catch(() => {});
      return { ok: true, config: result.stored };
    }
    if ('deletedId' in result && result.deletedId) {
      void this.versionsService
        .record('field_config', result.deletedId, 'delete', callerId, { organization_id: orgId, form_id: formId, field_key: fieldKey })
        .catch(() => {});
    }
    void this.audit.record(orgId, callerId, 'fields.update', 'form', formId, { field: fieldKey }).catch(() => {});
    return { ok: true };
  }

  @Delete('organizations/:orgId/forms/:formId/fields/:fieldKey')
  async deleteOrg(
    @Param('orgId') orgId: string,
    @Param('formId') formId: string,
    @Param('fieldKey') fieldKey: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId || !(await isOrgDeveloper(tx, orgId, callerId))) {
        return { callerId: null, result: { ok: false as const, error: 'forbidden' } };
      }
      return { callerId, result: await this.remove(tx, orgId, formId, fieldKey) };
    });
    if (!out) return { ok: true, offline: true };
    const { callerId, result } = out;
    if (!callerId || !result.ok) return result;
    if ('stored' in result && result.stored) {
      void this.versionsService
        .record('field_config', result.versionId, 'update', callerId, { organization_id: orgId, form_id: formId, field_key: fieldKey, is_custom: result.isCustom, config: result.stored })
        .catch(() => {});
    } else if ('deletedId' in result && result.deletedId) {
      void this.versionsService
        .record('field_config', result.deletedId, 'delete', callerId, { organization_id: orgId, form_id: formId, field_key: fieldKey })
        .catch(() => {});
    }
    void this.audit.record(orgId, callerId, 'fields.reset', 'form', formId, { field: fieldKey }).catch(() => {});
    return { ok: true };
  }

  /**
   * Checks the org layer's config for one field (or `$groups`) against the code registry and stores it.
   * A custom field (`custom`, or a key the layer already defines as custom) is checked as a
   * definition instead: a new key must be free in the code and org layers.
   */
  private async save(db: Db, orgId: string, formId: string, fieldKey: string, config: unknown, custom = false) {
    const form = formById(formId);
    if (!form) return { ok: false as const, error: 'unknown-form' };
    const invalid = (reason: string, property?: string) => ({ ok: false as const, error: 'field-config-invalid', reason, property });

    if (fieldKey === GROUPS_KEY) {
      const check = checkGroupsOverride(form, config);
      if (!check.ok) return invalid(check.reason, check.property);
      if (Object.keys(check.value).length === 0) return this.remove(db, orgId, formId, fieldKey);
      return this.store(db, orgId, formId, fieldKey, { groups: check.value }, false);
    }

    const layers = await loadLayers(db, orgId, formId);
    const own = layers.org;
    const previous = own.custom?.[fieldKey];
    if (previous || custom) {
      if (!previous) {
        const taken = [...Object.keys(layers.global.custom ?? {}), ...Object.keys(layers.org.custom ?? {}), ...Object.keys(own.fields)];
        const key = checkCustomKey(form, fieldKey, taken);
        if (!key.ok) return invalid(key.reason, 'key');
      }
      const check = checkCustomField(form, fieldKey, config, previous);
      if (!check.ok) return invalid(check.reason, check.property);
      return this.store(db, orgId, formId, fieldKey, check.value, true);
    }

    const check = checkFieldOverride(formWithCustom(form, layers.global), fieldKey, config);
    if (!check.ok) return invalid(check.reason, check.property);
    if (Object.keys(check.value).length === 0) return this.remove(db, orgId, formId, fieldKey);
    return this.store(db, orgId, formId, fieldKey, check.value, false);
  }

  private async store(db: Db, orgId: string, formId: string, fieldKey: string, stored: object, isCustom: boolean) {
    const id = await this.fields.saveOverride(db, orgId, formId, fieldKey, stored, isCustom);
    return { ok: true as const, versionId: id, isCustom, stored };
  }

  /** Resets a field to inherited. A custom field is retired instead: its key stays taken and stored values stay. */
  private async remove(db: Db, orgId: string, formId: string, fieldKey: string) {
    if (!formById(formId)) return { ok: false as const, error: 'unknown-form' };
    if (fieldKey !== GROUPS_KEY) {
      const layers = await loadLayers(db, orgId, formId);
      const custom = layers.org.custom?.[fieldKey];
      if (custom) return this.store(db, orgId, formId, fieldKey, { ...custom, retired: true }, true);
    }
    const deletedId = await this.fields.removeOverride(db, orgId, formId, fieldKey);
    return { ok: true as const, deletedId };
  }
}
