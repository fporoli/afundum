import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isGatewayError, reportBack, reportUnreachable, resetOverlayShown, setResetOverlay, subscribeConnection } from './connection.ts';
import { apiRequest } from './apiRequest.ts';

const answer = (status, body) => async () => ({ ok: status < 400, status, json: async () => (body === undefined ? JSON.parse('<html>') : body) });

function record() {
  const events = [];
  const off = subscribeConnection((e) => events.push(e));
  return { events, off };
}

test('listeners hear unreachable and back until they stop; one failing listener does not stop the others', () => {
  const offBad = subscribeConnection(() => { throw new Error('a page broke'); });
  const { events, off } = record();
  reportUnreachable();
  reportBack();
  off();
  offBad();
  reportUnreachable();
  assert.deepEqual(events, ['unreachable', 'back']);
});

test('the demo overlay is told once per change', () => {
  const { events, off } = record();
  setResetOverlay(true);
  setResetOverlay(true);
  assert.equal(resetOverlayShown(), true);
  setResetOverlay(false);
  off();
  assert.deepEqual(events, ['overlay', 'overlay']);
  assert.equal(resetOverlayShown(), false);
});

test('apiRequest reports a network failure and a gateway error from the edge, nothing else', async () => {
  const { events, off } = record();
  await apiRequest('/x', { fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
  await apiRequest('/x', { fetchImpl: answer(502, undefined) });
  await apiRequest('/x', { fetchImpl: answer(504, undefined) });
  assert.equal(events.length, 3);
  await apiRequest('/x', { fetchImpl: answer(200, { ok: true }) });
  await apiRequest('/x', { fetchImpl: answer(200, { ok: false, error: 'forbidden' }) });
  await apiRequest('/x', { fetchImpl: answer(500, undefined) });
  await apiRequest('/x', { fetchImpl: answer(401, { message: 'Unauthorized' }) });
  off();
  assert.equal(events.length, 3, 'an answer of the API itself is no reason to ask');
  assert.deepEqual([502, 503, 504, 500, 404].map(isGatewayError), [true, true, true, false, false]);
});
