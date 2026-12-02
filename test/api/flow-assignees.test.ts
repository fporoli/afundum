import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FLOW_CATALOGUE, registerFlowAssignees } from '../../apps/api/src/flow-steps';

// A module's permissions a flow's step may go to (ApiPlugin.flowAssignees): every block gets them, once.
test('a plugin adds its permissions to every block of a flow, once', () => {
  registerFlowAssignees(['permission:nav.testModule']);
  registerFlowAssignees(['permission:nav.testModule']);
  for (const [key, block] of Object.entries(FLOW_CATALOGUE.blocks)) {
    assert.equal(block.assignees.filter((a) => a === 'permission:nav.testModule').length, 1, key);
  }
});

test('only permissions can be added', () => {
  assert.throws(() => registerFlowAssignees(['manager2']));
  assert.throws(() => registerFlowAssignees(['permission:nav.x; DROP']));
});
