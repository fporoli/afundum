import { test } from 'node:test';
import assert from 'node:assert/strict';
import { infoUrl } from './infoUrl.ts';
import { PRODUCT } from '@apensum/shared/product';

test('"More about <product>" opens the website in the app language, or its front page', () => {
  const langs = ['de', 'fr', 'it', 'en'];
  assert.equal(infoUrl('fr', PRODUCT.website, langs), `${PRODUCT.website}/fr/`);
  assert.equal(infoUrl('de', 'https://example.ch/', langs), 'https://example.ch/de/');
  assert.equal(infoUrl('es', 'https://example.ch', ['de', 'en']), 'https://example.ch/de/');
  // A site in one language: its front page, whatever the app's language.
  assert.equal(infoUrl('de', 'https://example.com/', ['en']), 'https://example.com/');
});

test('the reset e-mail link opens the reset page for its token', async () => {
  const { parseResetHash } = await import('./resetHash.ts');
  assert.deepEqual(parseResetHash('#/reset/eyJ1Ijo.aB3_x-9?lang=it'), { token: 'eyJ1Ijo.aB3_x-9', lang: 'it' });
  assert.deepEqual(parseResetHash('#/reset/eyJ1Ijo.aB3_x-9'), { token: 'eyJ1Ijo.aB3_x-9', lang: null });
  assert.equal(parseResetHash('#/reset/no-dot'), null);
  assert.equal(parseResetHash('#/receipt/abc'), null);
  assert.equal(parseResetHash(''), null);
});
