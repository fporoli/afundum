import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeHomeLayout,
  readUserHomeLayout,
  resolveHomeWidgets,
  withHiddenByDefault,
  validateHomeLayout,
} from './homeLayout.ts';

test('validateHomeLayout validates shape, bounds, and null reset', () => {
  assert.deepEqual(validateHomeLayout(null), { ok: true, layout: null });
  assert.deepEqual(validateHomeLayout({ hidden: ['core.weekChart', 'core.weekChart'], order: ['core.news'] }), {
    ok: true,
    layout: { hidden: ['core.weekChart'], order: ['core.news'] },
  });
  assert.deepEqual(validateHomeLayout('bad'), { ok: false, error: 'invalid-home-layout' });
  assert.deepEqual(validateHomeLayout({ hidden: ['invalid id with spaces!'] }), { ok: false, error: 'invalid-home-layout' });
  assert.deepEqual(normalizeHomeLayout({ hidden: [123, 'core.news'], order: null }), {
    hidden: ['core.news'],
    order: [],
  });
});

test('resolveHomeWidgets applies user override over org default and appends newly added widgets', () => {
  const available = [
    { id: 'core.news', slot: 'top' },
    { id: 'core.weekChart', slot: 'main' },
    { id: 'core.balances', slot: 'side' },
    { id: 'roster.next', slot: 'top', defaultHidden: true },
  ];

  // Neither user nor org default -> uses catalog order & defaultHidden
  assert.deepEqual(
    resolveHomeWidgets(available, null, null).map((r) => [r.widget.id, r.visible]),
    [
      ['core.news', true],
      ['core.weekChart', true],
      ['core.balances', true],
      ['roster.next', false],
    ],
  );

  // Org default reorders and hides weekChart, unhides roster.next
  const orgDefault = { hidden: ['core.weekChart'], order: ['core.balances', 'roster.next'] };
  assert.deepEqual(
    resolveHomeWidgets(available, null, orgDefault).map((r) => [r.widget.id, r.visible]),
    [
      ['core.balances', true],
      ['roster.next', true],
      ['core.news', true],
      ['core.weekChart', false],
    ],
  );

  // User override takes precedence over orgDefault
  const userPref = { hidden: ['core.balances'], order: ['core.weekChart'] };
  assert.deepEqual(
    resolveHomeWidgets(available, userPref, orgDefault).map((r) => [r.widget.id, r.visible]),
    [
      ['core.weekChart', true],
      ['core.news', true],
      ['core.balances', false],
      ['roster.next', true],
    ],
  );

  assert.deepEqual(
    readUserHomeLayout({ homeByOrg: { o1: { hidden: ['a'], order: ['b', 'a'] } } }, 'o1'),
    { hidden: ['a'], order: ['b', 'a'] },
  );
  assert.equal(readUserHomeLayout({}, 'o1'), null);
});

test('withHiddenByDefault hides the named cards by default only; a saved layout still shows them', () => {
  const available = [
    { id: 'club.me', slot: 'top' },
    { id: 'core.kpis', slot: 'top' },
    { id: 'core.weekChart', slot: 'main' },
    { id: 'core.news', slot: 'top' },
  ];
  const marked = withHiddenByDefault(available, ['core.kpis', 'core.weekChart']);
  assert.deepEqual(resolveHomeWidgets(marked, null, null).map((r) => [r.widget.id, r.visible]), [
    ['club.me', true], ['core.kpis', false], ['core.weekChart', false], ['core.news', true],
  ]);
  assert.deepEqual(resolveHomeWidgets(marked, { hidden: [], order: [] }, null).filter((r) => !r.visible), []);
  assert.equal(available[1].defaultHidden, undefined);
});
