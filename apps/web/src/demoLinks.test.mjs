import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoAsLink, demoAsOfHash } from './demoLinks.ts';

test('a link signs in as a shared demo account there, in the organization it names', () => {
  const link = demoAsLink('https://appdemo.example', { user: 'admin@acme.com', org: 'globx' });
  assert.equal(link, 'https://appdemo.example/#/demo-as/admin%40acme.com/globx');
  assert.deepEqual(demoAsOfHash(new URL(link).hash), { user: 'admin@acme.com', org: 'globx' });
  assert.deepEqual(demoAsOfHash('#/demo-as/Lea@Assess.com'), { user: 'lea@assess.com' });
  assert.equal(demoAsOfHash('#/demo-as/nobody'), null);
  assert.equal(demoAsOfHash('#/demo/BlueBird9'), null);
  assert.equal(demoAsOfHash('#/demo-as/%E0%A4%A'), null);
});
