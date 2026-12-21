import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NAV_ALWAYS_SHOWN, normalizeNavLayout, validateNavLayout } from './navLayout.ts';

test('a menu layout: null or no groups is the default; titles trimmed, an own group needs one', () => {
  assert.deepEqual(validateNavLayout(null), { ok: true, layout: null });
  assert.deepEqual(validateNavLayout({ groups: [] }), { ok: true, layout: null });
  assert.deepEqual(validateNavLayout({ groups: [{ id: 'administration', title: '  ', items: ['mails'] }, { id: 'own-1', title: ' Verein ', items: ['clubSettings'] }] }),
    { ok: true, layout: { groups: [{ id: 'administration', items: ['mails'] }, { id: 'own-1', title: 'Verein', items: ['clubSettings'] }] } });
});

test('a menu layout is refused for twice the same group or entry, an own group without title, bad values', () => {
  const bad = { ok: false, error: 'invalid-nav-layout' };
  assert.deepEqual(validateNavLayout({ groups: [{ id: 'a', items: [] }, { id: 'a', items: [] }] }), bad);
  assert.deepEqual(validateNavLayout({ groups: [{ id: 'a', items: ['x'] }, { id: 'b', items: ['x'] }] }), bad);
  assert.deepEqual(validateNavLayout({ groups: [{ id: 'own-2', items: [] }] }), bad);
  assert.deepEqual(validateNavLayout({ groups: [{ id: 'a', title: 'x'.repeat(41), items: [] }] }), bad);
  assert.deepEqual(validateNavLayout({ groups: [{ id: 'a', title: 'a\nb', items: [] }] }), bad);
  assert.deepEqual(validateNavLayout({ groups: [{ id: 'a b', items: [] }] }), bad);
  assert.deepEqual(validateNavLayout({ groups: [{ id: 'a', items: ['<x>'] }] }), bad);
  assert.deepEqual(validateNavLayout({ groups: 'x' }), bad);
  assert.equal(normalizeNavLayout({ groups: 'x' }), null);
});

test('a menu layout hides entries and names them: names trimmed, empty ones dropped; the settings never hidden', () => {
  assert.deepEqual(validateNavLayout({ groups: [], hidden: ['projects', 'projects'], labels: { members: ' Leute ', mails: ' ' } }),
    { ok: true, layout: { groups: [], hidden: ['projects'], labels: { members: 'Leute' } } });
  assert.deepEqual(validateNavLayout({ groups: [], hidden: [], labels: { mails: '' } }), { ok: true, layout: null });
  const bad = { ok: false, error: 'invalid-nav-layout' };
  assert.deepEqual(validateNavLayout({ groups: [], hidden: [NAV_ALWAYS_SHOWN[0]] }), bad);
  assert.deepEqual(validateNavLayout({ groups: [], hidden: 'projects' }), bad);
  assert.deepEqual(validateNavLayout({ groups: [], labels: ['x'] }), bad);
  assert.deepEqual(validateNavLayout({ groups: [], labels: { members: 'x'.repeat(41) } }), bad);
  assert.deepEqual(validateNavLayout({ groups: [], labels: { '<x>': 'a' } }), bad);
});
