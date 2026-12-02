import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { overtimeAbsenceTypes } from '../../apps/api/src/absence-types';

test('the types taken from overtime are those marked fromOvertime, whatever their key', () => {
  const types = overtimeAbsenceTypes({ vacation: {}, compensation: { fromOvertime: true }, gleittag: { fromOvertime: true, approval: false }, sickness: { approval: false }, odd: 'label', none: null });
  assert.deepEqual([...types].sort(), ['compensation', 'gleittag']);
  assert.deepEqual([...overtimeAbsenceTypes({})], []);
});

test('changeset 137 marks compensation as taken from overtime, unless an organization set it otherwise', () => {
  const sql = readFileSync(join(__dirname, '../../infra/liquibase/changelog/137-absence-from-overtime.sql'), 'utf8');
  assert.match(sql, /jsonb_set\("values", '\{compensation,fromOvertime\}', 'true'::jsonb\)/);
  assert.match(sql, /NOT jsonb_exists\("values"->'compensation', 'fromOvertime'\)/);
  assert.match(sql, /"absences\.absence_type\.fromOvertime": \{"type": "checkbox"/);
});
