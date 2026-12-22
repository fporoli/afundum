import PLUGINS, { manifests as PLUGIN_MANIFESTS, permissions as PLUGIN_PERMISSIONS } from 'virtual:apensum-plugins';
import type { EncryptedField } from './encryption';
import { namespaceMismatch, type PluginName } from '@apensum/shared/pluginApi';
import { registerPermissionObjects } from '@apensum/shared/permissions';
import { registerReport } from '@apensum/shared/reports';
import { DICTIONARIES, type Locale } from './dictionaries';
import { INFORMAL } from './dictionariesInformal';
import { CORE_WORKFLOW_KINDS } from './coreWorkflowKinds';
import { registerProjectActions } from './ProjectActions';
import { registerLedgerViews } from './LedgerViews';
import { registerCustomerCards, registerCustomerTabs } from './CustomerCards';
import { registerHomeCards } from './HomeCards';
import { registerStepActions } from './StepActions';
import { registerNavColor } from './colorful';
import type { NavAdoption } from './navigation';
import { sectionModules } from './orgSettingsModules';
import type { PluginCustomerCard, PluginDocumentCategory, PluginTeamView, PluginNavGroup, PluginPage, PluginProjectAction, PluginProjectDialog, PluginPublicRoute, PluginSettingsSection, PluginStepAction, PluginWorkflowKind, WebPlugin } from './plugin';

/**
 * The web parts of the installed plugins (plugins/<id>, found by vite.config.ts at build time) and
 * what they add, collected once. Their texts join the dictionaries here, before anything renders.
 */
export const WEB_PLUGINS: readonly WebPlugin[] = PLUGINS;

/** Every name a plugin's web part adds, for the namespace rule (the API part checks its own). */
export function webPluginNames(plugin: WebPlugin): PluginName[] {
  return [
    ...(plugin.pages ?? []).map((p) => ({ kind: 'page', name: p.section })),
    ...(plugin.navGroups ?? []).map((g) => ({ kind: 'nav group', name: g.id })),
    ...(plugin.documentCategories ?? []).map((c) => ({ kind: 'document category', name: c.category })),
    ...(plugin.teamViews ?? []).map((v) => ({ kind: 'team view', name: v.kind })),
    ...(plugin.reports ?? []).map((r) => ({ kind: 'report', name: r.definition.id })),
    ...(plugin.workflowKinds ?? []).map((k) => ({ kind: 'workflow record field', name: k.recordField })),
    ...(plugin.stepActions ?? []).map((a) => ({ kind: 'step action', name: a.id })),
  ];
}

for (const plugin of WEB_PLUGINS) {
  const legacy = PLUGIN_MANIFESTS.find((m) => m.id === plugin.id)?.legacyNames;
  const mismatch = namespaceMismatch(plugin.id, webPluginNames(plugin), legacy);
  if (mismatch) throw new Error(mismatch);
}

export function mergePluginTexts(
  plugins: readonly WebPlugin[], dictionaries: Record<Locale, Record<string, string>>, informal: Partial<Record<Locale, Record<string, string>>> = {},
): void {
  for (const plugin of plugins) {
    for (const [locale, texts] of Object.entries(plugin.texts ?? {}) as [Locale, Record<string, string>][]) {
      if (dictionaries[locale]) Object.assign(dictionaries[locale], texts);
    }
    // Their informal texts (`informalTexts`) join the informal overlay (dictionariesInformal.ts).
    for (const [locale, texts] of Object.entries(plugin.informalTexts ?? {}) as [Locale, Record<string, string>][]) {
      informal[locale] = Object.assign(informal[locale] ?? {}, texts);
    }
    for (const report of plugin.reports ?? []) {
      for (const [locale, texts] of Object.entries(report.texts ?? {}) as [Locale, Record<string, string>][]) {
        if (dictionaries[locale]) Object.assign(dictionaries[locale], texts);
      }
    }
  }
}

mergePluginTexts(WEB_PLUGINS, DICTIONARIES, INFORMAL);
// The plugins' permission objects join the catalogue (roles editor, what owners hand out) as the API's do.
registerPermissionObjects(PLUGIN_PERMISSIONS);
// Their reports join the Reports page's tabs (the API registers the same definitions with their rows).
for (const report of WEB_PLUGINS.flatMap((p) => p.reports ?? [])) registerReport(report.definition);

export const PLUGIN_PAGES: readonly PluginPage[] = WEB_PLUGINS.flatMap((p) => p.pages ?? []);
for (const page of PLUGIN_PAGES) if (page.nav?.color) registerNavColor(page.section, page.nav.color);
export const PLUGIN_NAV_GROUPS: readonly PluginNavGroup[] = WEB_PLUGINS.flatMap((p) => p.navGroups ?? []);
export const PLUGIN_ORG_SETTINGS: readonly PluginSettingsSection[] = WEB_PLUGINS.flatMap((p) => p.orgSettings ?? []);
/** A plugin's module (its manifest's `apensum.module.id`), or null when it has none (always there). */
const moduleOf = (plugin: WebPlugin): string | null => PLUGIN_MANIFESTS.find((m) => m.id === plugin.id)?.module ?? null;
/** The module of each plugin page whose plugin has one (the menu's editor leaves out the pages of modules that are off). */
export const PLUGIN_PAGE_MODULES: Readonly<Record<string, string>> = Object.fromEntries(WEB_PLUGINS.flatMap((p) => {
  const module = moduleOf(p);
  return module ? (p.pages ?? []).map((page) => [page.section, module] as const) : [];
}));
/** The core's pages the plugins' groups take in while their module is on (PluginNavGroup.adopts, navigation.ts adoptPages). */
export const PLUGIN_NAV_ADOPTIONS: readonly NavAdoption[] = WEB_PLUGINS.flatMap((p) => {
  const module = moduleOf(p);
  return module ? (p.navGroups ?? []).flatMap((g) => (g.adopts ?? []).map((a) => ({ group: g.id, module, section: a.section, after: a.after }))) : [];
});
/** Which sections of Organization settings show for which modules (orgSettingsModules.ts). */
export const ORG_SECTION_MODULES = sectionModules(WEB_PLUGINS.map((p) => ({
  module: moduleOf(p), sections: (p.orgSettings ?? []).map((s) => s.id), uses: p.usesOrgSettings ?? [],
})));
export const PLUGIN_PROJECT_DIALOGS: readonly PluginProjectDialog[] = WEB_PLUGINS.flatMap((p) => p.projectDialog ?? []);
export const PLUGIN_PROJECT_ACTIONS: readonly PluginProjectAction[] = WEB_PLUGINS.flatMap((p) => p.projectActions ?? []);
registerProjectActions(PLUGIN_PROJECT_ACTIONS);
// The books' views, of the one plugin that keeps them (docs/PLUGINS.md "Ledger").
for (const p of WEB_PLUGINS) if (p.ledgerViews) registerLedgerViews(p.ledgerViews, p.id);
export const PLUGIN_CUSTOMER_CARDS: readonly PluginCustomerCard[] = WEB_PLUGINS.flatMap((p) => p.customerCards ?? []);
registerCustomerCards(PLUGIN_CUSTOMER_CARDS);
registerCustomerTabs(WEB_PLUGINS.flatMap((p) => p.customerTabs ?? []), WEB_PLUGINS.flatMap((p) => p.customerFiles ?? []));
registerHomeCards(WEB_PLUGINS.flatMap((p) => p.homeCards ?? []));
export const PLUGIN_STEP_ACTIONS: readonly PluginStepAction[] = WEB_PLUGINS.flatMap((p) => p.stepActions ?? []);
registerStepActions(PLUGIN_STEP_ACTIONS);
export const PLUGIN_PUBLIC_ROUTES: readonly PluginPublicRoute[] = WEB_PLUGINS.flatMap((p) => p.publicRoutes ?? []);
/** The routes that are a website's members' page (PluginPublicRoute.siteHome), with their plugin's module. */
export const PLUGIN_SITE_HOMES: readonly { module: string; siteHome: (slug: string) => string }[] = WEB_PLUGINS.flatMap((p) => {
  const module = moduleOf(p) ?? p.id;
  return (p.publicRoutes ?? []).flatMap((r) => (r.siteHome ? [{ module, siteHome: r.siteHome }] : []));
});
/**
 * The flow kinds the Flows page shows with their own record, label and review dialog: the core's that work like a
 * plugin's (a change of personal data, coreWorkflowKinds.tsx) and the plugins'.
 */
export const PLUGIN_WORKFLOW_KINDS: readonly PluginWorkflowKind[] = [...CORE_WORKFLOW_KINDS, ...WEB_PLUGINS.flatMap((p) => p.workflowKinds ?? [])];
export const PLUGIN_TEAM_VIEWS: readonly PluginTeamView[] = WEB_PLUGINS.flatMap((p) => p.teamViews ?? []);
export const PLUGIN_DOCUMENT_CATEGORIES: readonly PluginDocumentCategory[] = WEB_PLUGINS.flatMap((p) => p.documentCategories ?? []);
/** Who holds one of these sees the Booking export page (the plugins' `bookingObjects`). */
export const PLUGIN_BOOKING_OBJECTS: readonly string[] = [...new Set(WEB_PLUGINS.flatMap((p) => p.bookingObjects ?? []))];
export const PLUGIN_NOTIFICATION_SECTIONS: Readonly<Record<string, string>> = Object.assign({}, ...WEB_PLUGINS.map((p) => p.notificationSections ?? {}));
export const PLUGIN_ENCRYPTED_FIELDS: readonly EncryptedField[] = WEB_PLUGINS.flatMap((p) => p.encryptedFields ?? []);
export const PLUGIN_NOTIFICATION_PAGES: Readonly<Record<string, (id: string) => string>> = Object.assign({}, ...WEB_PLUGINS.map((p) => p.notificationPages ?? {}));
