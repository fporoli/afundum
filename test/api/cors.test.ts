import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { corsOrigins } from '../../apps/api/src/cors';

test('CORS: the web app, the website and extra origins; every origin without APP_BASE_URL', () => {
  assert.equal(corsOrigins({}), true);
  assert.deepEqual(corsOrigins({ APP_BASE_URL: 'https://app.afundum.com/', CONTACT_SITE_ORIGINS: 'https://afundum.com, https://wwwpp.afundum.com', CORS_EXTRA_ORIGINS: 'https://x.example.ch,nonsense' }),
    ['https://app.afundum.com', 'https://afundum.com', 'https://wwwpp.afundum.com', 'https://x.example.ch']);
  assert.deepEqual(corsOrigins({ APP_BASE_URL: 'http://localhost:3001' }), ['http://localhost:3001', 'https://afundum.com', 'https://www.afundum.com', 'http://localhost:3010']);
});
