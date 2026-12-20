// An organization's own menu (Organization settings -> Menü): its areas (the navbar's groups) in its order, each with
// its own title or the default one, and the entries (top-level pages, with the pages under them) in each.
// Stored in `organizations.settings.navLayout`, served by GET/PUT organizations/:id/nav-layout; the web app lays the
// default menu out by it (navigation.ts applyNavLayout). An entry it does not name stays where the default puts it.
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
}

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

/**
 * Checks a layout to save: null, or no groups, means the default menu. Group ids unique, an entry in one group only,
 * titles at most MAX_NAV_GROUP_TITLE characters without line breaks, an own group with a title.
 */
export function validateNavLayout(raw: unknown): { ok: true; layout: NavLayout | null } | { ok: false; error: 'invalid-nav-layout' } {
  const bad = { ok: false as const, error: 'invalid-nav-layout' as const };
  if (raw === null || raw === undefined) return { ok: true, layout: null };
  if (typeof raw !== 'object' || !Array.isArray((raw as { groups?: unknown }).groups)) return bad;
  const groups = (raw as { groups: unknown[] }).groups;
  if (groups.length === 0) return { ok: true, layout: null };
  if (groups.length > MAX_NAV_GROUPS) return bad;
  const ids = new Set<string>();
  const sections = new Set<string>();
  const out: NavLayoutGroup[] = [];
  for (const g of groups) {
    if (!g || typeof g !== 'object') return bad;
    const { id, title, items } = g as Record<string, unknown>;
    if (typeof id !== 'string' || !ID.test(id) || ids.has(id)) return bad;
    ids.add(id);
    if (title !== undefined && title !== null && typeof title !== 'string') return bad;
    const clean = typeof title === 'string' ? title.trim() : '';
    if (clean.length > MAX_NAV_GROUP_TITLE || CONTROL.test(clean)) return bad;
    if (isOwnNavGroup(id) && !clean) return bad;
    if (!Array.isArray(items)) return bad;
    for (const s of items) {
      if (typeof s !== 'string' || !SECTION.test(s) || sections.has(s)) return bad;
      sections.add(s);
    }
    if (sections.size > MAX_NAV_ITEMS) return bad;
    out.push({ id, ...(clean ? { title: clean } : {}), items: [...items] as string[] });
  }
  return { ok: true, layout: { groups: out } };
}

/** Reads a stored layout leniently: what does not hold, the default menu (null). */
export function normalizeNavLayout(raw: unknown): NavLayout | null {
  const checked = validateNavLayout(raw);
  return checked.ok ? checked.layout : null;
}
