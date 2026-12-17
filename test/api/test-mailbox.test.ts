import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { addressOf, isTestAddress, linksShown, recipientsOf, sendsToCatcher, splitHeld, withoutLinks } from '../../apps/api/src/test-mailbox';

test('test addresses: the reserved domains, never a real one', () => {
  for (const a of ['anna@verein.example', 'Anna <ANNA@Social.Example>', 'x@example.com', 'x@mail.example.org', 'x@a.test', 'x@b.invalid', 'x@localhost'])
    assert.equal(isTestAddress(a), true, a);
  for (const a of ['anna@verein.ch', 'x@social.com', 'x@example.ch', 'x@myexample.com', 'x@test.ch', 'no-address'])
    assert.equal(isTestAddress(a), false, a);
  assert.equal(addressOf(' "Anna Muster" <Anna@X.CH> '), 'anna@x.ch');
  assert.deepEqual(recipientsOf({ to: ['A@x.ch', 'b@y.example'], cc: ['C <c@z.ch>'] }), ['a@x.ch', 'b@y.example', 'c@z.ch']);
});

test('a catcher instance (no SMTP login, no bulk account) holds no test address by itself', () => {
  assert.equal(sendsToCatcher({}), true);
  assert.equal(sendsToCatcher({ SMTP_USER: 'u' }), false);
  assert.equal(sendsToCatcher({ BULK_SMTP_HOST: 'h' }), false);
});

test('splitHeld: test addresses held, the rest sent; test mode holds all; nothing held sends it as it is', () => {
  const mail = { to: ['real@club.ch', 'anna@club.example'], cc: ['boss@club.ch', 'kim@club.example'], subject: 's', text: 't' };
  const both = splitHeld(mail, false, true);
  assert.deepEqual(both.held?.to, ['anna@club.example']);
  assert.deepEqual(both.held?.cc, ['kim@club.example']);
  assert.deepEqual(both.send?.to, ['real@club.ch']);
  assert.deepEqual(both.send?.cc, ['boss@club.ch']);

  const all = splitHeld(mail, true, false);
  assert.deepEqual(all.held?.to, mail.to);
  assert.deepEqual(all.held?.cc, mail.cc);
  assert.equal(all.send, null);

  const none = splitHeld({ to: 'real@club.ch', subject: 's', text: 't' }, false, true);
  assert.equal(none.held, null);
  assert.equal(none.send?.to, 'real@club.ch');

  // On a catcher instance test addresses go out like the rest (Mailpit takes them).
  const catcher = splitHeld({ to: 'anna@club.example', subject: 's', text: 't' }, false, false);
  assert.equal(catcher.held, null);

  // One address as a string stays a string; only Cc left: the Cc becomes the To.
  assert.equal(splitHeld({ to: 'real@club.ch', cc: ['kim@club.example'], subject: 's', text: 't' }, false, true).send?.to, 'real@club.ch');
  const ccOnly = splitHeld({ to: 'anna@club.example', cc: ['boss@club.ch'], subject: 's', text: 't' }, false, true);
  assert.deepEqual(ccOnly.send?.to, ['boss@club.ch']);
  assert.equal(ccOnly.send?.cc, undefined);
  assert.equal(ccOnly.held?.to.length, 1);
});

test('a personal link shows for test addresses and to its own recipient, never to others', () => {
  assert.equal(linksShown(['anna@club.example'], true, 'owner@club.ch'), true);
  assert.equal(linksShown(['stranger@gmail.com'], true, 'owner@club.ch'), false);
  assert.equal(linksShown(['stranger@gmail.com'], true, 'Stranger@Gmail.com'), true);
  assert.equal(linksShown(['stranger@gmail.com', 'anna@club.example'], true, 'owner@club.ch'), false);
  assert.equal(linksShown(['stranger@gmail.com'], false, 'owner@club.ch'), true);
  assert.equal(linksShown(['stranger@gmail.com'], true, null), false);
  assert.equal(withoutLinks('Accept: https://app.x.ch/#/invite/abc123. Or http://y.ch', '[…]'), 'Accept: […]. Or […]');
  // The token an invitation also gives to paste, and a long random code: gone too; ordinary words stay.
  assert.equal(withoutLinks('Or paste this token: dead85ea-384c-403e-b88b-6782fe094aea', '[…]'), 'Or paste this token: […]');
  assert.equal(withoutLinks('Code Xk2_9aQ-77LmNpQrStUvWxYz01 for Hans-Peter Muster-Meier', '[…]'), 'Code […] for Hans-Peter Muster-Meier');
});
