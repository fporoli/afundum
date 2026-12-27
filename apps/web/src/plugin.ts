/**
 * The web app's plugin contract (`@apensum/web/plugin`): what a plugin's web part
 * (plugins/<id>/web, entry = package.json `apensum.web`) may use from the core, and the shape its
 * default export has. A plugin imports the core only from here; plugins.ts registers what the
 * plugins declare, App.tsx, main.tsx and OrganizationSettings.tsx show it. docs/PLUGINS.md.
 */
import type { ComponentType, ReactNode } from 'react';
import type { EncryptedField } from './encryption';
import type { HomeSlot } from '@apensum/shared/homeLayout';
import type { ReportDefinition } from '@apensum/shared/reports';
import type { Locale, TFunction } from './i18n';
import type { ClubPlace } from './navigation';
import type { LedgerViews } from './LedgerViews';

export interface PluginRoles {
  isAdmin: boolean;
  isManager: boolean;
  isHr: boolean;
  isBillingAdmin: boolean;
}

export interface PluginPageContext {
  orgId: string;
  userId: string;
  authHeaders: () => Promise<Record<string, string>>;
  /** Permission ids the caller holds in this organization; null until loaded (or offline). */
  permissions: Set<string> | null;
  roles: PluginRoles;
  /** Opens another page by its section id (core or plugin). */
  navigate: (section: string) => void;
}

/** A quick action on the Home page that opens the page (e.g. "Add expense"). */
export interface PageHomeAction {
  /** i18n key of the button text. */
  label: string;
  icon: ReactNode;
  /** The quick action it follows ('time', 'absences', 'timesheet' or another page's section); at the end when unset. */
  after?: string;
}

/** What a navbar count (`PageNav.badge`) is loaded with. */
export interface PluginBadgeContext<R extends PluginRoles = PluginRoles> {
  orgId: string;
  authHeaders: () => Promise<Record<string, string>>;
  permissions: Set<string> | null;
  roles: R;
}

/** A page's navbar entry. */
export interface PageNav<R extends PluginRoles = PluginRoles> {
  /** A core group ('myWork', 'projectTracking', 'organization', 'administration', 'personal') or one of navGroups. */
  group: string;
  /** i18n key of the label. */
  label: string;
  icon?: ReactNode;
  /** The icon's color in the colorful look (e.g. '#eab308'); else one picked by the section's name. */
  color?: string;
  /** At the end of its group, behind every other entry (the core's and the plugins'). */
  last?: boolean;
  /** The entry (section) it follows in its group, or among its parent's sub-entries; at the end when unknown. */
  after?: string;
  /** Shows it as a sub-entry of another page's entry (that page's section), e.g. Users -> Invitations. */
  parent?: string;
  /** Shown while the caller may open one of its sub-entries, even when not the page itself. */
  showForChildren?: boolean;
  /**
   * For someone who holds the page's object only for themselves (scope `own`): another place and label, e.g. an
   * employee's own dashboard as "My dashboard" under My Data, while managers and HR keep it where it is.
   */
  ownOnly?: { parent?: string; label?: string; after?: string };
  /**
   * In a club (the organization's kind): no entry (`hidden`, the page stays at its address), or another place and
   * label (`parent: null` stands on its own), e.g. Teams without the projects a club does not keep.
   */
  club?: ClubPlace;
  /** A count next to the entry (e.g. items waiting); loaded while the page is allowed, again on every notification. */
  badge?: (ctx: PluginBadgeContext<R>) => Promise<number>;
  /**
   * Sub-entries of its own, e.g. each list the caller sees under Lists; loaded like `badge` (and on every live change).
   * A link opens its hash and is marked while the address shows it (the page keeps it there with `setNavHash`).
   */
  links?: (ctx: PluginBadgeContext<R>) => Promise<NavLink[]>;
}

/** One of a navbar entry's own sub-entries (`PageNav.links`). */
export interface NavLink {
  id: string;
  /** Shown as it is (a name the organization gave, not an i18n key). */
  label: string;
  /** Its address, under the page's own (e.g. '#/lists?list=<id>'). */
  hash: string;
  icon?: ReactNode;
}

/**
 * A page of the app. The core's pages (corePages.tsx) and the plugins' use the same shape; the core's
 * get a richer context (C).
 */
export interface PluginPage<C extends PluginPageContext = PluginPageContext> {
  /** Section id, unique across the app (e.g. 'expenses'). */
  section: string;
  /** Location hash, e.g. '#/expenses'. */
  hash: string;
  /** Permission object behind the page (packages/shared/src/permissions.ts), e.g. 'nav.expenses'; none = everyone. */
  object?: string;
  /** Who may open it before permissions have loaded or when the API is offline; default everyone. */
  allowedByRole?: (roles: C['roles']) => boolean;
  nav?: PageNav<C['roles']>;
  /** A quick action on the Home page, shown to whoever may open the page. */
  homeAction?: PageHomeAction;
  render: (ctx: C) => ReactNode;
}

export interface PluginNavGroup {
  id: string;
  /** i18n key of the heading. */
  header: string;
  /** The group it follows (a core group id); at the end of the navbar when unknown. */
  after: string;
  /**
   * The core's pages it takes in while the plugin's module is on (its package.json `apensum.module`), each behind
   * `after` (one of its own entries), e.g. the club's group takes the Website: elsewhere it stays where the core puts it.
   */
  adopts?: { section: string; after?: string }[];
}

export interface PluginSettingsSection {
  /** SettingsSection id (remembers whether it is open), e.g. 'org.exchangeRates'. */
  id: string;
  /**
   * Shown inside a core section instead of as a section of its own: 'org.ai' (AI and costs, after the
   * organization's limit; e.g. the Cases providers).
   */
  within?: 'org.ai' | 'org.vault';
  title: (t: TFunction) => string;
  subtitle?: (t: TFunction, org: { defaultCurrency: string }) => string;
  render: (ctx: { orgId: string; authHeaders: () => Promise<Record<string, string>> }) => ReactNode;
}

/** A page opened without signing in (e.g. a phone opening a QR code): `match` reads the location hash. */
export interface PluginPublicRoute {
  match: (hash: string) => unknown;
  render: (match: unknown) => ReactNode;
  /**
   * The route is the members' page of an organization's website (`/mitglieder` at the site's address, publicMain.tsx):
   * the hash it opens there for the organization's slug, e.g. the club's `#/help/<slug>`. The first route of a module
   * on in the organization that has one is it (the API's `membersPage` names the modules, `public/site-members`).
   */
  siteHome?: (slug: string) => string;
}

/** The record a workflow action item is about, as GET workflows/assigned-to-me returns it. */
export interface PluginWorkflowRecord {
  id: string;
  user_id: string;
  user_display_name: string;
  user_email: string;
  [field: string]: unknown;
}

export interface PluginWorkflowInspectProps {
  orgId: string;
  authHeaders: () => Promise<Record<string, string>>;
  record: PluginWorkflowRecord;
  /** The open action item (approve/reject offered), or null when only looking. */
  actionItemId: string | null;
  /** The step the action item waits at: its button text (a text key), whether it can be rejected. */
  step?: { key: string; actionKey: string | null; rejectable: boolean } | null;
  onClose: () => void;
  /** Closes the dialog and approves / asks for the rejection note, as the Workflow page does. */
  onApprove: (actionItemId: string) => void;
  onReject: (actionItemId: string) => void;
}

/** An approval kind on the Workflow page (Approvals.tsx) that a plugin owns. */
export interface PluginWorkflowKind {
  /** The workflow definition's name, e.g. 'approve expense report'. */
  definitionName: string;
  /** The action item's field that holds the record, e.g. 'expense_report'. */
  recordField: string;
  /** The kind's chip. */
  label: (t: TFunction) => string;
  /** The API's (English) source label it replaces, e.g. 'Expense Report', and its translation. */
  source?: { name: string; label: (t: TFunction) => string };
  /** The record's title in the "related object" column (the API's source_name, e.g. 'getExpenseReportTitle'). */
  title?: { sourceName: string; get: (record: PluginWorkflowRecord) => string | null };
  /** The "Inspect" dialog; without it the item has no Inspect button. */
  Inspect?: ComponentType<PluginWorkflowInspectProps & { open: boolean }>;
  /**
   * The record's own page, where its steps are done with everything they need (e.g. a payment run's exports): the
   * notification of a step opens it there instead of on the Flows page, and the item gets an "Open" button.
   * `sourceTable` is the workflow's source table (the notification's), `hash` the page's link to one record.
   * `ownOnly`: the page shows one's own records only (e.g. one's expense reports): the button is on the items one
   * submitted, and the notifications of steps (which go to the deciders) stay on the Flows page.
   */
  page?: { sourceTable: string; hash: (recordId: string) => string; ownOnly?: boolean };
}

/**
 * A report on the Reports page: the same definition and texts as the plugin's API part registers
 * with its rows (share them in one file, e.g. plugins/<id>/shared). Texts: `reports.report.<id>`,
 * `reports.report.<id>.description`, `reports.note.<id>`, `reports.dim.<dim>`, `reports.measure.<key>`.
 */
export interface PluginReport {
  definition: ReportDefinition;
  texts?: Partial<Record<Locale, Record<string, string>>>;
}

/** A line of the Documents page, as GET organizations/:orgId/documents returns it. */
export interface PluginPersonalDocument {
  documentId: string;
  category: string;
  sourceId: string;
  fileName: string;
  date: string;
  context: Record<string, string | number | null>;
}

/**
 * A document category on the Documents page, for the documents the plugin's API part registers
 * (DocumentsService.registerPersonalDocuments). Its name is the text `documents.category.<category>`.
 */
export interface PluginDocumentCategory {
  category: string;
  color: 'primary' | 'secondary' | 'info' | 'success' | 'warning';
  /** The category it follows in the filter chips; at the end when unset or unknown. */
  after?: string;
  /** Static data the description needs (its labels come as `staticLabel`). */
  staticData?: { entity: string; enum: string };
  /**
   * The permission object that brings these documents (e.g. `nav.expenses`): the Documents page shows while one of the
   * sources is there (corePages.tsx); without it the category counts as always there.
   */
  seenWith?: string;
  /** What the document is about, in one line. */
  describe: (doc: PluginPersonalDocument, ctx: { t: TFunction; locale: Locale; staticLabel: (key: string) => string }) => string;
}

/** What a plugin's team table is built from (TeamView's Team tab). */
export interface PluginTeamTableContext {
  /** The month's rows from the API part's team view (each with `user_id`). */
  rows: unknown[];
  /** yyyy-mm */
  month: string;
  t: TFunction;
  locale: Locale;
  /** The rows of one person. */
  byUser: <T>(rows: T[], userId: string) => T[];
  /** Amounts per currency, as "CHF 12.50 · EUR 3.00" ('—' when none). */
  money: (pairs: [string, number][]) => string;
  /** A date (or timestamp) as the language writes it; '—' when null. */
  date: (iso: string | null) => string;
}

/**
 * The Team tab of a plugin page wrapped in TeamView (`kind` = the API part's ApiTeamView kind): one
 * row per person, the columns from `cells`, and an expandable `details` table (or, with
 * `opensPerson`, a click opens that person on the page itself).
 */
export interface PluginTeamView {
  kind: string;
  opensPerson?: boolean;
  table: (ctx: PluginTeamTableContext) => {
    headers: string[];
    cells: (userId: string) => ReactNode[];
    details?: (userId: string) => ReactNode;
  };
}

export interface WebPlugin {
  id: string;
  /** The plugin's UI texts per language; every language the same keys (the plugin's tests check it). */
  texts?: Record<Locale, Record<string, string>>;
  /**
   * The informal form of address (@apensum/shared/addressForm), per language that has one: the texts that differ from
   * `texts`, by key; shown to an organization that chose it. Every German text that addresses the reader formally needs
   * one (or the same text, kept formal on purpose): the plugin's tests check it with `informalProblems`.
   */
  informalTexts?: Partial<Record<Locale, Record<string, string>>>;
  pages?: PluginPage[];
  navGroups?: PluginNavGroup[];
  /**
   * The core's sections of Organization settings it needs that serve only some modules (orgSettingsModules.ts), e.g.
   * 'org.exchangeRates': shown while its module is on. Its own `orgSettings` show only while its module is on.
   */
  usesOrgSettings?: string[];
  /** Sections on Organization settings (shown after the core's work-time section). */
  orgSettings?: PluginSettingsSection[];
  publicRoutes?: PluginPublicRoute[];
  /** Approval kinds the plugin owns on the Workflow page. */
  workflowKinds?: PluginWorkflowKind[];
  /** Team tables (TeamView) of the plugin's pages. */
  teamViews?: PluginTeamView[];
  /** Document categories on the Documents page. */
  documentCategories?: PluginDocumentCategory[];
  /**
   * The objects whose holders see its bookings (its API part's `bookings` sources' `objects`, e.g. `nav.billing`): who
   * holds one gets the core's Booking export page.
   */
  bookingObjects?: string[];
  /** The organization's books as its pages show them, when it keeps them (the ledger provider; docs/PLUGINS.md "Ledger"). */
  ledgerViews?: LedgerViews;
  /** @deprecated Not shown since the ZIP export is gone; goes with the next PLUGIN_API_VERSION. */
  backupCounts?: Record<string, string>;
  /** Reports on the Reports page. */
  reports?: PluginReport[];
  /** A notification's source_table -> the section its click opens. */
  notificationSections?: Record<string, string>;
  /**
   * A notification's source_table -> the hash its click opens with the record (`source_table_uuid`), e.g.
   * `(id) => '#/hr-reviews?id=' + id`; before `notificationSections`, which stays the fallback without an id.
   */
  notificationPages?: Record<string, (id: string) => string>;
  /**
   * What the plugin encrypts and how, for the overview under Organization settings (`EncryptedField`, its `module` set
   * to the plugin's module); its form fields carry `EncryptedFieldMark` (docs/VAULT.md "What is encrypted how").
   */
  encryptedFields?: EncryptedField[];
  /** Fields in the project and subproject dialogs (Projects & Teams), e.g. Billing's customer, rate and reference. */
  projectDialog?: PluginProjectDialog[];
  /** Actions on a project or subproject wherever one is shown (`ProjectActions`), e.g. Billing's "Rechnung erstellen". */
  projectActions?: PluginProjectAction[];
  /** Cards on a customer's overview (the Customers page, `CustomerCards`), e.g. Billing's invoices, the cases for it. */
  customerCards?: PluginCustomerCard[];
  /** Tabs of their own on a customer's overview (after Times), e.g. Billing's invoices. */
  customerTabs?: PluginCustomerTab[];
  /** Sections on a customer's Files tab, after the customer's own files, e.g. Billing's invoice PDFs. */
  customerFiles?: PluginCustomerFiles[];
  /** Cards on Home (`HomeCards`), e.g. the shift plan's next duties; shown to whoever sees their object. */
  homeCards?: PluginHomeCard[];
  /**
   * What does a flow's step that names one of the plugin's actions (a Vorlage's or the Flow-Designer's `action`, e.g.
   * `billing.send`): its button, in the step's panel instead of "Erledigt".
   */
  stepActions?: PluginStepAction[];
}

/** What a step's action gets: the flow, what it is about (its trigger's data) and a way to load the flow again. */
export interface StepActionContext {
  orgId: string;
  authHeaders: () => Promise<Record<string, string>>;
  flowId: string;
  /** The step's action (`<plugin>.<action>`). */
  action: string;
  /** The flow's data (its trigger's: e.g. billing's customerId, projectId, subprojectId). */
  data: Record<string, unknown>;
  /** The step was done (the plugin's API marked it, FlowsService.completeAction): load the flow again. */
  onDone: () => void;
}

/**
 * A plugin's action that does a flow's step: a button opening the plugin's screen (a dialog, or its page); the
 * plugin's API marks the step done when the work is. Renders nothing when the caller can't do it there.
 */
export interface PluginStepAction {
  /** The action, as steps name it: `<plugin>.<action>`. */
  id: string;
  render: (ctx: StepActionContext) => ReactNode;
}

/** What a card on a customer's overview gets. */
export interface CustomerCardContext {
  orgId: string;
  authHeaders: () => Promise<Record<string, string>>;
  customerId: string;
  /** Permission ids the caller holds in this organization; null until loaded (or offline). Tabs and Files sections get it. */
  permissions?: Set<string> | null;
}

/**
 * A plugin's card on a customer's overview: it loads its own data from its API part, which checks the caller's right
 * (and the module being on); it renders nothing where it does not apply.
 */
export interface PluginCustomerCard {
  id: string;
  render: (ctx: CustomerCardContext) => ReactNode;
}

/** A plugin's tab on a customer's overview, shown to whoever may see its object (the module on). */
export interface PluginCustomerTab {
  id: string;
  /** i18n key of the tab's label. */
  label: string;
  icon: ReactNode;
  /** The permission object whose `see` the person needs. */
  object: string;
  render: (ctx: CustomerCardContext) => ReactNode;
}

/** A plugin's section on a customer's Files tab (its documents about the customer), shown like a tab. */
export interface PluginCustomerFiles {
  id: string;
  /** The permission object whose `see` the person needs. */
  object: string;
  render: (ctx: CustomerCardContext) => ReactNode;
}

/** Where a Home card is shown: the person's organization, and the way to open a page. */
export interface HomeCardContext {
  orgId: string;
  userId: string;
  authHeaders: () => Promise<Record<string, string>>;
  navigate: (section: string) => void;
}

/** A plugin's card on Home: it loads its own data and renders nothing where it does not apply. */
export interface PluginHomeCard {
  id: string;
  /** i18n key shown in the "Customize Home" dialog; falls back to `id`. */
  title?: string;
  /** Placement on Home (`'top' | 'main' | 'side'`, defaults to `'top'`). */
  slot?: HomeSlot;
  /** Hidden by default until the user/org enables it. */
  defaultHidden?: boolean;
  /**
   * Other cards (the core's `core.kpis`, `core.weekChart`, … or another plugin's) that start hidden while this one is
   * shown, e.g. the work-time cards where the module is what the organization is for; only the default: a layout the
   * person or the organization saved still decides (`withHiddenByDefault`, homeLayout.ts).
   */
  hidesByDefault?: readonly string[];
  /** The permission object whose `see` the person needs (the module being on too). */
  object: string;
  render: (ctx: HomeCardContext) => ReactNode;
}

/** Where a project action is shown: the project, and the subproject when it is about one (e.g. a case's). */
export interface ProjectActionContext {
  orgId: string;
  authHeaders: () => Promise<Record<string, string>>;
  projectId: string;
  subprojectId: string | null;
}

/** A plugin's action on a project or subproject (a button); renders nothing when it does not apply to the caller. */
export interface PluginProjectAction {
  id: string;
  render: (ctx: ProjectActionContext) => ReactNode;
}

/** What a plugin's part of the project or subproject dialog gets (`WebPlugin.projectDialog`). */
export interface ProjectDialogContext {
  orgId: string;
  authHeaders: () => Promise<Record<string, string>>;
  kind: 'project' | 'subproject';
  /** The project (being edited, or the subproject's); null for a new project. */
  projectId: string | null;
  /** The subproject being edited; null for a project or a new subproject. */
  subprojectId: string | null;
  /**
   * Registers what to save once the core saved the project or subproject (with its ids; null: nothing to save):
   * returns an error text to show, or null. The core saves its own fields first, then each plugin's.
   */
  onSave: (save: ((saved: { projectId: string; subprojectId: string | null }) => Promise<string | null>) | null) => void;
}

/** A plugin's part of the project dialog: shown below the core's fields; renders nothing when it does not apply. */
export interface PluginProjectDialog {
  id: string;
  render: (ctx: ProjectDialogContext) => ReactNode;
}

export function defineWebPlugin(plugin: WebPlugin): WebPlugin {
  return plugin;
}

// The core's building blocks a plugin may use.
/** Not a production instance: the login shows the demo accounts (VITE_SHOW_DEMO_ACCOUNTS), and plugins may show demo hints. */
export const SHOW_DEMO_HINTS = import.meta.env.VITE_SHOW_DEMO_ACCOUNTS !== 'false';
export { useI18n, useT, LOCALES, type Locale, type TFunction } from './i18n';
// The organization's form of address: a public page sets what its endpoint says (the signed-in app loads it itself).
export { setAddressForm, useAddressForm } from './orgAddress';
export {
  formatDurationMinutes, formatFileSize, formatLocaleDate, formatLocaleDateTime, formatLocaleNumber, formatMoney, formatSignedMinutes, parseLocaleNumber,
  // Numbers and dates as the current organization's country writes them; its time zone for its days. `swissLocale` is
  // the old name of `regionalLocale`, kept for plugins.
  // `formatPlace().country`: its country, e.g. for an imported address without one.
  formatPlace, orgTimeZone, regionalLocale, swissLocale,
} from './localeFormat';
export { ConfigFieldGroup, DateInput, useGroupTitle, type FieldOption } from './ConfigField';
// Roles as the pickers show them (a club's names where it has them), e.g. a module inviting a person to the app with the core's invitation.
export { assignableRoles, roleLabel, type OrgRole } from './roleLabel';
export { useOrgKind } from './orgKind';
export { setNavHash } from './navHash';
export { DocumentLockIcon, EncryptedFieldMark } from './ConfidentialMarks';
export type { EncryptedField, EncryptionLevel } from './encryption';
export { FieldDesignScope, useFormTemplate, type FormTemplate } from './designMode';
export { DESIGN_PANEL_WIDTH, FormDesignPanel } from './FormDesigner';
export { CollapsibleCard, ConfirmDialog, EmptyState, PageHeader, PersonPicker, TableEmptyRow } from './components';
export { ImportDialog, type ImportAnswer, type ImportColumn, type ImportDialogProps, type ImportFile, type ImportRowError } from './ImportDialog';
export { excelDayIso, readXlsx } from './readXlsx';
export { SortHeader, TableExport, TableSearch, useTableView, type ExportColumn, type TableColumn, type TableSort, type TableViewState } from './TableView';
export * from './icons';
/** The app's button (MUI's, with the organization's colorful look): use it instead of MUI's. */
export { Button } from './Button';
export { TestFileButton } from './TestFileButton';
export { ProjectActions } from './ProjectActions';
export { useCustomerTerm, useTermT, termKeyOf } from './customerTerm';
/** A postcode or place entry with suggestions, in a TextField's place (docs/PLUGINS.md). */
export { PlaceField, type PlaceFieldProps, type PlacePatch } from './PlaceField';
export { CustomerDialog, EMPTY_CUSTOMER, loadCustomers, type Customer, type CustomerDraft } from './CustomerDialog';
/** A customer's history (notes, calls, meetings, mails, chats), as its overview's tab shows it: a module's dialog may show it too. */
export { default as CustomerHistory } from './CustomerHistory';
export { MailQueueNotice } from './MailSettings';
export { DocumentPreviewDialog, previewKind } from './DocumentPreviewDialog';
/** A PDF page by page (lazy: wrap in Suspense) with notes on passages: highlighted, labelled, and a selection handed over. */
export { PdfView } from './DocumentPreviewDialog';
export type { PdfNote, PdfPassage } from './PdfView';
/** Finding a passage again in text (a PDF's items or a transcript's lines) by its quote and the words around it. */
export { findPassage, findQuote, normalizeQuote, type QuoteRange } from './pdfQuote';
export { useTestInstance } from './instance';
/** Loading from the API: useApi (a page's data, loading, error, reload), apiRequest (one call, ok + data or an error code). */
export { useApi, type UseApi, type UseApiOptions } from './useApi';
// Live reloads: an open list loads again when a push about its records arrives (liveEvents.ts).
export { useLive, type LiveEvent } from './liveEvents';
export { apiRequest, CANNOT_REACH_API, BAD_RESPONSE, type ApiResult, type ApiRequestInit } from './apiRequest';
/** An API error as people read it (`errors.<code>`, a server error's reference) and as an Alert with "Try again" and "Copy details". */
export { errorText, errorRef, type ErrorSource } from './errorText';
export { ApiErrorAlert, type ApiErrorAlertProps } from './ApiErrorAlert';
/** A record's history (Verlauf) from the core's versions: a module registers the table (ApiPlugin.historySources), the page shows it. */
export { RecordHistoryButton, RecordHistoryDialog, RecordHistoryLine, type RecordHistoryProps } from './RecordHistory';
export { AttachmentView, DropZone, MAX_ATTACHMENT_BYTES, useAttachmentDraft, type Attachment } from './attachments';
export { currencyOptions, type CurrencyOption } from './currencyOptions';
export { SectionPaper } from './SettingsSection';
export { MarkdownHelp, MarkdownView, markdownHtml } from './MarkdownView';
export { default as TeamView, DetailTable as TeamDetailTable, StatusChip } from './TeamView';
export { totalsByCurrency } from './teamOverview';
// A person's week (project time against attendance and target) and balances, as on the core's pages.
export { default as WeekReport } from './WeekReport';
export { default as BalanceOverview } from './BalanceOverview';
export { default as PersonnelDocumentsPanel } from './PersonnelDocumentsPanel';
/** A person's documents (the Documents page's list), for another person's page: `personId`, `embedded`. */
export { default as DocumentsList } from './Documents';
// Auslöser (triggers): a plugin's settings show the triggers of its own events (e.g. HR-Prozesse's deadlines).
export { default as FlowTriggers } from './FlowTriggers';

// The vault (docs/VAULT.md): end-to-end encryption for a module's objects. The keyring (unlock, lock, the idle lock
// of the organization's minutes) and objects' keys by kind and id; VaultControl is the unlock/lock/passphrase control.
export {
  KeyringError, WrongPassphraseError, changeKeyringPassphrase, createObjectKeyFor, forgetObjectKey, idleMinutes, isUnlocked,
  loadKeyring, lockKeyring, minutesUntilAutoLock, newObjectKey, newStandardObjectKey, objectKeyCandidates, objectKeyFor, objectKeyFromList,
  rememberObjectKey, setUpKeyring, shareObjectKey, unlockKeyring, useKeyringState, type KeyringState,
} from './vaultKeyring';
export { VaultControl } from './VaultControl';
export { EsignDialog, type EsignQuality, type EsignRequest, type EsignStatus } from './EsignDialog';
// The organization's books, as the ledger provider shows them (docs/PLUGINS.md "Ledger"): for the modules that book.
export { ledgerViews, type LedgerActions, type LedgerTab as LedgerViewTab, type LedgerViewProps, type LedgerViews } from './LedgerViews';
