import { strict as assert } from 'node:assert';
import { generateKeyPairSync } from 'node:crypto';
import { test } from 'node:test';
import { copyLoginPrivateKey, copyLoginPublicKey, mintTicket, parseCopyState, readTicket, TICKET_SECONDS, UsedTickets } from '../../apps/api/src/backup-copy';

const ORG = '0d06ee0f-0cc5-4553-9336-0ad4269247ff';
const USER = '22222222-2222-2222-2222-222222222222';
const pair = () => generateKeyPairSync('ed25519');

test('a ticket opens for its key and minute only', () => {
  const { privateKey, publicKey } = pair();
  const now = 1_800_000_000;
  const t = mintTicket(privateKey, USER, ORG, now);
  const read = readTicket(publicKey, t, now + 5);
  assert.equal(read?.sub, USER);
  assert.equal(read?.org, ORG);
  assert.equal(readTicket(publicKey, t, now + TICKET_SECONDS + 1), null, 'expired');
  assert.equal(readTicket(pair().publicKey, t, now), null, 'another key');
  const [h, p, s] = t.split('.');
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url').toString()), org: '11111111-1111-1111-1111-111111111111' })).toString('base64url');
  assert.equal(readTicket(publicKey, `${h}.${forged}.${s}`, now), null, 'changed claims');
  assert.equal(readTicket(publicKey, 'x.y', now), null);
  assert.equal(readTicket(publicKey, 42, now), null);
});

test('a ticket is taken once', () => {
  const used = new UsedTickets();
  assert.equal(used.take('a', 100, 50), true);
  assert.equal(used.take('a', 100, 60), false);
  assert.equal(used.take('a', 100, 101), true, 'forgotten once expired (and then expired anyway)');
});

test('keys come as PEM or its base64', () => {
  const { privateKey, publicKey } = pair();
  const priv = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const pub = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  assert.ok(copyLoginPrivateKey(priv));
  assert.ok(copyLoginPublicKey(Buffer.from(pub).toString('base64')));
  assert.equal(copyLoginPublicKey(''), null);
  assert.equal(copyLoginPublicKey('not a key'), null);
});

test('the copy state row', () => {
  assert.deepEqual(parseCopyState({ organization: ORG, stamp: '20261215T100000Z', until: '2026-12-22T10:00:00Z' }),
    { organizationId: ORG, stamp: '20261215T100000Z', until: '2026-12-22T10:00:00.000Z' });
  assert.equal(parseCopyState({ organization: 'x', stamp: '20261215T100000Z', until: '2026-12-22T10:00:00Z' }), null);
  assert.equal(parseCopyState({ organization: ORG, stamp: 'today', until: '2026-12-22T10:00:00Z' }), null);
  assert.equal(parseCopyState(null), null);
});
