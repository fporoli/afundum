import { listTotals, type ListField, type ListFunctions, type ListValue } from '@apensum/shared/lists';
import type { AssistantTool, AssistantToolContext } from './assistant-tools';
import { ListsController } from './lists.controller';

/**
 * The assistant's tools for lists (assistant-tools.ts): which lists there are, a list's entries with totals, adding,
 * changing and checking off an entry. Each calls the Lists page's controller method as the caller, so it sees and
 * changes only what the person may on the page.
 */

type Args = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

interface ListInfo { id: string; name: string; description: string; private: boolean; entries: number; functions: ListFunctions | null; canChange: boolean }
interface ListDetail { id: string; name: string; fields: ListField[]; categories: string[]; functions: ListFunctions | null }
interface EntryView {
  id: string; title: string; body: string; category: string | null; values: Record<string, ListValue>; done: boolean; status: string | null;
  numberText: string; quantity: number | null; place: string | null; keeperUserId: string | null; keeperRef?: string | null; keeper: string | null; expired: boolean;
  canChange: boolean; addedBy: string | null;
}
interface OneAnswer { ok: boolean; error?: string; list?: ListDetail; entries?: EntryView[]; canAdd?: boolean; canChange?: boolean }

const listArg = { list: { type: 'string', description: "The list's name (or its id from lists_overview)" } };

/** A list the caller sees, by id or name (exact, else a unique part of it). */
async function findList(args: Args, ctx: AssistantToolContext): Promise<{ id: string; name: string } | { error: string; lists?: string[] }> {
  const res = await ctx.get(ListsController).lists(ctx.orgId, ctx.req) as { lists?: ListInfo[] };
  const lists = res.lists ?? [];
  const text = (str(args.list) ?? '').toLowerCase();
  if (!text) return { error: 'name the list', lists: lists.map((l) => l.name) };
  const byId = lists.find((l) => l.id === text);
  if (byId) return byId;
  const exact = lists.filter((l) => l.name.toLowerCase() === text);
  const found = exact.length ? exact : lists.filter((l) => l.name.toLowerCase().includes(text));
  if (found.length === 1) return found[0];
  return { error: found.length ? `several lists match "${args.list}"; ask which one` : `no list matches "${args.list}"`, lists: (found.length ? found : lists).map((l) => l.name) };
}

async function loadList(args: Args, ctx: AssistantToolContext): Promise<OneAnswer & { error?: string; lists?: string[] }> {
  const l = await findList(args, ctx);
  if ('error' in l) return { ok: false, ...l };
  return await ctx.get(ListsController).one(ctx.orgId, l.id, ctx.req) as OneAnswer;
}

/** An entry as the model reads it: fields by their label, stock and number only where the list has them. */
function entryView(e: EntryView, list: ListDetail) {
  const values = Object.fromEntries(list.fields.filter((f) => e.values?.[f.key] !== undefined && e.values[f.key] !== null && e.values[f.key] !== '')
    .map((f) => [f.label, e.values[f.key]]));
  return {
    id: e.id, title: e.title, ...(e.numberText ? { number: e.numberText } : {}), category: e.category, ...(e.body ? { text: e.body.slice(0, 500) } : {}),
    ...(Object.keys(values).length ? { fields: values } : {}),
    ...(list.functions?.statuses?.length ? { status: e.status } : {}),
    ...(list.functions?.check ? { done: e.done } : {}),
    ...(list.functions?.stock ? { quantity: e.quantity, place: e.place, keptBy: e.keeper } : {}),
    ...(e.expired ? { expired: true } : {}),
    addedBy: e.addedBy,
  };
}

/** An entry of the list by id, number or title (exact, else a unique part). */
function findEntry(entries: EntryView[], text: string): EntryView | { error: string; candidates?: string[] } {
  const t = text.trim().toLowerCase();
  const byId = entries.find((e) => e.id === t);
  if (byId) return byId;
  const exact = entries.filter((e) => e.title.toLowerCase() === t || (e.numberText && e.numberText.toLowerCase() === t));
  const found = exact.length ? exact : entries.filter((e) => e.title.toLowerCase().includes(t));
  if (found.length === 1) return found[0];
  return { error: found.length ? `several entries match "${text}"; ask which one` : `no entry matches "${text}"`, candidates: found.slice(0, 10).map((e) => e.title) };
}

/** Field values the model gives by label (or key), as the list stores them; an error names what does not fit. */
function fieldValues(raw: unknown, list: ListDetail, base: Record<string, ListValue>): Record<string, ListValue> | { error: string } {
  const out = { ...base };
  if (raw === undefined || raw === null) return out;
  if (typeof raw !== 'object' || Array.isArray(raw)) return { error: 'fields must be an object: label -> value' };
  for (const [name, value] of Object.entries(raw as Record<string, unknown>)) {
    const field = list.fields.find((f) => f.label.toLowerCase() === name.trim().toLowerCase() || f.key === name);
    if (!field) return { error: `the list has no field "${name}"; its fields: ${list.fields.map((f) => f.label).join(', ') || 'none'}` };
    if (value === null || value === '') { delete out[field.key]; continue; }
    switch (field.type) {
      case 'number': {
        const n = typeof value === 'number' ? value : Number(String(value).replace(/['’\s]/g, '').replace(',', '.'));
        if (!Number.isFinite(n)) return { error: `${field.label} needs a number` };
        out[field.key] = n;
        break;
      }
      case 'checkbox':
        out[field.key] = value === true || value === 'true' || value === 'yes';
        break;
      case 'choice': {
        const option = field.options?.find((o) => o.toLowerCase() === String(value).trim().toLowerCase());
        if (!option) return { error: `${field.label} is one of: ${(field.options ?? []).join(', ')}` };
        out[field.key] = option;
        break;
      }
      case 'date':
        if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return { error: `${field.label} needs a day YYYY-MM-DD` };
        out[field.key] = value;
        break;
      default:
        out[field.key] = String(value);
    }
  }
  return out;
}

/** The category or place as the list writes it (case aside), or the text as given (the controller refuses an unknown one). */
const named = (options: readonly string[] | undefined, value: string) => options?.find((o) => o.toLowerCase() === value.toLowerCase()) ?? value;

const entryProps = {
  title: { type: 'string' },
  text: { type: 'string', description: 'Description (Markdown)' },
  category: { type: 'string', description: "One of the list's categories" },
  status: { type: 'string', description: "One of the list's statuses, when it has them" },
  quantity: { type: 'number', description: 'How many (a list with stock)' },
  place: { type: 'string', description: "Where it is: one of the list's places (a list with stock)" },
  keptBy: { type: 'string', description: 'Who keeps it: a colleague (name or e-mail) or any name (a list with stock)' },
  fields: { type: 'object', description: "The list's own fields by their label, e.g. {\"Author\": \"Michael Ende\", \"Year\": 1973}" },
};

/** The entry's input from the model's arguments over what it has (a new entry: nothing). */
async function entryInput(args: Args, list: ListDetail, ctx: AssistantToolContext, current?: EntryView): Promise<Record<string, unknown> | { error: string }> {
  const values = fieldValues(args.fields, list, current?.values ?? {});
  if ('error' in values) return values;
  let keeperUserId = current?.keeperUserId ?? null;
  let keeperRef = current?.keeperRef ?? null;
  let keeperName = current && !current.keeperUserId ? current.keeper : null;
  const keptBy = args.keptBy === null ? '' : str(args.keptBy);
  if (keptBy !== undefined) {
    keeperUserId = null;
    keeperRef = null;
    keeperName = null;
    if (keptBy) {
      const person = await ctx.findPerson(keptBy);
      if ('id' in person) keeperUserId = person.id;
      else keeperName = keptBy;
    }
  }
  const category = args.category === null ? null : str(args.category);
  const place = args.place === null ? null : str(args.place);
  return {
    title: str(args.title) ?? current?.title ?? '',
    body: typeof args.text === 'string' ? args.text : current?.body ?? '',
    category: category === undefined ? current?.category ?? null : category === null ? null : named(list.categories, category),
    values,
    status: str(args.status) ? named(list.functions?.statuses, str(args.status)!) : current?.status ?? null,
    quantity: typeof args.quantity === 'number' ? args.quantity : args.quantity === null ? null : current?.quantity ?? null,
    place: place === undefined ? current?.place ?? null : place === null ? null : named(list.functions?.places, place),
    keeperUserId,
    keeperRef,
    keeperName,
  };
}

const listsOverview: AssistantTool = {
  name: 'lists_overview',
  readOnly: true,
  object: 'nav.lists',
  description: "LISTS (the organization's shared lists, e.g. inventory, library, staff market, shopping list, and the user's private ones): which there are, with how many entries and their functions.",
  parameters: { type: 'object', properties: {} },
  async run(_args, ctx) {
    const res = await ctx.get(ListsController).lists(ctx.orgId, ctx.req) as { lists?: ListInfo[] };
    return {
      data: {
        lists: (res.lists ?? []).map((l) => ({
          id: l.id, name: l.name, description: l.description || undefined, private: l.private, entries: l.entries,
          functions: Object.entries(l.functions ?? {}).filter(([k, v]) => v === true && !k.startsWith('website')).map(([k]) => k),
        })),
      },
    };
  },
};

const listsEntries: AssistantTool = {
  name: 'lists_entries',
  readOnly: true,
  object: 'nav.lists',
  description: "LISTS: a list's entries (title, number, category, status, the list's fields, stock: quantity, place, kept by), optionally filtered, with totals per category (entries, quantity, the sums of number fields; a per-piece value times the quantity). For 'what do we have in the store room', 'how many balls', 'what is our material worth', 'what is on the shopping list'.",
  parameters: {
    type: 'object',
    properties: {
      ...listArg,
      query: { type: 'string', description: 'Words to look for in title, text, number and fields' },
      category: { type: 'string' },
      place: { type: 'string' },
      includeDone: { type: 'boolean', description: 'Also checked-off entries (default: only open ones)' },
    },
    required: ['list'],
  },
  async run(args, ctx) {
    const res = await loadList(args, ctx);
    if (!res.ok || !res.list) return { data: res };
    const list = res.list;
    const words = (str(args.query) ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const category = str(args.category)?.toLowerCase();
    const place = str(args.place)?.toLowerCase();
    const found = (res.entries ?? []).filter((e) => (args.includeDone === true || !e.done)
      && (!category || (e.category ?? '').toLowerCase() === category)
      && (!place || (e.place ?? '').toLowerCase() === place)
      && words.every((w) => [e.title, e.body, e.numberText, e.category, ...Object.values(e.values ?? {}).map(String)].some((v) => (v ?? '').toLowerCase().includes(w))));
    const totals = listTotals(list, found).filter((r) => r.entries > 0 || r.total).map((r) => ({
      category: r.total ? 'all' : r.category ?? 'none', entries: r.entries, ...(list.functions?.stock ? { quantity: r.quantity } : {}),
      ...Object.fromEntries(list.fields.filter((f) => f.type === 'number').map((f) => [`${f.label}${f.perPiece && list.functions?.stock ? ' (× quantity)' : ''}`, r.sums[f.key]])),
    }));
    return {
      data: {
        list: { id: list.id, name: list.name, categories: list.categories, fields: list.fields.map((f) => f.label), ...(list.functions?.places ? { places: list.functions.places } : {}), ...(list.functions?.statuses ? { statuses: list.functions.statuses } : {}) },
        count: found.length,
        entries: found.slice(0, 80).map((e) => entryView(e, list)),
        ...(found.length > 80 ? { note: `showing 80 of ${found.length}; narrow with query, category or place` } : {}),
        totals,
        canAdd: res.canAdd,
      },
    };
  },
};

const listsAddEntry: AssistantTool = {
  name: 'lists_add_entry',
  object: 'nav.lists',
  description: 'LISTS: add an entry to a list (lists_entries shows its categories, fields, places and statuses).',
  parameters: { type: 'object', properties: { ...listArg, ...entryProps }, required: ['list', 'title'] },
  async run(args, ctx) {
    const res = await loadList(args, ctx);
    if (!res.ok || !res.list) return { data: res };
    const body = await entryInput(args, res.list, ctx);
    if ('error' in body) return { data: { ok: false, error: body.error } };
    const out = await ctx.get(ListsController).addEntry(ctx.orgId, res.list.id, body, ctx.req) as { ok: boolean; error?: string; id?: string };
    return { data: out, action: out.ok ? `"${body.title}" added to ${res.list.name}.` : undefined };
  },
};

const listsUpdateEntry: AssistantTool = {
  name: 'lists_update_entry',
  object: 'nav.lists',
  description: 'LISTS: change an entry (only what is given changes; null clears a field, category, place or kept by), or check it off or on (done, a list with check-off). The entry by its id, number or title.',
  parameters: {
    type: 'object',
    properties: { ...listArg, entry: { type: 'string', description: "The entry's id, number or title" }, ...entryProps, done: { type: 'boolean' } },
    required: ['list', 'entry'],
  },
  async run(args, ctx) {
    const res = await loadList(args, ctx);
    if (!res.ok || !res.list) return { data: res };
    const e = findEntry(res.entries ?? [], String(args.entry ?? ''));
    if ('error' in e) return { data: { ok: false, ...e } };
    const controller = ctx.get(ListsController);
    const changes = Object.keys(entryProps).some((k) => args[k] !== undefined);
    if (changes) {
      const body = await entryInput(args, res.list, ctx, e);
      if ('error' in body) return { data: { ok: false, error: body.error } };
      const out = await controller.updateEntry(ctx.orgId, res.list.id, e.id, body, ctx.req) as { ok: boolean; error?: string };
      if (!out.ok) return { data: out };
    }
    if (typeof args.done === 'boolean') {
      const out = await controller.done(ctx.orgId, res.list.id, e.id, { done: args.done }, ctx.req) as { ok: boolean; error?: string };
      if (!out.ok) return { data: out };
    }
    if (!changes && typeof args.done !== 'boolean') return { data: { ok: false, error: 'nothing to change' } };
    return { data: { ok: true }, action: `"${e.title}" in ${res.list.name} changed${typeof args.done === 'boolean' ? (args.done ? ' (checked off)' : ' (open again)') : ''}.` };
  },
};

export const LIST_ASSISTANT_TOOLS: AssistantTool[] = [listsOverview, listsEntries, listsAddEntry, listsUpdateEntry];
