import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zonedInstant, zonedLocal, type AssistantToolContext } from '../../apps/api/src/assistant-tools';
import { CORE_ASSISTANT_TOOLS } from '../../apps/api/src/assistant-core-tools';
import { ListsController } from '../../apps/api/src/lists.controller';
import { listsBlockHtml } from '../../apps/api/src/list-website';

const tool = (name: string) => {
  const t = CORE_ASSISTANT_TOOLS.find((x) => x.name === name);
  assert.ok(t, name);
  return t;
};

const LIST = {
  id: 'l-1', name: 'Material', fields: [{ key: 'v', label: 'Wert', type: 'number', perPiece: true }, { key: 'z', label: 'Zustand', type: 'choice', options: ['gut', 'defekt'] }],
  categories: ['Bälle', 'Fest'], functions: { stock: true, places: ['Materialraum', 'Clubhaus'], numbering: true, numberPrefix: 'M-', check: true },
};
const entry = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  id, title, body: '', category: 'Bälle', values: { v: 35 }, done: false, status: null, numberText: 'M-0001', quantity: 12, place: 'Materialraum',
  keeperUserId: null, keeper: null, expired: false, canChange: true, addedBy: 'Admin S', ...extra,
});

/** A fake Lists controller recording what the tools send. */
function lists(entries = [entry('e-1', 'Fussbälle'), entry('e-2', 'Grill', { category: 'Fest', values: { v: 280 }, quantity: 1, place: null, keeper: 'Familie Brunner', numberText: 'M-0006' })]) {
  const sent: { what: string; body?: unknown; id?: string }[] = [];
  const api = {
    lists: async () => ({ ok: true, lists: [{ id: 'l-1', name: 'Material', description: '', private: false, entries: 2, functions: LIST.functions, canChange: true },
      { id: 'l-2', name: 'Bücher', description: '', private: false, entries: 0, functions: {}, canChange: true }] }),
    one: async (_org: string, id: string) => (id === 'l-1' ? { ok: true, list: LIST, entries, canAdd: true, canChange: true } : { ok: false, error: 'not-found' }),
    addEntry: async (_org: string, _id: string, body: unknown) => { sent.push({ what: 'add', body }); return { ok: true, id: 'new' }; },
    updateEntry: async (_org: string, _id: string, entryId: string, body: unknown) => { sent.push({ what: 'update', id: entryId, body }); return { ok: true }; },
    done: async (_org: string, _id: string, entryId: string, body: unknown) => { sent.push({ what: 'done', id: entryId, body }); return { ok: true }; },
  };
  return { api, sent };
}

function context(api: unknown): AssistantToolContext {
  return {
    db: {} as AssistantToolContext['db'], orgId: 'org-1', callerId: 'me', req: { user: { kind: 'local', sub: 'me' } }, timeZone: 'Europe/Zurich', today: '2026-12-13',
    get: <T>(type: unknown) => (type === ListsController ? api : undefined) as T,
    findPerson: async (text) => (String(text).toLowerCase() === 'ueli' ? { id: 'u-ueli', name: 'Ueli S' } : { error: 'none' }),
    findProject: async () => ({ error: 'none' }),
    instant: (date, time) => zonedInstant(date, time, 'Europe/Zurich'),
    local: (instant) => zonedLocal(instant, 'Europe/Zurich'),
  };
}

test('the list tools are offered with the Lists page (nav.lists)', () => {
  for (const name of ['lists_overview', 'lists_entries', 'lists_add_entry', 'lists_update_entry']) assert.equal(tool(name).object, 'nav.lists');
});

test('a list\'s entries by place, with totals (a value per piece times the quantity); fields by label', async () => {
  const { api } = lists();
  const r = await tool('lists_entries').run({ list: 'mat', place: 'materialraum' }, context(api)) as { data: { count: number; entries: { title: string; fields: Record<string, unknown> }[]; totals: Record<string, unknown>[] } };
  assert.equal(r.data.count, 1);
  assert.deepEqual(r.data.entries[0].fields, { Wert: 35 });
  assert.deepEqual(r.data.totals.at(-1), { category: 'all', entries: 1, quantity: 12, 'Wert (× quantity)': 420 });
  const none = await tool('lists_entries').run({ list: 'Velos' }, context(api)) as { data: { ok: boolean; lists: string[] } };
  assert.equal(none.data.ok, false);
  assert.deepEqual(none.data.lists, ['Material', 'Bücher']);
});

test('adding: fields by label as the list stores them, category and place as the list writes them, a colleague as keeper', async () => {
  const { api, sent } = lists();
  const r = await tool('lists_add_entry').run({ list: 'Material', title: 'Pumpe', category: 'bälle', place: 'clubhaus', quantity: 2, keptBy: 'Ueli', fields: { wert: "1'250,5", Zustand: 'GUT' } }, context(api));
  assert.equal((r.data as { ok: boolean }).ok, true);
  assert.deepEqual(sent[0].body, { title: 'Pumpe', body: '', category: 'Bälle', values: { v: 1250.5, z: 'gut' }, status: null, quantity: 2, place: 'Clubhaus', keeperUserId: 'u-ueli', keeperRef: null, keeperName: null });
  const bad = await tool('lists_add_entry').run({ list: 'Material', title: 'X', fields: { Zustand: 'neu' } }, context(api)) as { data: { ok: boolean; error: string } };
  assert.equal(bad.data.ok, false);
  assert.match(bad.data.error, /gut, defekt/);
  assert.equal(sent.length, 1);
});

test('changing keeps what is not given, clears what is null; checking off goes through its own endpoint', async () => {
  const { api, sent } = lists();
  await tool('lists_update_entry').run({ list: 'Material', entry: 'M-0006', quantity: 2, keptBy: null }, context(api));
  assert.deepEqual(sent[0], { what: 'update', id: 'e-2', body: { title: 'Grill', body: '', category: 'Fest', values: { v: 280 }, status: null, quantity: 2, place: null, keeperUserId: null, keeperRef: null, keeperName: null } });
  await tool('lists_update_entry').run({ list: 'Material', entry: 'fussb', done: true }, context(api));
  assert.deepEqual(sent[1], { what: 'done', id: 'e-1', body: { done: true } });
  const keep = lists();
  await tool('lists_update_entry').run({ list: 'Material', entry: 'Grill', title: 'Grill gross' }, context(keep.api));
  assert.equal((keep.sent[0].body as { keeperName: string }).keeperName, 'Familie Brunner');
});

test('the website block: escaped, by category, only the parts the list shows, never who keeps an entry', async () => {
  const calls: number[] = [];
  const db = {
    execute: async () => {
      calls.push(1);
      if (calls.length === 1) return { rows: [{ id: 'l-1', name: 'Material <b>', description: '', fields: LIST.fields, categories: LIST.categories,
        functions: { ...LIST.functions, website: true, websiteShows: ['number', 'quantity', 'field:v'] } }] };
      return { rows: [
        { list_id: 'l-1', id: 'e-1', title: 'Fussbälle <script>', body: 'geheim', category: 'Bälle', values: { v: 35, z: 'gut' }, status: null, number: 1, stock: { quantity: 12, keeperName: 'Familie Brunner' }, photo: 'd-1' },
        { list_id: 'l-1', id: 'e-2', title: 'Grill', body: '', category: 'Fest', values: { v: 1280 }, status: null, number: 6, stock: { quantity: 1 }, photo: null },
      ] };
    },
  };
  const html = await listsBlockHtml(db as never, 'org-1', 'de', '');
  assert.match(html, /<h2>Material &lt;b&gt;<\/h2>/);
  assert.match(html, /Fussbälle &lt;script&gt;/);
  assert.match(html, /<tr class="group"><th colspan="4" scope="colgroup">Bälle<\/th>.*>Fest<\/th>/s);
  assert.match(html, /M-0001/);
  assert.match(html, /1&#39;280|1’280/);
  for (const hidden of ['Familie Brunner', 'geheim', 'gut', 'd-1', '<script>']) assert.ok(!html.includes(hidden), hidden);
  assert.equal(await listsBlockHtml({ execute: async () => ({ rows: [] }) } as never, 'org-1', 'de', ''), '');
});
