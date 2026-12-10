import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyLimitOf, mailLimits, pickToSend, retryDelayMs, type QueuedMail } from '../../apps/api/src/mail-limits';
import { recipientsOf } from '../../apps/api/src/mail-outbox.service';
import { cleanMailSettings } from '../../apps/api/src/org-mail.controller';
import { isPrivateAddress } from '../../apps/api/src/public-host';
import { isTemporaryMailError, mailErrorCode } from '../../apps/api/src/mailer';

test('limits: none while the mail goes to a catcher; 100 per organization and 300 for the instance over its mailbox; none for the instance with a bulk account', () => {
  assert.deepEqual(mailLimits({}), { orgPerDay: null, instancePerDay: null, perRun: 20 });
  assert.deepEqual(mailLimits({ SMTP_USER: 'info@x.ch' }), { orgPerDay: 100, instancePerDay: 300, perRun: 20 });
  assert.deepEqual(mailLimits({ BULK_SMTP_HOST: 'email-smtp.eu-central-2.amazonaws.com' }), { orgPerDay: 100, instancePerDay: null, perRun: 20 });
  assert.deepEqual(mailLimits({ SMTP_USER: 'u', MAIL_BULK_PER_DAY_ORG: 'off', MAIL_BULK_PER_DAY: '450', MAIL_BULK_PER_RUN: '5' }), { orgPerDay: null, instancePerDay: 450, perRun: 5 });
});

test('an organization\'s limit: the operator\'s over the instance\'s sender, its own (default 500) over its own account', () => {
  const limits = mailLimits({ SMTP_USER: 'u' });
  assert.equal(dailyLimitOf('shared', undefined, limits), 100);
  assert.equal(dailyLimitOf('shared', { sharedDailyLimit: 1000, useOwn: false, ownDailyLimit: null }, limits), 1000);
  assert.equal(dailyLimitOf('own', { sharedDailyLimit: null, useOwn: true, ownDailyLimit: null }, limits), 500);
  assert.equal(dailyLimitOf('own', { sharedDailyLimit: null, useOwn: true, ownDailyLimit: 50 }, limits), 50);
  // On a catcher nothing is limited, whatever the operator set.
  assert.equal(dailyLimitOf('shared', { sharedDailyLimit: 10, useOwn: false, ownDailyLimit: null }, mailLimits({})), null);
});

const mail = (id: string, organizationId: string, recipients = 1, channel: 'shared' | 'own' = 'shared'): QueuedMail => ({ id, organizationId, channel, recipients });

test('one organization\'s mails go until its day is full; the rest waits, and another organization still sends', () => {
  const limits = { orgPerDay: 3, instancePerDay: null, perRun: 20 };
  const waiting = [mail('a1', 'A'), mail('a2', 'A'), mail('a3', 'A'), mail('a4', 'A'), mail('b1', 'B')];
  const used = { byOrg: new Map([['A', { shared: 1, own: 0 }]]), instanceShared: 1 };
  assert.deepEqual(pickToSend(waiting, used, new Map(), limits), ['a1', 'a2', 'b1']);
});

test('the instance\'s limit holds for everyone over its sender, not over an organization\'s own account', () => {
  const limits = { orgPerDay: null, instancePerDay: 2, perRun: 20 };
  const waiting = [mail('a1', 'A'), mail('b1', 'B'), mail('c1', 'C'), mail('d1', 'D', 1, 'own')];
  const used = { byOrg: new Map(), instanceShared: 0 };
  assert.deepEqual(pickToSend(waiting, used, new Map(), limits), ['a1', 'b1', 'd1']);
});

test('at most perRun a turn; a mail to more people than a day allows goes alone on a fresh day, not after others', () => {
  const limits = { orgPerDay: 5, instancePerDay: null, perRun: 2 };
  assert.deepEqual(pickToSend([mail('a', 'A'), mail('b', 'A'), mail('c', 'A')], { byOrg: new Map(), instanceShared: 0 }, new Map(), limits), ['a', 'b']);
  assert.deepEqual(pickToSend([mail('big', 'A', 8)], { byOrg: new Map(), instanceShared: 0 }, new Map(), limits), ['big']);
  assert.deepEqual(pickToSend([mail('big', 'A', 8)], { byOrg: new Map([['A', { shared: 1, own: 0 }]]), instanceShared: 1 }, new Map(), limits), []);
  // An operator's limit of 0 stops the organization's mail over the instance's sender.
  const stopped = new Map([['A', { sharedDailyLimit: 0, useOwn: false, ownDailyLimit: null }]]);
  assert.deepEqual(pickToSend([mail('a', 'A')], { byOrg: new Map(), instanceShared: 0 }, stopped, limits), []);
});

test('a temporary refusal is tried again after 5 minutes, then longer, five times; then it fails', () => {
  assert.equal(retryDelayMs(1), 5 * 60_000);
  assert.equal(retryDelayMs(5), 720 * 60_000);
  assert.equal(retryDelayMs(6), null);
  assert.equal(isTemporaryMailError({ responseCode: 451 }), true);
  assert.equal(isTemporaryMailError({ responseCode: 550 }), false);
  assert.equal(isTemporaryMailError({ code: 'ETIMEDOUT' }), true);
  assert.equal(mailErrorCode({ code: 'EENVELOPE', responseCode: 550, message: 'no such user anna@x.ch' }), 'EENVELOPE 550');
});

test('a mail counts once per address in To and Cc', () => {
  assert.equal(recipientsOf({ to: 'a@x.ch' }), 1);
  assert.equal(recipientsOf({ to: ['a@x.ch', 'b@x.ch'], cc: ['c@x.ch'] }), 3);
});

test('an own account: host, port, sender and limit checked; an empty password keeps the stored one', () => {
  assert.deepEqual(cleanMailSettings({ smtpHost: 'smtp..x' }), { error: 'invalid-host' });
  assert.deepEqual(cleanMailSettings({ smtpPort: 70000 }), { error: 'invalid-port' });
  assert.deepEqual(cleanMailSettings({ fromAddress: 'nobody' }), { error: 'invalid-email' });
  assert.deepEqual(cleanMailSettings({ ownDailyLimit: 0 }), { error: 'invalid-limit' });
  const ok = cleanMailSettings({ smtpHost: ' Mail.Club.CH ', smtpPort: '587', smtpUser: 'verein', smtpPassword: '', fromAddress: 'info@club.ch', fromName: 'FC "Test"', useOwn: true });
  assert.ok(!('error' in ok));
  assert.equal(ok.smtpHost, 'mail.club.ch');
  assert.equal(ok.smtpPort, 587);
  assert.equal(ok.smtpPassword, undefined);
  assert.equal(ok.fromName, 'FC  Test ');
});

test('hosts in the instance\'s own networks are refused', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.5', '192.168.1.1', '169.254.169.254', '::1', 'fd00::1']) assert.ok(isPrivateAddress(ip), ip);
  for (const ip of ['185.12.1.1', '2a00:1450::1']) assert.ok(!isPrivateAddress(ip), ip);
});
