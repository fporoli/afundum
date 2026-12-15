import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addressee, cleanContacts, cleanCustomer, cleanCustomerNote, cleanReference, cleanWebsite, CUSTOMER_FILE_COLUMNS, guessCustomerColumns, parseCustomerTerm, readCustomerRecords, termKey } from './customers.ts';

test('the term and its text variants', () => {
  assert.equal(parseCustomerTerm('client'), 'client');
  assert.equal(parseCustomerTerm('boss'), 'customer');
  const has = (k) => k === 'customers.title.client';
  assert.equal(termKey('customers.title', 'client', has), 'customers.title.client');
  assert.equal(termKey('customers.title', 'principal', has), 'customers.title');
  assert.equal(termKey('customers.title', 'customer', has), 'customers.title');
});

test('a customer from a request: a name, a country, a valid e-mail', () => {
  const ok = cleanCustomer({ name: ' KESB Bern ', city: 'Bern', country: 'ch', email: 'kesb@be.ch', language: 'fr', phone: ' 031 ' });
  assert.deepEqual(ok, { ok: true, value: { name: 'KESB Bern', street: null, houseNumber: null, zip: null, city: 'Bern', country: 'CH', email: 'kesb@be.ch', phone: '031', language: 'fr', active: true,
    category: 'customer', website: null, vatNumber: null, registerNumber: null, ownerUserId: null, notes: null } });
  assert.deepEqual(cleanCustomer({ name: '' }), { ok: false, error: 'customer-name-missing' });
  assert.deepEqual(cleanCustomer({ name: 'x', country: 'Schweiz' }), { ok: false, error: 'invalid-country' });
  assert.deepEqual(cleanCustomer({ name: 'x', email: 'nope' }), { ok: false, error: 'invalid-email' });
  assert.equal(cleanCustomer({ name: 'x', language: 'rm' }).value.language, 'de');
});

test('a customer\'s details (143): category, website, the person it deals with', () => {
  const v = cleanCustomer({ name: 'x', category: 'supplier', website: 'druckerei.example', vatNumber: ' CHE-1 ', ownerUserId: '22222222-2222-2222-2222-222222222225' }).value;
  assert.deepEqual([v.category, v.website, v.vatNumber, v.ownerUserId], ['supplier', 'https://druckerei.example', 'CHE-1', '22222222-2222-2222-2222-222222222225']);
  assert.deepEqual(cleanCustomer({ name: 'x', category: 'friend' }), { ok: false, error: 'invalid-category' });
  assert.deepEqual(cleanCustomer({ name: 'x', website: 'javascript:alert(1)' }), { ok: false, error: 'invalid-website' });
  assert.deepEqual(cleanCustomer({ name: 'x', ownerUserId: 'me' }), { ok: false, error: 'unknown-user' });
  assert.equal(cleanWebsite('http://a.example/x?y=1'), 'http://a.example/x?y=1');
  assert.equal(cleanWebsite('nope'), false);
  assert.equal(cleanWebsite(' '), null);
});

test('a history entry: a subject, a kind, the day (today unless given), optionally its time and a project', () => {
  assert.deepEqual(cleanCustomerNote({ subject: ' Anruf ', kind: 'call' }, '2026-11-29'), { ok: true, value: { kind: 'call', happenedOn: '2026-11-29', happenedTime: null, subject: 'Anruf', body: null, projectId: null } });
  assert.deepEqual(cleanCustomerNote({ subject: '' }, '2026-11-29'), { ok: false, error: 'note-subject-missing' });
  assert.deepEqual(cleanCustomerNote({ subject: 'x', kind: 'fax' }, '2026-11-29'), { ok: false, error: 'invalid-note-kind' });
  assert.deepEqual(cleanCustomerNote({ subject: 'x', happenedOn: '29.11.2026' }, '2026-11-29'), { ok: false, error: 'invalid-date' });
  assert.deepEqual(cleanCustomerNote({ subject: 'x', projectId: 'p' }, '2026-11-29'), { ok: false, error: 'unknown-project' });
  // Optionally its time of day.
  assert.equal(cleanCustomerNote({ subject: 'x', happenedTime: '14:05' }, '2026-11-29').value.happenedTime, '14:05');
  assert.deepEqual(cleanCustomerNote({ subject: 'x', happenedTime: '24:00' }, '2026-11-29'), { ok: false, error: 'invalid-time' });
});

test('contacts: names required, ids once, at most 30', () => {
  assert.deepEqual(cleanContacts([{ name: ' Anna Meier ', role: 'Behördenmitglied' }]), { ok: true, value: [{ id: null, name: 'Anna Meier', role: 'Behördenmitglied', email: null, phone: null }] });
  assert.deepEqual(cleanContacts([{ name: '' }]), { ok: false, error: 'contact-name-missing' });
  const id = '11111111-1111-4111-8111-111111111111';
  assert.deepEqual(cleanContacts([{ id, name: 'a' }, { id, name: 'b' }]), { ok: false, error: 'invalid-contacts' });
  assert.deepEqual(cleanContacts(Array.from({ length: 31 }, () => ({ name: 'x' }))), { ok: false, error: 'invalid-contacts' });
});

test('reference and addressee: the subproject\'s wins', () => {
  assert.equal(cleanReference('  KES 2026-114 '), 'KES 2026-114');
  assert.equal(cleanReference('   '), null);
  assert.deepEqual(addressee({ reference: 'P', contactName: 'Frau A' }, { reference: 'S', contactName: null }), { theirReference: 'S', attention: 'Frau A' });
  assert.deepEqual(addressee(null, null), { theirReference: null, attention: null });
});

test('a customers file: its headers guessed, each column once', () => {
  const label = (k) => ({ number: 'Nr.', name: 'Name', zip: 'PLZ', city: 'Ort' })[k] ?? k;
  assert.deepEqual(guessCustomerColumns(['Kunden-Nr.', 'Firma', 'PLZ', 'Ort', 'Name', 'E-Mail', 'Foo'], label), ['number', 'name', 'zip', 'city', '', 'email', '']);
  assert.ok(CUSTOMER_FILE_COLUMNS.some((c) => c.key === 'name' && c.required));
});

test('a customers file: its rows read, empty cells and rows left out', () => {
  const recs = readCustomerRecords([
    ['12', 'Muster AG', 'Lieferant', 'ja', 'Französisch'],
    ['', '', '', '', ''],
    ['#x', 'Beta', 'Unbekannt', 'vielleicht', ''],
  ], ['number', 'name', 'category', 'active', 'language'], { category: { Lieferant: 'supplier' }, language: { Französisch: 'fr' } });
  assert.equal(recs.length, 2);
  assert.deepEqual(recs[0], { row: 1, values: { number: 12, name: 'Muster AG', category: 'supplier', active: true, language: 'fr' } });
  assert.deepEqual(recs[1], { row: 3, values: { number: '#x', name: 'Beta', category: 'Unbekannt', active: 'vielleicht' } });
});
