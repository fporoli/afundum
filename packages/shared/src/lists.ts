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
  /** A number per piece (a value): the totals take it times the entry's quantity (a list with `stock`). */
  perPiece?: boolean;
}

/** What a list can do besides its entries; lending stays HR's (hrplus). */
export interface ListFunctions {
  /** Entries are checked off (a shopping list); the done ones can be hidden. */
  check?: boolean;
  /** Who sees an entry tells the one who added it they are interested ("I am interested"; a shared list's). */
  contact?: boolean;
  /** An entry has one of these states (the first for a new one), e.g. available, reserved, gone. */
  statuses?: string[];
  /** An entry ends this many days after it was added or extended; others no longer see it then. */
  expiryDays?: number;
  /** Stock: an entry has a quantity, a place (one of `places`) and who keeps it (`list_entries.stock`); counted in a stocktaking. */
  stock?: boolean;
  /** Where things are (a list with `stock`), e.g. store room, club house. */
  places?: string[];
  /** Entries get a running number (an inventory number), shown with this prefix (e.g. "INV-"). */
  numbering?: boolean;
  numberPrefix?: string;
  /**
   * On the organization's website (a shared list; the block `[[lists]]`): the title and category always, and the parts
   * named here (`WEBSITE_PARTS`, or `field:<key>` for one of the list's fields); never who added or keeps an entry.
   */
  website?: boolean;
  websiteShows?: string[];
}

/** What a list on the website may show besides title and category (and `field:<key>`). */
export const WEBSITE_PARTS = ['text', 'photo', 'number', 'status', 'quantity', 'place'] as const;
export type WebsitePart = (typeof WEBSITE_PARTS)[number];
/** The most entries of one list, and the most lists, the website shows. */
export const MAX_WEBSITE_ENTRIES = 300;
export const MAX_WEBSITE_LISTS = 10;

export const MAX_LIST_PLACES = 50;
export const MAX_NUMBER_PREFIX = 10;
export const MAX_QUANTITY = 1e9;
export const MAX_KEEPER_NAME = 120;
export const MAX_IMPORT_ROWS = 2000;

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
  fields: { key: string; label: string; type: ListFieldType; options?: string[]; required?: boolean; perPiece?: boolean }[];
  categories: string[];
  /** Its functions; `places` (with `stock`) are text keys, like the categories. */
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
    id: 'inventory', icon: 'inventory', name: 'lists.template.inventory', hint: 'lists.template.inventoryHint',
    fields: [
      { key: 'condition', label: 'lists.template.inventory.condition', type: 'choice', options: ['lists.template.inventory.new', 'lists.template.inventory.good', 'lists.template.inventory.used', 'lists.template.inventory.broken'] },
      { key: 'value', label: 'lists.template.inventory.value', type: 'number', perPiece: true },
      { key: 'bought', label: 'lists.template.inventory.bought', type: 'date' },
      { key: 'supplier', label: 'lists.template.inventory.supplier', type: 'text' },
    ],
    categories: [],
    functions: { stock: true, places: ['lists.template.inventory.store'], numbering: true, numberPrefix: 'INV-' }, entriesBy: 'managers',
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
  if (functions.website) {
    // Only parts the list has: its own fields, its functions' parts.
    const has = (p: string) => p.startsWith('field:') ? fields.some((f) => `field:${f.key}` === p)
      : p === 'number' ? functions.numbering === true : p === 'status' ? !!functions.statuses?.length
      : p === 'quantity' || p === 'place' ? functions.stock === true : (WEBSITE_PARTS as readonly string[]).includes(p);
    const shows = (functions.websiteShows ?? []).filter(has);
    if (shows.length) functions.websiteShows = shows;
    else delete functions.websiteShows;
  }
  const entriesBy = (LIST_ENTRIES_BY as readonly string[]).includes(r.entriesBy as string) ? (r.entriesBy as ListEntriesBy) : 'viewers';
  return { ok: true, value: { name, description, icon, fields, categories, functions, entriesBy } };
}

/** A list's functions from a request, checked; null when a status list or the expiry is not valid. */
export function cleanFunctions(raw: unknown): ListFunctions | null {
  const f = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: ListFunctions = {};
  if (f.check === true) out.check = true;
  if (f.contact === true) out.contact = true;
  if (f.stock === true) {
    out.stock = true;
    const places = cleanCategories(f.places ?? [], MAX_LIST_PLACES);
    if (!places) return null;
    if (places.length) out.places = places;
  }
  if (f.numbering === true) {
    out.numbering = true;
    if (f.numberPrefix !== undefined && f.numberPrefix !== null && f.numberPrefix !== '') {
      const prefix = text(f.numberPrefix, MAX_NUMBER_PREFIX);
      if (prefix === null || /[\r\n]/.test(prefix)) return null;
      if (prefix) out.numberPrefix = prefix;
    }
  }
  if (f.website === true) {
    out.website = true;
    if (f.websiteShows !== undefined && f.websiteShows !== null) {
      const shows = f.websiteShows;
      if (!Array.isArray(shows) || shows.length > WEBSITE_PARTS.length + MAX_LIST_FIELDS
        || shows.some((p) => typeof p !== 'string' || !((WEBSITE_PARTS as readonly string[]).includes(p) || /^field:[a-z][a-z0-9_]{0,30}$/i.test(p)))) return null;
      const unique = [...new Set(shows as string[])];
      if (unique.length) out.websiteShows = unique;
    }
  }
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
    if (type === 'number' && r.perPiece === true) field.perPiece = true;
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
  /**
   * Stock (a list with `stock`; else null): how many, where (one of the list's places), who keeps it: a person of the
   * organization, someone a module knows (`keeperRef`, e.g. a club's register: `club:<id>`, with their name as it was
   * then in `keeperName`) or just a name.
   */
  quantity: number | null;
  place: string | null;
  keeperUserId: string | null;
  keeperRef: string | null;
  keeperName: string | null;
}

/** Someone a module knows as who keeps a thing (`ListKeeperSource`): `<module>:<uuid>`. */
export const KEEPER_REF = /^[a-z][a-z0-9-]{0,39}:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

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
  let quantity: number | null = null;
  let place: string | null = null;
  let keeperUserId: string | null = null;
  let keeperRef: string | null = null;
  let keeperName: string | null = null;
  if (list.functions?.stock) {
    if (r.quantity !== undefined && r.quantity !== null && r.quantity !== '') {
      const q = typeof r.quantity === 'number' ? r.quantity : Number(r.quantity);
      if (!Number.isFinite(q) || q < 0 || q > MAX_QUANTITY) return { ok: false, error: 'invalid-list-quantity' };
      quantity = Math.round(q * 1000) / 1000;
    }
    if (typeof r.place === 'string' && r.place.trim()) {
      place = (list.functions?.places ?? []).find((x) => x === r.place) ?? null;
      if (!place) return { ok: false, error: 'invalid-list-place' };
    }
    if (typeof r.keeperUserId === 'string' && r.keeperUserId) {
      if (!/^[0-9a-f-]{36}$/i.test(r.keeperUserId)) return { ok: false, error: 'invalid-list-keeper' };
      keeperUserId = r.keeperUserId.toLowerCase();
    } else if (typeof r.keeperRef === 'string' && r.keeperRef) {
      if (!KEEPER_REF.test(r.keeperRef.toLowerCase())) return { ok: false, error: 'invalid-list-keeper' };
      keeperRef = r.keeperRef.toLowerCase();
      // The name as it is now (the API sets it from the module), kept for when the module no longer knows them.
      keeperName = typeof r.keeperName === 'string' ? text(r.keeperName, MAX_KEEPER_NAME) || null : null;
    } else if (r.keeperName !== undefined && r.keeperName !== null && r.keeperName !== '') {
      keeperName = text(r.keeperName, MAX_KEEPER_NAME);
      if (keeperName === null) return { ok: false, error: 'invalid-list-keeper' };
      if (!keeperName) keeperName = null;
    }
  }
  return { ok: true, value: { title, body, category, values, status, quantity, place, keeperUserId, keeperRef, keeperName } };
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


/** An entry's stock as `list_entries.stock` holds it (JSON): set parts only; `countedOn`/`countedBy` from the last stocktaking. */
export interface EntryStock {
  quantity?: number;
  place?: string;
  keeperUserId?: string;
  /** Someone a module knows (`KEEPER_REF`); `keeperName` then holds their name as it was when set. */
  keeperRef?: string;
  keeperName?: string;
  countedOn?: string;
  countedBy?: string;
}

/** The stock part of a checked entry as stored (what it does not set left out); null when it sets nothing. */
export function stockOf(v: Pick<EntryInput, 'quantity' | 'place' | 'keeperUserId' | 'keeperName'> & { keeperRef?: string | null }): EntryStock | null {
  const out: EntryStock = {};
  if (v.quantity !== null) out.quantity = v.quantity;
  if (v.place) out.place = v.place;
  if (v.keeperUserId) out.keeperUserId = v.keeperUserId;
  else if (v.keeperRef) {
    out.keeperRef = v.keeperRef;
    if (v.keeperName) out.keeperName = v.keeperName;
  } else if (v.keeperName) out.keeperName = v.keeperName;
  return Object.keys(out).length ? out : null;
}

/** One entry's line in a stocktaking (`list_counts.lines`, by entry id): the count or not found, the quantity before, who and when. */
export interface CountLine {
  quantity: number | null;
  found: boolean;
  before: number | null;
  by: string;
  at: string;
}

/** An entry's number as the list shows it: its prefix and the number (e.g. "INV-0042" with a prefix, "42" without). */
export function entryNumber(functions: ListFunctions | null | undefined, n: number | null | undefined): string {
  if (n === null || n === undefined || !functions?.numbering) return '';
  return functions.numberPrefix ? `${functions.numberPrefix}${String(n).padStart(4, '0')}` : String(n);
}

/** One line of the totals: a category (null: none; the last line, `total`, all), its entries, pieces and number fields. */
export interface ListTotalsRow {
  category: string | null;
  total?: boolean;
  entries: number;
  quantity: number;
  /** By field key: the sum of a number field (times the quantity for one `perPiece`). */
  sums: Record<string, number>;
}

/** The totals of a list's entries by category, as a general assembly or an insurance wants them (the last line: all). */
export function listTotals(
  list: { fields: readonly ListField[]; categories: readonly string[]; functions?: ListFunctions | null },
  entries: readonly { category: string | null; quantity?: number | null; values: Record<string, ListValue> }[],
): ListTotalsRow[] {
  const numberFields = list.fields.filter((f) => f.type === 'number');
  const stock = list.functions?.stock === true;
  const make = (category: string | null, total = false): ListTotalsRow => ({ category, ...(total ? { total } : {}), entries: 0, quantity: 0, sums: Object.fromEntries(numberFields.map((f) => [f.key, 0])) });
  const rows = new Map<string | null, ListTotalsRow>();
  for (const c of list.categories) rows.set(c, make(c));
  const all = make(null, true);
  for (const e of entries) {
    const key = e.category && list.categories.includes(e.category) ? e.category : null;
    if (!rows.has(key)) rows.set(key, make(key));
    const pieces = stock ? (typeof e.quantity === 'number' ? e.quantity : 0) : 1;
    for (const row of [rows.get(key)!, all]) {
      row.entries += 1;
      row.quantity += stock ? pieces : 0;
      for (const f of numberFields) {
        const v = e.values[f.key];
        if (typeof v === 'number') row.sums[f.key] += stock && f.perPiece ? v * pieces : v;
      }
    }
  }
  const round = (n: number) => Math.round(n * 100) / 100;
  const out = [...rows.values()].filter((r) => r.entries > 0);
  for (const r of [...out, all]) {
    r.quantity = round(r.quantity);
    for (const k of Object.keys(r.sums)) r.sums[k] = round(r.sums[k]);
  }
  return [...out, all];
}

/** Where a column of an imported file goes: nowhere, the title, the text, the category, the stock's parts or a field. */
export type ImportTarget = '' | 'title' | 'body' | 'category' | 'status' | 'quantity' | 'place' | 'keeper' | `f.${string}`;

/** The target a column's header suggests (its name is a field's label or a known word, any case). */
export function guessImportTarget(header: string, list: { fields: readonly ListField[]; functions?: ListFunctions | null }, words: Partial<Record<ImportTarget, readonly string[]>>): ImportTarget {
  // "Wert (CHF)" and "Wert" are the same column: a unit in brackets does not count.
  const bare = (s: string) => s.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  const h = header.trim().toLowerCase();
  if (!h) return '';
  const field = list.fields.find((f) => f.label.trim().toLowerCase() === h) ?? list.fields.find((f) => bare(f.label) === bare(h));
  if (field) return `f.${field.key}`;
  for (const [target, names] of Object.entries(words) as [ImportTarget, readonly string[]][]) {
    if ((target === 'quantity' || target === 'place' || target === 'keeper') && !list.functions?.stock) continue;
    if (target === 'status' && !list.functions?.statuses?.length) continue;
    if (names.some((n) => n.toLowerCase() === h)) return target;
  }
  return '';
}

/** A number as a spreadsheet writes it in Switzerland or elsewhere: 1'234.50, 1 234,50, 1234.5; null when it is none. */
export function importNumber(s: string): number | null {
  let t = s.trim().replace(/[\s'’]/g, '');
  if (!t) return null;
  if (t.includes(',') && !t.includes('.')) t = t.replace(',', '.');
  else if (t.includes(',') && t.includes('.')) t = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** A day as a spreadsheet writes it (31.12.2026, 31.12.26, 2026-12-31); null when it is none. */
export function importDay(s: string): string | null {
  const t = s.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  let y: number, mo: number, d: number;
  if (m) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if ((m = /^(\d{1,2})[./](\d{1,2})[./](\d{2}|\d{4})$/.exec(t))) [d, mo, y] = [Number(m[1]), Number(m[2]), m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])];
  else return null;
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * The entries of an imported file (rows without their header), by the columns' targets, as the API takes them; a cell
 * is read as its field wants it (numbers and days as spreadsheets write them, a checkbox by yes/x/1, a choice and a
 * category by their name in any case). A category, place or status the list does not have is kept as written, so the
 * API can add it (`newCategories`, `newPlaces`) or refuse it; empty rows are left out.
 */
export function importEntries(
  list: { fields: readonly ListField[]; categories: readonly string[]; functions?: ListFunctions | null },
  rows: readonly (readonly string[])[], targets: readonly ImportTarget[],
): { entries: Record<string, unknown>[]; newCategories: string[]; newPlaces: string[] } {
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const pick = (options: readonly string[], v: string) => options.find((o) => same(o, v)) ?? v.trim();
  const newCategories: string[] = [];
  const newPlaces: string[] = [];
  const entries: Record<string, unknown>[] = [];
  for (const row of rows) {
    if (!row.some((c) => c.trim())) continue;
    const e: Record<string, unknown> = { values: {} as Record<string, unknown> };
    const values = e.values as Record<string, unknown>;
    targets.forEach((target, i) => {
      const cell = (row[i] ?? '').trim();
      if (!target || !cell) return;
      if (target === 'title' || target === 'body') e[target] = e[target] ? `${e[target]}\n${cell}` : cell;
      else if (target === 'category') {
        e.category = pick(list.categories, cell);
        if (!list.categories.some((c) => same(c, cell)) && !newCategories.some((c) => same(c, cell))) newCategories.push(cell);
      } else if (target === 'place') {
        const places = list.functions?.places ?? [];
        e.place = pick(places, cell);
        if (!places.some((c) => same(c, cell)) && !newPlaces.some((c) => same(c, cell))) newPlaces.push(cell);
      } else if (target === 'status') e.status = pick(list.functions?.statuses ?? [], cell);
      else if (target === 'quantity') e.quantity = importNumber(cell) ?? cell;
      else if (target === 'keeper') e.keeperName = cell;
      else if (target.startsWith('f.')) {
        const field = list.fields.find((f) => f.key === target.slice(2));
        if (!field) return;
        if (field.type === 'number') values[field.key] = importNumber(cell) ?? cell;
        else if (field.type === 'date') values[field.key] = importDay(cell) ?? cell;
        else if (field.type === 'checkbox') values[field.key] = /^(1|x|yes|ja|oui|si|sì|true|wahr)$/i.test(cell) ? true : /^(0|no|nein|non|false|falsch)$/i.test(cell) ? false : cell;
        else if (field.type === 'choice') values[field.key] = pick(field.options ?? [], cell);
        else values[field.key] = cell;
      }
    });
    entries.push(e);
  }
  return { entries, newCategories, newPlaces };
}
