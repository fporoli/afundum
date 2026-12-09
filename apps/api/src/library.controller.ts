import { Body, Controller, Delete, Get, Param, Post, Put, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { sql } from 'drizzle-orm';
import type { Response } from 'express';
import { cleanLibraryName, isLibraryLevel, keepExtension, levelsSeen, type LibraryLevel } from '@apensum/shared/library';
import { grantedScopes } from '@apensum/shared/permissions';
import { DbService, runInOrg, type Db } from './db.service';
import { DocumentsService, MAX_DOCUMENT_BYTES } from './documents.service';
import { callerUserId, isOrgMember, permissionIdsOf } from './access';
import type { AuthenticatedRequest } from './jwt.guard';
import { VersionsService } from './versions.service';
import { AuditService } from './audit.service';
import { NotificationsService } from './notifications.service';
import { OrganizationsService } from './organizations.service';
import { clock } from './clock';
import { startLibrary } from './library';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** What the caller may do in the library. */
export interface LibraryRights {
  /** Read the public and the members' folders. */
  see: boolean;
  /** Read the board's folders. */
  board: boolean;
  /** Make folders and add, rename and remove files (in the folders they see). */
  edit: boolean;
}

/** The rights of these permission ids (nav.library, section.library.board). */
export function libraryRights(held: ReadonlySet<string>): LibraryRights {
  const see = grantedScopes(held, 'nav.library', 'see').has('all');
  return {
    see,
    board: see && grantedScopes(held, 'section.library.board', 'see').has('all'),
    edit: grantedScopes(held, 'nav.library', 'edit').has('all'),
  };
}

/** Whether one with these rights reads (or, editing, changes) a folder at this level. */
export function mayUseLevel(r: LibraryRights, level: LibraryLevel, change = false): boolean {
  if (!r.see || (change && !r.edit)) return false;
  return levelsSeen(r.board).includes(level);
}

interface FolderRow { id: string; level: LibraryLevel; name: string; sort_order: number }
interface FileRow { id: string; folder_id: string; document_id: string; name: string; mime_type: string; size_bytes: number | null; added_at: string; added_by_name: string | null }

/**
 * The library (module "library", changeset 181, docs/dev/FEATURES.md "Library"): the organization's folders of files at
 * three levels: public (also anyone with the link, public-library.controller.ts), the members, the board. Reading needs
 * `nav.library` see, the board's folders `section.library.board` too; changing needs `nav.library` edit. The module off
 * takes both away. Files are core documents (encrypted at rest), each file a document of the organization.
 */
@Controller('organizations/:orgId/library')
export class LibraryController {
  constructor(
    private readonly db: DbService,
    private readonly documents: DocumentsService,
    private readonly versions: VersionsService,
    private readonly notifications: NotificationsService,
    private readonly orgs: OrganizationsService,
    private readonly audit: AuditService,
  ) {}

  /** The audit log's line about the library: what happened and a folder's level (who sees it), never a name. */
  private log(orgId: string, callerId: string, action: string, targetType: string, targetId: string, metadata: Record<string, unknown> = {}): void {
    void this.audit.record(orgId, callerId, action, targetType, targetId, metadata).catch(() => {});
  }

  /** The caller and their rights; null when not a member. */
  private async caller(db: Db, orgId: string, req: AuthenticatedRequest): Promise<{ callerId: string; r: LibraryRights } | null> {
    if (!UUID.test(orgId)) return null;
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await isOrgMember(db, orgId, callerId))) return null;
    return { callerId, r: libraryRights(await permissionIdsOf(db, orgId, callerId)) };
  }

  private async folder(db: Db, orgId: string, id: unknown): Promise<FolderRow | null> {
    if (typeof id !== 'string' || !UUID.test(id)) return null;
    const [row] = (await db.execute(sql`SELECT id, level, name, sort_order FROM library_folders WHERE organization_id = ${orgId}::uuid AND id = ${id}::uuid`)).rows as unknown as FolderRow[];
    return row ?? null;
  }

  private async file(db: Db, orgId: string, id: string): Promise<{ id: string; folder_id: string; document_id: string; name: string; level: LibraryLevel } | null> {
    if (!UUID.test(id)) return null;
    const [row] = (await db.execute(sql`
      SELECT f.id, f.folder_id, f.document_id, f.name, d.level FROM library_files f JOIN library_folders d ON d.id = f.folder_id
      WHERE f.organization_id = ${orgId}::uuid AND f.id = ${id}::uuid`)).rows as { id: string; folder_id: string; document_id: string; name: string; level: LibraryLevel }[];
    return row ?? null;
  }

  /** The organization's people: their open library loads again. */
  private async changed(orgId: string, table: 'library_folders' | 'library_files', id: string): Promise<void> {
    const db = this.db.getDb();
    if (!db) return;
    const rows = (await db.execute(sql`SELECT user_id FROM organization_memberships WHERE organization_id = ${orgId}::uuid AND status = 'active'`)).rows as { user_id: string }[];
    this.notifications.changed(rows.map((r) => r.user_id), table, id);
  }

  /**
   * The folders the caller sees with their files, and what they may do. The first opening makes the starting folders
   * (the modules', else the core's, in `lang`).
   */
  @Get()
  async list(@Param('orgId') orgId: string, @Query('lang') lang: string | undefined, @Req() req: AuthenticatedRequest) {
    const empty = { ok: true as const, folders: [], levels: [] as LibraryLevel[], canEdit: false, slug: null as string | null };
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const a = await this.caller(tx, orgId, req);
      if (!a || !a.r.see) return empty;
      await startLibrary(tx, orgId, await this.orgs.modules(tx, orgId), typeof lang === 'string' ? lang : null);
      const levels = levelsSeen(a.r.board);
      const folders = (await tx.execute(sql`
        SELECT id, level, name, sort_order FROM library_folders
        WHERE organization_id = ${orgId}::uuid AND level = ANY(${`{${levels.join(',')}}`}::text[])
        ORDER BY array_position(ARRAY['public', 'members', 'board'], level), sort_order, name`)).rows as unknown as FolderRow[];
      const files = folders.length
        ? ((await tx.execute(sql`
            SELECT f.id, f.folder_id, f.document_id, f.name, d.mime_type, d.size_bytes,
                   to_char(f.added_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS added_at,
                   COALESCE(NULLIF(u.display_name, ''), NULLIF(trim(concat_ws(' ', u.first_name, u.last_name)), ''), u.email) AS added_by_name
            FROM library_files f JOIN documents d ON d.id = f.document_id LEFT JOIN users u ON u.id = f.added_by
            WHERE f.organization_id = ${orgId}::uuid AND f.folder_id = ANY(${`{${folders.map((f) => f.id).join(',')}}`}::uuid[])
            ORDER BY f.name`)).rows as unknown as FileRow[])
        : [];
      const org = await this.orgs.get(tx, orgId);
      return {
        ok: true as const,
        levels,
        canEdit: a.r.edit,
        slug: org?.slug ?? null,
        folders: folders.map((f) => ({
          id: f.id, level: f.level, name: f.name,
          files: files.filter((x) => x.folder_id === f.id).map((x) => ({
            id: x.id, name: x.name, mimeType: x.mime_type, sizeBytes: Number(x.size_bytes ?? 0), addedAt: x.added_at, addedBy: x.added_by_name,
          })),
        })),
      };
    });
    return result ?? { ...empty, offline: true };
  }

  /** A new folder at a level the caller sees. */
  @Post('folders')
  async addFolder(@Param('orgId') orgId: string, @Body() body: { level?: unknown; name?: unknown }, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const a = await this.caller(tx, orgId, req);
      if (!a) return { ok: false as const, error: 'forbidden' };
      if (!isLibraryLevel(body?.level) || !mayUseLevel(a.r, body.level, true)) return { ok: false as const, error: 'forbidden' };
      const name = cleanLibraryName(body?.name, 80);
      if (!name) return { ok: false as const, error: 'name-required' };
      const [row] = (await tx.execute(sql`
        INSERT INTO library_folders (organization_id, level, name, sort_order)
        SELECT ${orgId}::uuid, ${body.level}, ${name}, COALESCE(max(sort_order) + 1, 0) FROM library_folders WHERE organization_id = ${orgId}::uuid AND level = ${body.level}
        RETURNING id`)).rows as { id: string }[];
      return { ok: true as const, id: row.id, callerId: a.callerId, level: body.level, name };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('library_folders', result.id, 'insert', result.callerId, { level: result.level, name: result.name }).catch(() => {});
    this.log(orgId, result.callerId, 'library.folder.create', 'library_folder', result.id, { level: result.level });
    void this.changed(orgId, 'library_folders', result.id).catch(() => {});
    return { ok: true, id: result.id };
  }

  /** Renames a folder or moves it to another level (both levels the caller's). */
  @Put('folders/:id')
  async updateFolder(@Param('orgId') orgId: string, @Param('id') id: string, @Body() body: { level?: unknown; name?: unknown }, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const a = await this.caller(tx, orgId, req);
      const folder = a ? await this.folder(tx, orgId, id) : null;
      if (!a || !folder || !mayUseLevel(a.r, folder.level, true)) return { ok: false as const, error: 'not-found' };
      const level = body?.level === undefined ? folder.level : body.level;
      if (!isLibraryLevel(level) || !mayUseLevel(a.r, level, true)) return { ok: false as const, error: 'forbidden' };
      const name = body?.name === undefined ? folder.name : cleanLibraryName(body.name, 80);
      if (!name) return { ok: false as const, error: 'name-required' };
      await tx.execute(sql`UPDATE library_folders SET level = ${level}, name = ${name} WHERE id = ${folder.id}::uuid`);
      return { ok: true as const, callerId: a.callerId, level, name };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('library_folders', id, 'update', result.callerId, { level: result.level, name: result.name }).catch(() => {});
    this.log(orgId, result.callerId, 'library.folder.update', 'library_folder', id, { level: result.level });
    void this.changed(orgId, 'library_folders', id).catch(() => {});
    return { ok: true };
  }

  /** Removes an empty folder. */
  @Delete('folders/:id')
  async removeFolder(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const a = await this.caller(tx, orgId, req);
      const folder = a ? await this.folder(tx, orgId, id) : null;
      if (!a || !folder || !mayUseLevel(a.r, folder.level, true)) return { ok: false as const, error: 'not-found' };
      const [used] = (await tx.execute(sql`SELECT count(*)::int AS n FROM library_files WHERE folder_id = ${folder.id}::uuid`)).rows as { n: number }[];
      if (used.n > 0) return { ok: false as const, error: 'folder-not-empty' };
      await tx.execute(sql`DELETE FROM library_folders WHERE id = ${folder.id}::uuid`);
      return { ok: true as const, callerId: a.callerId, folder };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('library_folders', id, 'delete', result.callerId, { level: result.folder.level, name: result.folder.name }).catch(() => {});
    this.log(orgId, result.callerId, 'library.folder.delete', 'library_folder', id);
    void this.changed(orgId, 'library_folders', id).catch(() => {});
    return { ok: true };
  }

  /** Adds a file to a folder (`folderId` in the form). */
  @Post('files')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_DOCUMENT_BYTES } }))
  async addFile(@Param('orgId') orgId: string, @Body() body: { folderId?: unknown }, @UploadedFile() file: Express.Multer.File | undefined, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const a = await this.caller(tx, orgId, req);
      const folder = a ? await this.folder(tx, orgId, body?.folderId) : null;
      if (!a || !folder || !mayUseLevel(a.r, folder.level, true)) return { ok: false as const, error: 'not-found' };
      if (!file) return { ok: false as const, error: 'file-required' };
      const name = cleanLibraryName(file.originalname) ?? 'document';
      const id = ((await tx.execute(sql`SELECT uuid_generate_v4() AS id`)).rows[0] as { id: string }).id;
      const documentId = await this.documents.upload(tx, orgId, a.callerId, file, { table: 'library_files', id });
      await tx.execute(sql`
        INSERT INTO library_files (id, organization_id, folder_id, document_id, name, added_by, added_at)
        VALUES (${id}::uuid, ${orgId}::uuid, ${folder.id}::uuid, ${documentId}::uuid, ${name}, ${a.callerId}::uuid, ${clock.now().toISOString()}::timestamptz)`);
      return { ok: true as const, id, callerId: a.callerId, folderId: folder.id, name };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('library_files', result.id, 'insert', result.callerId, { folderId: result.folderId, name: result.name }).catch(() => {});
    this.log(orgId, result.callerId, 'library.file.upload', 'library_file', result.id);
    void this.changed(orgId, 'library_files', result.id).catch(() => {});
    return { ok: true, id: result.id };
  }

  /** Renames a file (its extension kept when the new name has none) or moves it to another folder. */
  @Put('files/:id')
  async updateFile(@Param('orgId') orgId: string, @Param('id') id: string, @Body() body: { name?: unknown; folderId?: unknown }, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const a = await this.caller(tx, orgId, req);
      const row = a ? await this.file(tx, orgId, id) : null;
      if (!a || !row || !mayUseLevel(a.r, row.level, true)) return { ok: false as const, error: 'not-found' };
      const target = body?.folderId === undefined ? { id: row.folder_id, level: row.level } : await this.folder(tx, orgId, body.folderId);
      if (!target || !mayUseLevel(a.r, target.level, true)) return { ok: false as const, error: 'not-found' };
      const cleaned = body?.name === undefined ? row.name : cleanLibraryName(body.name);
      if (!cleaned) return { ok: false as const, error: 'name-required' };
      const name = keepExtension(cleaned, row.name);
      await tx.execute(sql`UPDATE library_files SET name = ${name}, folder_id = ${target.id}::uuid WHERE id = ${row.id}::uuid`);
      return { ok: true as const, callerId: a.callerId, folderId: target.id, name };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('library_files', id, 'update', result.callerId, { folderId: result.folderId, name: result.name }).catch(() => {});
    this.log(orgId, result.callerId, 'library.file.update', 'library_file', id);
    void this.changed(orgId, 'library_files', id).catch(() => {});
    return { ok: true };
  }

  /** Removes a file and its document. */
  @Delete('files/:id')
  async removeFile(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const a = await this.caller(tx, orgId, req);
      const row = a ? await this.file(tx, orgId, id) : null;
      if (!a || !row || !mayUseLevel(a.r, row.level, true)) return { ok: false as const, error: 'not-found' };
      await tx.execute(sql`DELETE FROM library_files WHERE id = ${row.id}::uuid`);
      await this.documents.remove(tx, row.document_id);
      return { ok: true as const, callerId: a.callerId, row };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('library_files', id, 'delete', result.callerId, { folderId: result.row.folder_id, name: result.row.name }).catch(() => {});
    this.log(orgId, result.callerId, 'library.file.delete', 'library_file', id);
    void this.changed(orgId, 'library_files', id).catch(() => {});
    return { ok: true };
  }

  /** A file of a folder the caller sees, under its name in the library. */
  @Get('files/:id/download')
  async download(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response): Promise<void> {
    const found = await runInOrg(this.db, orgId, async (tx) => {
      const a = await this.caller(tx, orgId, req);
      const row = a ? await this.file(tx, orgId, id) : null;
      if (!a || !row || !mayUseLevel(a.r, row.level)) return undefined;
      const doc = await this.documents.get(tx, row.document_id);
      return doc ? { ...doc, file_name: row.name } : undefined;
    });
    if (!found) {
      res.status(404).json({ ok: false, error: 'not-found' });
      return;
    }
    await this.documents.send(res, found);
  }
}
