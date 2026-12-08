import { Controller, Get, Param, Res } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Response } from 'express';
import { DbService, type Db } from './db.service';
import { DocumentsService } from './documents.service';
import { OrganizationsService } from './organizations.service';
import { Public } from './jwt.guard';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * The library's public folders (library.controller.ts, level `public`) for anyone with the link `#/library/<slug>`
 * (web PublicLibrary.tsx), e.g. a club's statutes and its forms for those who want to join: the organization's name,
 * those folders and their files, nothing else (who added them, when). Only while the module is on.
 */
@Controller('public/library')
export class PublicLibraryController {
  constructor(
    private readonly db: DbService,
    private readonly documents: DocumentsService,
    private readonly orgs: OrganizationsService,
  ) {}

  /** The organization of a slug whose library is on. */
  private async open(db: Db, slug: string): Promise<{ id: string; name: string } | null> {
    const org = await this.orgs.bySlug(db, slug);
    return org && (await this.orgs.moduleOn(db, org.id, 'library')) ? org : null;
  }

  @Public()
  @Get(':slug')
  async list(@Param('slug') slug: string, @Res({ passthrough: true }) res: Response) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true, folders: [] };
    const org = await this.open(db, slug);
    if (!org) return { ok: false, error: 'not-found' };
    const folders = (await db.execute(sql`
      SELECT id, name FROM library_folders WHERE organization_id = ${org.id}::uuid AND level = 'public' ORDER BY sort_order, name`)).rows as { id: string; name: string }[];
    const files = (await db.execute(sql`
      SELECT f.id, f.folder_id, f.name, d.mime_type, d.size_bytes
      FROM library_files f JOIN library_folders l ON l.id = f.folder_id JOIN documents d ON d.id = f.document_id
      WHERE f.organization_id = ${org.id}::uuid AND l.level = 'public' ORDER BY f.name`)).rows as { id: string; folder_id: string; name: string; mime_type: string; size_bytes: number | null }[];
    res.set('Cache-Control', 'public, max-age=60');
    return {
      ok: true,
      name: org.name,
      folders: folders.map((f) => ({
        id: f.id,
        name: f.name,
        files: files.filter((x) => x.folder_id === f.id).map((x) => ({ id: x.id, name: x.name, mimeType: x.mime_type, sizeBytes: Number(x.size_bytes ?? 0) })),
      })),
    };
  }

  /** A file of a public folder. */
  @Public()
  @Get(':slug/files/:id')
  async download(@Param('slug') slug: string, @Param('id') id: string, @Res() res: Response): Promise<void> {
    const db = this.db.getDb();
    const org = db && UUID.test(id) ? await this.open(db, slug) : null;
    const [row] = db && org
      ? ((await db.execute(sql`
          SELECT f.document_id, f.name FROM library_files f JOIN library_folders l ON l.id = f.folder_id
          WHERE f.organization_id = ${org.id}::uuid AND f.id = ${id}::uuid AND l.level = 'public'`)).rows as { document_id: string; name: string }[])
      : [];
    const doc = db && row ? await this.documents.get(db, row.document_id) : undefined;
    if (!doc) {
      res.status(404).json({ ok: false, error: 'not-found' });
      return;
    }
    await this.documents.send(res, { ...doc, file_name: row.name });
  }
}
