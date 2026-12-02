import { test } from 'node:test';
import assert from 'node:assert/strict';
import { errorDetails, errorRef, errorText, isChunkLoadError, isServerError, pageOf } from './errorText.ts';
import { apiRequest } from './apiRequest.ts';
import { DICTIONARIES } from './dictionaries.ts';
import { PRODUCT, withProduct } from '@worktime3/shared/product';

const tFor = (dict) => (key, vars) => {
  const template = withProduct(dict[key] ?? key);
  return vars ? template.replace(/\{\{(\w+)\}\}/g, (_, n) => String(vars[n] ?? '')) : template;
};
const de = tFor(DICTIONARIES.de);
const en = tFor(DICTIONARIES.en);

test('a known code reads as a text, an unknown one stays as it is, none is the unknown error', () => {
  assert.equal(errorText(de, 'forbidden'), 'keine Berechtigung');
  assert.equal(errorText(en, { ok: false, error: 'period-locked' }), 'the period is locked (submitted or approved)');
  assert.equal(errorText(de, 'cannot-reach-api'), 'Server nicht erreichbar');
  assert.equal(errorText(de, 'unknown-department'), 'unknown-department', 'a page may have its own text for it');
  assert.equal(errorText(de, undefined), DICTIONARIES.de['common.unknownError']);
  assert.equal(errorText(de, { ok: false }), DICTIONARIES.de['common.unknownError']);
  assert.equal(errorText(de, null), DICTIONARIES.de['common.unknownError']);
});

test('a server error says so, with its reference when the answer has one', () => {
  assert.equal(errorText(de, { error: 'server-error', ref: 'F7K2-9QXA' }), 'ein Fehler auf dem Server (Referenz F7K2-9QXA)');
  assert.equal(errorText(de, 'server-error'), 'ein Fehler auf dem Server');
  assert.equal(errorText(en, 'http-502'), 'an error on the server');
  assert.equal(errorText(en, 'http-404'), 'not found');
  assert.deepEqual(['server-error', 'http-500', 'http-503', 'http-404', 'forbidden', null].map(isServerError), [true, true, true, false, false, false]);
  assert.equal(errorRef({ error: 'server-error', ref: 'F7K2-9QXA' }), 'F7K2-9QXA');
  assert.equal(errorRef('server-error'), null);
});

test('it fits into a page sentence in every language', () => {
  for (const lang of ['en', 'de', 'fr', 'it']) {
    const t = tFor(DICTIONARIES[lang]);
    const text = t('errors.failed', { error: errorText(t, { error: 'server-error', ref: 'AB12-CD34' }) });
    assert.ok(text.includes('AB12-CD34'), `${lang}: ${text}`);
    assert.ok(!text.includes('{{'), `${lang}: ${text}`);
  }
});

test('the details to copy name what support needs, without a query, in the person\'s language', () => {
  const text = errorDetails(de, { ref: 'F7K2-9QXA', code: 'server-error', page: pageOf('#/requests?id=123'), time: '29.11.2026, 10:42:13', version: '1.4.0 (c5e0fa9)' });
  assert.equal(text, [`${PRODUCT.name} – Fehlerdetails`, 'Referenz: F7K2-9QXA', 'Fehler: server-error', 'Seite: #/requests', 'Zeit: 29.11.2026, 10:42:13', 'Version: 1.4.0 (c5e0fa9)'].join('\n'));
  assert.ok(!errorDetails(en, { page: '', time: 'now', message: 'TypeError: x' }).includes('Reference'), 'empty lines are left out');
});

test('a part of the app that failed to load is told apart from a crash', () => {
  assert.equal(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/Home-1a2b.js')), true);
  assert.equal(isChunkLoadError(new TypeError('Importing a module script failed.')), true);
  assert.equal(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'id')")), false);
});

test('apiRequest passes a server error\'s reference on, and nothing when there is none', async () => {
  const answer = (status, body) => async () => ({ ok: status < 400, status, json: async () => body });
  assert.deepEqual(await apiRequest('/x', { fetchImpl: answer(500, { ok: false, error: 'server-error', ref: 'F7K2-9QXA' }) }), { ok: false, error: 'server-error', ref: 'F7K2-9QXA' });
  assert.deepEqual(await apiRequest('/x', { fetchImpl: answer(200, { ok: false, error: 'forbidden' }) }), { ok: false, error: 'forbidden' });
});
