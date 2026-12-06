import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addressed } from '../../apps/api/src/address-form';
import { eventMailText } from '../../apps/api/src/event-mail.service';
import { urgentUntakenMail } from '../../apps/api/src/flows.service';
import { newsMail } from '../../apps/api/src/news.controller';
import { yearReopenedNotice } from '../../apps/api/src/year-closing-notice';
import { parseAddressForm } from '@apensum/shared/addressForm';

test('the form of address: explicit, else informal for a club, formal for a company', () => {
  assert.equal(parseAddressForm({ kind: 'club' }), 'informal');
  assert.equal(parseAddressForm({ kind: 'club', addressForm: 'formal' }), 'formal');
  assert.equal(parseAddressForm({ addressForm: 'informal' }), 'informal');
  assert.equal(parseAddressForm(null), 'formal');
});

test('addressed overlays the informal texts only where the form is informal', () => {
  const formal = { a: 'Sie', b: 'gleich' };
  assert.deepEqual(addressed('informal', formal, { a: 'du' }), { a: 'du', b: 'gleich' });
  assert.equal(addressed('formal', formal, { a: 'du' }), formal);
  assert.equal(addressed('informal', formal, undefined), formal, 'a language without an informal text stays formal');
});

test("core mails to the organization's people follow its form of address", () => {
  const event = { id: 'e', title: 'Team', description: '', location: '', startsAt: '2026-12-10T09:00:00Z', endsAt: null, allDay: false, askResponse: true, sequence: 0 };
  assert.match(eventMailText('new', [event as never], 'de', 'x').text, /Sagen Sie in Ihrem Kalender/);
  assert.match(eventMailText('new', [event as never], 'de', 'x', undefined, 'informal').text, /Sag in deinem Kalender/);
  assert.match(eventMailText('new', [event as never], 'fr', 'x', undefined, 'informal').text, /votre calendrier/, 'French keeps its one form');
  assert.match(urgentUntakenMail({ subject: 'S', id: 'i' }, 'de', 'informal').text, /Kannst du es tun\?/);
  assert.match(urgentUntakenMail({ subject: 'S', id: 'i' }, 'de').text, /Können Sie es tun\?/);
  assert.match(newsMail({ de: { title: 'T', body: 'B' } } as never, true, 'de', 'l', 'informal')!.text, /bestätige in .*, dass du/);
  assert.match(yearReopenedNotice('de', 2025, 'informal').body, /^Deine Salden 2025/);
  assert.match(yearReopenedNotice('de', 2025).body, /^Ihre Salden 2025/);
});
