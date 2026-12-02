/**
 * Provider-agnostic Swiss E-Signature adapter (Skribble REST API v2 & DeepSign REST API v1).
 * Pure helpers so payload formatting, URL validation, auth headers, and status mapping are unit-tested cleanly.
 */

export const ESIGN_PROVIDERS = ['skribble', 'deepsign'] as const;
export type EsignProvider = (typeof ESIGN_PROVIDERS)[number];

export const ESIGN_QUALITIES = ['FES', 'QES'] as const;
export type EsignQuality = (typeof ESIGN_QUALITIES)[number];

export const ESIGN_STATUSES = ['pending', 'signed', 'declined', 'cancelled', 'expired'] as const;
export type EsignStatus = (typeof ESIGN_STATUSES)[number];

/** What is signed: `personnel_documents` (the core's) or a module's registered kind (esign-sources.ts, `cases.assessments`). */
export type EsignSourceTable = string;

const DEFAULT_BASE_URLS: Record<EsignProvider, string> = {
  skribble: 'https://api.skribble.com/v2',
  deepsign: 'https://api.deepsign.swiss/v1',
};

export function normalizeProvider(value: unknown): EsignProvider | null {
  return ESIGN_PROVIDERS.includes(value as EsignProvider) ? (value as EsignProvider) : null;
}

export function normalizeQuality(value: unknown): EsignQuality | null {
  return ESIGN_QUALITIES.includes(value as EsignQuality) ? (value as EsignQuality) : null;
}

export function defaultBaseUrl(provider: EsignProvider): string {
  return DEFAULT_BASE_URLS[provider];
}

/** Validates an optional custom API base URL: must be HTTPS with no embedded credentials. */
export function cleanBaseUrl(value: unknown, provider: EsignProvider): { ok: true; url: string | null } | { ok: false; error: string } {
  if (value === undefined || value === null || value === '') return { ok: true, url: null };
  if (typeof value !== 'string') return { ok: false, error: 'esign-invalid-url' };
  const trimmed = value.trim().replace(/\/+$/, '');
  if (!trimmed) return { ok: true, url: null };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return { ok: false, error: 'esign-invalid-url' };
    }
    return { ok: true, url: trimmed.slice(0, 500) };
  } catch {
    return { ok: false, error: 'esign-invalid-url' };
  }
}

export function esignKeyHint(secret: string): string | null {
  return secret.length >= 12 ? secret.slice(-4) : null;
}

export function mapProviderStatus(raw: unknown): EsignStatus {
  const s = String(raw ?? '').trim().toUpperCase();
  if (s === 'SIGNED' || s === 'COMPLETED' || s === 'DONE' || s === 'FINISHED') return 'signed';
  if (s === 'DECLINED' || s === 'REJECTED') return 'declined';
  if (s === 'WITHDRAWN' || s === 'CANCELLED' || s === 'CANCELED' || s === 'REVOKED') return 'cancelled';
  if (s === 'EXPIRED' || s === 'TIMED_OUT') return 'expired';
  return 'pending';
}

export interface ProviderCredentials {
  provider: EsignProvider;
  apiUser: string | null;
  apiKey: string;
  baseUrl: string | null;
}

export function providerAuthHeaders(creds: ProviderCredentials): Record<string, string> {
  if (creds.provider === 'skribble' && creds.apiUser) {
    const basic = Buffer.from(`${creds.apiUser}:${creds.apiKey}`, 'utf8').toString('base64');
    return { Authorization: `Basic ${basic}` };
  }
  return {
    Authorization: `Bearer ${creds.apiKey}`,
    ...(creds.apiUser ? { 'X-Client-Id': creds.apiUser } : {}),
  };
}

export interface CreateSignaturePayload {
  title: string;
  signerEmail: string;
  signerName: string;
  quality: EsignQuality;
  pdfBase64: string;
  callbackUrl: string | null;
}

export function buildCreateRequest(creds: ProviderCredentials, input: CreateSignaturePayload): {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
} {
  const base = (creds.baseUrl || defaultBaseUrl(creds.provider)).replace(/\/+$/, '');
  const auth = providerAuthHeaders(creds);

  if (creds.provider === 'skribble') {
    return {
      url: `${base}/signature-requests`,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...auth },
      body: {
        title: input.title,
        content: input.pdfBase64,
        content_type: 'application/pdf',
        legislation: 'ZERTES',
        quality: input.quality,
        signatures: [{ signer_email_address: input.signerEmail }],
        ...(input.callbackUrl
          ? {
              callback_success_url: input.callbackUrl,
              callback_update_url: input.callbackUrl,
              callback_error_url: input.callbackUrl,
            }
          : {}),
      },
    };
  }

  // DeepSign REST API v1
  return {
    url: `${base}/signature-requests`,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...auth },
    body: {
      title: input.title,
      quality: input.quality,
      document: {
        contentBase64: input.pdfBase64,
        mimeType: 'application/pdf',
        fileName: 'document.pdf',
      },
      signers: [{ email: input.signerEmail, name: input.signerName }],
      ...(input.callbackUrl ? { webhookUrl: input.callbackUrl } : {}),
    },
  };
}

export function buildStatusRequest(creds: ProviderCredentials, externalId: string): {
  url: string;
  headers: Record<string, string>;
} {
  const base = (creds.baseUrl || defaultBaseUrl(creds.provider)).replace(/\/+$/, '');
  return {
    url: `${base}/signature-requests/${encodeURIComponent(externalId)}`,
    headers: { Accept: 'application/json', ...providerAuthHeaders(creds) },
  };
}

export function buildSignedDocumentRequest(creds: ProviderCredentials, externalId: string): {
  url: string;
  headers: Record<string, string>;
} {
  const base = (creds.baseUrl || defaultBaseUrl(creds.provider)).replace(/\/+$/, '');
  const path = creds.provider === 'skribble'
    ? `/signature-requests/${encodeURIComponent(externalId)}/content`
    : `/signature-requests/${encodeURIComponent(externalId)}/document`;
  return {
    url: `${base}${path}`,
    headers: { Accept: 'application/pdf, application/json', ...providerAuthHeaders(creds) },
  };
}

export function parseProviderCreateResponse(provider: EsignProvider, data: Record<string, unknown>): {
  externalId: string | null;
  signingUrl: string | null;
  status: EsignStatus;
} {
  const externalId = typeof data.id === 'string'
    ? data.id
    : typeof data.requestId === 'string'
      ? data.requestId
      : null;

  let signingUrl: string | null = typeof data.signing_url === 'string'
    ? data.signing_url
    : typeof data.signingUrl === 'string'
      ? data.signingUrl
      : null;

  if (!signingUrl && provider === 'skribble' && Array.isArray(data.signatures) && data.signatures[0] && typeof data.signatures[0] === 'object') {
    const first = data.signatures[0] as Record<string, unknown>;
    if (typeof first.signing_url === 'string') signingUrl = first.signing_url;
  }
  if (!signingUrl && provider === 'deepsign' && Array.isArray(data.signers) && data.signers[0] && typeof data.signers[0] === 'object') {
    const first = data.signers[0] as Record<string, unknown>;
    if (typeof first.signingUrl === 'string') signingUrl = first.signingUrl;
  }

  return {
    externalId,
    signingUrl,
    status: mapProviderStatus(data.status_overall ?? data.status),
  };
}
