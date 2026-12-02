import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FlowsService } from '../../apps/api/src/flows.service';
import type { WorkflowsService } from '../../apps/api/src/workflows.service';

const sqlText = (q: any): string => (q?.queryChunks ?? []).map((c: any) => (Array.isArray(c?.value) ? c.value.join('') : '?')).join('');

/**
 * A database with open flows (id -> its workflow's pending step and steps) and an engine whose completeStep moves the
 * workflow to the next step, recording what it did.
 */
function setup(flows: Record<string, { at: number; steps: { key: string; action?: string }[] }>) {
  const done: { id: string; step: string; by: string }[] = [];
  const events: string[] = [];
  const db = {
    execute: async (q: unknown) => {
      const text = sqlText(q);
      if (text.includes('FROM flows WHERE')) return { rows: Object.keys(flows).map((id) => ({ id })) };
      if (text.includes('INSERT INTO flow_messages')) {
        const data = (q as any).queryChunks.find((c: any) => typeof c === 'string' && c.includes('"workflow":"done"'));
        events.push(JSON.parse(data).step.key);
        return { rows: [] };
      }
      if (text.includes('FROM workflows w')) {
        const id = Object.keys(flows).find((k) => (q as any).queryChunks.some((c: any) => c === k || c?.value === k));
        const f = id ? flows[id] : undefined;
        return { rows: f && f.at < f.steps.length ? [{ step: f.steps[f.at].key, steps: f.steps }] : [] };
      }
      throw new Error(`unexpected query: ${text}`);
    },
  };
  const workflows = {
    completeStep: async (_db: unknown, table: string, id: string, step: string, by: string) => {
      assert.equal(table, 'flows');
      const f = flows[id];
      if (f.steps[f.at]?.key !== step) return false;
      done.push({ id, step, by });
      f.at++;
      return true;
    },
  } as unknown as WorkflowsService;
  const service = new FlowsService({ getDb: () => null } as any, {} as any, {} as any, workflows);
  return { service, db: db as any, done, events };
}

const INVOICE = [{ key: 'prepare', action: 'billing.draft' }, { key: 'send', action: 'billing.send' }];

test("a module's work does the pending step that names its action, and stops at one that doesn't", async () => {
  const { service, db, done } = setup({ f1: { at: 0, steps: INVOICE } });
  assert.equal(await service.completeAction(db, 'org', { actions: ['billing.draft'], match: { subprojectId: 's1' }, userId: 'lead' }), 1);
  assert.deepEqual(done, [{ id: 'f1', step: 'prepare', by: 'lead' }]);
});

test('sending the invoice does the lead\'s step as well when it is still open, then Finance\'s', async () => {
  const { service, db, done, events } = setup({ f1: { at: 0, steps: INVOICE } });
  assert.equal(await service.completeAction(db, 'org', { actions: ['billing.draft', 'billing.send'], match: { subprojectId: 's1' }, userId: 'fin' }), 2);
  assert.deepEqual(done.map((d) => d.step), ['prepare', 'send']);
  // Each step done says so in the thread (else the steps' view shows it skipped).
  assert.deepEqual(events, ['prepare', 'send']);
});

test('a step without the action (or another one) is left for its people', async () => {
  const { service, db, done } = setup({ f1: { at: 0, steps: [{ key: 'check' }, ...INVOICE] }, f2: { at: 1, steps: INVOICE } });
  assert.equal(await service.completeAction(db, 'org', { actions: ['billing.draft'], match: { projectId: 'p1', subprojectId: '' }, userId: 'x' }), 0);
  assert.deepEqual(done, []);
});

test('nothing to match or no action: nothing is touched', async () => {
  const { service, db } = setup({ f1: { at: 0, steps: INVOICE } });
  assert.equal(await service.completeAction(db, 'org', { actions: [], match: { subprojectId: 's1' }, userId: 'x' }), 0);
  assert.equal(await service.completeAction(db, 'org', { actions: ['billing.draft'], match: {}, userId: 'x' }), 0);
});
