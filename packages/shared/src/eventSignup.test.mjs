import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanSignupSettings, seatsLeft, signupFields, signupPlace, signupTakes } from './eventSignup.ts';

test('settings: capacity, deadline, questions checked', () => {
  const ok = cleanSignupSettings({ open: true, capacity: '12', deadline: '2026-05-01', fields: [{ type: 'choice', label: 'Menu*', options: ['Fleisch', 'Vegi'] }] });
  assert.deepEqual(ok, { ok: true, value: { open: true, capacity: 12, deadline: '2026-05-01', fields: [{ type: 'choice', label: 'Menu', required: true, options: ['Fleisch', 'Vegi'] }] } });
  assert.deepEqual(cleanSignupSettings({ capacity: 0 }), { ok: false, error: 'invalid-capacity' });
  assert.deepEqual(cleanSignupSettings({ capacity: 2.5 }), { ok: false, error: 'invalid-capacity' });
  assert.deepEqual(cleanSignupSettings({ deadline: '2026-02-30' }), { ok: false, error: 'invalid-date' });
  const none = cleanSignupSettings({});
  assert.deepEqual(none, { ok: true, value: { open: false, capacity: null, deadline: '', fields: [] } });
});

test('questions: unknown kinds, choices without answers and junk left out', () => {
  const fields = signupFields([
    { type: 'text', label: 'Allergien', required: false },
    { type: 'script', label: 'x' },
    { type: 'multi', label: 'Tage', options: [] },
    'junk',
    { type: 'check', label: 'Fotos erlaubt', required: true },
  ]);
  assert.deepEqual(fields.map((f) => [f.type, f.label, f.required]), [['text', 'Allergien', false], ['check', 'Fotos erlaubt', true]]);
  assert.deepEqual(signupFields('nope'), []);
});

test('seats and the waiting list', () => {
  assert.equal(signupPlace(null, 500), 'confirmed');
  assert.equal(signupPlace(3, 2), 'confirmed');
  assert.equal(signupPlace(3, 3), 'waiting');
  assert.equal(seatsLeft(3, 5), 0);
  assert.equal(seatsLeft(null, 5), null);
  assert.equal(seatsLeft(10, 4), 6);
});

test('takes sign-ups only while open, on the website, before start and deadline', () => {
  const e = { open: true, onWebsite: true, cancelled: false, startsAt: '2026-06-01T16:00:00Z', deadline: '2026-05-20T21:59:00Z' };
  assert.equal(signupTakes(e, '2026-05-01T00:00:00Z'), true);
  assert.equal(signupTakes(e, '2026-05-21T00:00:00Z'), false);
  assert.equal(signupTakes({ ...e, deadline: null }, '2026-05-31T00:00:00Z'), true);
  assert.equal(signupTakes({ ...e, deadline: null }, '2026-06-01T16:00:00Z'), false);
  assert.equal(signupTakes({ ...e, cancelled: true }, '2026-05-01T00:00:00Z'), false);
  assert.equal(signupTakes({ ...e, onWebsite: false }, '2026-05-01T00:00:00Z'), false);
  assert.equal(signupTakes({ ...e, open: false }, '2026-05-01T00:00:00Z'), false);
});
