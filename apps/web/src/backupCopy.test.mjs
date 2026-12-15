import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { copyTicketOf, stampToIso } from './backupCopy.ts';

test('a stamp as ISO', () => {
  assert.equal(stampToIso('20261215T100000Z'), '2026-12-15T10:00:00Z');
  assert.equal(stampToIso('2026-12-15'), null);
  assert.equal(stampToIso(undefined), null);
});

test('the ticket of a link', () => {
  assert.equal(copyTicketOf('#copy-login=aa.bb.cc'), 'aa.bb.cc');
  assert.equal(copyTicketOf('#copy-login=aa.bb'), null);
  assert.equal(copyTicketOf('#other'), null);
});
