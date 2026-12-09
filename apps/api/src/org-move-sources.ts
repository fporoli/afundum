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
   * or `users` / `documents` for the core's. An id whose row did not move is left out (an array) or set to null.
   */
  refs?: Record<string, string>;
  /**
   * JSON columns holding ids: `table.column` -> the value with its ids mapped; `id(table, old)` gives the new id of a
   * row of the module's table (or of `users`, `documents`), null when it did not move.
   */
  json?: Record<string, (value: unknown, id: (table: string, old: string) => string | null) => unknown>;
  /**
   * Sealed values (sealed.ts): `table.column` -> the record a row's value is bound to. The export opens them, the
   * import seals them again for the new organization and row.
   */
  sealed?: Record<string, (row: Record<string, unknown>, orgId: string) => { table: string; id: string }>;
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
}

const SOURCES = new Map<string, MoveSource>();

export function registerMoveSource(source: MoveSource): void {
  SOURCES.set(source.id, source);
}

export function moveSources(): MoveSource[] {
  return [...SOURCES.values()];
}

/** For tests. */
export function clearMoveSources(): void {
  SOURCES.clear();
}
