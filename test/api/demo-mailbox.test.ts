import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isOurs, redirectedSearch } from '../../apps/api/src/demo.controller';

const RULE = 'info+demo+{local}+{company}@example.org';
const to = (...a: string[]) => ({ To: a.map((Address) => ({ Address })) });

test('the Demo-Postfach: its domain, or what MAIL_REDIRECT made of it; nobody else', () => {
  assert.equal(isOurs(to('ueli@acme.com'), 'acme.com', RULE), true);
  assert.equal(isOurs(to('info+demo+ueli+acme@example.org'), 'acme.com', RULE), true);
  assert.equal(isOurs(to('info+demo+anna.muster+acme@example.org', 'ueli@acme.com'), 'acme.com', RULE), true);
  assert.equal(isOurs(to('info+demo+ueli+globx@example.org'), 'acme.com', RULE), false);
  assert.equal(isOurs(to('info+demo+ueli+acme@example.org', 'someone@else.ch'), 'acme.com', RULE), false);
  assert.equal(isOurs(to('info+demo+ueli+acme@example.org'), 'acme.com', undefined), false);
  assert.equal(isOurs(to(), 'acme.com', RULE), false);
});

test('the Mailpit search for the redirected mails is the rule after {local}', () => {
  assert.equal(redirectedSearch('acme.com', RULE), '+acme@example.org');
  assert.equal(redirectedSearch('acme.com', undefined), null);
  assert.equal(redirectedSearch('acme.com', 'all@example.org'), null);
});
