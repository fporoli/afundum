import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dexConnectorOf, linkedLoginsAllowed, linkedLoginsOf } from '../../apps/api/src/linked-logins';
import { LinkedLoginsController } from '../../apps/api/src/linked-logins.controller';
import { mintLocalToken, verifyLocalToken } from '../../apps/api/src/jwt';
import { sessionHolds } from '../../apps/api/src/session-state';
import { OPERATOR_ORG_ID } from '@apensum/shared/operator';

const ME = '00000000-0000-0000-0000-00000000000a';
const OTHER = '00000000-0000-0000-0000-00000000000b';

test('an organization allows linked logins as set, else a club does and a company does not', () => {
  assert.equal(linkedLoginsOf({ kind: 'club' }), 'on');
  assert.equal(linkedLoginsOf({ kind: 'company' }), 'off');
  assert.equal(linkedLoginsOf(null), 'off');
  assert.equal(linkedLoginsOf({ kind: 'club', linkedLogins: 'off' }), 'off');
  assert.equal(linkedLoginsOf({ kind: 'company', linkedLogins: 'on' }), 'on');
});

test('the strictest of a person\'s organizations holds, and the Admin organization never allows them', async () => {
  const dbOf = (rows: unknown[]) => ({ execute: async () => ({ rows }) }) as never;
  assert.equal(await linkedLoginsAllowed(dbOf([]), ME), true);
  assert.equal(await linkedLoginsAllowed(dbOf([{ id: 'a', kind: 'club', linkedLogins: null }]), ME), true);
  assert.equal(await linkedLoginsAllowed(dbOf([{ id: 'a', kind: 'club', linkedLogins: null }, { id: 'b', kind: 'company', linkedLogins: null }]), ME), false);
  assert.equal(await linkedLoginsAllowed(dbOf([{ id: OPERATOR_ORG_ID, kind: 'club', linkedLogins: 'on' }]), ME), false);
});

test('a Dex subject names its connector', () => {
  const sub = (user: string, conn: string) => Buffer.concat([
    Buffer.from([0x0a, user.length]), Buffer.from(user), Buffer.from([0x12, conn.length]), Buffer.from(conn),
  ]).toString('base64url');
  assert.equal(dexConnectorOf(sub('113424242424242424242', 'google')), 'google');
  assert.equal(dexConnectorOf(sub('00000000-aaaa', 'microsoft')), 'microsoft');
  assert.equal(dexConnectorOf('f:3c9a1e2b-keycloak-user'), null);
  assert.equal(dexConnectorOf(''), null);
});

test('a session through a linked login ends when the link is gone', async () => {
  const token = await mintLocalToken(ME, 'ueli@acme.com', 3600, undefined, 'stamp', '00000000-0000-0000-0000-0000000000cc');
  const principal = await verifyLocalToken(token);
  assert.equal(principal?.lk, '00000000-0000-0000-0000-0000000000cc');
  const dbOf = (linked: boolean) => ({ execute: async () => ({ rows: [{ status: 'active', hash: null, linked }] }) }) as never;
  const pv = (await import('../../apps/api/src/password-reset')).passwordStamp(null);
  const p = { ...principal!, pv };
  assert.equal(await sessionHolds(dbOf(true), p, 1_000_000), true);
  assert.equal(await sessionHolds(dbOf(false), p, 2_000_000), false);
  // A session without a linked login does not ask for one.
  assert.equal(await sessionHolds(dbOf(false), { kind: 'local', sub: ME, pv }, 3_000_000), true);
});

function controller(rows: (text: string) => unknown[] = () => []) {
  const seen: string[] = [];
  const db = {
    execute: async (q: unknown) => {
      const text = JSON.stringify(q);
      seen.push(text);
      return { rows: rows(text) };
    },
  };
  const c = new LinkedLoginsController({ getDb: () => db } as never, { record: async () => {} } as never, { record: async () => {} } as never);
  return { c, seen };
}
const req = (sub = ME, extra: Record<string, unknown> = {}) => ({ user: { kind: 'local', sub, email: 'x@y.ch', ...extra } }) as never;

test('linking takes a full session; a setup-only token or an SSO token is refused', async () => {
  const { c } = controller();
  assert.deepEqual(await c.linkStart({ password: 'x' }, req(ME, { scope: 'two-factor-setup' })), { ok: false, error: 'forbidden' });
  assert.deepEqual(await c.link({ ticket: 'x', idToken: 'y' }, { user: { kind: 'sso', sub: 'abc' } } as never), { ok: false, error: 'forbidden' });
});

test('a ticket that is no ticket of the caller links nothing', async () => {
  const { c, seen } = controller((text) => (text.includes('FROM users') ? [{ id: ME }] : []));
  assert.deepEqual(await c.link({ ticket: 'forged.ticket', idToken: 'y' }, req()), { ok: false, error: 'link-expired' });
  assert.ok(!seen.some((s) => s.includes('SET login')));
});

test('one\'s only way in is never removed, and nobody else\'s login at all', async () => {
  const login = '00000000-0000-0000-0000-0000000000cc';
  // The logins are the row's users.login (logins.ts).
  const rowsOf = (value: unknown) => (text: string) => (text.includes('SELECT login FROM users') ? [{ login: value }] : text.includes('FROM users') ? [{ id: ME }] : []);
  const only = controller(rowsOf({ sso: [{ id: login, sub: 'google-1' }] }));
  assert.deepEqual(await only.c.unlink(login, req()), { ok: false, error: 'last-login' });
  const others = controller(rowsOf({ password: { hash: 'h' }, sso: [{ id: 'mine', sub: 'google-2' }] }));
  assert.deepEqual(await others.c.unlink(login, req()), { ok: false, error: 'unknown-login' });
  assert.ok(!others.seen.some((s) => s.includes('SET login')));
});

test('the Admin organization\'s rule cannot be changed', async () => {
  const { c } = controller(() => [{ id: OTHER }]);
  assert.deepEqual(await c.setPolicy(OPERATOR_ORG_ID, { policy: 'on' }, req(OTHER)), { ok: false, error: 'forbidden' });
});

test('the mail about a linked login goes in the account\'s language and names the provider, never the linked address', async () => {
  const { linkedMail } = await import('../../apps/api/src/linked-logins');
  const de = linkedMail('de', 'Ueli\nA', 'google');
  assert.match(de.subject, /verknüpft/);
  assert.match(de.text, /Grüezi Ueli A\n/);
  assert.match(de.text, /mit Google/);
  assert.match(linkedMail('fr', 'X', 'microsoft').text, /Microsoft/);
  assert.match(linkedMail(null, 'X', null).text, /SSO/);
});

test('one login may open the accounts of several addresses, and a session switches only to the rows it opens', async () => {
  const { switchLogin } = await import('../../apps/api/src/logins');
  const google = { sub: 'g-1' };
  const own = { ...google, linked: false, email: 'fporoli@gmail.com' };
  const crm = { email: 'fporoli+crm@gmail.com', login: { sso: [{ id: 'e-crm', sub: 'g-1', linked: true }] } };
  // Through the own address's login: the linked rows of other addresses (their organization's rule checked) ...
  assert.deepEqual(switchLogin(own, crm), { lk: 'e-crm', checkLinked: true });
  // ... a row of the same address with the login, and one without it (no lk then).
  assert.deepEqual(switchLogin(own, { email: 'FPoroli@gmail.com', login: { sso: [{ id: 'e-2', sub: 'g-1' }] } }), { lk: 'e-2', checkLinked: false });
  assert.deepEqual(switchLogin(own, { email: 'fporoli@gmail.com', login: {} }), { checkLinked: false });
  // Through a linked login: never the rows of the account's address the login was not linked to.
  const linked = { ...google, linked: true, email: 'fporoli+crm@gmail.com' };
  assert.equal(switchLogin(linked, { email: 'fporoli+crm@gmail.com', login: {} }), null);
  assert.deepEqual(switchLogin(linked, { email: 'fporoli@gmail.com', login: { sso: [{ id: 'e-own', sub: 'g-1' }] } }), { lk: 'e-own', checkLinked: false });
  // Another login, another address: nothing.
  assert.equal(switchLogin(own, { email: 'ueli@acme.com', login: { sso: [{ id: 'e-u', sub: 'g-2', linked: true }] } }), null);
});
