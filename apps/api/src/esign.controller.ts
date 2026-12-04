import { Body, Controller, Delete, Get, Header, Param, Post, Put, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { sql } from 'drizzle-orm';
import { callerUserId, can, isManagerOf, isOrgMember } from './access';
import { DbService, type Db } from './db.service';
import { DocumentsService } from './documents.service';
import type { EsignSourceTable } from './esign';
import { CORE_ESIGN_SOURCE, esignSource, isEsignSourceKind } from './esign-sources';
import { modulesOf } from './modules-of';
import { EsignService } from './esign.service';
import { Public, type AuthenticatedRequest } from './jwt.guard';
import { PERSONNEL_OBJECT } from './personnel-documents.controller';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * BYOK Swiss E-Signature endpoints (Skribble / DeepSign):
 * - Organization Settings: manage encrypted provider credentials
 * - Personnel documents (the core's) and modules' records (ApiPlugin.esignSources, e.g. case assessments): query requests,
 *   initiate signing (personnel here, a module through its own route), sync state, download signed PDFs
 * - Provider webhook: @Public callback authenticated by per-org webhook token
 */
@Controller()
export class EsignController {
  constructor(
    private readonly dbService: DbService,
    private readonly esign: EsignService,
    private readonly documents: DocumentsService,
  ) {}

  @Get('organizations/:orgId/esign/config')
  @Header('Cache-Control', 'private, no-store')
  async getConfig(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true, configured: false, possible: false };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !UUID.test(orgId) || !(await can(db, orgId, callerId, 'nav.orgSettings', 'see'))) {
      return { ok: false, error: 'forbidden' };
    }
    const config = await this.esign.getPublicConfig(db, orgId);
    return {
      ok: true,
      ...config,
      canEdit: await can(db, orgId, callerId, 'nav.orgSettings', 'edit'),
    };
  }

  @Put('organizations/:orgId/esign/config')
  async putConfig(
    @Param('orgId') orgId: string,
    @Req() req: AuthenticatedRequest,
    @Body() body: { provider?: unknown; apiUser?: unknown; apiKey?: unknown; baseUrl?: unknown; signatureQuality?: unknown },
  ) {
    const db = this.dbService.getDb();
    if (!db) return { ok: false, error: 'offline' };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !UUID.test(orgId) || !(await can(db, orgId, callerId, 'nav.orgSettings', 'edit'))) {
      return { ok: false, error: 'forbidden' };
    }
    const saved = await this.esign.saveConfig(db, orgId, callerId, body ?? {});
    if (!saved.ok) return saved;
    return { ok: true, ...(await this.esign.getPublicConfig(db, orgId)) };
  }

  @Delete('organizations/:orgId/esign/config')
  async deleteConfig(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: false, error: 'offline' };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !UUID.test(orgId) || !(await can(db, orgId, callerId, 'nav.orgSettings', 'edit'))) {
      return { ok: false, error: 'forbidden' };
    }
    await this.esign.deleteConfig(db, orgId, callerId);
    return { ok: true };
  }

  @Get('organizations/:orgId/esign/requests')
  async listRequests(
    @Param('orgId') orgId: string,
    @Query('sourceTable') sourceTable: string,
    @Query('sourceId') sourceId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true, configured: false, requests: [] };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !UUID.test(orgId) || !UUID.test(sourceId ?? '') || !isEsignSourceKind(sourceTable)) {
      return { ok: false, error: 'forbidden' };
    }
    const allowed = await this.canSeeSource(db, orgId, callerId, sourceTable as EsignSourceTable, sourceId);
    if (!allowed) return { ok: false, error: 'forbidden' };
    const [cfg, requests] = await Promise.all([
      this.esign.getPublicConfig(db, orgId),
      this.esign.listForSource(db, orgId, sourceTable as EsignSourceTable, sourceId),
    ]);
    return {
      ok: true,
      configured: cfg.configured,
      provider: cfg.provider,
      defaultQuality: cfg.signatureQuality,
      requests,
    };
  }

  @Post('organizations/:orgId/esign/personnel-documents/:docId')
  async signPersonnelDoc(
    @Param('orgId') orgId: string,
    @Param('docId') docId: string,
    @Req() req: AuthenticatedRequest,
    @Body() body: { signerEmail?: unknown; signerName?: unknown; quality?: unknown },
  ) {
    const db = this.dbService.getDb();
    if (!db) return { ok: false, error: 'offline' };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !UUID.test(orgId) || !UUID.test(docId)) return { ok: false, error: 'forbidden' };

    const row = (await db.execute(sql`
      SELECT p.id, p.user_id, p.title, p.document_id, coalesce(u.display_name, u.email) AS default_name, u.email AS default_email
      FROM personnel_documents p JOIN users u ON u.id = p.user_id
      WHERE p.id = ${docId}::uuid AND p.organization_id = ${orgId}::uuid`))
      .rows[0] as {
      id: string;
      user_id: string;
      title: string;
      document_id: string;
      default_name: string | null;
      default_email: string;
    } | undefined;
    if (!row || !(await can(db, orgId, callerId, PERSONNEL_OBJECT, 'edit', row.user_id))) {
      return { ok: false, error: 'forbidden' };
    }

    const doc = await this.documents.get(db, row.document_id);
    if (!doc) return { ok: false, error: 'not-found' };
    // A confidential document cannot be read by the server, so it cannot go to the signing provider either.
    if (DocumentsService.isConfidential(doc)) return { ok: false, error: 'confidential-document' };
    const pdfBuffer = await this.documents.read(doc);

    const signerEmail = typeof body?.signerEmail === 'string' && body.signerEmail.trim()
      ? body.signerEmail.trim()
      : row.default_email;
    const signerName = typeof body?.signerName === 'string' && body.signerName.trim()
      ? body.signerName.trim()
      : (row.default_name || signerEmail);

    return this.esign.initiateSigning(db, {
      orgId,
      callerId,
      sourceTable: 'personnel_documents',
      sourceId: row.id,
      title: row.title,
      pdfBuffer,
      signerEmail,
      signerName,
      quality: body?.quality,
    });
  }

  @Post('organizations/:orgId/esign/requests/:requestId/sync')
  async syncRequest(@Param('orgId') orgId: string, @Param('requestId') requestId: string, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: false, error: 'offline' };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !UUID.test(orgId) || !UUID.test(requestId)) return { ok: false, error: 'forbidden' };
    const reqRow = await this.esign.getRequest(db, orgId, requestId);
    if (!reqRow || !(await this.canSeeSource(db, orgId, callerId, reqRow.source_table, reqRow.source_id))) {
      return { ok: false, error: 'forbidden' };
    }
    return this.esign.syncRequest(db, orgId, requestId, callerId);
  }

  @Get('organizations/:orgId/esign/requests/:requestId/signed-pdf')
  async signedPdf(
    @Param('orgId') orgId: string,
    @Param('requestId') requestId: string,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ): Promise<void> {
    const db = this.dbService.getDb();
    const callerId = db && req.user ? await callerUserId(db, req.user) : null;
    const reqRow = db && callerId && UUID.test(orgId) && UUID.test(requestId)
      ? await this.esign.getRequest(db, orgId, requestId)
      : null;
    if (!db || !callerId || !reqRow || !(await this.canSeeSource(db, orgId, callerId, reqRow.source_table, reqRow.source_id))) {
      res.status(403).json({ ok: false, error: 'forbidden' });
      return;
    }
    const pdf = await this.esign.fetchSignedPdf(db, reqRow);
    if (!pdf) {
      res.status(404).json({ ok: false, error: 'not-found' });
      return;
    }
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(pdf.fileName)}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    res.send(pdf.buffer);
  }

  /** Provider webhook authenticated via per-org callback token (?token= or x-webhook-secret / Bearer). */
  @Public()
  @Post('esign/webhook/:orgId')
  async webhook(
    @Param('orgId') orgId: string,
    @Query('token') queryToken: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Body() body: Record<string, unknown>,
    @Res() res: Response,
  ): Promise<void> {
    const db = this.dbService.getDb();
    if (!db || !UUID.test(orgId)) {
      res.status(404).json({ ok: false, error: 'not-found' });
      return;
    }
    const auth = req.headers?.authorization;
    const token = (queryToken?.trim()
      || (typeof req.headers?.['x-webhook-secret'] === 'string' ? req.headers['x-webhook-secret'].trim() : '')
      || (typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''));
    const out = await this.esign.handleWebhook(db, orgId, token, body ?? {});
    if (!out.ok) {
      // A wrong token is refused; anything else (the provider not answering our question) asks it to try again.
      res.status(out.error === 'unauthorized' ? 401 : 502).json(out);
      return;
    }
    res.json(out);
  }

  /** Whether the caller may see a record's requests (personnel documents: the core's rule; else the module's, esignSources). */
  private async canSeeSource(
    db: Db,
    orgId: string,
    callerId: string,
    sourceTable: EsignSourceTable,
    sourceId: string,
  ): Promise<boolean> {
    if (!(await isOrgMember(db, orgId, callerId))) return false;
    if (sourceTable === CORE_ESIGN_SOURCE) {
      const row = (await db.execute(sql`
        SELECT user_id, visible_to_employee, visible_to_manager
        FROM personnel_documents
        WHERE id = ${sourceId}::uuid AND organization_id = ${orgId}::uuid`))
        .rows[0] as { user_id: string; visible_to_employee: boolean; visible_to_manager: boolean } | undefined;
      if (!row) return false;
      if (row.user_id === callerId) return row.visible_to_employee;
      if (await can(db, orgId, callerId, PERSONNEL_OBJECT, 'see', row.user_id)) return true;
      return row.visible_to_manager && (await isManagerOf(db, orgId, callerId, row.user_id));
    }
    // A module's record: its own rule, while its module is on (it may not read the core's tables, nor the core its).
    const source = esignSource(sourceTable);
    if (!source) return false;
    if (source.module && (await modulesOf(db, orgId))[source.module] !== true) return false;
    return (await source.access(db, { orgId, objectId: sourceId, userId: callerId })) === true;
  }
}
