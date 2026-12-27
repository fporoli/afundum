import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { PostcodesController } from '../../apps/api/src/postcodes.controller';

const from = (ip: string) => ({ headers: {}, socket: { remoteAddress: ip } });

test('places by country, postcode and name; none for a country without a list', () => {
  const c = new PostcodesController();
  assert.deepEqual(c.find(from('1'), 'ch', '8001'), { ok: true, places: [{ zip: '8001', city: 'Zürich', region: 'ZH' }] });
  assert.deepEqual(c.find(from('1'), 'FR', '75001'), { ok: true, places: [] });
  assert.deepEqual(c.find(from('1'), '../CH', '8001'), { ok: true, places: [] });
  assert.deepEqual(c.find(from('1')), { ok: true, places: [] });
  // A parameter given twice comes as a list.
  assert.deepEqual(c.find(from('1'), 'CH', ['8001'] as unknown as string), { ok: true, places: [] });
});

test('the check names the pairs that do not belong together, and takes anything', () => {
  const c = new PostcodesController();
  assert.deepEqual(c.check(from('1'), { pairs: [['CH', '8001', 'Zürich'], ['CH', '8001', 'Bern'], ['FR', '75001', 'Lyon'], null, 'x', ['CH', 1, {}]] }),
    { ok: true, mismatches: [{ index: 1, places: ['Zürich'] }] });
  assert.deepEqual(c.check(from('1'), {}), { ok: true, mismatches: [] });
  assert.deepEqual(c.check(from('1'), undefined as never), { ok: true, mismatches: [] });
});

test('limited per address', () => {
  const c = new PostcodesController();
  for (let i = 0; i < 200; i++) assert.equal(c.check(from('1'), {}).ok, true);
  assert.deepEqual(c.check(from('1'), {}), { ok: false, error: 'too-many-attempts' });
  assert.equal(c.check(from('2'), {}).ok, true);
});
