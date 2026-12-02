import { Injectable, Logger } from '@nestjs/common';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { AuditService } from './audit.service';
import { appBaseUrl } from './app-url';
import { isPdf } from './case-document-text';
import { sqlNow } from './clock';
import { type Db } from './db.service';
import { currentMasterKey, masterKeys, openSecret, sealSecret } from './document-crypto';
import { DocumentsService } from './documents.service';
import {
  buildCreateRequest, buildSignedDocumentRequest, buildStatusRequest, cleanBaseUrl,
  defaultBaseUrl, esignKeyHint, mapProviderStatus, normalizeProvider, normalizeQuality,
  parseProviderCreateResponse, type EsignProvider, type EsignQuality, type EsignSourceTable, type EsignStatus, type ProviderCredentials,
} from './esign';
import { NotificationsService } from './notifications.service';
import { esignSource } from './esign-sources';

export type FetchLike = typeof fetch;

export interface EsignPublicConfig {
  configured: boolean;
  possible: boolean;
  provider: EsignProvider | null;
  apiUser: string | null;
  baseUrl: string | null;
  defaultUrl: string | null;
  signatureQuality: EsignQuality;
  keyHint: string | null;
  webhookUrl: string | null;
}

export interface EsignRequestRow {
  id: string;
  organization_id: string;
  source_table: EsignSourceTable;
  source_id: string;
  provider: EsignProvider;
  quality: EsignQuality;
  external_id: string | null;
  signing_url: string | null;
  signer_email: string;
  signer_name: string;
  title: string;
  status: EsignStatus;
  signed_document_id: string | null;
  requested_by_user_id: string | null;
  created_at: string;
  completed_at: string | null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * BYOK Swiss E-Signature service: seals/unseals per-organization Skribble / DeepSign credentials
 * under DOCUMENTS_KEY, creates remote signature requests for personnel documents and modules' records
 * (ApiPlugin.esignSources), follows their state from the provider (on a sync or a webhook's nudge) and
 * archives signed PDFs, except for end-to-end encrypted records: those are never stored on the server.
 */
@Injectable()
export class EsignService {
  private readonly logger = new Logger('EsignService');

  constructor(
    private readonly documents: DocumentsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  async getPublicConfig(db: Db, orgId: string): Promise<EsignPublicConfig> {
    const possible = currentMasterKey() !== null;
    const rows = await db.execute(sql`
      SELECT provider, api_user, base_url, signature_quality, webhook_secret, key_hint
      FROM organization_esign_keys
      WHERE organization_id = ${orgId}::uuid`);
    const row = rows.rows[0] as {
      provider: EsignProvider;
      api_user: string | null;
      base_url: string | null;
      signature_quality: EsignQuality;
      webhook_secret: string;
      key_hint: string | null;
    } | undefined;
    if (!row) {
      return {
        configured: false,
        possible,
        provider: null,
        apiUser: null,
        baseUrl: null,
        defaultUrl: null,
        signatureQuality: 'FES',
        keyHint: null,
        webhookUrl: null,
      };
    }
    return {
      configured: true,
      possible,
      provider: row.provider,
      apiUser: row.api_user,
      baseUrl: row.base_url,
      defaultUrl: defaultBaseUrl(row.provider),
      signatureQuality: row.signature_quality,
      keyHint: row.key_hint,
      webhookUrl: `${appBaseUrl()}/api/v1/esign/webhook/${orgId}?token=${row.webhook_secret}`,
    };
  }

  async saveConfig(
    db: Db,
    orgId: string,
    callerId: string,
    body: {
      provider?: unknown;
      apiUser?: unknown;
      apiKey?: unknown;
      baseUrl?: unknown;
      signatureQuality?: unknown;
    },
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const master = currentMasterKey();
    if (!master) return { ok: false, error: 'esign-master-key-missing' };

    const provider = normalizeProvider(body.provider);
    if (!provider) return { ok: false, error: 'esign-invalid-provider' };

    const quality = body.signatureQuality === undefined ? 'FES' : normalizeQuality(body.signatureQuality);
    if (!quality) return { ok: false, error: 'esign-invalid-quality' };

    const urlCheck = cleanBaseUrl(body.baseUrl, provider);
    if (!urlCheck.ok) return urlCheck;

    const apiUser = typeof body.apiUser === 'string' && body.apiUser.trim()
      ? body.apiUser.trim().slice(0, 200)
      : null;

    const existing = (await db.execute(sql`
      SELECT webhook_secret, sealed_secret, key_id, key_hint
      FROM organization_esign_keys
      WHERE organization_id = ${orgId}::uuid`)).rows[0] as {
      webhook_secret: string;
      sealed_secret: string;
      key_id: string;
      key_hint: string | null;
    } | undefined;

    const rawSecret = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
    if (!rawSecret && !existing) return { ok: false, error: 'esign-key-required' };
    if (rawSecret && rawSecret.length > 500) return { ok: false, error: 'esign-invalid-key' };

    const sealed = rawSecret
      ? { ...sealSecret(rawSecret, master), hint: esignKeyHint(rawSecret) }
      : { sealed: existing!.sealed_secret, keyId: existing!.key_id, hint: existing!.key_hint };

    const webhookSecret = existing?.webhook_secret || randomBytes(24).toString('hex');

    await db.execute(sql`
      INSERT INTO organization_esign_keys (
        organization_id, provider, api_user, base_url, signature_quality,
        webhook_secret, sealed_secret, key_id, key_hint, updated_at, updated_by
      ) VALUES (
        ${orgId}::uuid, ${provider}, ${apiUser}, ${urlCheck.url}, ${quality},
        ${webhookSecret}, ${sealed.sealed}, ${sealed.keyId}, ${sealed.hint}, ${sqlNow()}, ${callerId}::uuid
      )
      ON CONFLICT (organization_id) DO UPDATE SET
        provider = EXCLUDED.provider,
        api_user = EXCLUDED.api_user,
        base_url = EXCLUDED.base_url,
        signature_quality = EXCLUDED.signature_quality,
        sealed_secret = EXCLUDED.sealed_secret,
        key_id = EXCLUDED.key_id,
        key_hint = EXCLUDED.key_hint,
        updated_at = ${sqlNow()},
        updated_by = EXCLUDED.updated_by`);

    void this.audit.record(orgId, callerId, 'esign.config.save', 'organization_esign_keys', orgId, { provider, quality }).catch(() => {});
    return { ok: true };
  }

  async deleteConfig(db: Db, orgId: string, callerId: string): Promise<void> {
    await db.execute(sql`DELETE FROM organization_esign_keys WHERE organization_id = ${orgId}::uuid`);
    void this.audit.record(orgId, callerId, 'esign.config.delete', 'organization_esign_keys', orgId).catch(() => {});
  }

  private async unsealCredentials(db: Db, orgId: string): Promise<{
    creds: ProviderCredentials;
    defaultQuality: EsignQuality;
    webhookSecret: string;
  } | { error: string }> {
    const keys = masterKeys();
    if (!keys.length) return { error: 'esign-master-key-missing' };

    const row = (await db.execute(sql`
      SELECT provider, api_user, base_url, signature_quality, webhook_secret, sealed_secret, key_id
      FROM organization_esign_keys
      WHERE organization_id = ${orgId}::uuid`)).rows[0] as {
      provider: EsignProvider;
      api_user: string | null;
      base_url: string | null;
      signature_quality: EsignQuality;
      webhook_secret: string;
      sealed_secret: string;
      key_id: string;
    } | undefined;
    if (!row) return { error: 'esign-not-configured' };

    try {
      const apiKey = openSecret(row.sealed_secret, row.key_id, keys);
      return {
        creds: { provider: row.provider, apiUser: row.api_user, apiKey, baseUrl: row.base_url },
        defaultQuality: row.signature_quality,
        webhookSecret: row.webhook_secret,
      };
    } catch {
      return { error: 'esign-key-unreadable' };
    }
  }

  async listForSource(db: Db, orgId: string, sourceTable: EsignSourceTable, sourceId: string): Promise<EsignRequestRow[]> {
    const rows = await db.execute(sql`
      SELECT id, organization_id, source_table, source_id, provider, quality, external_id, signing_url,
             signer_email, signer_name, title, status, signed_document_id, requested_by_user_id,
             to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS created_at,
             to_char(completed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS completed_at
      FROM esign_requests
      WHERE organization_id = ${orgId}::uuid AND source_table = ${sourceTable} AND source_id = ${sourceId}::uuid
      ORDER BY created_at DESC LIMIT 20`);
    return rows.rows as unknown as EsignRequestRow[];
  }

  async getRequest(db: Db, orgId: string, requestId: string): Promise<EsignRequestRow | null> {
    const rows = await db.execute(sql`
      SELECT id, organization_id, source_table, source_id, provider, quality, external_id, signing_url,
             signer_email, signer_name, title, status, signed_document_id, requested_by_user_id,
             to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS created_at,
             to_char(completed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS completed_at
      FROM esign_requests
      WHERE id = ${requestId}::uuid AND organization_id = ${orgId}::uuid`);
    return (rows.rows[0] as unknown as EsignRequestRow) ?? null;
  }

  async initiateSigning(
    db: Db,
    params: {
      orgId: string;
      callerId: string;
      sourceTable: EsignSourceTable;
      sourceId: string;
      /** Stored and shown in the app (requests, notifications); for an end-to-end encrypted record one that says nothing of it. */
      title: string;
      /** The title the provider shows the signer; default `title`. */
      documentTitle?: string;
      pdfBuffer: Buffer;
      signerEmail: string;
      signerName: string;
      quality?: unknown;
      fetchFn?: FetchLike;
    },
  ): Promise<{ ok: true; request: EsignRequestRow } | { ok: false; error: string }> {
    const signerEmail = params.signerEmail.trim().slice(0, 320);
    const signerName = (params.signerName.trim() || signerEmail).slice(0, 200);
    if (!EMAIL_RE.test(signerEmail)) return { ok: false, error: 'esign-invalid-email' };
    if (!params.pdfBuffer.length || !isPdf(params.pdfBuffer)) return { ok: false, error: 'esign-pdf-required' };

    const cfg = await this.unsealCredentials(db, params.orgId);
    if ('error' in cfg) return { ok: false, error: cfg.error };

    const quality = params.quality === undefined || params.quality === ''
      ? cfg.defaultQuality
      : normalizeQuality(params.quality);
    if (!quality) return { ok: false, error: 'esign-invalid-quality' };

    const callbackUrl = `${appBaseUrl()}/api/v1/esign/webhook/${params.orgId}?token=${cfg.webhookSecret}`;
    const spec = buildCreateRequest(cfg.creds, {
      title: (params.documentTitle ?? params.title).trim().slice(0, 280) || 'Document',
      signerEmail,
      signerName,
      quality,
      pdfBase64: params.pdfBuffer.toString('base64'),
      callbackUrl,
    });

    const fetcher = params.fetchFn ?? fetch;
    let parsed: { externalId: string | null; signingUrl: string | null; status: EsignStatus };
    try {
      const resp = await fetcher(spec.url, {
        method: 'POST',
        headers: spec.headers,
        body: JSON.stringify(spec.body),
        signal: AbortSignal.timeout(20_000),
      });
      if (!resp.ok) {
        if (resp.status === 401 || resp.status === 403) return { ok: false, error: 'esign-provider-auth-failed' };
        return { ok: false, error: 'esign-provider-rejected' };
      }
      const data = (await resp.json()) as Record<string, unknown>;
      parsed = parseProviderCreateResponse(cfg.creds.provider, data);
    } catch (err) {
      this.logger.warn(`E-Sign create request failed for ${params.orgId}: ${err instanceof Error ? err.message : err}`);
      return { ok: false, error: 'esign-provider-unreachable' };
    }

    const rows = await db.execute(sql`
      INSERT INTO esign_requests (
        organization_id, source_table, source_id, provider, quality, external_id, signing_url,
        signer_email, signer_name, title, status, requested_by_user_id, created_at
      ) VALUES (
        ${params.orgId}::uuid, ${params.sourceTable}, ${params.sourceId}::uuid, ${cfg.creds.provider},
        ${quality}, ${parsed.externalId}, ${parsed.signingUrl}, ${signerEmail}, ${signerName},
        ${params.title.trim().slice(0, 280) || 'Document'}, ${parsed.status}, ${params.callerId}::uuid, ${sqlNow()}
      )
      RETURNING id, organization_id, source_table, source_id, provider, quality, external_id, signing_url,
                signer_email, signer_name, title, status, signed_document_id, requested_by_user_id,
                to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS created_at,
                to_char(completed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS completed_at`);
    const created = rows.rows[0] as unknown as EsignRequestRow;
    void this.audit.record(params.orgId, params.callerId, 'esign.request.create', params.sourceTable, params.sourceId, {
      requestId: created.id, provider: cfg.creds.provider, quality,
    }).catch(() => {});
    return { ok: true, request: created };
  }

  /** Refreshes request status from the provider API and archives signed PDF when applicable. */
  async syncRequest(
    db: Db,
    orgId: string,
    requestId: string,
    callerId: string | null,
    fetchFn: FetchLike = fetch,
  ): Promise<{ ok: true; request: EsignRequestRow } | { ok: false; error: string }> {
    const reqRow = await this.getRequest(db, orgId, requestId);
    if (!reqRow) return { ok: false, error: 'not-found' };
    if (!reqRow.external_id) return { ok: true, request: reqRow };

    const cfg = await this.unsealCredentials(db, orgId);
    if ('error' in cfg) return { ok: false, error: cfg.error };

    const spec = buildStatusRequest(cfg.creds, reqRow.external_id);
    let nextStatus: EsignStatus;
    try {
      const resp = await fetchFn(spec.url, { headers: spec.headers, signal: AbortSignal.timeout(15_000) });
      if (!resp.ok) return { ok: false, error: 'esign-provider-rejected' };
      const data = (await resp.json()) as Record<string, unknown>;
      nextStatus = mapProviderStatus(data.status_overall ?? data.status);
    } catch {
      return { ok: false, error: 'esign-provider-unreachable' };
    }

    const updated = await this.applyStatusTransition(db, reqRow, nextStatus, cfg.creds, callerId, fetchFn);
    return { ok: true, request: updated };
  }

  /** Downloads the signed PDF either from local encrypted Documents storage or directly from the provider. */
  async fetchSignedPdf(
    db: Db,
    reqRow: EsignRequestRow,
    fetchFn: FetchLike = fetch,
  ): Promise<{ buffer: Buffer; fileName: string } | null> {
    if (reqRow.signed_document_id) {
      const doc = await this.documents.get(db, reqRow.signed_document_id);
      if (doc) {
        return { buffer: await this.documents.read(doc), fileName: doc.file_name };
      }
    }
    if (!reqRow.external_id || reqRow.status !== 'signed') return null;
    const cfg = await this.unsealCredentials(db, reqRow.organization_id);
    if ('error' in cfg) return null;
    const spec = buildSignedDocumentRequest(cfg.creds, reqRow.external_id);
    try {
      const resp = await fetchFn(spec.url, { headers: spec.headers, signal: AbortSignal.timeout(20_000) });
      if (!resp.ok) return null;
      const buf = Buffer.from(await resp.arrayBuffer());
      if (!isPdf(buf)) return null;
      const safe = reqRow.title.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'signed';
      return { buffer: buf, fileName: `${safe}-signed.pdf` };
    } catch {
      return null;
    }
  }

  /** Handles an unauthenticated provider webhook after verifying the org-specific callback secret token. */
  async handleWebhook(
    db: Db,
    orgId: string,
    token: string,
    payload: Record<string, unknown>,
    fetchFn: FetchLike = fetch,
  ): Promise<{ ok: true; updated: boolean } | { ok: false; error: string }> {
    const cfgRow = (await db.execute(sql`
      SELECT webhook_secret FROM organization_esign_keys WHERE organization_id = ${orgId}::uuid`))
      .rows[0] as { webhook_secret: string } | undefined;
    const expected = cfgRow?.webhook_secret ?? '';
    if (!expected || Buffer.byteLength(token) !== Buffer.byteLength(expected)
      || !timingSafeEqual(Buffer.from(token), Buffer.from(expected))) {
      return { ok: false, error: 'unauthorized' };
    }

    const externalId = typeof payload.document_id === 'string'
      ? payload.document_id
      : typeof payload.signature_request_id === 'string'
        ? payload.signature_request_id
        : typeof payload.id === 'string'
          ? payload.id
          : typeof payload.requestId === 'string'
            ? payload.requestId
            : null;
    if (!externalId) return { ok: true, updated: false };

    const reqRow = (await db.execute(sql`
      SELECT id, organization_id, source_table, source_id, provider, quality, external_id, signing_url,
             signer_email, signer_name, title, status, signed_document_id, requested_by_user_id,
             to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS created_at,
             to_char(completed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS completed_at
      FROM esign_requests
      WHERE organization_id = ${orgId}::uuid AND external_id = ${externalId}
      ORDER BY created_at DESC LIMIT 1`)).rows[0] as unknown as EsignRequestRow | undefined;
    if (!reqRow) return { ok: true, updated: false };

    // The callback only says that something changed: the status is asked of the provider with the organization's own
    // credentials, never taken from the callback (its URL carries the token, which may end up in a log on the way).
    const synced = await this.syncRequest(db, orgId, reqRow.id, null, fetchFn);
    return synced.ok ? { ok: true, updated: true } : { ok: false, error: synced.error };
  }

  private async applyStatusTransition(
    db: Db,
    reqRow: EsignRequestRow,
    nextStatus: EsignStatus,
    creds: ProviderCredentials | null,
    actorId: string | null,
    fetchFn: FetchLike,
  ): Promise<EsignRequestRow> {
    let signedDocId = reqRow.signed_document_id;

    const source = esignSource(reqRow.source_table);
    if (nextStatus === 'signed' && !signedDocId && creds && reqRow.external_id) {
      // An end-to-end encrypted record (the module says so): its signed PDF is never stored on the server; the browser
      // fetches it through signed-pdf and keeps it sealed.
      const endToEnd = source ? await source.endToEnd(db, { orgId: reqRow.organization_id, objectId: reqRow.source_id }).catch(() => true) : false;
      if (!endToEnd) {
        signedDocId = await this.archiveSignedPdf(db, reqRow, creds, fetchFn).catch(() => null);
      }
    }
    if (nextStatus === 'signed' && reqRow.status !== 'signed' && source?.onSigned) {
      await source.onSigned(db, { orgId: reqRow.organization_id, objectId: reqRow.source_id })
        .catch((err) => this.logger.warn(`onSigned of ${reqRow.source_table} failed: ${err instanceof Error ? err.message : err}`));
    }

    const done = nextStatus !== 'pending';
    const updated = (await db.execute(sql`
      UPDATE esign_requests
      SET status = ${nextStatus},
          signed_document_id = coalesce(${signedDocId}::uuid, signed_document_id),
          completed_at = CASE WHEN ${done} AND completed_at IS NULL THEN ${sqlNow()} ELSE completed_at END
      WHERE id = ${reqRow.id}::uuid
      RETURNING id, organization_id, source_table, source_id, provider, quality, external_id, signing_url,
                signer_email, signer_name, title, status, signed_document_id, requested_by_user_id,
                to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS created_at,
                to_char(completed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS completed_at`))
      .rows[0] as unknown as EsignRequestRow;

    if (nextStatus !== reqRow.status) {
      void this.audit.record(reqRow.organization_id, actorId, `esign.request.${nextStatus}`, reqRow.source_table, reqRow.source_id, {
        requestId: reqRow.id,
      }).catch(() => {});
      if (reqRow.requested_by_user_id && done) {
        void this.notifications.notifyMany({
          organizationId: reqRow.organization_id,
          recipientUserIds: [reqRow.requested_by_user_id],
          type: `esign.${nextStatus}`,
          title: `${reqRow.title}: ${nextStatus}`,
          sourceTable: reqRow.source_table,
          sourceTableUuid: reqRow.source_id,
          data: { esignRequestId: reqRow.id, status: nextStatus },
        }).catch(() => {});
      }
    }
    return updated;
  }

  private async archiveSignedPdf(
    db: Db,
    reqRow: EsignRequestRow,
    creds: ProviderCredentials,
    fetchFn: FetchLike,
  ): Promise<string | null> {
    if (!reqRow.external_id) return null;
    const spec = buildSignedDocumentRequest(creds, reqRow.external_id);
    const resp = await fetchFn(spec.url, { headers: spec.headers, signal: AbortSignal.timeout(20_000) });
    if (!resp.ok) return null;
    const buf = Buffer.from(await resp.arrayBuffer());
    if (!isPdf(buf)) return null;
    const safe = reqRow.title.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'signed';
    return this.documents.store(
      db,
      reqRow.organization_id,
      reqRow.requested_by_user_id,
      { name: `${safe}-signed.pdf`, mimeType: 'application/pdf', buffer: buf },
      { table: reqRow.source_table, id: reqRow.source_id },
    );
  }
}
