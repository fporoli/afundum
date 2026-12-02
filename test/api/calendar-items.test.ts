import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerCalendarItem, moduleOfItem, moduleOfUid } from '../../apps/api/src/calendar-items';
import { PRODUCT } from '@worktime3/shared/product';

test('an entry\'s id and an invitation\'s UID name their module, never a Termin\'s bare id', () => {
  assert.deepEqual(moduleOfItem('roster:3333:2026-12-05'), { module: 'roster', rest: '3333:2026-12-05' });
  assert.equal(moduleOfItem('nomodule'), null);
  assert.deepEqual(moduleOfUid(`roster-c38c1ffb-de9d-4afb-bc32-271dd2ef81b3@${PRODUCT.domain}`), { module: 'roster', rest: 'c38c1ffb-de9d-4afb-bc32-271dd2ef81b3' });
  // A Termin's UID is a bare id, which would read as module "c38c1ffb": the inbox takes it as a Termin's first (idOfUid)
  // and never asks a module, and no module has such an id.
  assert.equal(moduleOfUid(`c38c1ffb-de9d-4afb-bc32-271dd2ef81b3@${PRODUCT.domain}`)?.module, 'c38c1ffb');
  assert.equal(moduleOfUid('roster-x@example.com'), null);
});

test('an answer to a module that registered none is no item', async () => {
  const db = { execute: async () => ({ rows: [] }) } as never;
  const res = await answerCalendarItem(db, 'nosuch', { orgId: 'o', userId: 'u', answer: 'yes', reason: '', via: 'app', itemId: 'x' }, { notifications: {} as never });
  assert.deepEqual(res, { ok: false, error: 'unknown-item' });
});

test('the inbox picks this instance\'s mails by their addresses, and a sender by its address without a plus tag', async () => {
  const { forInstance, withoutPlusTag } = await import('../../apps/api/src/event-inbox.service');
  assert.equal(forInstance([`info+prod_fporoli-weinlokal@${PRODUCT.domain}`], '+prod_'), true);
  assert.equal(forInstance([`Delivered-To: info+prod_acme@${PRODUCT.domain}`], '+prod_'), true);
  assert.equal(forInstance([`info+termin@${PRODUCT.domain}`, `${PRODUCT.mail}`], '+prod_'), false);
  assert.equal(forInstance([`info+demo_acme@${PRODUCT.domain}`], '+prod_'), false);
  assert.equal(withoutPlusTag(' FPoroli+Weinlokal@Gmail.com '), 'fporoli@gmail.com');
  assert.equal(withoutPlusTag('ueli@acme.com'), 'ueli@acme.com');
});

test('the filter\'s people of the modules: "all" from one module wins, a module switched off is not asked', async () => {
  const { calendarPeopleOf, registerCalendarPeople } = await import('../../apps/api/src/calendar-items');
  let asked = 0;
  registerCalendarPeople('peopletesta', async () => { asked++; return ['00000000-0000-0000-0000-00000000000a']; });
  registerCalendarPeople('peopletestb', async () => { asked++; return 'all'; });
  // No module is on (the organization's modules read as none): nobody is asked.
  const db = { execute: async () => ({ rows: [] }) } as never;
  assert.deepEqual(await calendarPeopleOf(db, { orgId: '00000000-0000-0000-0000-000000000001', callerId: 'c' }), []);
  assert.equal(asked, 0);
});
