import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { corsOrigins } from '../../apps/api/src/cors';
import { PRODUCT } from '@worktime3/shared/product';

test('CORS: the web app, the website and extra origins; every origin without APP_BASE_URL', () => {
  assert.equal(corsOrigins({}), true);
  assert.deepEqual(corsOrigins({ APP_BASE_URL: `https://app.${PRODUCT.siteHost}/`, CONTACT_SITE_ORIGINS: `https://${PRODUCT.siteHost}, https://wwwpp.${PRODUCT.siteHost}`, CORS_EXTRA_ORIGINS: 'https://x.example.ch,nonsense' }),
    [`https://app.${PRODUCT.siteHost}`, `https://${PRODUCT.siteHost}`, `https://wwwpp.${PRODUCT.siteHost}`, 'https://x.example.ch']);
  assert.deepEqual(corsOrigins({ APP_BASE_URL: 'http://localhost:3001' }), ['http://localhost:3001', `https://${PRODUCT.siteHost}`, `https://www.${PRODUCT.siteHost}`, 'http://localhost:3010']);
});
