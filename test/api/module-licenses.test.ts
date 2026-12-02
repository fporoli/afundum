import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { registerModule } from '@worktime3/shared/modules';
import { OPERATOR_ORG_ID } from '@worktime3/shared/operator';
import { ModuleLicensesController, TRIAL_DAYS, licensedModule, orderMessage } from '../../apps/api/src/module-licenses.controller';

// Organization settings -> Modules: a licensed module tried for 30 days once, or ordered (a support conversation).

const ORG = '00000000-0000-4000-8000-00000000000c';
const as = (sub: string) => ({ user: { kind: 'local' as const, sub }, headers: {} }) as any;

registerModule({ id: 'triedtest', caption: 'modules.triedtest', defaultEnabled: false, objects: [], licensed: true });
registerModule({ id: 'freetest', caption: 'modules.freetest', defaultEnabled: true, objects: [] });

test('only a licensed module can be tried or ordered; a trial lasts 30 days; the order names module and organization', () => {
  assert.equal(TRIAL_DAYS, 30);
  assert.ok(licensedModule('triedtest'));
  assert.equal(licensedModule('freetest'), null);
  assert.equal(licensedModule('nope'), null);
  assert.equal(orderMessage('triedtest', 'Acme', ''), 'Lizenz bestellen: Modul «triedtest» für «Acme».');
  assert.equal(orderMessage('triedtest', 'Acme', 'Ab Januar'), 'Lizenz bestellen: Modul «triedtest» für «Acme».\n\nAb Januar');
});

test('whoever may not edit the organization settings, and the Admin organization, can neither try nor order', async () => {
  const db = { execute: async () => ({ rows: [] }), transaction: () => assert.fail('must not write') };
  const api = new ModuleLicensesController({ getDb: () => db } as any, {} as any, {} as any, { startedLastHour: async () => 0 } as any);
  assert.deepEqual(await api.trial(ORG, 'triedtest', as('u1')), { ok: false, error: 'forbidden' });
  assert.deepEqual(await api.order(ORG, 'triedtest', {}, as('u1')), { ok: false, error: 'forbidden' });
  assert.deepEqual(await api.trial(OPERATOR_ORG_ID, 'triedtest', as('u1')), { ok: false, error: 'forbidden' });
});
