import { randomUUID } from 'node:crypto';
import { MoveRefusal } from './org-move';

/**
 * What modules move with an organization (`ApiPlugin.move`, docs/PLUGINS.md "Moving an organization"): the core moves
 * every table of a module's own schema (`apensum.dbSchema`) and finds the references through the foreign keys; a module
 * says only what no foreign key says.
 */

/** A module's part in moving an organization (org-move.service.ts). */
export interface ApiPluginMove {
  /**
   * The permission objects its tables are seen and edited with, when not all of its module's are (a page that only
   * shows, like hr's dashboard, holds nothing of its own): who moves it must reach all of each.
   */
  objects?: readonly string[];
  /**
   * Tables of its schema that stay behind, e.g. personal links' hashes, which only this installation's addresses serve
   * (and which are unique across organizations).
   */
  skip?: string[];
  /**
   * Tables the module fills by itself on first use (default categories, accounts, its settings row): the target may hold
   * them already, and the import replaces them. Every other table must be empty there.
   */
  starters?: string[];
  /**
   * Ids no foreign key names: `table.column` (a `uuid` or `uuid[]` column) -> the table of its schema they point to,
   * `users` / `documents` for the core's, or `schema.table` for another moving part's (`public.customers`). An id whose
   * row did not move is left out (an array) or set to null.
   */
  refs?: Record<string, string>;
  /**
   * Columns holding ids (JSON, or text built from an id): `table.column` -> the value with its ids mapped; `id(table, old)`
   * gives the new id of a row of the module's table (or of `users`, `teams`, `documents`, or another moving part's `schema.table`),
   * null when it did not move; `row` is the row as the target gets it (its new id, its references mapped).
   */
  json?: Record<string, (value: unknown, id: (table: string, old: string) => string | null, row: Record<string, unknown>) => unknown>;
  /**
   * Sealed values (sealed.ts): `table.column` -> the record a row's value is bound to. The export opens them, the
   * import seals them again for the new organization and row.
   */
  sealed?: Record<string, (row: Record<string, unknown>, orgId: string) => { table: string; id: string }>;
  /**
   * Its tables without `organization_id`: `table` -> the column naming the row they belong to (in a table that has it,
   * e.g. `template_files: 'template_id'`); they move with those rows.
   */
  scopedVia?: Record<string, string>;
  /**
   * `table` -> a column: its rows move only where that column is empty (`lists: 'owner_user_id'`: a person's private
   * lists stay, they are nobody else's to export); rows naming one that stays by a NOT NULL reference stay with it.
   */
  onlyWhereNull?: Record<string, string>;
  /**
   * The organization's static data lists its rows name by key (`entity.enum_name`, e.g. `absences.absence_type`): they
   * come along and replace the target's (values, translations, description), as its rows are new there.
   */
  staticData?: readonly string[];
  /**
   * Keys of `organizations.settings` its records are counted or booked by (the work-time rules, a module's accounting):
   * they come along and replace the target's.
   */
  settings?: readonly string[];
  /**
   * Of those keys, the ones holding ids (`hr: exitSteps' departments`): key -> the value with its ids mapped, as `json`.
   */
  settingsJson?: Record<string, (value: unknown, id: (table: string, old: string) => string | null) => unknown>;
}

/**
 * The personnel file is no module: it is always there, so its part (`core.personnelFile`) moves under this name, on in
 * every organization.
 */
export const PERSONNEL_FILE_PART = 'personnelFile';

export interface MoveSource extends ApiPluginMove {
  /** The plugin. */
  id: string;
  /** Its module (on, and licensed, in both organizations). */
  module: string;
  /** Its database schema. */
  schema: string;
  /** Its module's permission objects: who moves it must reach all of each (see to export, edit to import). */
  objects: readonly string[];
  /** Only these tables of its schema (the core's parts, a module's in schema public: `apensum.tables`); else every table of it. */
  tables?: readonly string[];
  /**
   * A plugin with no module of its own (accounting, which keeps the books for the modules that book): its part moves
   * with every organization, and who moves it must reach all of each module whose plugin requires it (`requires`).
   */
  always?: boolean;
  /** The plugins it requires (its manifest's `requires`). */
  requires?: readonly string[];
  /**
   * Of a part that is always there: the objects to reach per module (its own module's and each requiring module's);
   * only those of the modules on in the organization count (moveSources sets it).
   */
  objectsOf?: Readonly<Record<string, readonly string[]>>;
}

/**
 * The core's own parts that move (schema public): customers with their contacts, notes and documents, projects with
 * their subprojects and teams; people's work time (with the employment that gives their holidays and reporting lines:
 * departments, locations, assignments), absences and project times. Flows and the history stay (docs/dev/FEATURES.md).
 */
export const CORE_MOVE_SOURCES: readonly MoveSource[] = [
  {
    id: 'core.customers', module: 'customers', schema: 'public', objects: ['nav.customers'],
    tables: ['customers', 'customer_contacts', 'customer_notes', 'customer_documents'],
  },
  {
    id: 'core.projects', module: 'projectTime', schema: 'public', objects: ['nav.management'],
    tables: ['projects', 'subprojects'], json: { 'projects.team_ids': (v, id) => moveTeams('projects', v, id) },
  },
  {
    id: 'core.workTime', module: 'workTime', schema: 'public',
    objects: ['nav.workTime', 'nav.timesheet', 'nav.balances', 'section.workTime.schedule', 'section.people.employment'],
    tables: [
      'locations', 'org_holidays', 'departments', 'employee_assignments', 'work_schedules', 'work_times', 'work_time_months',
      'timesheet_periods', 'timesheet_documents', 'balance_adjustments', 'balance_years', 'vacation_entitlements',
    ],
    // What parseWorkTimeSettings (work-time-model.service.ts) and the vacation rules read.
    settings: [
      'fullTimeWeeklyMinutes', 'holidayRegion', 'vacation', 'vacationDaysPerYear', 'overtimeAlertMinutes', 'undertimeAlertMinutes',
      'balancesStartDate', 'legalMaxWeeklyMinutes', 'legalOvertimeYearLimitMinutes', 'homeOffice', 'simplifiedRecording',
      'holidayEveMinutes', 'holidayEveExcluded',
    ],
  },
  {
    id: 'core.absences', module: 'absences', schema: 'public', objects: ['nav.absences'], tables: ['absences', 'absence_blocks'],
    staticData: ['absences.absence_type'],
    // The salary continuation in sickness its absences are counted by (incapacity.service.ts).
    settings: ['incapacity'],
  },
  {
    id: 'core.projectTimes', module: 'projectTime', schema: 'public', objects: ['nav.time', 'nav.projectTimesheet'],
    tables: ['project_times', 'project_time_periods'], settings: ['projectTimeToleranceMinutes'],
  },
  {
    // The shared lists with their entries, photos, stocktakings and interests; a person's private lists stay.
    id: 'core.lists', module: 'lists', schema: 'public', objects: ['nav.lists'],
    tables: ['lists', 'list_entries', 'list_counts', 'list_entry_interests'],
    onlyWhereNull: { lists: 'owner_user_id' },
    json: {
      'lists.department_ids': (v, id) => moveListDepartments(v, id),
      'list_entries.stock': (v, id) => moveEntryStock(v, id),
      'list_counts.lines': (v, id) => moveCountLines(v, id),
    },
  },
  {
    // Termine with their teams, the modules' audiences (a club's Gruppen) and the answers given.
    id: 'core.events', module: 'events', schema: 'public', objects: ['nav.events'],
    tables: ['events', 'event_responses', 'event_guest_responses', 'event_signups'],
    scopedVia: { event_responses: 'event_id', event_guest_responses: 'event_id' },
    json: {
      'events.series_id': (v, id) => moveSeriesId(v, id),
      'events.team_ids': (v, id) => moveTeams('events', v, id),
      'events.audience_refs': (v, id) => (Array.isArray(v) ? v.map((ref) => moveModuleRef(ref, id)) : v),
      'event_guest_responses.person_ref': (v, id) => moveModuleRef(v, id),
    },
  },
  {
    // HR's personnel file with its categories; a confidential document (end to end) stays behind with its entry.
    id: 'core.personnelFile', module: PERSONNEL_FILE_PART, schema: 'public', objects: ['section.people.documents'],
    tables: ['personnel_documents'], staticData: ['personnel.document_category'],
  },
];

type IdOf = (table: string, old: string) => string | null;
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * A shared list's departments (`lists.department_ids`, no foreign key): those that moved; a list limited to departments
 * none of which moved is refused, as it would show to everyone.
 */
export function moveListDepartments(value: unknown, id: IdOf): unknown {
  if (!Array.isArray(value) || value.length === 0) return value;
  const mapped = value.map((d) => (typeof d === 'string' ? id('public.departments', d) : null)).filter((d): d is string => !!d);
  if (!mapped.length) throw new MoveRefusal('move-reference-missing', { table: 'public.lists', columns: ['department_ids'] });
  return mapped;
}

/**
 * The teams a project or a date names (`team_ids`, no foreign key): every one must have come along, else the import is
 * refused, as without its teams it would be open to everyone.
 */
export function moveTeams(table: string, value: unknown, id: IdOf): unknown {
  if (!Array.isArray(value)) return value;
  return value.map((team) => {
    const to = typeof team === 'string' ? id('teams', team) : null;
    if (!to) throw new MoveRefusal('move-reference-missing', { table: `public.${table}`, columns: ['team_ids'] });
    return to;
  });
}

/** An entry's stock (`list_entries.stock`): who keeps it (a person, or someone a module knows, `club:<id>`) and who counted it. */
export function moveEntryStock(value: unknown, id: IdOf): unknown {
  if (!isObject(value)) return value;
  const out: Record<string, unknown> = { ...value };
  if (typeof out.keeperUserId === 'string') {
    const keeper = id('users', out.keeperUserId);
    if (keeper) out.keeperUserId = keeper;
    else delete out.keeperUserId;
  }
  if (typeof out.keeperRef === 'string') {
    const [module, old] = out.keeperRef.split(':');
    const keeper = module === 'club' && old ? id('club.persons', old) : null;
    if (keeper) out.keeperRef = `club:${keeper}`;
    else delete out.keeperRef; // keeperName, the name as it was, stays
  }
  if (typeof out.countedBy === 'string') {
    const by = id('users', out.countedBy);
    if (by) out.countedBy = by;
    else delete out.countedBy;
  }
  return out;
}

/** A stocktaking's lines (`list_counts.lines`, by entry id): the entries that moved, who counted each. */
export function moveCountLines(value: unknown, id: IdOf): unknown {
  if (!isObject(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [entry, line] of Object.entries(value)) {
    const to = id('public.list_entries', entry);
    if (!to) continue;
    out[to] = isObject(line) ? { ...line, by: typeof line.by === 'string' ? id('users', line.by) : null } : line;
  }
  return out;
}

/**
 * A module's audience or person a date names (`<module>:<kind>:<id>`, event-audiences.ts): the id is a row of the
 * module's table `<kind>s` (`club:group:<id>` -> `club.groups`); one that did not move keeps its old id, naming nothing.
 */
export function moveModuleRef(value: unknown, id: IdOf): unknown {
  if (typeof value !== 'string') return value;
  const m = /^([a-z][a-z0-9]*):([a-z]+):([0-9a-f-]{36})$/i.exec(value);
  if (!m) return value;
  const to = id(`${m[1]}.${m[2]}s`, m[3]);
  return to ? `${m[1]}:${m[2]}:${to}` : value;
}

/** A date series' id (`events.series_id`, the same for each of its dates, no row of its own): a new one per import. */
const series = new WeakMap<IdOf, Map<string, string>>();
export function moveSeriesId(value: unknown, id: IdOf): unknown {
  if (typeof value !== 'string') return value;
  let m = series.get(id);
  if (!m) series.set(id, (m = new Map()));
  if (!m.has(value)) m.set(value, randomUUID());
  return m.get(value);
}

const SOURCES = new Map<string, MoveSource>();

export function registerMoveSource(source: MoveSource): void {
  SOURCES.set(source.id, source);
}

/**
 * The core's parts, then the modules'. A part that is always there (the books) is also reached through the modules
 * that require it: its rows are theirs too (the books hold what each module booked), so each such module's objects
 * count beside its own module's, of the modules on in the organization (`objectsOf`).
 */
export function moveSources(): MoveSource[] {
  const modules = [...SOURCES.values()];
  return [...CORE_MOVE_SOURCES, ...modules.map((s) => {
    if (!s.always) return s;
    const requirers = modules.filter((m) => m.requires?.includes(s.id));
    const objectsOf: Record<string, readonly string[]> = Object.fromEntries(requirers.map((m) => [m.module, m.objects]));
    if (s.objects.length) objectsOf[s.module] = s.objects;
    return { ...s, objects: [...new Set(Object.values(objectsOf).flat())], objectsOf };
  })];
}

/** For tests. */
export function clearMoveSources(): void {
  SOURCES.clear();
}
