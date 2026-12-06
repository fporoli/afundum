import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DICTIONARIES } from './dictionaries.ts';
import { CORE_ENCRYPTED_FIELDS, modulesOn, shownEncryptedFields } from './encryption.ts';

test('encryption overview: the core entries have their texts in every language and unique ids', () => {
  assert.equal(new Set(CORE_ENCRYPTED_FIELDS.map((f) => f.id)).size, CORE_ENCRYPTED_FIELDS.length);
  for (const [locale, dict] of Object.entries(DICTIONARIES)) {
    for (const f of CORE_ENCRYPTED_FIELDS) {
      for (const key of [f.label, f.why, `encryption.level.${f.level}`]) assert.ok(dict[key], `${locale}: ${key}`);
    }
  }
});

test('encryption overview: a module that is off hides its entries; the core\'s always show', () => {
  const all = [{ id: 'core.x', level: 'sealed', label: 'a', why: 'b' }, { id: 'hr.reviews', module: 'hr', level: 'sealed', label: 'a', why: 'b' }];
  const on = modulesOn([{ id: 'hr', defaultEnabled: false }, { id: 'notes', defaultEnabled: true }], { notes: false });
  assert.deepEqual([...on], []);
  assert.deepEqual(shownEncryptedFields(all, on).map((f) => f.id), ['core.x']);
  assert.deepEqual(shownEncryptedFields(all, modulesOn([{ id: 'hr', defaultEnabled: false }], { hr: true })).map((f) => f.id), ['core.x', 'hr.reviews']);
  // Not loaded yet: all.
  assert.equal(shownEncryptedFields(all, null).length, 2);
});
