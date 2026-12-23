import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import {
  apiAddress, authorizationServerMetadata, hashSecret, lowerLevel, mcpLevelOf, mcpMaxLevel, newSecret, pkceMatches, protectedResourceMetadata,
  redirectShown, redirectWith, resourceMatches, scopeOf, validChallenge, validateRegistration, validRedirectUri,
} from '../../apps/api/src/mcp-oauth';
import { corsOriginsFor } from '../../apps/api/src/cors';

test('mcp: an organization level is read or write, anything else off; the instance caps it', () => {
  assert.equal(mcpLevelOf({ mcp: 'read' }), 'read');
  assert.equal(mcpLevelOf({ mcp: 'write' }), 'write');
  assert.equal(mcpLevelOf({ mcp: 'all' }), null);
  assert.equal(mcpLevelOf(null), null);
  assert.equal(mcpMaxLevel({}), 'write');
  assert.equal(mcpMaxLevel({ DEMO_RESET_EVERY_HOURS: '24' }), 'read');
  assert.equal(mcpMaxLevel({ MCP_MAX_LEVEL: 'write', DEMO_RESET_EVERY_HOURS: '24' }), 'write');
  assert.equal(mcpMaxLevel({ MCP_MAX_LEVEL: 'off' }), null);
  assert.equal(lowerLevel('write', 'read'), 'read');
  assert.equal(lowerLevel('write', 'write'), 'write');
  assert.equal(lowerLevel('write', null), null);
});

test('mcp: PKCE accepts only the verifier of the S256 challenge', () => {
  const verifier = 'a'.repeat(43) + '-._~';
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  assert.ok(validChallenge(challenge));
  assert.ok(pkceMatches(verifier, challenge));
  assert.ok(!pkceMatches(verifier + 'x', challenge));
  assert.ok(!pkceMatches('short', challenge));
  assert.ok(!pkceMatches(undefined, challenge));
  assert.ok(!validChallenge('plain-text'));
});

test('mcp: secrets are random and stored only as their hash', () => {
  const a = newSecret();
  assert.equal(a.length, 43);
  assert.notEqual(a, newSecret());
  assert.match(hashSecret(a), /^[0-9a-f]{64}$/);
  assert.notEqual(hashSecret(a), a);
});

test('mcp: clients are sent back only to https, this machine or an app scheme', () => {
  assert.ok(validRedirectUri('https://claude.ai/api/mcp/auth_callback'));
  assert.ok(validRedirectUri('http://localhost:33418/callback'));
  assert.ok(validRedirectUri('http://127.0.0.1:6274/oauth/callback'));
  assert.ok(validRedirectUri('cursor://anysphere.cursor-mcp/oauth/callback'));
  assert.ok(!validRedirectUri('http://example.com/cb'));
  assert.ok(!validRedirectUri('javascript:alert(1)'));
  assert.ok(!validRedirectUri('data:text/html,hi'));
  assert.ok(!validRedirectUri('https://example.com/cb#frag'));
  assert.ok(!validRedirectUri('https://user:pw@example.com/cb'));
  assert.ok(!validRedirectUri('https://' + 'a'.repeat(500) + '.com'));
  assert.equal(redirectShown('https://claude.ai/api/mcp/auth_callback'), 'claude.ai');
  assert.equal(redirectShown('cursor://anysphere.cursor-mcp/cb'), 'anysphere.cursor-mcp');
});

test('mcp: a registration keeps a name and its addresses, or says what is wrong', () => {
  const ok = validateRegistration({ client_name: '  Claude  ', redirect_uris: ['https://claude.ai/cb', 'https://claude.ai/cb'] });
  assert.deepEqual(ok, { ok: true, name: 'Claude', redirectUris: ['https://claude.ai/cb'] });
  const unnamed = validateRegistration({ redirect_uris: ['https://chatgpt.com/cb'] });
  assert.ok(unnamed.ok && unnamed.name === 'chatgpt.com');
  assert.equal(validateRegistration({}).ok, false);
  assert.equal(validateRegistration({ redirect_uris: ['http://evil.example/cb'] }).ok, false);
  assert.equal(validateRegistration({ redirect_uris: ['https://a.example/cb'], grant_types: ['client_credentials'] }).ok, false);
  assert.equal(validateRegistration({ redirect_uris: ['https://a.example/cb'], response_types: ['token'] }).ok, false);
});

test('mcp: metadata name the endpoints under the API and the issuer at its origin', () => {
  const m = authorizationServerMetadata('https://api.example.ch', 'https://api.example.ch/api/v1');
  assert.equal(m.issuer, 'https://api.example.ch');
  assert.equal(m.token_endpoint, 'https://api.example.ch/api/v1/oauth/token');
  assert.deepEqual(m.code_challenge_methods_supported, ['S256']);
  const r = protectedResourceMetadata('https://api.example.ch', 'https://api.example.ch/api/v1', 'Product');
  assert.equal(r.resource, 'https://api.example.ch/api/v1/mcp');
  assert.deepEqual(r.authorization_servers, ['https://api.example.ch']);
  assert.ok(resourceMatches(undefined, 'https://api.example.ch/api/v1'));
  assert.ok(resourceMatches('https://api.example.ch/api/v1/mcp/', 'https://api.example.ch/api/v1'));
  assert.ok(!resourceMatches('https://other.example/mcp', 'https://api.example.ch/api/v1'));
  assert.equal(scopeOf(false), 'mcp:read');
  assert.equal(scopeOf(true), 'mcp:read mcp:write');
});

test('mcp: the address the API answers as comes from PUBLIC_API_URL, else the proxy headers', () => {
  assert.deepEqual(apiAddress({}, { PUBLIC_API_URL: 'https://api.example.ch/api/v1/' }), { origin: 'https://api.example.ch', apiBase: 'https://api.example.ch/api/v1' });
  assert.deepEqual(apiAddress({ 'x-forwarded-proto': 'https', 'x-forwarded-host': 'api.example.ch' }, {}), { origin: 'https://api.example.ch', apiBase: 'https://api.example.ch/api/v1' });
  assert.deepEqual(apiAddress({ host: 'localhost:8001' }, {}), { origin: 'http://localhost:8001', apiBase: 'http://localhost:8001/api/v1' });
});

test('mcp: the answer keeps the client its own parameters', () => {
  assert.equal(redirectWith('https://a.example/cb?x=1', { code: 'c', state: 's', empty: '' }), 'https://a.example/cb?x=1&code=c&state=s');
});

test('mcp: OAuth endpoints and metadata answer any origin, the rest only the app', () => {
  const app = ['https://app.example.ch'];
  assert.equal(corsOriginsFor('/api/v1/oauth/token', app), true);
  assert.equal(corsOriginsFor('/api/v1/oauth/register', app), true);
  assert.equal(corsOriginsFor('/.well-known/oauth-protected-resource/api/v1/mcp', app), true);
  assert.deepEqual(corsOriginsFor('/api/v1/oauth/requests/abc/approve', app), app);
  assert.deepEqual(corsOriginsFor('/api/v1/oauth/tokenx', app), app);
});
