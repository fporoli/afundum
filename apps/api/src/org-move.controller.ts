import { Body, Controller, Get, Param, Post, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { sql } from 'drizzle-orm';
import { unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import type { Response } from 'express';
import { DbService, runInOrg } from './db.service';
import { callerUserId, isOrgOwner } from './access';
import type { AuthenticatedRequest } from './jwt.guard';
import { clock } from './clock';
import { MAX_MOVE_BYTES, passphraseError } from './org-move';
import { MoveRefusal, OrgMoveService } from './org-move.service';

/** The package's file name: the organization's slug (or name) and the day. */
export function moveFileName(slugOrName: string, day: string): string {
  const base = slugOrName.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'organization';
  return `${base}-move-${day}.orgmove`;
}

/**
 * Moving the organization to another installation (Organization settings -> Move, docs/dev/FEATURES.md "Moving an
 * organization"): its owners export it into a file encrypted with a passphrase they choose, and import such a file
 * into an organization of another installation (or of this one) whose owner they are.
 */
@Controller('organizations/:orgId/move')
export class OrgMoveController {
  constructor(
    private readonly db: DbService,
    private readonly moves: OrgMoveService,
  ) {}

  /** Whether the caller may move the organization, and which of its modules move. */
  @Get()
  async status(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (db) => {
      const callerId = req.user ? await callerUserId(db, req.user) : null;
      if (!callerId || !(await isOrgOwner(db, orgId, callerId))) return { owner: false, modules: [] };
      return { owner: true, modules: await this.moves.modules(db, orgId) };
    });
    return result ?? { owner: false, modules: [] };
  }

  /** The export: the file, streamed. Refusals answer as JSON, before anything of the file. */
  @Post('export')
  async export(@Param('orgId') orgId: string, @Body() body: { passphrase?: unknown }, @Req() req: AuthenticatedRequest, @Res() res: Response): Promise<void> {
    const refused = passphraseError(body?.passphrase);
    if (refused) {
      res.json({ ok: false, error: refused });
      return;
    }
    let started = false;
    try {
      const answer = await runInOrg(this.db, orgId, async (db) => {
        const callerId = req.user ? await callerUserId(db, req.user) : null;
        if (!callerId || !(await isOrgOwner(db, orgId, callerId))) return { ok: false, error: 'owner-only' };
        const [org] = (await db.execute(sql`SELECT slug, name FROM organizations WHERE id = ${orgId}::uuid`)).rows as { slug: string | null; name: string }[];
        const fileName = moveFileName(org?.slug || org?.name || '', clock.now().toISOString().slice(0, 10));
        await this.moves.export(db, orgId, callerId, body.passphrase as string, async (chunk) => {
          if (!started) {
            started = true;
            res.status(200);
            res.set({
              'Content-Type': 'application/octet-stream',
              'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
              'Cache-Control': 'private, no-store',
              'X-Content-Type-Options': 'nosniff',
            });
          }
          if (!res.write(chunk)) await new Promise((resolve) => res.once('drain', resolve));
        });
        return null;
      });
      if (answer === null && started) {
        res.end();
        return;
      }
      res.json(answer ?? { ok: true, offline: true });
    } catch (err) {
      if (started) {
        res.destroy(err as Error);
        return;
      }
      if (err instanceof MoveRefusal) {
        res.json({ ok: false, error: err.code, ...err.details });
        return;
      }
      throw err;
    }
  }

  /**
   * The import (`apply` not '1': only checked, nothing changes): the file and its passphrase. Answers what it holds and
   * what becomes of it here, or why it does not fit.
   */
  @Post('import')
  @UseInterceptors(FileInterceptor('file', { dest: tmpdir(), limits: { fileSize: MAX_MOVE_BYTES, files: 1 } }))
  async import(
    @Param('orgId') orgId: string,
    @Body() body: { passphrase?: unknown; apply?: unknown },
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() req: AuthenticatedRequest,
  ) {
    try {
      if (!file?.path) return { ok: false, error: 'file-required' };
      const refused = passphraseError(body?.passphrase);
      if (refused) return { ok: false, error: refused };
      const system = this.db.systemDb();
      const result = await runInOrg(this.db, orgId, async (db) => {
        const callerId = req.user ? await callerUserId(db, req.user) : null;
        if (!callerId || !(await isOrgOwner(db, orgId, callerId))) return { ok: false, error: 'owner-only' };
        const apply = body?.apply === '1' || body?.apply === true;
        const summary = await this.moves.import(db, system ?? db, orgId, callerId, file.path, body.passphrase as string, apply);
        return { ok: true, applied: apply, summary };
      });
      return result ?? { ok: true, offline: true };
    } catch (err) {
      if (err instanceof MoveRefusal) return { ok: false, error: err.code, ...err.details };
      throw err;
    } finally {
      if (file?.path) await unlink(file.path).catch(() => {});
    }
  }
}
