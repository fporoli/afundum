import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { MODULES, licensedIn, registerModule, resolveModules, validateModules, withoutDisabledModules } from './modules.ts';
import { permissionObject } from './permissions.ts';

test('every module object is in the permission catalogue', () => {
  for (const m of MODULES) for (const o of m.objects) assert.ok(permissionObject(o), `${m.id}: ${o}`);
});

test('modules take their default unless the organization chose', () => {
  // The core's modules; plugins add theirs (registerModule, e.g. cases: default off).
  const core = { workTime: true, absences: true, projectTime: true, customers: true, flows: true, reports: true, news: true, lists: true, events: false, library: false, website: false };
  assert.deepEqual(resolveModules(undefined), core);
  assert.deepEqual(resolveModules({ flows: false, gone: true }), { ...core, flows: false });
  assert.deepEqual(resolveModules({ flows: 'no', reports: false, cases: true }), { ...core, reports: false });
  // A club's organization: time recording off.
  assert.deepEqual(resolveModules({ workTime: false, absences: false }), { ...core, workTime: false, absences: false });
});

test('a modules patch takes known ids with boolean values only', () => {
  assert.deepEqual(validateModules({ flows: false }), { ok: true, modules: { flows: false } });
  assert.deepEqual(validateModules({ chat: true }), { ok: false, error: 'unknown-module' });
  assert.deepEqual(validateModules({ flows: 1 }), { ok: false, error: 'invalid-modules' });
  assert.deepEqual(validateModules([]), { ok: false, error: 'invalid-modules' });
});

test('a switched-off module takes its permissions away', () => {
  const held = new Set(['nav.flows:edit:own', 'nav.time:edit:own']);
  assert.deepEqual([...withoutDisabledModules(held, { flows: false })], ['nav.time:edit:own']);
  assert.equal(withoutDisabledModules(held, { flows: true }), held);
});

test('a licensed module is off by default and named by licensedIn', () => {
  assert.throws(() => registerModule({ id: 'paid', caption: 'modules.paid', defaultEnabled: true, objects: [], licensed: true }), /off by default/);
  registerModule({ id: 'paid', caption: 'modules.paid', defaultEnabled: false, objects: [], licensed: true });
  try {
    assert.equal(resolveModules(undefined).paid, false);
    assert.equal(resolveModules({ paid: true }).paid, false, 'switched on without a license');
    assert.equal(resolveModules({ paid: true }, ['paid']).paid, true);
    assert.equal(resolveModules({ paid: false }, ['paid']).paid, false, 'licensed and switched off');
    assert.equal(resolveModules(undefined, ['paid']).paid, false, 'a license alone switches nothing on');
    assert.deepEqual(licensedIn({ paid: true, flows: false }), ['paid']);
    assert.deepEqual(licensedIn({ flows: false }), []);
  } finally {
    MODULES.splice(MODULES.findIndex((m) => m.id === 'paid'), 1);
  }
});

test('a licensed module whose license ended stays on, read only: its edit grants become see', async () => {
  const { registerModule, resolveModules, readOnlyModules, withReadOnlyModules } = await import('./modules.ts');
  registerModule({ id: 'lapsedtest', caption: 'modules.lapsedtest', defaultEnabled: false, objects: ['nav.lapsedtest'], licensed: true });
  const stored = { lapsedtest: true };
  assert.equal(resolveModules(stored, [], []).lapsedtest, false, 'never licensed: off');
  assert.equal(resolveModules(stored, [], ['lapsedtest']).lapsedtest, true, 'ended: still on');
  assert.deepEqual(readOnlyModules(stored, [], ['lapsedtest']), ['lapsedtest']);
  assert.deepEqual(readOnlyModules(stored, ['lapsedtest'], []), [], 'licensed again: writable');
  assert.deepEqual(readOnlyModules({ lapsedtest: false }, [], ['lapsedtest']), [], 'switched off: gone');
  const ids = withReadOnlyModules(new Set(['nav.lapsedtest:edit:all', 'nav.lapsedtest:see:own', 'nav.time:edit:own']), ['lapsedtest']);
  assert.deepEqual([...ids].sort(), ['nav.lapsedtest:see:all', 'nav.lapsedtest:see:own', 'nav.time:edit:own']);
});

test("a module's countries: offered there alone, everywhere without any; ISO codes only", async () => {
  const { offeredIn } = await import('./modules.ts');
  registerModule({ id: 'swissonly', caption: 'modules.swissonly', defaultEnabled: false, objects: [], licensed: true, countries: ['CH', 'DE'] });
  const m = MODULES.find((x) => x.id === 'swissonly');
  assert.deepEqual(['CH', 'DE', 'AT', 'LI'].map((c) => offeredIn(m, c)), [true, true, false, false]);
  assert.ok(offeredIn({}, 'AT'));
  // One that is on stays on (what it holds can still be read) until it is switched off.
  assert.equal(resolveModules({ swissonly: true }, ['swissonly']).swissonly, true);
  assert.throws(() => registerModule({ id: 'bad', caption: 'modules.bad', defaultEnabled: false, objects: [], countries: ['Schweiz'] }), /ISO codes/);
});
