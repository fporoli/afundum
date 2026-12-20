import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { licenseReminderMail } from '../../apps/api/src/license-reminders.service';

// The reminder a week before a license ends: a module with a free plan goes back to it, the others become read only.
const catalogue = [
  { id: 'club', caption: 'modules.club', defaultEnabled: false, objects: [], licensed: true, plans: ['free', 'medium'], freePlan: 'free' },
  { id: 'billing', caption: 'modules.billing', defaultEnabled: false, objects: [], licensed: true },
];

test('reminder: a module with a free plan goes back to it, its data editable', () => {
  const { subject, text } = licenseReminderMail('de-CH', 'FC Beispiel', ['club'], '2027-12-31', catalogue);
  assert.match(subject, /Lizenz endet bald/);
  assert.match(text, /^Für «FC Beispiel» endet am 31\.12\.2027 die Lizenz \(oder der Test\) von: club\./);
  assert.match(text, /wieder der Gratis-Plan/);
  assert.doesNotMatch(text, /ändern lässt sich nichts mehr/);
  assert.match(text, /#\/org-settings/);
});

test('reminder: one without a free plan becomes read only; both together each say theirs', () => {
  assert.match(licenseReminderMail('en', 'Acme', ['billing'], '2027-01-15', catalogue).text, /everything in billing stays readable but nothing can be changed/);
  const both = licenseReminderMail('fr', 'Acme', ['billing', 'club'], '2027-01-15', catalogue).text;
  assert.match(both, /pour billing, tout reste lisible/);
  assert.match(both, /club repasse à l’offre gratuite/);
  assert.match(licenseReminderMail('it', 'A\nB', ['club'], '2027-01-15', catalogue).text, /^Per «A B»/);
});
