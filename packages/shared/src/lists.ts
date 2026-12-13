// Lists (module "lists", docs/dev/FEATURES.md "Lists"): an organization's lists of things, e.g. books to lend, a
// shopping list or a club's inventory. A list has its own fields, categories and optional functions; every entry has a
// title, a text, photos, a category and the values of the list's fields. The API (lists.controller.ts) and the web
// (Lists.tsx) apply the same rules from here. Keep it erasable TypeScript.

/** What a list's own field holds. */
export const LIST_FIELD_TYPES = ['text', 'longText', 'number', 'date', 'checkbox', 'choice', 'link'] as const;
export type ListFieldType = (typeof LIST_FIELD_TYPES)[number];

/** A list's own field: a key that stays (values are stored under it), its label, its type, the choices of a `choice`. */
export interface ListField {
  key: string;
  label: string;
  type: ListFieldType;
  options?: string[];
  required?: boolean;
}

/** What a list can do besides its entries (more come: stock, stocktaking); lending stays HR's (hrplus). */
export interface ListFunctions {
  /** Entries are checked off (a shopping list); the done ones can be hidden. */
  check?: boolean;
  /** Who sees an entry tells the one who added it they are interested ("I am interested"; a shared list's). */
  contact?: boolean;
  /** An entry has one of these states (the first for a new one), e.g. available, reserved, gone. */
  statuses?: string[];
  /** An entry ends this many days after it was added or extended; others no longer see it then. */
  expiryDays?: number;
}

export const MAX_LIST_STATUSES = 10;
export const MAX_EXPIRY_DAYS = 365;
export const MAX_INTEREST_MESSAGE = 1000;

/** The icons a list may show (the web maps them). */
export const LIST_ICONS = ['checklist', 'book', 'cart', 'store', 'inventory', 'key', 'star', 'place', 'image', 'assignment'] as const;
export type ListIcon = (typeof LIST_ICONS)[number];

/** Who adds entries to a shared list: everyone who sees it and may use lists, or only those who manage lists. */
export const LIST_ENTRIES_BY = ['viewers', 'managers'] as const;
export type ListEntriesBy = (typeof LIST_ENTRIES_BY)[number];

export const MAX_LIST_FIELDS = 20;
export const MAX_LIST_CATEGORIES = 30;
export const MAX_CHOICE_OPTIONS = 30;
export const MAX_LIST_NAME = 120;
export const MAX_LIST_DESCRIPTION = 2000;
export const MAX_ENTRY_TITLE = 200;
export const MAX_ENTRY_BODY = 10000;
export const MAX_ENTRY_PHOTOS = 10;
export const MAX_FIELD_LABEL = 60;
export const MAX_TEXT_VALUE = 500;
export const MAX_LONG_TEXT_VALUE = 5000;
/** Lists an organization may have (shared and private together) and entries per list. */
export const MAX_LISTS = 500;
export const MAX_ENTRIES = 5000;

/** A list's settings as the API stores them. */
export interface ListSettings {
  name: string;
  description: string;
  icon: ListIcon;
  fields: ListField[];
  categories: string[];
  functions: ListFunctions;
  entriesBy: ListEntriesBy;
}

/** A template a list starts from: its icon, its fields' types with their labels as text keys, its functions. */
export interface ListTemplate {
  id: string;
  icon: ListIcon;
  /** Text keys: the template's name and hint, each field's label, each category. */
  name: string;
  hint: string;
  fields: { key: string; label: string; type: ListFieldType; options?: string[]; required?: boolean }[];
  categories: string[];
  functions: ListFunctions;
  entriesBy: ListEntriesBy;
}

/** The core's templates; their texts are in the web's dictionaries (`lists.template.*`). */
export const LIST_TEMPLATES: readonly ListTemplate[] = [
  { id: 'empty', icon: 'checklist', name: 'lists.template.empty', hint: 'lists.template.emptyHint', fields: [], categories: [], functions: {}, entriesBy: 'viewers' },
  {
    id: 'books', icon: 'book', name: 'lists.template.books', hint: 'lists.template.booksHint',
    fields: [
      { key: 'author', label: 'lists.template.books.author', type: 'text' },
      { key: 'year', label: 'lists.template.books.year', type: 'number' },
      { key: 'isbn', label: 'lists.template.books.isbn', type: 'text' },
      { key: 'language', label: 'lists.template.books.language', type: 'text' },
    ],
    categories: ['lists.template.books.novel', 'lists.template.books.nonFiction', 'lists.template.books.children', 'lists.template.books.professional'],
    functions: {}, entriesBy: 'viewers',
  },
  {
    id: 'market', icon: 'store', name: 'lists.template.market', hint: 'lists.template.marketHint',
    fields: [
      { key: 'price', label: 'lists.template.market.price', type: 'number' },
      { key: 'condition', label: 'lists.template.market.condition', type: 'choice', options: ['lists.template.market.new', 'lists.template.market.good', 'lists.template.market.used'] },
    ],
    categories: ['lists.template.market.offer', 'lists.template.market.wanted', 'lists.template.market.free'],
    functions: { contact: true, statuses: ['lists.template.market.available', 'lists.template.market.reserved', 'lists.template.market.gone'], expiryDays: 30 },
    entriesBy: 'viewers',
  },
  {
    id: 'shopping', icon: 'cart', name: 'lists.template.shopping', hint: 'lists.template.shoppingHint',
    fields: [
      { key: 'quantity', label: 'lists.template.shopping.quantity', type: 'text' },
      { key: 'shop', label: 'lists.template.shopping.shop', type: 'text' },
    ],
    categories: [], functions: { check: true }, entriesBy: 'viewers',
  },
];

const KEY = /^[a-z][a-zA-Z0-9]{0,30}$/;

function text(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s.length <= max ? s : null;
}

/** A list's settings from a request, checked; or an error code. */
export function cleanListSettings(raw: unknown): { ok: true; value: ListSettings } | { ok: false; error: string } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const name = text(r.name, MAX_LIST_NAME);
  if (!name) return { ok: false, error: 'name-required' };
  const description = r.description === undefined || r.description === null ? '' : text(r.description, MAX_LIST_DESCRIPTION);
  if (description === null) return { ok: false, error: 'list-text-too-long' };
  const icon = (LIST_ICONS as readonly string[]).includes(r.icon as string) ? (r.icon as ListIcon) : 'checklist';
  const fields = cleanFields(r.fields ?? []);
  if (!fields) return { ok: false, error: 'invalid-list-fields' };
  const categories = cleanCategories(r.categories ?? []);
  if (!categories) return { ok: false, error: 'invalid-list-categories' };
  const functions = cleanFunctions(r.functions);
  if (!functions) return { ok: false, error: 'invalid-list-functions' };
  const entriesBy = (LIST_ENTRIES_BY as readonly string[]).includes(r.entriesBy as string) ? (r.entriesBy as ListEntriesBy) : 'viewers';
  return { ok: true, value: { name, description, icon, fields, categories, functions, entriesBy } };
}

/** A list's functions from a request, checked; null when a status list or the expiry is not valid. */
export function cleanFunctions(raw: unknown): ListFunctions | null {
  const f = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: ListFunctions = {};
  if (f.check === true) out.check = true;
  if (f.contact === true) out.contact = true;
  if (f.statuses !== undefined && f.statuses !== null) {
    const statuses = cleanCategories(f.statuses, MAX_LIST_STATUSES);
    if (!statuses) return null;
    if (statuses.length) out.statuses = statuses;
  }
  if (f.expiryDays !== undefined && f.expiryDays !== null) {
    const d = f.expiryDays;
    if (typeof d !== 'number' || !Number.isInteger(d) || d < 1 || d > MAX_EXPIRY_DAYS) return null;
    out.expiryDays = d;
  }
  return out;
}

/** A list's fields, checked: unique keys, a label, a known type, a choice's options; null when not. */
export function cleanFields(raw: unknown): ListField[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_LIST_FIELDS) return null;
  const out: ListField[] = [];
  const keys = new Set<string>();
  for (const item of raw) {
    const r = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const key = typeof r.key === 'string' && KEY.test(r.key) ? r.key : null;
    const label = text(r.label, MAX_FIELD_LABEL);
    const type = (LIST_FIELD_TYPES as readonly string[]).includes(r.type as string) ? (r.type as ListFieldType) : null;
    if (!key || !label || !type || keys.has(key)) return null;
    keys.add(key);
    const field: ListField = { key, label, type };
    if (type === 'choice') {
      const options = cleanCategories(r.options ?? [], MAX_CHOICE_OPTIONS);
      if (!options || !options.length) return null;
      field.options = options;
    }
    if (r.required === true) field.required = true;
    out.push(field);
  }
  return out;
}

/** Categories (or a choice's options): distinct, non-empty, short; null when not. */
export function cleanCategories(raw: unknown, max = MAX_LIST_CATEGORIES): string[] | null {
  if (!Array.isArray(raw) || raw.length > max) return null;
  const out: string[] = [];
  for (const v of raw) {
    const s = text(v, MAX_FIELD_LABEL);
    if (!s) return null;
    if (!out.some((x) => x.toLowerCase() === s.toLowerCase())) out.push(s);
  }
  return out;
}

/** A key for a new field that no field of the list has (`f1`, `f2`, ...). */
export function newFieldKey(fields: readonly { key: string }[]): string {
  for (let i = 1; ; i++) if (!fields.some((f) => f.key === `f${i}`)) return `f${i}`;
}

export type ListValue = string | number | boolean;

/** An entry from a request, checked against its list; or an error code (with the field that failed). */
export interface EntryInput {
  title: string;
  body: string;
  category: string | null;
  values: Record<string, ListValue>;
  /** One of the list's statuses (the first when none is given), null in a list without them. */
  status: string | null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** One value of a field, checked; undefined when empty, null when not valid. */
export function cleanValue(field: ListField, v: unknown): ListValue | undefined | null {
  if (v === undefined || v === null || v === '') return undefined;
  switch (field.type) {
    case 'text': return text(v, MAX_TEXT_VALUE) || (typeof v === 'string' && !v.trim() ? undefined : null);
    case 'longText': return text(v, MAX_LONG_TEXT_VALUE) || (typeof v === 'string' && !v.trim() ? undefined : null);
    case 'number': {
      const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
      return Number.isFinite(n) && Math.abs(n) < 1e12 ? n : null;
    }
    case 'date': return typeof v === 'string' && DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? v : null;
    case 'checkbox': return v === true ? true : v === false ? undefined : null;
    case 'choice': return typeof v === 'string' && field.options?.includes(v) ? v : null;
    case 'link': {
      const s = text(v, MAX_TEXT_VALUE);
      return s && /^https?:\/\/[^\s]+$/i.test(s) ? s : null;
    }
  }
}

export function cleanEntry(list: Pick<ListSettings, 'fields' | 'categories'> & { functions?: ListFunctions | null }, raw: unknown):
  { ok: true; value: EntryInput } | { ok: false; error: string; field?: string } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const title = text(r.title, MAX_ENTRY_TITLE);
  if (!title) return { ok: false, error: title === '' || r.title === undefined ? 'list-title-required' : 'list-text-too-long' };
  const body = r.body === undefined || r.body === null ? '' : text(r.body, MAX_ENTRY_BODY);
  if (body === null) return { ok: false, error: 'list-text-too-long' };
  let category: string | null = null;
  if (typeof r.category === 'string' && r.category.trim()) {
    category = list.categories.find((c) => c === r.category) ?? null;
    if (!category) return { ok: false, error: 'invalid-list-category' };
  }
  const given = (r.values && typeof r.values === 'object' ? r.values : {}) as Record<string, unknown>;
  const values: Record<string, ListValue> = {};
  for (const field of list.fields) {
    const v = cleanValue(field, given[field.key]);
    if (v === null) return { ok: false, error: 'invalid-list-value', field: field.key };
    if (v === undefined) {
      if (field.required) return { ok: false, error: 'list-value-required', field: field.key };
      continue;
    }
    values[field.key] = v;
  }
  const statuses = list.functions?.statuses ?? [];
  let status: string | null = statuses[0] ?? null;
  if (statuses.length && typeof r.status === 'string' && r.status.trim()) {
    status = statuses.find((x) => x === r.status) ?? null;
    if (!status) return { ok: false, error: 'invalid-list-status' };
  }
  return { ok: true, value: { title, body, category, values, status } };
}

/** What the caller may do with lists: use them (see the shared ones meant for them, keep private ones), manage the shared ones. */
export interface ListRights {
  /** See the shared lists meant for them (nav.lists see). */
  see: boolean;
  /** Keep private lists and add entries where a list lets them (nav.lists edit, own or all). */
  use: boolean;
  /** Make, change and delete shared lists and everything in them (nav.lists edit all). */
  manage: boolean;
}

/** A list as far as the rules need it. */
export interface ListAccessRow {
  ownerUserId: string | null;
  departmentIds: readonly string[];
  entriesBy: ListEntriesBy;
}

/**
 * Whether the caller sees a list: a private one only its owner, a shared one those who manage lists and, with `see`,
 * everyone in its audience (`inAudience`: no departments, or one of them is the caller's or led by them).
 */
export function maySeeList(r: ListRights, list: ListAccessRow, callerId: string, inAudience: boolean): boolean {
  if (list.ownerUserId) return list.ownerUserId === callerId && r.use;
  return r.manage || (r.see && inAudience);
}

/** Whether the caller changes a list's settings or deletes it: its owner (private) or who manages lists (shared). */
export function mayChangeList(r: ListRights, list: ListAccessRow, callerId: string): boolean {
  return list.ownerUserId ? list.ownerUserId === callerId && r.use : r.manage;
}

/** Whether the caller adds entries (and checks them off) in a list they see. */
export function mayAddEntries(r: ListRights, list: ListAccessRow, callerId: string, inAudience: boolean): boolean {
  if (!maySeeList(r, list, callerId, inAudience)) return false;
  if (list.ownerUserId || r.manage) return true;
  return list.entriesBy === 'viewers' && r.use;
}

/** Whether the caller changes or deletes an entry: whoever may change the list, or its author while they may add. */
export function mayChangeEntry(r: ListRights, list: ListAccessRow, callerId: string, inAudience: boolean, addedBy: string | null): boolean {
  if (mayChangeList(r, list, callerId)) return true;
  return addedBy === callerId && mayAddEntries(r, list, callerId, inAudience);
}

/**
 * Whether the caller tells an entry's author they are interested: a shared list with `contact`, an entry someone with
 * an account added, not the caller; whoever sees the list and may use lists (not the guest, who only reads).
 */
export function mayShowInterest(r: ListRights, list: ListAccessRow & { functions?: ListFunctions }, callerId: string, inAudience: boolean, addedBy: string | null): boolean {
  return !list.ownerUserId && list.functions?.contact === true && !!addedBy && addedBy !== callerId && r.use && maySeeList(r, list, callerId, inAudience);
}

