import { Controller, Delete, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { DbService } from './db.service';
import { callerUserId, isOperator, type Executor } from './access';
import type { AuthenticatedRequest } from './jwt.guard';
import { defaultStaticDataTemplates } from './static-data-templates';

/**
 * Super Admin -> Default lists: read-only viewer of the Git-managed static data templates
 * (`apps/api/templates/static-data.json`). Edits belong in Git; organizations adopt new additions manually.
 */
@Controller('operator/static-data')
export class OperatorStaticDataController {
  constructor(private readonly dbService: DbService) {}

  private async operator(db: Executor, req: AuthenticatedRequest): Promise<string | null> {
    const id = req.user ? await callerUserId(db, req.user) : null;
    return id && (await isOperator(db, id)) ? id : null;
  }

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db || !(await this.operator(db, req))) return [];
    return defaultStaticDataTemplates().map((t) => ({
      id: `tpl:${t.entity}:${t.enum_name}`,
      organization_id: null,
      entity: t.entity,
      entity_uuid: null,
      enum_name: t.enum_name,
      values: t.values,
      translation: t.translation,
      operator_keys: [] as string[],
      description: t.description,
      dialog_width: t.dialog_width,
      readonly: true,
    }));
  }

  @Post()
  async create(@Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true };
    if (!(await this.operator(db, req))) return { ok: false, error: 'forbidden' };
    return { ok: false, error: 'git-managed-read-only' };
  }

  @Patch(':id')
  async update(@Param('id') _id: string, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true };
    if (!(await this.operator(db, req))) return { ok: false, error: 'forbidden' };
    return { ok: false, error: 'git-managed-read-only' };
  }

  @Delete(':id')
  async remove(@Param('id') _id: string, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true };
    if (!(await this.operator(db, req))) return { ok: false, error: 'forbidden' };
    return { ok: false, error: 'git-managed-read-only' };
  }
}
