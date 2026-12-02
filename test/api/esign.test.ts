import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  buildCreateRequest,
  buildSignedDocumentRequest,
  buildStatusRequest,
  cleanBaseUrl,
  defaultBaseUrl,
  esignKeyHint,
  mapProviderStatus,
  parseProviderCreateResponse,
  providerAuthHeaders,
} from '../../apps/api/src/esign';
import { EsignService } from '../../apps/api/src/esign.service';
import { clearEsignSources, registerEsignSource } from '../../apps/api/src/esign-sources';
import { EsignController } from '../../apps/api/src/esign.controller';
import type { AuthenticatedRequest } from '../../apps/api/src/jwt.guard';

const TINY_PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n', 'latin1');
const TEST_MASTER_KEY = Buffer.alloc(32, 7).toString('base64');

test('cleanBaseUrl rejects insecure non-HTTPS URLs and embedded credentials', () => {
  assert.deepEqual(cleanBaseUrl('', 'skribble'), { ok: true, url: null });
  assert.deepEqual(cleanBaseUrl('https://api.skribble.com/v2/', 'skribble'), { ok: true, url: 'https://api.skribble.com/v2' });
  assert.deepEqual(cleanBaseUrl('http://api.skribble.com/v2', 'skribble'), { ok: false, error: 'esign-invalid-url' });
  assert.deepEqual(cleanBaseUrl('https://user:pass@api.skribble.com/v2', 'skribble'), { ok: false, error: 'esign-invalid-url' });
  assert.equal(defaultBaseUrl('deepsign'), 'https://api.deepsign.swiss/v1');
  assert.equal(esignKeyHint('secret-1234567890-abcd'), 'abcd');
});

test('Skribble and DeepSign request builders & status mappers follow provider schemas', () => {
  const skribbleCreds = { provider: 'skribble' as const, apiUser: 'api_demo', apiKey: 'sk-key', baseUrl: null };
  assert.equal(
    providerAuthHeaders(skribbleCreds).Authorization,
    `Basic ${Buffer.from('api_demo:sk-key').toString('base64')}`,
  );
  const skReq = buildCreateRequest(skribbleCreds, {
    title: 'Employment Contract',
    signerEmail: 'ada@example.ch',
    signerName: 'Ada Lovelace',
    quality: 'QES',
    pdfBase64: TINY_PDF.toString('base64'),
    callbackUrl: 'https://app.example.ch/api/v1/esign/webhook/org1?token=abc',
  });
  assert.equal(skReq.url, 'https://api.skribble.com/v2/signature-requests');
  assert.equal(skReq.body.legislation, 'ZERTES');
  assert.equal(skReq.body.quality, 'QES');
  assert.deepEqual(parseProviderCreateResponse('skribble', {
    id: 'sr-123',
    status_overall: 'OPEN',
    signatures: [{ signing_url: 'https://my.skribble.com/sign/sr-123' }],
  }), { externalId: 'sr-123', signingUrl: 'https://my.skribble.com/sign/sr-123', status: 'pending' });

  const deepCreds = { provider: 'deepsign' as const, apiUser: 'client-9', apiKey: 'ds-token', baseUrl: 'https://custom.deepsign.swiss/v1' };
  const dsReq = buildCreateRequest(deepCreds, {
    title: 'Assessment',
    signerEmail: 'expert@example.ch',
    signerName: 'Dr. Meyer',
    quality: 'FES',
    pdfBase64: TINY_PDF.toString('base64'),
    callbackUrl: null,
  });
  assert.equal(dsReq.url, 'https://custom.deepsign.swiss/v1/signature-requests');
  assert.equal(dsReq.headers.Authorization, 'Bearer ds-token');
  assert.equal(dsReq.headers['X-Client-Id'], 'client-9');
  assert.equal(buildStatusRequest(deepCreds, 'ds-1').url, 'https://custom.deepsign.swiss/v1/signature-requests/ds-1');
  assert.equal(buildSignedDocumentRequest(skribbleCreds, 'sr-1').url, 'https://api.skribble.com/v2/signature-requests/sr-1/content');

  assert.equal(mapProviderStatus('OPEN'), 'pending');
  assert.equal(mapProviderStatus('COMPLETED'), 'signed');
  assert.equal(mapProviderStatus('SIGNED'), 'signed');
  assert.equal(mapProviderStatus('DECLINED'), 'declined');
  assert.equal(mapProviderStatus('WITHDRAWN'), 'cancelled');
  assert.equal(mapProviderStatus('EXPIRED'), 'expired');
});

test('EsignService seals BYOK secrets, asks the provider instead of trusting a webhook, and keeps the signed PDF of an end-to-end record off the server', async () => {
  const prevKey = process.env.DOCUMENTS_KEY;
  process.env.DOCUMENTS_KEY = TEST_MASTER_KEY;
  // A module's record (ApiPlugin.esignSources): the core asks it, never its tables.
  let assessmentMarkedSigned = 0;
  clearEsignSources();
  registerEsignSource({
    kind: 'cases.assessments',
    access: async () => true,
    endToEnd: async () => true,
    onSigned: async () => { assessmentMarkedSigned++; },
  });
  try {
    let storedConfig: Record<string, any> | null = null;
    let storedDocuments = 0;
    let statusUpdated = 'pending';

    const db = {
      execute: async (query: { sql?: string; queryChunks?: unknown[] }) => {
        const text = JSON.stringify(query);
        if (text.includes('INSERT INTO organization_esign_keys')) {
          storedConfig = {
            provider: 'skribble',
            api_user: 'api_u1',
            base_url: null,
            signature_quality: 'QES',
            webhook_secret: 'wh-secret-1234',
            sealed_secret: '',
            key_id: '',
          };
          // Capture sealed_secret & key_id passed into template params via real saveConfig below.
          return { rows: [] };
        }
        if (text.includes('FROM organization_esign_keys')) {
          return { rows: storedConfig ? [storedConfig] : [] };
        }
        assert.ok(!text.includes('cases.') || text.includes('esign_requests'), 'the core never reads a module\'s tables');
        if (text.includes('UPDATE esign_requests')) {
          statusUpdated = 'signed';
          return {
            rows: [{
              id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
              organization_id: '11111111-1111-1111-1111-111111111111',
              source_table: 'cases.assessments',
              source_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
              provider: 'skribble',
              quality: 'QES',
              external_id: 'ext-1',
              signing_url: null,
              signer_email: 'a@b.ch',
              signer_name: 'A B',
              title: 'Encrypted Case Report',
              status: 'signed',
              signed_document_id: null,
              requested_by_user_id: '22222222-2222-2222-2222-222222222222',
              created_at: '2026-11-29T00:00:00Z',
              completed_at: '2026-11-29T00:05:00Z',
            }],
          };
        }
        if (text.includes('FROM esign_requests')) {
          return {
            rows: [{
              id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
              organization_id: '11111111-1111-1111-1111-111111111111',
              source_table: 'cases.assessments',
              source_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
              provider: 'skribble',
              quality: 'QES',
              external_id: 'ext-1',
              signing_url: 'https://sign.example/1',
              signer_email: 'a@b.ch',
              signer_name: 'A B',
              title: 'Encrypted Case Report',
              status: 'pending',
              signed_document_id: null,
              requested_by_user_id: '22222222-2222-2222-2222-222222222222',
              created_at: '2026-11-29T00:00:00Z',
              completed_at: null,
            }],
          };
        }
        return { rows: [] };
      },
    } as never;

    const svc = new EsignService(
      { store: async () => { storedDocuments++; return 'doc-1'; } } as never,
      { notifyMany: async () => {} } as never,
      { record: async () => {} } as never,
    );

    // Webhook must reject missing/wrong token and accept matching org webhook_secret
    const { sealSecret, currentMasterKey } = await import('../../apps/api/src/document-crypto');
    const sealed = sealSecret('my-live-skribble-secret-key', currentMasterKey()!);
    storedConfig = {
      provider: 'skribble',
      api_user: 'api_u1',
      base_url: null,
      signature_quality: 'QES',
      webhook_secret: 'wh-secret-1234',
      sealed_secret: sealed.sealed,
      key_id: sealed.keyId,
    };

    const badWebhook = await svc.handleWebhook(db, '11111111-1111-1111-1111-111111111111', 'wrong', { id: 'ext-1', status_overall: 'SIGNED' });
    assert.deepEqual(badWebhook, { ok: false, error: 'unauthorized' });

    // The provider answers for itself: a callback that claims SIGNED while the provider says OPEN changes nothing.
    const provider = (status: string) => (async (url: string) => ({
      ok: true, status: 200,
      json: async () => ({ status_overall: status }),
      arrayBuffer: async () => new ArrayBuffer(0),
      url,
    })) as never;
    const forged = await svc.handleWebhook(db, '11111111-1111-1111-1111-111111111111', 'wh-secret-1234', { id: 'ext-1', status_overall: 'SIGNED' }, provider('OPEN'));
    assert.deepEqual(forged, { ok: true, updated: true });
    assert.equal(assessmentMarkedSigned, 0, 'a forged callback signs nothing');

    const goodWebhook = await svc.handleWebhook(db, '11111111-1111-1111-1111-111111111111', 'wh-secret-1234', { id: 'ext-1' }, provider('SIGNED'));
    assert.deepEqual(goodWebhook, { ok: true, updated: true });
    assert.equal(statusUpdated, 'signed');
    assert.equal(assessmentMarkedSigned, 1, 'the module hears of it once');
    assert.equal(storedDocuments, 0); // end-to-end record: the signed PDF is never stored on the server

    const unreachable = await svc.handleWebhook(db, '11111111-1111-1111-1111-111111111111', 'wh-secret-1234', { id: 'ext-1' }, (async () => { throw new Error('down'); }) as never);
    assert.deepEqual(unreachable, { ok: false, error: 'esign-provider-unreachable' });
  } finally {
    clearEsignSources();
    if (prevKey === undefined) delete process.env.DOCUMENTS_KEY;
    else process.env.DOCUMENTS_KEY = prevKey;
  }
});

test('EsignController rejects unauthenticated callers and wrong webhook secrets', async () => {
  const db = {
    execute: async () => ({ rows: [] }),
  };
  const controller = new EsignController(
    { getDb: () => db } as never,
    new EsignService({} as never, {} as never, {} as never),
    {} as never,
  );
  const res = await controller.getConfig('11111111-1111-1111-1111-111111111111', {} as AuthenticatedRequest);
  assert.deepEqual(res, { ok: false, error: 'forbidden' });

  let status = 200;
  let jsonOut: unknown = null;
  await controller.webhook(
    '11111111-1111-1111-1111-111111111111',
    'bad-token',
    { headers: {} } as unknown as AuthenticatedRequest,
    {},
    { status(c: number) { status = c; return this; }, json(b: unknown) { jsonOut = b; return this; } } as never,
  );
  assert.equal(status, 401);
  assert.deepEqual(jsonOut, { ok: false, error: 'unauthorized' });
});
