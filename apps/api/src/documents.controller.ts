import { Controller, Get, Param, Req, Res } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Response } from 'express';
import { DbService, runInOrg, type Db } from './db.service';
import { DocumentsService, type PersonalDocument } from './documents.service';
import { TimesheetDocumentsService } from './timesheet-documents.service';
import { callerUserId, can, canSeeUserData, isOrgMember } from './access';
import { AuditService } from './audit.service';
import type { AuthenticatedRequest } from './jwt.guard';
import { clock } from './clock';
import { documentLocks } from './vault-groups.service';

export type { PersonalDocument } from './documents.service';

const iso = (column: string) => sql.raw(`to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`);

/**
 * Documents (nav.documents): every document that concerns the caller, in one list. The PDFs of
 * their approved timesheets and monthly project reports (timesheet-documents.service.ts), the
 * evidence of their absences, the attachments of the requests they sent, the personnel-file
 * documents HR shared with them, the scheduled reports sent to them, and what plugins add
 * (DocumentsService.registerPersonalDocuments, e.g. expense receipts). Strictly
 * the caller's own: no person picker, and a download is checked against the same list. Opening the
 * list first issues the current year's missing PDFs (months approved before PDFs existed).
 */
@Controller('organizations/:orgId/documents')
export class DocumentsController {
  constructor(
    private readonly db: DbService,
    private readonly documents: DocumentsService,
    private readonly timesheetDocs: TimesheetDocumentsService,
  ) {}

  @Get()
  async list(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    return (await runInOrg(this.db, orgId, async (tx) => {
      const callerId = await this.caller(tx, orgId, req);
      if (!callerId) return { ok: false, error: 'forbidden', documents: [] };
      await this.timesheetDocs.issueMissing(tx, orgId, callerId, clock.now().getFullYear());
      return { ok: true, userId: callerId, documents: await withLocks(tx, orgId, await this.own(tx, orgId, callerId), callerId) };
    })) ?? { ok: true, offline: true, documents: [] };
  }

  /** One of the caller's documents (any category). */
  @Get(':documentId/download')
  async download(@Param('orgId') orgId: string, @Param('documentId') documentId: string, @Req() req: AuthenticatedRequest, @Res() res: Response): Promise<void> {
    const doc = /^[0-9a-f-]{36}$/i.test(documentId)
      ? await runInOrg(this.db, orgId, async (tx) => {
          const callerId = await this.caller(tx, orgId, req);
          if (!callerId) return undefined;
          const mine = (await this.own(tx, orgId, callerId)).some((d) => d.documentId === documentId);
          return mine ? this.documents.get(tx, documentId) : undefined;
        })
      : undefined;
    if (!doc) {
      res.status(404).json({ ok: false, error: 'not-found' });
      return;
    }
    await this.documents.send(res, doc);
  }

  private async caller(db: Db, orgId: string, req: AuthenticatedRequest): Promise<string | null> {
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await isOrgMember(db, orgId, callerId))) return null;
    return (await can(db, orgId, callerId, 'nav.documents', 'see', callerId)) ? callerId : null;
  }

  /** Everything that concerns `userId`, newest first. */
  own(db: Db, orgId: string, userId: string): Promise<PersonalDocument[]> {
    return personalDocumentsOf(db, this.documents, orgId, userId);
  }
}

/** The documents with each confidential one's lock for the caller. */
async function withLocks(db: Db, orgId: string, docs: PersonalDocument[], callerId: string): Promise<PersonalDocument[]> {
  const locks = await documentLocks(db, orgId, docs.map((d) => d.documentId), callerId);
  return docs.map((d) => ({ ...d, lock: locks[d.documentId.toLowerCase()] ?? null }));
}

/** Everything that concerns `userId`, newest first (the Documents page's list; no access check here). */
export async function personalDocumentsOf(db: Db, documents: DocumentsService, orgId: string, userId: string): Promise<PersonalDocument[]> {
  const result = await db.execute(sql`
    SELECT * FROM (
      -- Timesheet PDFs and monthly project reports (current and superseded).
      SELECT d.id AS document_id, td.kind AS category,
             coalesce(td.timesheet_period_id::text, to_char(td.period_start, 'YYYY-MM-DD')) AS source_id,
             d.file_name, d.mime_type, d.size_bytes, to_char(td.period_start, 'YYYY-MM-DD') AS date,
             ${iso('td.issued_at')} AS added_at, td.superseded_at IS NOT NULL AS superseded, '{}'::jsonb AS context
      FROM timesheet_documents td
      JOIN documents d ON d.id = td.document_id
      WHERE td.organization_id = ${orgId} AND td.user_id = ${userId}
      UNION ALL
      -- The personnel file's documents HR shared with the person (personnel-documents.controller.ts).
      SELECT d.id, 'personnel', p.id::text, d.file_name, d.mime_type, d.size_bytes,
             to_char(coalesce(p.document_date, d.created_at::date), 'YYYY-MM-DD'),
             ${iso('d.created_at')}, false, jsonb_build_object('title', p.title, 'category', p.category, 'effectiveDate', p.effective_date,
               'requireAck', p.require_ack, 'acknowledgedAt', p.acknowledged_at)
      FROM personnel_documents p JOIN documents d ON d.id = p.document_id
      WHERE p.organization_id = ${orgId} AND p.user_id = ${userId} AND p.visible_to_employee
      UNION ALL
      -- Scheduled reports delivered to the person (report-schedules.service.ts), made with their own rights.
      SELECT d.id, 'report', rr.id::text, d.file_name, d.mime_type, d.size_bytes, to_char(rr.ran_at AT TIME ZONE 'UTC', 'YYYY-MM-DD'),
             ${iso('rr.ran_at')}, false, jsonb_build_object('title', rr.title, 'from', rr.period_from, 'to', rr.period_to)
      FROM report_runs rr JOIN documents d ON d.id = rr.document_id
      WHERE rr.organization_id = ${orgId} AND rr.user_id = ${userId}
      UNION ALL
      -- Absence evidence (doctor's notes, ...).
      SELECT d.id, 'absence', a.id::text, d.file_name, d.mime_type, d.size_bytes, to_char(a.date_start, 'YYYY-MM-DD'),
             ${iso('d.created_at')}, false,
             jsonb_build_object('absenceType', a.absence_type, 'dateEnd', to_char(a.date_end, 'YYYY-MM-DD'), 'status', a.status)
      FROM absences a JOIN documents d ON d.id = a.document_id
      WHERE a.organization_id = ${orgId} AND a.user_id = ${userId}
      UNION ALL
      -- Attachments of the requests the person sent (theirs and the handlers' answers).
      SELECT d.id, 'flow', r.id::text, d.file_name, d.mime_type, d.size_bytes, to_char(m.posted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD'),
             ${iso('d.created_at')}, false, jsonb_build_object('subject', r.subject)
      FROM flows r
      JOIN flow_messages m ON m.flow_id = r.id
      JOIN documents d ON d.source_table = 'flow_messages' AND d.source_table_id = m.id
      WHERE r.organization_id = ${orgId} AND r.requester_user_id = ${userId}
    ) docs
    ORDER BY date DESC, added_at DESC, file_name`);
  const core: PersonalDocument[] = (result.rows as Record<string, unknown>[]).map((r) => ({
    documentId: r.document_id as string,
    category: r.category as string,
    sourceId: r.source_id as string,
    fileName: r.file_name as string,
    mimeType: r.mime_type as string,
    sizeBytes: Number(r.size_bytes),
    date: r.date as string,
    addedAt: r.added_at as string,
    superseded: r.superseded === true,
    context: (r.context as Record<string, string | number | null>) ?? {},
  }));
  const sources = [...documents.personalDocumentSources()];
  if (sources.length === 0) return core;
  const added = (await Promise.all(sources.map(([category, list]) => list(db, orgId, userId).then((rows) => rows.map((d) => ({ ...d, category }))))))
    .flat();
  return mergeDocuments(core, added);
}

/**
 * The core's categories someone else sees of a person, by the permission object whose `see` on that person shows them
 * (or their place above the person in the reporting line): the timesheet PDFs, project reports and absence evidence.
 * Never their requests' attachments, the reports sent to them, or the personnel file (shown in its own panel).
 */
export const CORE_DOCUMENTS_SEEN_WITH: Readonly<Record<string, string>> = {
  timesheet: 'nav.timesheet',
  project_timesheet: 'nav.projectTimesheet',
  absence: 'nav.absences',
};

/** The documents of the categories in `seen`, in their order. */
export function documentsSeen(docs: readonly PersonalDocument[], seen: ReadonlySet<string>): PersonalDocument[] {
  return docs.filter((d) => seen.has(d.category));
}

/**
 * Another person's documents (the HR dashboard's Documents): what `GET documents` gives that person, of the categories
 * the caller may see of them (CORE_DOCUMENTS_SEEN_WITH, the plugins' `documentsSeenWith`). One's own: all of them.
 */
@Controller('organizations/:orgId/people/:userId/documents')
export class PersonDocumentsController {
  constructor(
    private readonly db: DbService,
    private readonly documents: DocumentsService,
    private readonly timesheetDocs: TimesheetDocumentsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list(@Param('orgId') orgId: string, @Param('userId') userId: string, @Req() req: AuthenticatedRequest) {
    return (await runInOrg(this.db, orgId, async (tx) => {
      const access = await this.access(tx, orgId, userId, req);
      if (!access) return { ok: false, error: 'forbidden', documents: [] };
      if (access.seen.has('timesheet') || access.seen.has('project_timesheet')) await this.timesheetDocs.issueMissing(tx, orgId, userId, clock.now().getFullYear());
      return { ok: true, userId, documents: await withLocks(tx, orgId, documentsSeen(await personalDocumentsOf(tx, this.documents, orgId, userId), access.seen), access.callerId) };
    })) ?? { ok: true, offline: true, documents: [] };
  }

  @Get(':documentId/download')
  async download(@Param('orgId') orgId: string, @Param('userId') userId: string, @Param('documentId') documentId: string, @Req() req: AuthenticatedRequest, @Res() res: Response): Promise<void> {
    const out = /^[0-9a-f-]{36}$/i.test(documentId)
      ? await runInOrg(this.db, orgId, async (tx) => {
          const access = await this.access(tx, orgId, userId, req);
          if (!access) return null;
          const listed = documentsSeen(await personalDocumentsOf(tx, this.documents, orgId, userId), access.seen).some((d) => d.documentId === documentId);
          const doc = listed ? await this.documents.get(tx, documentId) : undefined;
          return doc ? { callerId: access.callerId, doc } : null;
        })
      : null;
    if (!out) {
      res.status(404).json({ ok: false, error: 'not-found' });
      return;
    }
    // That someone opened another person's document, never which one.
    if (out.callerId !== userId) void this.audit.record(orgId, out.callerId, 'document.read-other', 'user', userId).catch(() => {});
    await this.documents.send(res, out.doc);
  }

  /** The caller and the categories they see of `userId` (all of one's own); null without any. */
  private async access(db: Db, orgId: string, userId: string, req: AuthenticatedRequest): Promise<{ callerId: string; seen: Set<string> } | null> {
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !/^[0-9a-f-]{36}$/i.test(userId) || !(await isOrgMember(db, orgId, callerId)) || !(await isOrgMember(db, orgId, userId))) return null;
    const seenWith = new Map([...Object.entries(CORE_DOCUMENTS_SEEN_WITH), ...this.documents.personalDocumentsSeenWith()]);
    if (userId === callerId) {
      if (!(await can(db, orgId, callerId, 'nav.documents', 'see', callerId))) return null;
      return { callerId, seen: new Set(['personnel', 'report', 'flow', ...seenWith.keys(), ...this.documents.personalDocumentSources().keys()]) };
    }
    const seen = new Set<string>();
    for (const [category, object] of seenWith) if (await canSeeUserData(db, orgId, callerId, object, userId)) seen.add(category);
    return seen.size ? { callerId, seen } : null;
  }
}

/** The core's list (sorted by the database) with the plugins' documents put in, in the same order. */
export function mergeDocuments(core: readonly PersonalDocument[], added: readonly PersonalDocument[]): PersonalDocument[] {
  const before = (a: PersonalDocument, b: PersonalDocument) =>
    a.date !== b.date ? a.date > b.date : a.addedAt !== b.addedAt ? a.addedAt > b.addedAt : a.fileName < b.fileName;
  const out = [...core];
  for (const d of [...added].sort((a, b) => (before(a, b) ? -1 : before(b, a) ? 1 : 0))) {
    let at = out.findIndex((x) => before(d, x));
    if (at < 0) at = out.length;
    out.splice(at, 0, d);
  }
  return out;
}
