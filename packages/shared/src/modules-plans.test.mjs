import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { MODULES, freePlansOf, registerModule } from './modules.ts';

// A licensed module's plans and free plan (organization_licenses.plan, 214; docs/dev/FEATURES.md "Licenses", plans).

test('plans: only a licensed module, distinct ids; the free plan one of them', () => {
  const base = { caption: 'modules.x', defaultEnabled: false, objects: [] };
  assert.throws(() => registerModule({ ...base, id: 'planFree', plans: ['free'] }), /only a licensed module has plans/);
  assert.throws(() => registerModule({ ...base, id: 'planDup', licensed: true, plans: ['free', 'free'] }), /distinct/);
  assert.throws(() => registerModule({ ...base, id: 'planBad', licensed: true, plans: ['Free'] }), /distinct id/);
  assert.throws(() => registerModule({ ...base, id: 'planNone', licensed: true, plans: [] }), /plans/);
  assert.throws(() => registerModule({ ...base, id: 'planMissing', licensed: true, plans: ['small'], freePlan: 'free' }), /free plan is one of its plans/);
  assert.throws(() => registerModule({ ...base, id: 'planBare', licensed: true, freePlan: 'free' }), /free plan is one of its plans/);
  registerModule({ ...base, id: 'planned', licensed: true, plans: ['free', 'large'], freePlan: 'free' });
  const m = MODULES.find((x) => x.id === 'planned');
  assert.deepEqual(m.plans, ['free', 'large']);
  assert.equal(m.freePlan, 'free');
});

test('free plans: only of the modules asked for that have one', () => {
  const catalogue = [
    { id: 'club', caption: 'c', defaultEnabled: false, objects: [], licensed: true, plans: ['free', 'medium'], freePlan: 'free' },
    { id: 'billing', caption: 'b', defaultEnabled: false, objects: [], licensed: true },
    { id: 'news', caption: 'n', defaultEnabled: true, objects: [] },
  ];
  assert.deepEqual(freePlansOf(['club', 'billing', 'news'], catalogue), [{ module: 'club', plan: 'free' }]);
  assert.deepEqual(freePlansOf(['billing'], catalogue), []);
});
