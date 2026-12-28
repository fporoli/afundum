// Optional modules an organization can switch on or off (Organization settings -> Modules).
//
// A module is a feature area with its own navbar entries. Switching it off hides those entries
// and removes their permissions for everyone in the organization (the API's `permissionIdsOf`
// drops them), so every endpoint gated by those permissions refuses too. The setting lives in
// `organizations.settings.modules` as `{ "<id>": true|false }`; a module missing there takes
// its default, so new modules reach existing organizations without a migration.
//
// Keep this file erasable TypeScript (no enums, no imports) so Node tests can load it directly.

/** A plan's id (organization_licenses.plan, 214). */
export const PLAN_ID = /^[a-z][a-z0-9-]{0,30}$/;

export interface ModuleDefinition {
  id: string;
  /** i18n key of the module's name; the description is `<caption>.description`. */
  caption: string;
  /** Enabled when the organization has not chosen. */
  defaultEnabled: boolean;
  /** Permission objects (packages/shared/src/permissions.ts) that belong to the module. */
  objects: readonly string[];
  /**
   * A licensed (paid) module: it runs only while the organization has a valid license (given by the
   * instance's operator on the server) and has switched it on.
   */
  licensed?: boolean;
  /**
   * A licensed module whose license also lifts a hosted instance's limit of people (HOSTED_SEAT_LIMIT, the API's
   * seats.ts), as the license `core` does: a module whose price covers the organization's accounts (a club's).
   */
  seats?: boolean;
  /**
   * A licensed module an organization may use without ordering, on this plan (organization_licenses.plan): switching it
   * on (or becoming the kind that keeps it) gives the license with this plan, open-ended (licenses.ts grantFreePlans);
   * the module sets the plan's limits itself (e.g. a club's `free`: up to 50 members).
   */
  freePlan?: string;
  /**
   * The plans a license of this licensed module can name (organization_licenses.plan; the operator picks one when
   * granting), `freePlan` among them; their captions are `<caption>.plan.<id>`. A license without a plan has no limit.
   */
  plans?: readonly string[];
  /**
   * The countries (ISO codes) the module is made for; absent = every one. Elsewhere it is not offered (Organization
   * settings -> Modules, a trial, an order) and cannot be switched on; one that is on already, or whose organization
   * moved, stays until it is switched off, so what it holds can still be read.
   */
  countries?: readonly string[];
}

/** Whether a module is offered to an organization in `country` (`ModuleDefinition.countries`). */
export function offeredIn(m: Pick<ModuleDefinition, 'countries'>, country: string): boolean {
  return !m.countries || m.countries.includes(country);
}

/** The core's modules, then the plugins' (registerModule). */
export const MODULES: ModuleDefinition[] = [
  // The time recording parts of the core: on for a company, off for an association (a club) that only shares
  // dates and work (Organization settings -> Modules, the kind "Verein"). Off: their pages, the Home parts and their
  // endpoints are gone for everyone in the organization.
  // Work time: attendance, the monthly timesheet, balances (overtime, vacation), the work schedules.
  { id: 'workTime', caption: 'modules.workTime', defaultEnabled: true, objects: ['nav.workTime', 'nav.timesheet', 'nav.balances', 'section.workTime.schedule'] },
  // Absences: vacation, sickness and the like, with their approval.
  { id: 'absences', caption: 'modules.absences', defaultEnabled: true, objects: ['nav.absences'] },
  // Project time: hours on projects and the project timesheet.
  { id: 'projectTime', caption: 'modules.projectTime', defaultEnabled: true, objects: ['nav.time', 'nav.projectTimesheet'] },
  // Customers: the organization's customers (or clients) with contacts and history.
  { id: 'customers', caption: 'modules.customers', defaultEnabled: true, objects: ['nav.customers'] },
  // Requests: tickets to one's line manager or a department (HR, ...), with a message thread.
  { id: 'flows', caption: 'modules.flows', defaultEnabled: true, objects: ['nav.flows'] },
  // Reports: project hours, attendance and overtime, absences, with filters, chart and export.
  { id: 'reports', caption: 'modules.reports', defaultEnabled: true, objects: ['nav.reports'] },
  // News: posts by admin or HR to the organization or some departments, with optional read confirmation.
  { id: 'news', caption: 'modules.news', defaultEnabled: true, objects: ['nav.news'] },
  // Termine: dates for everyone or some teams (trainings, matches, meetings), with yes/no/maybe. Off by default (a
  // club switches it on, Organization settings -> Modules).
  { id: 'events', caption: 'modules.events', defaultEnabled: false, objects: ['nav.events'] },
  // Library: folders of files for anyone (a public link), the members or the board, e.g. a club's statutes, minutes
  // and bills. Off by default (a club keeps it).
  { id: 'library', caption: 'modules.library', defaultEnabled: false, objects: ['nav.library', 'section.library.board'] },
  // Lists: an organization's lists of things (books, a market, a shopping list, a club's inventory) with their own
  // fields, categories and photos; private lists for oneself.
  { id: 'lists', caption: 'modules.lists', defaultEnabled: true, objects: ['nav.lists'] },
  // Website: pages with blocks (dates, documents, a module's), served at <name>.<SITES_DOMAIN>. Off by default (a club keeps it).
  { id: 'website', caption: 'modules.website', defaultEnabled: false, objects: ['nav.website'] },
];

/**
 * Adds a plugin's module (its package.json `apensum.module`): the API's plugin loader and the web
 * app's plugin registry call it once at startup, before anything reads MODULES. Registering an id
 * again replaces it (tests, hot reload).
 */
export function registerModule(def: ModuleDefinition): void {
  if (!def || typeof def.id !== 'string' || !/^[a-z][a-zA-Z0-9]*$/.test(def.id)) throw new Error(`invalid module id: ${String(def?.id)}`);
  if (typeof def.caption !== 'string' || typeof def.defaultEnabled !== 'boolean' || !Array.isArray(def.objects)) {
    throw new Error(`invalid module definition: ${def.id}`);
  }
  if (def.licensed !== undefined && typeof def.licensed !== 'boolean') throw new Error(`invalid module definition: ${def.id}`);
  if (def.licensed && def.defaultEnabled) throw new Error(`a licensed module is off by default: ${def.id}`);
  if (def.seats !== undefined && (typeof def.seats !== 'boolean' || (def.seats && !def.licensed))) throw new Error(`only a licensed module lifts the limit of people: ${def.id}`);
  if (def.plans !== undefined && (!Array.isArray(def.plans) || !def.licensed || !def.plans.length
    || def.plans.some((p) => typeof p !== 'string' || !PLAN_ID.test(p)) || new Set(def.plans).size !== def.plans.length)) throw new Error(`only a licensed module has plans, each a distinct id: ${def.id}`);
  if (def.freePlan !== undefined && (typeof def.freePlan !== 'string' || !def.plans?.includes(def.freePlan))) throw new Error(`a module's free plan is one of its plans: ${def.id}`);
  if (def.countries !== undefined && (!Array.isArray(def.countries) || !def.countries.length || def.countries.some((c) => typeof c !== 'string' || !/^[A-Z]{2}$/.test(c)))) throw new Error(`a module's countries are ISO codes: ${def.id}`);
  const at = MODULES.findIndex((m) => m.id === def.id);
  const copy: ModuleDefinition = { id: def.id, caption: def.caption, defaultEnabled: def.defaultEnabled, objects: [...def.objects] };
  if (def.licensed) copy.licensed = true;
  if (def.seats) copy.seats = true;
  if (def.plans) copy.plans = [...def.plans];
  if (def.freePlan) copy.freePlan = def.freePlan;
  if (def.countries) copy.countries = [...def.countries];
  if (at >= 0) MODULES[at] = copy;
  else MODULES.push(copy);
}

/** The licensed modules among `ids` an organization gets without ordering (`freePlan`), with their plan. */
export function freePlansOf(ids: readonly string[], catalogue: readonly ModuleDefinition[]): { module: string; plan: string }[] {
  return catalogue.filter((m) => m.licensed && m.freePlan && ids.includes(m.id)).map((m) => ({ module: m.id, plan: m.freePlan! }));
}

/** The licensed modules whose license lifts a hosted instance's limit of people (`seats`). */
export function seatModules(catalogue: readonly ModuleDefinition[]): string[] {
  return catalogue.filter((m) => m.licensed && m.seats).map((m) => m.id);
}

/** What kind of organization the modules are set for at once (Organization settings -> Modules). */
export type OrganizationKind = 'company' | 'club';

/**
 * The modules a kind of organization starts with: a company records work time, absences and project time for
 * customers; an association (a club) shares dates and work with its members and records none of it (news, notes,
 * the shift plan for its helpers stay). Only the modules in `catalogue` are set; a company leaves the add-on
 * modules as they are, a club switches them off. Switching off keeps every record: switched on again, it is back.
 */
export function modulesForKind(kind: OrganizationKind, catalogue: readonly ModuleDefinition[]): ModuleSettings {
  const core = { workTime: true, absences: true, projectTime: true, customers: true, flows: true, reports: true, news: true };
  const out: ModuleSettings = {};
  for (const m of catalogue) {
    if (kind === 'company') {
      if (m.id in core) out[m.id] = true;
    } else {
      out[m.id] = CLUB_KEEPS.includes(m.id);
    }
  }
  return out;
}

/** An organization's stored kind (`organizations.settings.kind`); a company unless it chose "club". */
export function parseKind(value: unknown): OrganizationKind {
  return value === 'club' ? 'club' : 'company';
}

/**
 * Switching an organization's kind: the modules to store and what to remember. Becoming a club remembers the modules
 * as they were (`before`), so becoming a company again brings them back (the add-ons too), with the core's parts on.
 * A licensed module goes on only with a license (`licensed`); it can always go off.
 */
export function switchKind(
  to: OrganizationKind,
  from: { kind: OrganizationKind; modules: ModuleSettings; before: ModuleSettings | null },
  catalogue: readonly ModuleDefinition[],
  licensed: readonly string[],
): { modules: ModuleSettings; before: ModuleSettings | null } {
  const allowed = (set: ModuleSettings) => Object.fromEntries(Object.entries(set)
    .filter(([id, on]) => !on || !catalogue.find((m) => m.id === id)?.licensed || licensed.includes(id)));
  if (to === 'club') {
    const before = from.kind === 'club' ? from.before : { ...from.modules };
    return { modules: allowed({ ...from.modules, ...modulesForKind('club', catalogue) }), before };
  }
  const back: ModuleSettings = { ...from.modules, ...(from.before ?? {}), ...modulesForKind('company', catalogue) };
  // What the club kept but the company never chose (a module that came since, e.g. the library) takes its default again.
  const company = modulesForKind('company', catalogue);
  if (from.before) for (const id of CLUB_KEEPS) if (!(id in from.before) && !(id in company)) delete back[id];
  return { modules: allowed(back), before: null };
}

/** What a club keeps (everything else off); a licensed one (the member register, `club`) only with its license. */
export const CLUB_KEEPS: readonly string[] = ['news', 'events', 'library', 'website', 'lists', 'notes', 'roster', 'club'];

export type ModuleSettings = Record<string, boolean>;

/**
 * Every module's state for an organization's `settings.modules` value (anything else = defaults).
 * `licenses`: the ids of its valid licenses; a licensed module without one is off, whatever is stored.
 */
export function resolveModules(stored: unknown, licenses?: unknown, lapsed?: unknown): ModuleSettings {
  const chosen = stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {};
  const out: ModuleSettings = {};
  const held = Array.isArray(licenses) ? licenses : [];
  const ended = Array.isArray(lapsed) ? lapsed : [];
  for (const m of MODULES) {
    const on = typeof chosen[m.id] === 'boolean' ? (chosen[m.id] as boolean) : m.defaultEnabled;
    // A module whose license ended stays on, read only (readOnlyModules), until it is ordered or switched off.
    out[m.id] = on && (!m.licensed || held.includes(m.id) || ended.includes(m.id));
  }
  return out;
}

/**
 * The licensed modules switched on whose license (or trial) ended (`lapsed`: a license row whose last day passed)
 * and that hold no valid one: read only, so nothing entered is lost or hidden (withReadOnlyModules).
 */
export function readOnlyModules(stored: unknown, licenses?: unknown, lapsed?: unknown): string[] {
  const chosen = stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {};
  const held = Array.isArray(licenses) ? licenses : [];
  const ended = Array.isArray(lapsed) ? lapsed : [];
  return MODULES.filter((m) => {
    const on = typeof chosen[m.id] === 'boolean' ? (chosen[m.id] as boolean) : m.defaultEnabled;
    return on && m.licensed && !held.includes(m.id) && ended.includes(m.id);
  }).map((m) => m.id);
}

/** Validates a modules patch: known ids with boolean values. */
export function validateModules(body: unknown): { ok: true; modules: ModuleSettings } | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'invalid-modules' };
  const out: ModuleSettings = {};
  for (const [id, value] of Object.entries(body as Record<string, unknown>)) {
    if (!MODULES.some((m) => m.id === id)) return { ok: false, error: 'unknown-module' };
    if (typeof value !== 'boolean') return { ok: false, error: 'invalid-modules' };
    out[id] = value;
  }
  return { ok: true, modules: out };
}

/** The licensed modules a patch switches (on only with a license). */
export function licensedIn(patch: ModuleSettings): string[] {
  return Object.keys(patch).filter((id) => MODULES.some((m) => m.id === id && m.licensed));
}

/** Permission objects of the modules switched off. */
export function disabledObjects(modules: ModuleSettings): Set<string> {
  const out = new Set<string>();
  for (const m of MODULES) if (modules[m.id] === false) for (const o of m.objects) out.add(o);
  return out;
}

/**
 * `ids` with the read-only modules' objects seen only: every `edit` grant on them becomes `see` in its scope (so who
 * edited still sees what they saw), every write refuses.
 */
export function withReadOnlyModules(ids: Set<string>, readOnly: readonly string[]): Set<string> {
  if (readOnly.length === 0) return ids;
  const objects = new Set(MODULES.filter((m) => readOnly.includes(m.id)).flatMap((m) => m.objects));
  const out = new Set<string>();
  for (const id of ids) {
    const [object, action, scope] = id.split(':');
    if (objects.has(object) && action === 'edit') out.add(`${object}:see:${scope}`);
    else out.add(id);
  }
  return out;
}

/** `ids` without the permissions of switched-off modules. */
export function withoutDisabledModules(ids: Set<string>, modules: ModuleSettings): Set<string> {
  const off = disabledObjects(modules);
  if (off.size === 0) return ids;
  return new Set([...ids].filter((id) => !off.has(id.split(':')[0])));
}


