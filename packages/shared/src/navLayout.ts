// An organization's own menu (Organization settings -> Menü): its areas (the navbar's groups) in its order, each with
// its own title or the default one, and the entries (top-level pages, with the pages under them) in each.
// Stored in `organizations.settings.navLayout`, served by GET/PUT organizations/:id/nav-layout; the web app lays the
// default menu out by it (navigation.ts applyNavLayout). An entry it does not name stays where the default puts it.
// Entries may also be left out of the menu (`hidden`; the page itself stays open to whoever may open it) or carry the
// organization's own name (`labels`, one for every language).
//
// Keep this file erasable TypeScript (no enums, no imports) so Node tests can load it directly.

export interface NavLayoutGroup {
  /** A default group's id (e.g. 'administration'), or one of the organization's own (`own-…`). */
  id: string;
  /** Its title; none: the default group's (an own group always has one). */
  title?: string;
  /** Its entries (page sections) in order. */
  items: string[];
}

export interface NavLayout {
  groups: NavLayoutGroup[];
  /** Entries (page sections) left out of the menu. */
  hidden?: string[];
  /** The organization's own names of entries (section -> name). */
  labels?: Record<string, string>;
}

/** Entries never left out: the way back to this editor. */
export const NAV_ALWAYS_SHOWN: readonly string[] = ['orgSettings'];

export const MAX_NAV_GROUPS = 30;
export const MAX_NAV_GROUP_TITLE = 40;
export const MAX_NAV_ITEMS = 300;

const ID = /^[A-Za-z0-9_-]{1,40}$/;
const SECTION = /^[A-Za-z0-9_.:-]{1,80}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

export function isOwnNavGroup(id: string): boolean {
  return id.startsWith('own-');
}

/** A title or name as saved: trimmed, '' when empty; null when too long or with a line break. */
function cleanText(raw: unknown): string | null {
  if (raw === undefined || raw === null) return '';
  if (typeof raw !== 'string') return null;
  const clean = raw.trim();
  return clean.length > MAX_NAV_GROUP_TITLE || CONTROL.test(clean) ? null : clean;
}

/**
 * Checks a layout to save: null, or nothing in it, means the default menu. Group ids unique, an entry in one group only,
 * titles and names at most MAX_NAV_GROUP_TITLE characters without line breaks, an own group with a title, an entry of
 * NAV_ALWAYS_SHOWN never hidden; empty names are dropped.
 */
export function validateNavLayout(raw: unknown): { ok: true; layout: NavLayout | null } | { ok: false; error: 'invalid-nav-layout' } {
  const bad = { ok: false as const, error: 'invalid-nav-layout' as const };
  if (raw === null || raw === undefined) return { ok: true, layout: null };
  if (typeof raw !== 'object' || !Array.isArray((raw as { groups?: unknown }).groups)) return bad;
  const groups = (raw as { groups: unknown[] }).groups;
  if (groups.length > MAX_NAV_GROUPS) return bad;
  const ids = new Set<string>();
  const sections = new Set<string>();
  const out: NavLayoutGroup[] = [];
  for (const g of groups) {
    if (!g || typeof g !== 'object') return bad;
    const { id, title, items } = g as Record<string, unknown>;
    if (typeof id !== 'string' || !ID.test(id) || ids.has(id)) return bad;
    ids.add(id);
    const clean = cleanText(title);
    if (clean === null || (isOwnNavGroup(id) && !clean)) return bad;
    if (!Array.isArray(items)) return bad;
    for (const s of items) {
      if (typeof s !== 'string' || !SECTION.test(s) || sections.has(s)) return bad;
      sections.add(s);
    }
    if (sections.size > MAX_NAV_ITEMS) return bad;
    out.push({ id, ...(clean ? { title: clean } : {}), items: [...items] as string[] });
  }
  const { hidden, labels } = raw as { hidden?: unknown; labels?: unknown };
  const hide = new Set<string>();
  if (hidden !== undefined && hidden !== null) {
    if (!Array.isArray(hidden) || hidden.length > MAX_NAV_ITEMS) return bad;
    for (const s of hidden) {
      if (typeof s !== 'string' || !SECTION.test(s) || NAV_ALWAYS_SHOWN.includes(s)) return bad;
      hide.add(s);
    }
  }
  const names: Record<string, string> = {};
  if (labels !== undefined && labels !== null) {
    if (typeof labels !== 'object' || Array.isArray(labels)) return bad;
    const entries = Object.entries(labels as Record<string, unknown>);
    if (entries.length > MAX_NAV_ITEMS) return bad;
    for (const [s, name] of entries) {
      const clean = cleanText(name);
      if (!SECTION.test(s) || clean === null) return bad;
      if (clean) names[s] = clean;
    }
  }
  if (out.length === 0 && hide.size === 0 && Object.keys(names).length === 0) return { ok: true, layout: null };
  return {
    ok: true,
    layout: { groups: out, ...(hide.size ? { hidden: [...hide] } : {}), ...(Object.keys(names).length ? { labels: names } : {}) },
  };
}

/** Reads a stored layout leniently: what does not hold, the default menu (null). */
export function normalizeNavLayout(raw: unknown): NavLayout | null {
  const checked = validateNavLayout(raw);
  return checked.ok ? checked.layout : null;
}
