import { registerMembersPage } from './members-page';
import { registerBillableSource } from './billables.service';
import { registerBookingSource } from './bookings.service';
import { registerLedgerBooker, registerLedgerProvider } from './ledger.service';
import { registerPaymentTaker } from './payment-takers.service';
import { registerReturnableSource } from './returnables.service';
import { registerProjectBillingSource } from './project-billing.service';
import { registerVaultObjects } from './vault.service';
import { registerEsignSource } from './esign-sources';
import { registerHistorySource } from './history';
import { registerEventHandlers } from './core-events';
import { registerPlannedMinutes } from './work-time-model.service';
import { registerCalendarAnswers, registerCalendarPeople, registerCalendarItems } from './calendar-items';
import { registerEventAudiences } from './event-audiences';
import { registerListKeepers } from './list-keepers';
import { registerLibraryFolders } from './library';
import { registerWebsiteBlocks } from './website';
import { registerOwnDomainRule } from './own-domain';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Logger, type Provider, type Type } from '@nestjs/common';
import { registerModule, type ModuleDefinition } from '@apensum/shared/modules';
import { registerForm } from '@apensum/shared/fields';
import { registerModuleGrants, registerModuleRoles, registerPermissionObjects, type ModuleRole, type PermissionObject } from '@apensum/shared/permissions';
import { inPluginOrder, namespaceMismatch, pluginApiMismatch, type PluginName } from '@apensum/shared/pluginApi';
import type { ApiPlugin } from './plugin';
import { registerApiReport } from './report-sources';
import { registerTeamView } from './team-overview.controller';
import { registerPayrollItem } from './import-export.service';
import { registerAssistantHint, registerAssistantTool } from './assistant-tools';
import { registerFlowAssignees } from './flow-steps';
import { registerMoveSource } from './org-move-sources';
import { registerRestoreSource } from './backup-restore';
import { registerStaticDataTemplates } from './static-data-templates';

/**
 * Finds the plugins under <repo>/plugins/<id> (a folder with a package.json that has an `apensum`
 * manifest) and loads their API part. A plugin is installed by being there: the bundled ones are
 * in git, a private one is cloned or checked out into the folder (docs/PLUGINS.md). Loaded once,
 * when the app module is imported. A plugin that is there but not built stops the start: missing
 * pages would look like a bug, not like a missing plugin.
 */

export interface PluginManifest {
  id: string;
  /** The plugin API version it was built for (packages/shared/src/pluginApi.ts); must equal the core's. */
  apensumApi: number;
  /** Optional feature module the organization switches on or off (packages/shared/src/modules.ts). */
  module?: ModuleDefinition;
  /**
   * Permission objects the plugin adds to the catalogue (packages/shared/src/permissions.ts). Their
   * `permissions` rows and default grants come from the plugin's Liquibase changelog
   * (`changelog/db.changelog-master.xml`, run after the core's; docs/PLUGINS.md).
   */
  permissions?: PermissionObject[];
  /**
   * Roles the plugin brings for the people who work only in its module (packages/shared/src/permissions.ts,
   * `ModuleRole`; `module` is taken from `module.id`). Every organization gets its own copy with these grants (role-templates.ts).
   */
  roles?: Omit<ModuleRole, 'module'>[];
  /**
   * Default grants of the plugin's permission objects for the core's roles (`{ "hr": ["nav.x:see:all"] }`): every
   * organization's copy of the role gets them with its template (role-templates.ts), never a changelog.
   */
  grants?: Record<string, string[]>;
  /**
   * The plugin's static data lists (a JSON file relative to the plugin folder, the shape of the core's
   * apps/api/templates/static-data.json; their entity is the plugin's id or its module's): every organization gets them
   * as its own copy (static-data-templates.ts), never a changelog.
   */
  staticData?: string;
  /** Tables the plugin owns in public (introspected into its api/db/schema.ts, apps/api/scripts/plugin-schemas.mjs). */
  tables?: string[];
  /**
   * A Postgres schema the plugin owns with all its tables (created by its changelog), instead of
   * `tables` in public. Its name starts with the plugin's id.
   */
  dbSchema?: string;
  /**
   * Keeps names that do not start with the plugin's id (pluginApi.ts, namespaceMismatch). Only for a
   * plugin carved out of the core with its old names (expenses); a new plugin never sets it.
   */
  legacyNames?: boolean;
  /**
   * The plugins this one needs (their ids): it loads, migrates and seeds after them, and the start stops with a
   * clear message when one is not installed (pluginOrder in packages/shared/src/pluginApi.ts).
   */
  requires?: string[];
  /** Built API entry, relative to the plugin folder; its default export is an ApiPlugin. */
  api?: string;
  /** Web entry (TypeScript source, bundled by Vite; see apps/web/vite.config.ts). */
  web?: string;
}

/** apps/api/{src,dist} -> <repo>/plugins; APENSUM_PLUGINS_DIR overrides it. */
export function pluginsDir(env: NodeJS.ProcessEnv = process.env): string {
  return env.APENSUM_PLUGINS_DIR?.trim() || resolve(__dirname, '../../../plugins');
}

/**
 * The manifests of the plugin folders in `dir`, a plugin after those it requires and otherwise by id (pluginOrder;
 * throws when a required one is missing). Folders without one are skipped.
 */
export function readPluginManifests(dir: string): { dir: string; manifest: PluginManifest }[] {
  if (!existsSync(dir)) return [];
  const out: { dir: string; manifest: PluginManifest }[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const pkgFile = join(dir, entry.name, 'package.json');
    if (!existsSync(pkgFile)) continue;
    const manifest = (JSON.parse(readFileSync(pkgFile, 'utf8')) as { apensum?: PluginManifest }).apensum;
    if (!manifest) continue;
    if (typeof manifest.id !== 'string' || manifest.id !== entry.name) {
      throw new Error(`plugins/${entry.name}: apensum.id must be the folder name ("${entry.name}")`);
    }
    out.push({ dir: join(dir, entry.name), manifest });
  }
  return inPluginOrder(out);
}

export interface LoadedPlugins {
  ids: string[];
  /** The plugins' API parts, as they export them (PluginRegistrar registers what they declare). */
  plugins: ApiPlugin[];
  controllers: Type<unknown>[];
  providers: Provider[];
}

/** Every name a plugin adds to the core, for the namespace rule (packages/shared/src/pluginApi.ts). */
export function pluginNames(manifest: PluginManifest, plugin: ApiPlugin | undefined): PluginName[] {
  const names: PluginName[] = [];
  if (manifest.module) names.push({ kind: 'module', name: manifest.module.id });
  for (const o of manifest.permissions ?? []) names.push({ kind: 'permission object', name: o.id });
  for (const r of manifest.roles ?? []) names.push({ kind: 'role', name: r.name });
  for (const t of manifest.tables ?? []) names.push({ kind: 'table', name: t });
  // Tables in the plugin's own schema need no prefix: the schema is the namespace.
  if (manifest.dbSchema) names.push({ kind: 'database schema', name: manifest.dbSchema });
  for (const r of plugin?.reports ?? []) names.push({ kind: 'report', name: r.definition.id });
  for (const v of plugin?.teamViews ?? []) names.push({ kind: 'team view', name: v.kind });
  for (const p of plugin?.payroll ?? []) names.push({ kind: 'payroll item', name: p.key });
  for (const c of Object.keys(plugin?.documents ?? {})) names.push({ kind: 'document category', name: c });
  for (const a of Object.keys(plugin?.workflows?.actions ?? {})) names.push({ kind: 'workflow action', name: a });
  for (const t of Object.keys(plugin?.workflows?.sources ?? {})) names.push({ kind: 'workflow source table', name: t });
  for (const f of plugin?.forms ?? []) names.push({ kind: 'form', name: f.id });
  for (const t of plugin?.assistantTools ?? []) names.push({ kind: 'assistant tool', name: t.name });
  for (const b of plugin?.billables ?? []) names.push({ kind: 'billable kind', name: b.kind });
  for (const b of plugin?.bookings ?? []) names.push({ kind: 'booking source', name: b.key });
  for (const v of plugin?.vaultObjects ?? []) names.push({ kind: 'vault object kind', name: v.kind });
  for (const e of plugin?.esignSources ?? []) names.push({ kind: 'e-signature source', name: e.kind });
  for (const h of plugin?.historySources ?? []) names.push({ kind: 'history table', name: h.table });
  for (const b of plugin?.websiteBlocks ?? []) names.push({ kind: 'website block', name: b.id });
  for (const k of plugin?.basicDataKeys ?? []) names.push({ kind: 'basic data key', name: k });
  return names;
}

/** The modules of the plugins loaded at startup (AppModule) and their parts in the demo company (demo-company.ts). */
let DEMO_MODULES: { module: string | null; demoCompany?: ApiPlugin['demoCompany'] }[] = [];

export function loadedDemoModules(): readonly { module: string | null; demoCompany?: ApiPlugin['demoCompany'] }[] {
  return DEMO_MODULES;
}

/**
 * What a plugin's package.json adds to the catalogues: its permission objects, its module, its roles, its grants for
 * the core's roles and its static data lists. loadApiPlugins does it at the start; registerPluginManifests alone, for a
 * script that needs the templates without the plugins' code (cli/sync-templates.ts).
 */
function registerManifestParts(pluginDir: string, manifest: PluginManifest): void {
  if (manifest.permissions) registerPermissionObjects(manifest.permissions);
  if (manifest.module) registerModule(manifest.module);
  if (manifest.roles) registerModuleRoles(manifest.id, manifest.module?.id, (manifest.permissions ?? []).map((o) => o.id), manifest.roles);
  if (manifest.grants) registerModuleGrants(manifest.id, (manifest.permissions ?? []).map((o) => o.id), manifest.grants);
  if (manifest.staticData) {
    const file = join(pluginDir, manifest.staticData);
    if (!existsSync(file)) throw new Error(`Plugin ${manifest.id}: apensum.staticData ${manifest.staticData} is missing`);
    registerStaticDataTemplates(manifest.id, [manifest.id, ...(manifest.module ? [manifest.module.id] : [])], JSON.parse(readFileSync(file, 'utf8')));
  }
}

/** Registers the installed plugins' manifests (registerManifestParts) without loading their code. */
export function registerPluginManifests(dir = pluginsDir()): string[] {
  const ids: string[] = [];
  for (const { dir: pluginDir, manifest } of readPluginManifests(dir)) {
    registerManifestParts(pluginDir, manifest);
    ids.push(manifest.id);
  }
  return ids;
}

export function loadApiPlugins(dir = pluginsDir()): LoadedPlugins {
  const logger = new Logger('Plugins');
  const loaded: LoadedPlugins = { ids: [], plugins: [], controllers: [], providers: [] };
  DEMO_MODULES = [];
  const manifests = readPluginManifests(dir);
  // The plugins others require (accounting): their part moves with every organization (org-move-sources.ts).
  const required = new Set(manifests.flatMap((m) => m.manifest.requires ?? []));
  for (const { dir: pluginDir, manifest } of manifests) {
    const mismatch = pluginApiMismatch(manifest.id, manifest.apensumApi);
    if (mismatch) throw new Error(mismatch);
    if (manifest.dbSchema !== undefined && (manifest.tables?.length ?? 0) > 0) {
      throw new Error(`Plugin ${manifest.id}: use either apensum.tables (in public) or apensum.dbSchema (its own schema), not both`);
    }
    if (manifest.dbSchema !== undefined && (typeof manifest.dbSchema !== 'string' || !/^[a-z][a-z0-9_]*$/.test(manifest.dbSchema) || manifest.dbSchema === 'public')) {
      throw new Error(`Plugin ${manifest.id}: apensum.dbSchema must be a lowercase Postgres schema name other than public`);
    }
    let plugin: ApiPlugin | undefined;
    if (manifest.api) {
      const entry = join(pluginDir, manifest.api);
      if (!existsSync(entry)) throw new Error(`Plugin ${manifest.id} is not built (${entry} is missing): run npm run build --workspace=@apensum/api`);
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      plugin = (require(entry) as { default?: ApiPlugin }).default;
      if (!plugin || plugin.id !== manifest.id) throw new Error(`Plugin ${manifest.id}: ${manifest.api} must export default defineApiPlugin({ id: '${manifest.id}', ... })`);
    }
    // Checked before anything of it is registered: a plugin with foreign names does not start.
    const names = namespaceMismatch(manifest.id, pluginNames(manifest, plugin), manifest.legacyNames);
    if (names) throw new Error(names);
    registerManifestParts(pluginDir, manifest);
    if (plugin) {
      loaded.plugins.push(plugin);
      loaded.controllers.push(...(plugin.controllers ?? []));
      loaded.providers.push(...(plugin.providers ?? []));
      for (const report of plugin.reports ?? []) registerApiReport(report);
      for (const view of plugin.teamViews ?? []) registerTeamView(view);
      for (const item of plugin.payroll ?? []) registerPayrollItem(item);
      if (plugin.plannedMinutes) registerPlannedMinutes(plugin.plannedMinutes);
      if (plugin.libraryFolders) registerLibraryFolders(manifest.module?.id ?? manifest.id, plugin.libraryFolders);
      if (plugin.websiteBlocks) registerWebsiteBlocks(manifest.module?.id ?? manifest.id, plugin.websiteBlocks);
      if (plugin.membersPage) registerMembersPage(manifest.module?.id ?? manifest.id);
      if (plugin.ownDomain) registerOwnDomainRule(manifest.module?.id ?? manifest.id, plugin.ownDomain);
      if (plugin.calendarItems) registerCalendarItems(manifest.module?.id ?? manifest.id, plugin.calendarItems);
      if (plugin.calendarAnswers) registerCalendarAnswers(manifest.module?.id ?? manifest.id, plugin.calendarAnswers);
      if (plugin.calendarPeople) registerCalendarPeople(manifest.module?.id ?? manifest.id, plugin.calendarPeople);
      if (plugin.eventAudiences) registerEventAudiences(manifest.module?.id ?? manifest.id, plugin.eventAudiences);
      if (plugin.listKeepers) registerListKeepers(manifest.module?.id ?? manifest.id, plugin.listKeepers);
      for (const source of plugin.billables ?? []) registerBillableSource(source);
      for (const source of plugin.bookings ?? []) registerBookingSource({ ...source, module: source.module ?? manifest.module?.id ?? manifest.id });
      if (plugin.ledger) registerLedgerProvider(plugin.ledger, manifest.id, manifest.module?.objects ?? []);
      if (plugin.ledgerBooker) registerLedgerBooker(manifest.module?.id ?? manifest.id, plugin.ledgerBooker);
      if (plugin.paymentTaker) registerPaymentTaker(manifest.module?.id ?? manifest.id, plugin.paymentTaker);
      for (const source of plugin.returnables ?? []) registerReturnableSource({ ...source, module: source.module ?? manifest.module?.id ?? manifest.id });
      if (plugin.projectBilling) registerProjectBillingSource(plugin.projectBilling);
      for (const source of plugin.vaultObjects ?? []) registerVaultObjects(source);
      for (const source of plugin.esignSources ?? []) registerEsignSource(source);
      for (const source of plugin.historySources ?? []) registerHistorySource({ ...source, module: source.module ?? manifest.module?.id ?? manifest.id });
      if (plugin.coreEvents) registerEventHandlers(manifest.id, manifest.module?.id ?? manifest.id, plugin.coreEvents);
      for (const form of plugin.forms ?? []) registerForm(form);
      for (const tool of plugin.assistantTools ?? []) registerAssistantTool(tool);
      if (plugin.assistantHint) registerAssistantHint(`${manifest.id}_`, plugin.assistantHint);
      if (plugin.flowAssignees) registerFlowAssignees(plugin.flowAssignees);
      if (plugin.move) {
        // Its schema's tables, or (in schema public) those its manifest lists (`apensum.tables`).
        if (!manifest.dbSchema && !manifest.tables?.length) throw new Error(`Plugin ${manifest.id}: move needs apensum.dbSchema or apensum.tables`);
        registerMoveSource({
          ...plugin.move, id: manifest.id, module: manifest.module?.id ?? manifest.id,
          schema: manifest.dbSchema ?? 'public', ...(manifest.dbSchema ? {} : { tables: manifest.tables }),
          objects: plugin.move.objects ?? manifest.module?.objects ?? (manifest.permissions ?? []).map((o) => o.id),
          // Required by other plugins (accounting): always there, reached through its own module or the modules that require it.
          always: (!manifest.module && !manifest.permissions?.length) || required.has(manifest.id), requires: manifest.requires ?? [],
        });
      }
      if (plugin.restore) {
        if (!manifest.dbSchema) throw new Error(`Plugin ${manifest.id}: restore needs apensum.dbSchema (its tables in a schema of its own)`);
        registerRestoreSource(manifest.id, manifest.module?.id ?? manifest.id, manifest.dbSchema, plugin.restore);
      }
      // Its module, if it has one (a plugin without, such as the website's chatbot, is no module to license or switch on).
      DEMO_MODULES.push({ module: manifest.module?.id ?? null, demoCompany: plugin.demoCompany });
    }
    loaded.ids.push(manifest.id);
  }
  if (loaded.ids.length) logger.log(`Loaded plugins: ${loaded.ids.join(', ')}`);
  return loaded;
}
