import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { MCP_CONNECT_MAX_MS, parseMcpConnectHash, rememberMcpConnect, takeMcpConnect } from './mcpConnectHash.ts';

const ID = 'a'.repeat(40) + '_-b';

function store() {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
}

test('mcp connect: only an address with a request id counts', () => {
  assert.equal(parseMcpConnectHash(`#/mcp-connect/${ID}`), ID);
  assert.equal(parseMcpConnectHash('#/mcp-connect/short'), null);
  assert.equal(parseMcpConnectHash(`#/mcp-connect/${ID}?x=1`), null);
  assert.equal(parseMcpConnectHash('#/home'), null);
});

test('mcp connect: the request is kept for the sign-in, taken once, and forgotten when old', () => {
  const s = store();
  rememberMcpConnect(ID, s, 1000);
  assert.equal(takeMcpConnect(s, 2000), ID);
  assert.equal(takeMcpConnect(s, 2000), null);
  rememberMcpConnect(ID, s, 1000);
  assert.equal(takeMcpConnect(s, 1000 + MCP_CONNECT_MAX_MS + 1), null);
});
