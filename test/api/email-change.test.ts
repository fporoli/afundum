import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addressStamp, emailChangeLink, emailChangeMail, emailChangeNotice, mintEmailChangeToken, planEmailChange, readEmailChangeToken } from '../../apps/api/src/email-change';

const KEY = Buffer.from('k'.repeat(32));
const ID = '11111111-1111-1111-1111-111111111111';

test('the token carries the row, the old address stamp and the new address, until it expires', () => {
  const token = mintEmailChangeToken(KEY, ID, 'Old@Example.com', 'new@example.com', 1000, 60);
  assert.deepEqual(readEmailChangeToken(KEY, token, 1059), { userId: ID, stamp: addressStamp('old@example.com'), email: 'new@example.com' });
  assert.equal(readEmailChangeToken(KEY, token, 1061), null);
  assert.equal(readEmailChangeToken(Buffer.from('x'.repeat(32)), token, 1000), null);
  const [payload, sig] = token.split('.');
  assert.equal(readEmailChangeToken(KEY, `${payload}x.${sig}`, 1000), null);
  assert.equal(readEmailChangeToken(KEY, 'nonsense', 1000), null);
});

test('the link opens the confirmation page in the person\'s language', () => {
  assert.equal(emailChangeLink('https://app.example/', 'a.b', 'fr'), 'https://app.example/#/email-change/a.b?lang=fr');
});

test('a new address with a password elsewhere: the row takes it, its own SSO logins go, linked ones stay', () => {
  const plan = planEmailChange(
    { password: { hash: 'old' }, sso: [{ id: 'a', sub: 's1' }, { id: 'b', sub: 's2', linked: true }] },
    [{ password: { hash: 'theirs' } }],
  );
  assert.deepEqual(plan, { login: { password: { hash: 'theirs' }, sso: [{ id: 'b', sub: 's2', linked: true }] }, needsPassword: false });
});

test('a new address nobody else has: the person keeps their password', () => {
  assert.deepEqual(planEmailChange({ password: { hash: 'mine' }, sso: [{ id: 'a', sub: 's1' }] }, []), { login: { password: { hash: 'mine' } }, needsPassword: false });
});

test('a new address that signs in by SSO elsewhere: no password', () => {
  assert.deepEqual(planEmailChange({ password: { hash: 'mine' } }, [{ sso: [{ id: 'x', sub: 'g' }] }]), { login: {}, needsPassword: false });
});

test('no password to keep or take: the person sets one', () => {
  assert.equal(planEmailChange({}, []).needsPassword, true);
  assert.equal(planEmailChange({ password: { hash: 'mine' } }, [{}]).needsPassword, true);
  assert.equal(planEmailChange(null, [{ password: { hash: null } }]).needsPassword, true);
});

test('the second step goes when the new address has one already', () => {
  const tf = { secret: 's', enabled: true, recovery: [], lastStep: 0 };
  assert.deepEqual(planEmailChange({ password: { hash: 'mine' }, twoFactor: tf }, []).login, { password: { hash: 'mine' }, twoFactor: tf });
  assert.deepEqual(planEmailChange({ twoFactor: tf }, [{ password: { hash: 'h' }, twoFactor: tf }]).login, { password: { hash: 'h' } });
});

test('the mails name the organization and keep names on one line', () => {
  const m = emailChangeMail('de', 'Anna\nB', 'FC Test', 'https://x/#/email-change/a.b');
  assert.match(m.text, /Grüezi Anna B/);
  assert.match(m.text, /FC Test/);
  assert.match(m.text, /#\/email-change\/a\.b/);
  const n = emailChangeNotice('xx', 'Anna', 'FC Test', 'new@example.com');
  assert.match(n.text, /new@example\.com/);
  assert.match(n.subject, /e-mail address/);
});
