import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createSign, generateKeyPairSync, type KeyLike } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import { JwtAuthGuard } from '../../apps/api/src/jwt.guard';
import {
  authenticateToken,
  LOCAL_ISSUER,
  mintLocalToken,
  ssoProvider,
  ssoPublicConfig,
  verifySsoIdToken,
  verifyLocalToken,
} from '../../apps/api/src/jwt';

process.env.SSO_PROVIDER = 'keycloak';
process.env.JWT_ISSUER = 'http://kc-test/realms/worktime';
process.env.JWT_AUDIENCE = 'worktime-web';
process.env.API_JWT_SECRET = 'test-secret';

function b64url(input: Buffer): string {
  return input.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function signRs256(header: Record<string, unknown>, payload: Record<string, unknown>, privateKey: KeyLike): string {
  const h = b64url(Buffer.from(JSON.stringify(header)));
  const p = b64url(Buffer.from(JSON.stringify(payload)));
  const signer = createSign('RSA-SHA256');
  signer.update(`${h}.${p}`);
  return `${h}.${p}.${b64url(signer.sign(privateKey))}`;
}

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicJwk = { ...(publicKey.export({ format: 'jwk' }) as Record<string, unknown>), kid: 'test-key' };
const now = Math.floor(Date.now() / 1000);
const kcPayload = (over: Record<string, unknown> = {}) => ({
  iss: 'http://kc-test/realms/worktime',
  aud: 'worktime-web',
  sub: 'kc-user-1',
  email: 'kc@example.com',
  iat: now,
  exp: now + 3600,
  ...over,
});

test('local token roundtrip', async () => {
  const token = await mintLocalToken('user-1', 'a@example.com');
  const principal = await verifyLocalToken(token);
  assert.deepEqual(principal, { kind: 'local', sub: 'user-1', email: 'a@example.com' });
});

test('local token rejects tampering, expiry and wrong secret', async () => {
  const token = await mintLocalToken('user-1', 'a@example.com');
  const [h, p, s] = token.split('.');
  const tampered = `${h}.${Buffer.from(JSON.stringify({ iss: LOCAL_ISSUER, sub: 'user-2', exp: now + 3600 })).toString('base64url')}.${s}`;
  assert.equal(await verifyLocalToken(tampered), null);
  assert.equal(await verifyLocalToken(await mintLocalToken('user-1', 'a@example.com', -10)), null);
  process.env.API_JWT_SECRET = 'other-secret';
  assert.equal(await verifyLocalToken(token), null);
  process.env.API_JWT_SECRET = 'test-secret';
});

test('SSO ID token verifies against JWKS', async () => {
  const token = signRs256({ alg: 'RS256', kid: 'test-key' }, kcPayload({ name: 'K C' }), privateKey);
  const principal = await verifySsoIdToken(token, [publicJwk]);
  assert.deepEqual(principal, { kind: 'sso', sub: 'kc-user-1', email: 'kc@example.com', emailVerified: false, name: 'K C' });
  const verified = await verifySsoIdToken(signRs256({ alg: 'RS256', kid: 'test-key' }, kcPayload({ email_verified: true }), privateKey), [publicJwk]);
  assert.equal(verified?.emailVerified, true);
});

test('SSO ID token rejects wrong issuer, audience, expiry, age and signature, and SSO off', async () => {
  const good = (over: Record<string, unknown> = {}) => signRs256({ alg: 'RS256', kid: 'test-key' }, kcPayload(over), privateKey);
  assert.equal(await verifySsoIdToken(good({ iss: 'http://evil/realms/x' }), [publicJwk]), null);
  assert.equal(await verifySsoIdToken(good({ aud: 'other-client' }), [publicJwk]), null);
  assert.equal(await verifySsoIdToken(good({ exp: now - 10 }), [publicJwk]), null);
  assert.equal(await verifySsoIdToken(good({ exp: undefined }), [publicJwk]), null);
  assert.equal(await verifySsoIdToken(good({ iat: now - 11 * 60 }), [publicJwk]), null);
  assert.equal(await verifySsoIdToken(good({ iat: undefined }), [publicJwk]), null);
  const token = good();
  const broken = token.slice(0, -2) + (token.endsWith('AA') ? 'BB' : 'AA');
  assert.equal(await verifySsoIdToken(broken, [publicJwk]), null);
  assert.equal(await verifySsoIdToken(good(), []), null);
  process.env.SSO_PROVIDER = 'none';
  try {
    assert.equal(await verifySsoIdToken(good(), [publicJwk]), null);
  } finally {
    process.env.SSO_PROVIDER = 'keycloak';
  }
});

test('authenticateToken takes local session tokens only, never an SSO token', async () => {
  const local = await mintLocalToken('user-9', 'b@example.com');
  assert.equal((await authenticateToken(local))?.kind, 'local');
  const sso = signRs256({ alg: 'RS256', kid: 'test-key' }, kcPayload(), privateKey);
  assert.equal(await authenticateToken(sso), null);
});

test('ssoProvider / ssoPublicConfig: none unless dex or keycloak with an issuer', () => {
  assert.equal(ssoProvider({}), 'none');
  assert.equal(ssoProvider({ SSO_PROVIDER: 'Dex' }), 'dex');
  assert.equal(ssoProvider({ SSO_PROVIDER: 'okta' }), 'none');
  assert.equal(ssoPublicConfig({ SSO_PROVIDER: 'dex' }), null);
  assert.equal(ssoPublicConfig({ SSO_PROVIDER: 'none', JWT_ISSUER: 'https://auth.x' }), null);
  assert.deepEqual(ssoPublicConfig({ SSO_PROVIDER: 'dex', JWT_ISSUER: 'https://auth.x/' }), { provider: 'dex', issuer: 'https://auth.x', clientId: 'worktime-web' });
});

function fakeContext(isPublic: boolean, headers: Record<string, string> = {}) {
  const req = { headers, user: undefined as unknown };
  return {
    req,
    context: {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({ getRequest: () => req }),
    } as never,
    reflector: { getAllAndOverride: () => isPublic } as never,
  };
}

test('guard lets public routes through without a token', async () => {
  const { context, reflector } = fakeContext(true);
  const guard = new JwtAuthGuard(reflector);
  assert.equal(await guard.canActivate(context), true);
});

test('guard rejects protected routes without a token', async () => {
  const { context, reflector } = fakeContext(false);
  const guard = new JwtAuthGuard(reflector);
  await assert.rejects(() => guard.canActivate(context), (e: unknown) => {
    assert.ok(e instanceof UnauthorizedException);
    assert.equal((e as UnauthorizedException).getStatus(), 401);
    return true;
  });
});

test('guard accepts a local token and attaches the principal', async () => {
  const token = await mintLocalToken('user-7', 'c@example.com');
  const { req, context, reflector } = fakeContext(false, { authorization: `Bearer ${token}` });
  const guard = new JwtAuthGuard(reflector);
  assert.equal(await guard.canActivate(context), true);
  assert.deepEqual(req.user, { kind: 'local', sub: 'user-7', email: 'c@example.com' });
});

test('localSecret throws in production if API_JWT_SECRET is unset', async () => {
  const origEnv = process.env.NODE_ENV;
  const origSecret = process.env.API_JWT_SECRET;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.API_JWT_SECRET;
    await assert.rejects(async () => {
      await mintLocalToken('user-x', 'x@example.com');
    }, /API_JWT_SECRET environment variable is required in production/);
  } finally {
    if (origEnv !== undefined) process.env.NODE_ENV = origEnv;
    else delete process.env.NODE_ENV;
    if (origSecret !== undefined) process.env.API_JWT_SECRET = origSecret;
  }
});

test('a session ends when the password changes or the account is deactivated (session-state.ts)', async () => {
  const { sessionHolds, forgetSessions } = await import('../../apps/api/src/session-state');
  const { passwordStamp } = await import('../../apps/api/src/password-reset');
  const id = '00000000-0000-4000-8000-00000000aa01';
  let state = { status: 'active', hash: 'h1' };
  const db = { execute: async () => ({ rows: [state] }) } as any;
  const principal = (pv?: string) => ({ kind: 'local' as const, sub: id, ...(pv ? { pv } : {}) });
  assert.equal(await sessionHolds(db, principal(passwordStamp('h1')), 0), true);
  assert.equal(await sessionHolds(db, principal(), 0), true, 'a token from before (no pv) holds until it expires');
  state = { status: 'active', hash: 'h2' };
  assert.equal(await sessionHolds(db, principal(passwordStamp('h1')), 10), true, 'cached for a moment');
  forgetSessions(id);
  assert.equal(await sessionHolds(db, principal(passwordStamp('h1')), 20), false, 'the old password: over');
  assert.equal(await sessionHolds(db, principal(passwordStamp('h2')), 20), true);
  state = { status: 'inactive', hash: 'h2' };
  assert.equal(await sessionHolds(db, principal(passwordStamp('h2')), 40_000), false, 'deactivated: over');
  assert.equal(await sessionHolds(null, principal('x'), 0), true, 'offline: nothing to check');
});

test('a token signed with a key the cache lacks (the provider rotated its keys) fetches the keys again', async (t) => {
  const { resetJwksCache } = await import('../../apps/api/src/jwt');
  process.env.SSO_PROVIDER = 'keycloak';
  process.env.JWT_JWKS_URL = 'http://kc-test/keys';
  resetJwksCache();
  const rotated = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const rotatedJwk = { ...(rotated.publicKey.export({ format: 'jwk' }) as Record<string, unknown>), kid: 'rotated-key' };
  let served: Record<string, unknown>[] = [publicJwk];
  let fetches = 0;
  t.mock.method(globalThis, 'fetch', async () => { fetches += 1; return new Response(JSON.stringify({ keys: served })); });
  let clock = 1_000_000_000_000;
  t.mock.method(Date, 'now', () => clock);
  const nowSec = Math.floor(clock / 1000);
  const payload = { ...kcPayload(), iat: nowSec, exp: nowSec + 300 };
  assert.ok(await verifySsoIdToken(signRs256({ alg: 'RS256', kid: 'test-key' }, payload, privateKey), undefined, nowSec));
  served = [publicJwk, rotatedJwk];
  const fresh = signRs256({ alg: 'RS256', kid: 'rotated-key' }, payload, rotated.privateKey);
  // Right after a fetch the cache is trusted (no fetch per forged kid)...
  assert.equal(await verifySsoIdToken(fresh, undefined, nowSec), null);
  assert.equal(fetches, 1);
  // ...30 seconds on, an unknown key fetches them again, long before the cache's 10 minutes.
  clock += 31_000;
  assert.ok(await verifySsoIdToken(fresh, undefined, nowSec + 31));
  assert.equal(fetches, 2);
  delete process.env.JWT_JWKS_URL;
  resetJwksCache();
});
