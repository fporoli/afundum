/**
 * What modules move with an organization (`ApiPlugin.move`, docs/PLUGINS.md "Moving an organization"): the core moves
 * every table of a module's own schema (`apensum.dbSchema`) and finds the references through the foreign keys; a module
 * says only what no foreign key says.
 */

/** A module's part in moving an organization (org-move.service.ts). */
export interface ApiPluginMove {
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
   * gives the new id of a row of the module's table (or of `users`, `documents`, or another moving part's `schema.table`),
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
}

export interface MoveSource extends ApiPluginMove {
  /** The plugin. */
  id: string;
  /** Its module (on, and licensed, in both organizations). */
  module: string;
  /** Its database schema. */
  schema: string;
  /** Its module's permission objects: who moves it must reach all of each (see to export, edit to import). */
  objects: readonly string[];
  /** Only these tables of its schema (the core's parts in schema public); else every table of it. */
  tables?: readonly string[];
  /**
   * Keys of `organizations.settings` its records are counted by (the work-time rules): they come along and replace the
   * target's.
   */
  settings?: readonly string[];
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
    tables: ['projects', 'subprojects', 'project_teams'], scopedVia: { project_teams: 'project_id' },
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
  { id: 'core.absences', module: 'absences', schema: 'public', objects: ['nav.absences'], tables: ['absences', 'absence_blocks'] },
  {
    id: 'core.projectTimes', module: 'projectTime', schema: 'public', objects: ['nav.time', 'nav.projectTimesheet'],
    tables: ['project_times', 'project_time_periods'], settings: ['projectTimeToleranceMinutes'],
  },
];

const SOURCES = new Map<string, MoveSource>();

export function registerMoveSource(source: MoveSource): void {
  SOURCES.set(source.id, source);
}

/** The core's parts, then the modules'. */
export function moveSources(): MoveSource[] {
  return [...CORE_MOVE_SOURCES, ...SOURCES.values()];
}

/** For tests. */
export function clearMoveSources(): void {
  SOURCES.clear();
}
