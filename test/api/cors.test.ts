import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { corsOrigins, corsOriginsFor } from '../../apps/api/src/cors';
import { PRODUCT } from '@apensum/shared/product';

test('CORS: the web app, the website and extra origins; every origin without APP_BASE_URL', () => {
  assert.equal(corsOrigins({}), true);
  assert.deepEqual(corsOrigins({ APP_BASE_URL: `https://app.${PRODUCT.siteHost}/`, CONTACT_SITE_ORIGINS: `https://${PRODUCT.siteHost}, https://wwwpp.${PRODUCT.siteHost}`, CORS_EXTRA_ORIGINS: 'https://x.example.ch,nonsense' }),
    [`https://app.${PRODUCT.siteHost}`, `https://${PRODUCT.siteHost}`, `https://wwwpp.${PRODUCT.siteHost}`, 'https://x.example.ch']);
  assert.deepEqual(corsOrigins({ APP_BASE_URL: 'http://localhost:3001' }), ['http://localhost:3001', `https://${PRODUCT.siteHost}`, `https://www.${PRODUCT.siteHost}`, 'http://localhost:3010']);
});

test('CORS: the public paths answer every origin (a website\'s members\' page), the rest only the known ones', () => {
  const known = ['https://app.example.ch'];
  assert.equal(corsOriginsFor('/api/v1/public/club/social/helpers', known), true);
  assert.equal(corsOriginsFor('/api/v1/public/site-members?host=www.fc.example', known), true);
  assert.deepEqual(corsOriginsFor('/api/v1/orgs/1/people', known), known);
  assert.deepEqual(corsOriginsFor('/api/v1/publication', known), known);
  assert.deepEqual(corsOriginsFor(undefined, known), known);
});
