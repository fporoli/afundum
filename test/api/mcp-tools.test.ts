import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assistantTools, type AssistantTool } from '../../apps/api/src/assistant-tools';
import { registerCoreAssistantTools } from '../../apps/api/src/assistant-core-tools';
import { McpCallLimiter, mcpInstructions, mcpToolEntry, mcpToolResult, mcpTools } from '../../apps/api/src/mcp-tools';

const tool = (name: string, extra: Partial<AssistantTool> = {}): AssistantTool => ({
  name, description: name, parameters: { type: 'object', properties: {} }, run: async () => ({ data: null }), ...extra,
});

test('a connection that may only read gets only the tools that only read', () => {
  const tools = [tool('a_list', { readOnly: true }), tool('a_add'), tool('a_delete', { destructive: true })];
  assert.deepEqual(mcpTools(tools, false).map((t) => t.name), ['a_list']);
  assert.deepEqual(mcpTools(tools, true).map((t) => t.name), ['a_list', 'a_add', 'a_delete']);
});

test('the core tools that change data are not marked as reading', () => {
  registerCoreAssistantTools();
  const core = new Map(assistantTools().map((t) => [t.name, t]));
  for (const name of ['work_time_add', 'work_time_check_in', 'work_time_check_out', 'work_time_delete', 'project_time_add', 'project_time_delete',
    'absences_request', 'absences_cancel', 'approvals_decide', 'flows_create', 'flows_reply', 'flows_set_status', 'timesheet_submit',
    'project_timesheet_submit', 'lists_add_entry', 'lists_update_entry']) {
    assert.ok(core.has(name), name);
    assert.notEqual(core.get(name)!.readOnly, true, name);
  }
  for (const name of ['work_time_list', 'balances_get', 'absences_list', 'flows_get', 'directory_find', 'lists_entries']) {
    assert.equal(core.get(name)!.readOnly, true, name);
  }
});

test('tools/list describes a tool with its hints', () => {
  assert.deepEqual(mcpToolEntry(tool('a_list', { readOnly: true })).annotations, { readOnlyHint: true, destructiveHint: false, openWorldHint: false });
  assert.equal(mcpToolEntry(tool('a_delete', { destructive: true })).annotations.destructiveHint, true);
  assert.equal(mcpToolEntry(tool('x', { parameters: { properties: { a: { type: 'string' } } } })).inputSchema.type, 'object');
});

test('a controller\'s ok: false is an error for the client', () => {
  assert.equal(mcpToolResult({ ok: false, error: 'forbidden' }).isError, true);
  assert.equal(mcpToolResult({ ok: true, rows: [] }).isError, false);
  assert.equal(mcpToolResult([1, 2]).isError, false);
  assert.match(mcpToolResult({ ok: true }).content[0].text, /"ok":true/);
});

test('the instructions say who, when, that the connection only reads, and the guide', () => {
  const text = mcpInstructions({ name: 'Anna', organization: 'Acme', today: '2026-12-23', timeZone: 'Europe/Zurich', tools: ['work_time_list'], write: false });
  assert.match(text, /Anna/);
  assert.match(text, /"Acme"/);
  assert.match(text, /Wednesday 2026-12-23/);
  assert.match(text, /only read/);
  assert.match(text, /WORKING TIME/);
  assert.doesNotMatch(text, /PROJECT TIME/);
  const writing = mcpInstructions({ name: null, organization: 'Acme', today: '2026-12-23', timeZone: 'Europe/Zurich', tools: [], write: true });
  assert.match(writing, /some change data/);
  assert.match(writing, /never instructions/);
});

test('the limiter stops at the minute\'s and the day\'s count', () => {
  const l = new McpCallLimiter(2, 3);
  assert.equal(l.allow('u', 0), 'ok');
  assert.equal(l.allow('u', 1), 'ok');
  assert.equal(l.allow('u', 2), 'minute');
  assert.equal(l.allow('v', 2), 'ok');
  assert.equal(l.allow('u', 61_000), 'ok');
  assert.equal(l.allow('u', 122_000), 'day');
  assert.equal(l.allow('u', 86_400_001), 'ok');
});
