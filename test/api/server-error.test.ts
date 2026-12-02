import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { HttpException, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import { ServerErrorFilter, loggedPath, serverErrorRef } from '../../apps/api/src/server-error.filter';

function host(url = '/api/v1/organizations/x/people?q=Anna%20Muster', type = 'http') {
  const sent: { status?: number; body?: unknown } = {};
  const res = {
    headersSent: false,
    status(code: number) { sent.status = code; return res; },
    json(body: unknown) { sent.body = body; return res; },
  };
  const req = { method: 'GET', originalUrl: url, url };
  const h = {
    getType: () => type,
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
    getArgs: () => [req, res],
    getArgByIndex: (i: number) => [req, res][i],
  } as unknown as ArgumentsHost;
  return { h, sent, res };
}

function quietLog(): { lines: string[]; restore: () => void } {
  const lines: string[] = [];
  const original = Logger.prototype.error;
  Logger.prototype.error = function (message: unknown, stack?: unknown) { lines.push(`${String(message)} ${String(stack ?? '')}`); };
  return { lines, restore: () => { Logger.prototype.error = original; } };
}

test('a reference reads easily: four and four of an alphabet without I, L, O, U', () => {
  assert.match(serverErrorRef(), /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
  assert.equal(serverErrorRef(Buffer.from([0, 1, 31, 32, 10, 18, 255, 22])), '01Z0-AJZP');
  assert.notEqual(serverErrorRef(), serverErrorRef());
});

test('an unexpected error answers server-error with a reference, the log has the same one and no query', () => {
  const log = quietLog();
  try {
    const { h, sent } = host();
    new ServerErrorFilter().catch(new TypeError("Cannot read properties of undefined (reading 'id')"), h);
    assert.equal(sent.status, 500);
    const body = sent.body as { ok: boolean; error: string; ref: string };
    assert.equal(body.ok, false);
    assert.equal(body.error, 'server-error');
    assert.match(body.ref, /^\w{4}-\w{4}$/);
    assert.equal(Object.keys(body).length, 3, 'nothing of the error itself goes to the browser');
    assert.equal(log.lines.length, 1);
    assert.ok(log.lines[0].startsWith(`${body.ref} GET /api/v1/organizations/x/people -> 500`), log.lines[0]);
    assert.ok(!log.lines[0].includes('Anna'), 'the query stays out of the log');
    assert.ok(log.lines[0].includes('TypeError'), 'the stack is in the log');
  } finally {
    log.restore();
  }
});

test('a 5xx HttpException keeps its status; a refusal below 500 is answered by Nest as before', () => {
  const log = quietLog();
  try {
    const a = host();
    new ServerErrorFilter().catch(new ServiceUnavailableException(), a.h);
    assert.equal(a.sent.status, 503);
    assert.equal((a.sent.body as { error: string }).error, 'server-error');

    const replies: { body: unknown; status: number }[] = [];
    const adapter = { reply: (_res: unknown, body: unknown, status: number) => replies.push({ body, status }), isHeadersSent: () => false, end: () => {} };
    const b = host();
    new ServerErrorFilter(adapter as never).catch(new NotFoundException(), b.h);
    assert.equal(b.sent.status, undefined, 'not answered by the filter itself');
    assert.equal(replies[0].status, 404);
    new ServerErrorFilter(adapter as never).catch(new HttpException('Payload Too Large', 413), host().h);
    assert.equal(replies[1].status, 413);
    assert.equal(log.lines.length, 1, 'only the 503 is a server error');
  } finally {
    log.restore();
  }
});

test('an answer already on its way is left alone; a WebSocket error is only logged', () => {
  const log = quietLog();
  try {
    const a = host();
    a.res.headersSent = true;
    new ServerErrorFilter().catch(new Error('late'), a.h);
    assert.equal(a.sent.status, undefined);
    const b = host('/ws', 'ws');
    new ServerErrorFilter().catch(new Error('socket'), b.h);
    assert.equal(b.sent.status, undefined);
    assert.equal(log.lines.length, 2);
  } finally {
    log.restore();
  }
});

test('the logged path drops the query', () => {
  assert.equal(loggedPath({ originalUrl: '/api/v1/a?search=Meier', url: '/a' } as never), '/api/v1/a');
  assert.equal(loggedPath({ url: '/x' } as never), '/x');
});
