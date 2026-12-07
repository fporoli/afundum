import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { parseBlock, strictestMode } from '../../apps/api/src/absence-blocks';
import { ABSENCE_ALWAYS_STEPS, ABSENCE_CATALOGUE } from '../../apps/api/src/absences.controller';
import { compileWorkflow, validateWorkflowConfig, withAlwaysSteps } from '@apensum/shared/workflowConfig';

test('a block: name, dates in order, a known scope with its target, a known mode', () => {
  const ok = parseBlock({ name: ' Release 9 ', dateStart: '2027-03-01', dateEnd: '2027-03-05', scope: 'team', targetId: '11111111-1111-1111-1111-111111111111', mode: 'approval' });
  assert.deepEqual(ok, {
    ok: true,
    value: { name: 'Release 9', note: null, date_start: '2027-03-01', date_end: '2027-03-05', scope: 'team', department_id: null, team_id: '11111111-1111-1111-1111-111111111111', project_id: null, mode: 'approval' },
  });
  const org = parseBlock({ name: 'Closing', dateStart: '2027-12-20', dateEnd: '2027-12-31', scope: 'organization', targetId: '11111111-1111-1111-1111-111111111111', mode: 'warn' });
  assert.equal(org.ok && org.value.team_id, null);
  assert.deepEqual(parseBlock({ name: '', dateStart: '2027-03-01', dateEnd: '2027-03-05', scope: 'organization', mode: 'warn' }), { ok: false, error: 'invalid-name' });
  assert.deepEqual(parseBlock({ name: 'x', dateStart: '2027-03-05', dateEnd: '2027-03-01', scope: 'organization', mode: 'warn' }), { ok: false, error: 'invalid-dates' });
  assert.deepEqual(parseBlock({ name: 'x', dateStart: '2027-03-01', dateEnd: '2027-03-01', scope: 'department', mode: 'warn' }), { ok: false, error: 'invalid-scope' });
  assert.deepEqual(parseBlock({ name: 'x', dateStart: '2027-03-01', dateEnd: '2027-03-01', scope: 'everyone', mode: 'warn' }), { ok: false, error: 'invalid-scope' });
  assert.deepEqual(parseBlock({ name: 'x', dateStart: '2027-03-01', dateEnd: '2027-03-01', scope: 'organization', mode: 'forbid' }), { ok: false, error: 'invalid-mode' });
});

test('the strictest block decides: block over approval over warning', () => {
  assert.equal(strictestMode([]), null);
  assert.equal(strictestMode([{ mode: 'warn' }, { mode: 'approval' }]), 'approval');
  assert.equal(strictestMode([{ mode: 'approval' }, { mode: 'block' }, { mode: 'warn' }]), 'block');
});

test("every absence workflow, the default or an organization's own, adds HR's approval when a block asks for it", () => {
  assert.equal(ABSENCE_CATALOGUE.facts.blocked, 'boolean');
  const own = { version: 1, steps: [{ key: 'lead', do: ['review'], assignTo: 'manager', reject: 'end' as const }, { key: 'hr', do: ['review'], assignTo: 'permission:nav.absences', reject: 'end' as const }] };
  for (const config of [ABSENCE_CATALOGUE.defaultConfig, own]) {
    const full = withAlwaysSteps(config, ABSENCE_ALWAYS_STEPS);
    assert.ok(validateWorkflowConfig(ABSENCE_CATALOGUE, full).ok);
    const last = compileWorkflow(ABSENCE_CATALOGUE, full).at(-1)!;
    assert.equal(last.key, 'block_review');
    assert.deepEqual(last.when, { blocked: true });
    assert.equal(last.assignTo, 'permission:nav.absences');
  }
  // Not twice: a configuration that has the step keeps its own.
  const already = withAlwaysSteps(ABSENCE_CATALOGUE.defaultConfig, ABSENCE_ALWAYS_STEPS);
  assert.equal(withAlwaysSteps(already, ABSENCE_ALWAYS_STEPS).steps.length, already.steps.length);
});
