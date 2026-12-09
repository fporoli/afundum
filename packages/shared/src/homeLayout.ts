/**
 * Customizable Home screen widget layout (`users.settings.homeByOrg[orgId]` and `organizations.settings.home`).
 * Pure shared helpers so API validation, client ordering, and tests share identical rules.
 */

export type HomeSlot = 'top' | 'main' | 'side';

export interface HomeLayoutPref {
  hidden: string[];
  order: string[];
}

export const EMPTY_HOME_LAYOUT: HomeLayoutPref = { hidden: [], order: [] };

const MAX_WIDGET_IDS = 64;
const WIDGET_ID = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

function cleanIdList(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_WIDGET_IDS) return null;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string' || !WIDGET_ID.test(item)) return null;
    if (!seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

export function normalizeHomeLayout(raw: unknown): HomeLayoutPref {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { hidden: [], order: [] };
  const obj = raw as Record<string, unknown>;
  const hidden = Array.isArray(obj.hidden)
    ? obj.hidden.filter((x): x is string => typeof x === 'string' && WIDGET_ID.test(x)).slice(0, MAX_WIDGET_IDS)
    : [];
  const order = Array.isArray(obj.order)
    ? obj.order.filter((x): x is string => typeof x === 'string' && WIDGET_ID.test(x)).slice(0, MAX_WIDGET_IDS)
    : [];
  return { hidden: [...new Set(hidden)], order: [...new Set(order)] };
}

export function validateHomeLayout(
  raw: unknown,
): { ok: true; layout: HomeLayoutPref | null } | { ok: false; error: 'invalid-home-layout' } {
  if (raw === null) return { ok: true, layout: null };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'invalid-home-layout' };
  }
  const obj = raw as Record<string, unknown>;
  const hidden = obj.hidden === undefined ? [] : cleanIdList(obj.hidden);
  const order = obj.order === undefined ? [] : cleanIdList(obj.order);
  if (hidden === null || order === null) return { ok: false, error: 'invalid-home-layout' };
  return { ok: true, layout: { hidden, order } };
}

export function readUserHomeLayout(userSettings: unknown, orgId: string): HomeLayoutPref | null {
  if (!userSettings || typeof userSettings !== 'object') return null;
  const byOrg = (userSettings as Record<string, unknown>).homeByOrg;
  if (!byOrg || typeof byOrg !== 'object' || Array.isArray(byOrg)) return null;
  const raw = (byOrg as Record<string, unknown>)[orgId];
  if (!raw || typeof raw !== 'object') return null;
  return normalizeHomeLayout(raw);
}

/**
 * The catalogue with the cards that a shown card hides by default (a plugin card's `hidesByDefault`) marked
 * `defaultHidden`; a card never hides itself, and resolveHomeWidgets still lets a saved layout decide.
 */
export function withHiddenByDefault<T extends { id: string; defaultHidden?: boolean }>(available: readonly T[], hides: readonly string[]): T[] {
  const hidden = new Set(hides);
  return available.map((w) => (hidden.has(w.id) && !w.defaultHidden ? { ...w, defaultHidden: true } : w));
}

export interface ResolvedHomeWidget<T extends { id: string; slot: HomeSlot }> {
  widget: T;
  visible: boolean;
}

/**
 * Resolves the effective order & visibility of available Home widgets.
 * User layout wins when explicitly saved for the org; otherwise orgDefault applies; otherwise catalog defaults.
 */
export function resolveHomeWidgets<T extends { id: string; slot: HomeSlot; defaultHidden?: boolean }>(
  available: readonly T[],
  userPref: HomeLayoutPref | null,
  orgDefault: HomeLayoutPref | null = null,
): ResolvedHomeWidget<T>[] {
  const effective = userPref ?? orgDefault;
  const defaultHidden = new Set(available.filter((w) => w.defaultHidden).map((w) => w.id));
  const hidden = new Set(effective ? effective.hidden : defaultHidden);
  const orderIndex = new Map((effective?.order ?? []).map((id, i) => [id, i]));

  const sorted = available
    .map((widget, catalogIdx) => ({ widget, catalogIdx }))
    .sort((a, b) => {
      const ia = orderIndex.get(a.widget.id);
      const ib = orderIndex.get(b.widget.id);
      if (ia !== undefined && ib !== undefined) return ia - ib;
      if (ia !== undefined) return -1;
      if (ib !== undefined) return 1;
      return a.catalogIdx - b.catalogIdx;
    })
    .map(({ widget }) => ({ widget, visible: !hidden.has(widget.id) }));

  return sorted;
}
