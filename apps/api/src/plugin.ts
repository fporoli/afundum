/**
 * The API's plugin contract (`@apensum/api/plugin`): what a plugin under plugins/<id>/api may use
 * from the core, and the shape it exports. A plugin imports the core only from here and from
 * `@apensum/api/schema` (the tables), never from other core files, so the core can change
 * everything else freely. plugins.ts loads the plugins; docs/PLUGINS.md describes the layout.
 *
 * Plugins are compiled against this file's declarations (dist/plugin.d.ts) and load its built
 * code at runtime through the workspace link, so they share the core's class instances (Nest
 * injects the same DbService, exception classes match).
 */
import type { PaymentTaker } from './payment-takers.service';
import type { Provider, Type } from '@nestjs/common';
import type { ApiReport } from './report-sources';
import type { ApiTeamView } from './team-overview.controller';
import type { ApiPayrollItem } from './import-export.service';
import type { FormDef } from '@apensum/shared/fields';
import type { LibraryFolderDefault } from '@apensum/shared/library';
import type { WebsiteBlock } from './website';
import type { OwnDomainRule } from './own-domain';
import type { Db } from './db.service';
import type { AuditService } from './audit.service';
import type { TriggerRunner } from './trigger-runner';
import type { VersionsService } from './versions.service';
import type { NotificationsService } from './notifications.service';
import type { PersonalDocumentSource } from './documents.service';
import type { SourceOrgResolver, SourceRecordLoader, WorkflowActionContext, WorkflowKind } from './workflows.service';
import type { AssistantTool } from './assistant-tools';
import type { PlannedMinutesSource } from './work-time-model.service';
import type { CalendarAnswerHandler, CalendarItemSource, CalendarPeopleSource } from './calendar-items';
import type { ListKeeperSource } from './list-keepers';
import type { TriggerSource } from './triggers';
import type { BillableSource } from './billables.service';
import type { BookingSource } from './bookings.service';
import type { LedgerBooker, LedgerProvider } from './ledger.service';
import type { ReturnableSource } from './returnables.service';
import type { DemoCompanyContext, DemoCompanyPart } from './demo-company-part';
import type { VaultObjectSource } from './vault.service';
import type { EsignSource } from './esign-sources';
import type { ProjectBillingSource } from './project-billing.service';
import type { HistorySource } from './history';
import type { PeopleService } from './people.service';
import type { CoreEventHandler, CoreEventType } from './core-events';
import type { ApiPluginMove } from './org-move-sources';
import type { ApiPluginRestore } from './backup-restore';
import type { EventAudienceSource } from './event-audiences';

/** Core services a plugin's declared functions get as their last argument. */
export interface PluginCore {
  versions: VersionsService;
  audit: AuditService;
  /** The bell (and its live push): e.g. telling people what a workflow step did to their records. */
  notifications: NotificationsService;
  /**
   * The Auslöser: whether one is enabled for an event, and running the organization's now (a module whose record just
   * became due, e.g. billing's work reported ready to bill, opens its flow at once instead of within the hour).
   */
  triggers?: TriggerRunner;
  /** People's names and languages (PeopleService): e.g. an event handler writing to someone in their language. */
  people?: PeopleService;
}

/**
 * A plugin's approvals (workflows run by WorkflowsService, shown on the Workflow page with the web
 * part's `workflowKinds`).
 */
export interface ApiPluginWorkflows {
  /** What a step's `onApprove`/`onReject` action does to the record, by action name (e.g. 'expense.approve'). */
  actions?: Record<string, (db: Db, ctx: WorkflowActionContext, core: PluginCore) => Promise<void>>;
  /**
   * Per source table of the plugin's workflows: what the Workflow page shows of a record under `field`.
   * `organization` is no longer read (each workflow row holds its organization, core changeset 107).
   */
  sources?: Record<string, { /** @deprecated not read since core changeset 107 */ organization?: SourceOrgResolver; records?: { field: string; load: SourceRecordLoader } }>;
  /** Workflow definition names that go to the person's manager and follow them when the manager changes. */
  managerRouted?: string[];
  /**
   * Configurable kinds (shared/workflowConfig.ts): the building blocks and facts an organization's owner arranges
   * into its own steps (Admin settings -> Workflows); started with `WorkflowsService.start`.
   */
  kinds?: WorkflowKind[];
}

export interface ApiPlugin {
  /** The plugin's id, as in its package.json `apensum.id`. */
  id: string;
  /** Nest controllers, registered in the app module beside the core's (global prefix api/v1). */
  controllers?: Type<unknown>[];
  /** Nest providers; they may inject any core service exported below. */
  providers?: Provider[];
  /**
   * Reports on the Reports page (and in saved and scheduled reports): definition and texts, shared
   * with the plugin's web part, and the rows. The core checks who may see whom first.
   */
  reports?: ApiReport[];
  /**
   * Team tables (the Team tab of the plugin's pages, TeamView): whose records the permission object
   * decides, the core checks it; the rows come from here.
   */
  teamViews?: ApiTeamView[];
  /** Amounts on the payroll export (Import/Export), per person and month: e.g. approved expenses. */
  payroll?: ApiPayrollItem[];
  /**
   * Keys of the organization's section of a person's basic data (`orgs.<orgId>.<key>`) that the plugin keeps for itself,
   * each starting with its id (e.g. payroll's sealed pay data): the core leaves them out of the basic data as it shows,
   * exports or moves them (`scopeToOrg`); the plugin reads and writes them through `PeopleService.basicData` and
   * `BasicDataService.applyDirectEdit`, after its own access check.
   */
  basicDataKeys?: string[];
  /**
   * A shift plan's minutes per day for a person (e.g. the roster's published months): such a day's target is the
   * plan's instead of the work schedule's (a day off = 0); days with an approved absence keep the schedule's.
   * Only for days the plan decides: a day left out keeps the schedule. WorkTimeModelService.model reads it.
   */
  plannedMinutes?: PlannedMinutesSource;
  /**
   * Its entries in the Termine calendar (e.g. the roster's published shifts), of the caller or of the people picked in
   * the calendar's filter, only those the caller may see; asked while the plugin's module is on (docs/PLUGINS.md "Calendar").
   */
  calendarItems?: CalendarItemSource;
  /** Whose entries the caller may see: the calendar's filter by people offers them (e.g. the whole plan with "see all"). */
  calendarPeople?: CalendarPeopleSource;
  /**
   * Answers to its entries (yes, maybe, no), given in Termine or by a mail calendar's reply to a CalendarMailService
   * invitation (UID `<module>-<uid>@<product domain>`, packages/shared/src/product.ts); the module checks the entry is the person's and still open.
   */
  calendarAnswers?: CalendarAnswerHandler;
  /**
   * Groups it keeps that a Termin may be for (e.g. a club's Gruppen), and their people with or without an account here:
   * the core keeps the dates, the answers and the mails (docs/PLUGINS.md "Event audiences"); asked while its module is on.
   */
  eventAudiences?: EventAudienceSource;
  /**
   * People it knows who may keep a list's things (e.g. a club's register): offered as "Kept by" in lists with stock,
   * asked only while its module is on (docs/PLUGINS.md "List keepers").
   */
  listKeepers?: ListKeeperSource;
  /** Approvals: workflow actions, source tables and manager routing. */
  workflows?: ApiPluginWorkflows;
  /**
   * Configurable forms (docs/FIELD_CONFIG.md): their templates (field_config, by form id) then work as
   * the core's do. The web part renders them with useFormTemplate and the same definition.
   */
  forms?: FormDef[];
  /** A person's own documents on the Documents page, by category (e.g. `expense` receipts). */
  documents?: Record<string, PersonalDocumentSource>;
  /**
   * Who else sees a category of `documents` (the HR dashboard's Documents, `GET people/:userId/documents`): the
   * permission object whose `see` on that person shows it (e.g. `nav.expenses`). A category without one stays its owner's.
   */
  documentsSeenWith?: Record<string, string>;
  /**
   * The folders a new library starts with while the plugin's module is on (the core's library, `library.ts`), named in
   * the four languages, e.g. a club's Public / Members / Board folders; made once, the first time the library is opened.
   */
  libraryFolders?: LibraryFolderDefault[];
  /**
   * Blocks a website page may hold while the plugin's module is on (`[[id]]` on its own line; ids start with the
   * plugin's id), e.g. the club's sign-up button; `render` gives escaped HTML, nothing that runs (website.ts).
   */
  websiteBlocks?: WebsiteBlock[];
  /**
   * The module has a members' page: a public route of its web part with `siteHome`, served at its organization's
   * website as `/mitglieder` (members-page.ts); the site's menu shows it while the module is on.
   */
  membersPage?: boolean;
  /**
   * Whether the organization may give its website an own domain (own-domain.ts), e.g. a club's only from a plan of its
   * size (`licensePlan`); asked whether the module is on or not. A domain already verified stays.
   */
  ownDomain?: OwnDomainRule;
  /**
   * Tools for the AI assistant (names start with the plugin's id). Each calls the plugin's own
   * controller method as the caller (`ctx.get(Controller)`, `ctx.req`), so it runs the endpoint's checks.
   */
  assistantTools?: AssistantTool[];
  /**
   * One line for the assistant's instructions, telling the model what the plugin's tools are about and what not to mix
   * up (e.g. "SHIFT PLAN (Dienstplan): ... A wish is a request to the planner, not a promise."). Given only while the
   * caller is offered one of the plugin's tools (names `<id>_...`).
   */
  assistantHint?: string;
  /**
   * Who else a flow's step may go to (Flow-Designer, the blocks of `flows.flow`): the holders of a permission of the
   * module, e.g. `permission:nav.billing` (Finance, for billing's "Kundenrechnung" flow). Only `permission:<object>`.
   */
  flowAssignees?: string[];
  /**
   * Whether the plugin reminds of residence permits ending in this organization: the core's own reminder
   * (workflow-dues.service.ts, from My Data's `residencePermitValidUntil`) then stays silent there.
   * @deprecated the core's trigger event `permitExpires` (Auslöser) does it: an enabled trigger silences the reminder.
   */
  permitReminders?: (db: Db, orgId: string) => Promise<boolean>;
  /**
   * Events for Auslöser (triggers, Admin settings -> Workflows): an organization's trigger opens a flow for each
   * occurrence (an anniversary, an exit step), through a flow type's steps or as a Free Flow. Event ids start with the
   * plugin's id (`hr.anniversary`); they run only while the plugin's module (`module`, else the plugin's id) is on.
   */
  triggers?: TriggerSource;
  /**
   * What it offers to bill a customer for (e.g. the expenses to bill on): another module (billing) reads them through
   * BillablesService, never this plugin's tables (docs/PLUGINS.md "Billables").
   */
  billables?: BillableSource[];
  /**
   * What it hands over to the organization's accounting (e.g. billing's invoices and payments): the core's booking
   * export puts the sources' lines of a period into one file (docs/PLUGINS.md "Bookings").
   */
  bookings?: BookingSource[];
  /**
   * The organization's double-entry books, when this plugin keeps them (one per installation): the modules that book
   * (they require it) read and write them through LedgerService, never its tables (docs/PLUGINS.md "Ledger").
   */
  ledger?: LedgerProvider;
  /**
   * When it books into the organization's books (it requires the provider): who sees and keeps them through it, the
   * people an entry may name, whether its rows name an account, its chart of accounts (docs/PLUGINS.md "Ledger").
   */
  ledgerBooker?: LedgerBooker;
  /**
   * When it takes payments to its bills (e.g. billing's invoices): the books' bank import hands it the credits of a
   * bank file through PaymentTakersService, so a file is read once (docs/PLUGINS.md "Payments").
   */
  paymentTaker?: PaymentTaker;
  /**
   * What it lends people (e.g. hrplus's inventory): what a person still has and taking it back, for other modules
   * through ReturnablesService, never this plugin's tables (docs/PLUGINS.md "Returnables").
   */
  returnables?: ReturnableSource[];
  /**
   * The module that bills (one at most): how far each subproject's work is billed, for other modules through
   * ProjectBillingService (docs/PLUGINS.md "Billing state").
   */
  projectBilling?: ProjectBillingSource;
  /**
   * Its end-to-end encrypted objects (e.g. `cases.case`): the core's vault keeps their keys and lets a holder share them,
   * and asks `access` who may see or edit one (docs/VAULT.md).
   */
  vaultObjects?: VaultObjectSource[];
  /**
   * Its records that can be sent for an electronic signature (e.g. `cases.assessments`): the plugin starts a request
   * itself (EsignService.initiateSigning), the core asks `access` who may see it, `endToEnd` whether the signed PDF must
   * stay off the server, and calls `onSigned` (docs/PLUGINS.md "E-signature").
   */
  esignSources?: EsignSource[];
  /**
   * Its tables whose record history people may read (the core's RecordHistory, `GET organizations/:orgId/history/:table/:id`):
   * the fields shown and who may see a record's history (docs/PLUGINS.md "Record history"). Tables start with the plugin's id;
   * the module that must be on is the plugin's (`module`, else its id) unless the source names another.
   */
  historySources?: HistorySource[];
  /**
   * The core's events it reacts to (docs/PLUGINS.md "Events"): `timesheet.approved`, `member.joined`, ... with a handler
   * each. They run in the background after the change was saved, only while the plugin's module (else its id) is on,
   * at least once: a handler that throws is tried again later, so it must be idempotent (`event.id`).
   */
  coreEvents?: Partial<Record<CoreEventType, CoreEventHandler>>;
  /**
   * The module's part in the simulated demo company (`cli demo-company`, the demo's pool): settings, its records as the
   * company's people would make them, its story in the last weeks (docs/PLUGINS.md "Demo company"). Called once per
   * company built, so the returned part may keep its own state.
   */
  demoCompany?: (ctx: DemoCompanyContext) => DemoCompanyPart;
  /**
   * Its part in moving an organization to another installation (Organization settings -> Move; docs/PLUGINS.md "Moving an
   * organization"): the core moves every table of its schema (`apensum.dbSchema`) and maps the ids its foreign keys name;
   * this says what they do not. A module without it stays behind (the export names it).
   */
  move?: ApiPluginMove;
  /**
   * Its part in taking things back from an organization's backup (Organization settings -> Take back from a backup;
   * docs/PLUGINS.md "Taking things back"): its things (`kinds`), and the tables of its schema that never come back.
   * With it, its tables also come back with the core's things they hang on (a project's rates); without it, they stay out.
   */
  restore?: ApiPluginRestore;
}

export function defineApiPlugin(plugin: ApiPlugin): ApiPlugin {
  return plugin;
}

// Moving an organization (ApiPlugin.move)
export type { ApiPluginMove } from './org-move-sources';
// Taking things back from a backup (ApiPlugin.restore); buryRows: what was erased for good never comes back.
export { buryRows, type ApiPluginRestore, type RestoreKind } from './backup-restore';

// The demo company
export type { DemoBooking, DemoCompanyContext, DemoCompanyPart, DemoPerson, DemoProject } from './demo-company-part';

// Assistant tools
export type { AssistantTool, AssistantToolContext, AssistantToolResult } from './assistant-tools';

// Team tables
export type { ApiTeamView } from './team-overview.controller';

// Import/Export
export type { ApiPayrollItem } from './import-export.service';
export type { PlannedMinutesSource } from './work-time-model.service';
// The Termine calendar: a module's entries in it (ApiPlugin.calendarItems), and calendar mails (iTIP) to a person.
export type { ListKeeperSource } from './list-keepers';
export type { CalendarAnswer, CalendarAnswerHandler, CalendarItem, CalendarItemSource, CalendarPeopleSource } from './calendar-items';
export { CalendarMailService, type CalendarMailEvent } from './calendar-mail.service';
// Termine for a module's audiences (ApiPlugin.eventAudiences): its people without an account see and answer their dates
// through the module's page.
export type { EventAudience, EventAudienceSource, EventPerson, GuestEvent } from './event-audiences';
export { answerAsGuest, guestEvents } from './event-audiences';

// Reports
export type { ApiReport, ReportRowsContext } from './report-sources';
export type { ReportDefinition, ReportRow } from '@apensum/shared/reports';
export type { LibraryFolderDefault, LibraryLevel } from '@apensum/shared/library';
export type { BlockNames, WebsiteBlock, WebsiteBlockContext, WebsitePostContext } from './website';

// The business clock (clock.ts): "now" and "today" for what a company does, instead of new Date(), SQL now() and
// CURRENT_DATE; technical time (rate limits, expiring links) stays real and says so (`// real time: <why>`).
export { clock, sqlNow, sqlOrgZone, sqlToday, timeIn, todayIn } from './clock';
// An organization's country and time zone (docs/dev/COUNTRIES.md): its business date, its pack's rules.
export { orgCountry, orgTimeZone } from './country';
export { addressed, orgAddressForm } from './address-form';
// The core's events (ApiPlugin.coreEvents): what happened to which record, as ids.
export { CORE_EVENT_TYPES, type CoreEvent, type CoreEventHandler, type CoreEventType } from './core-events';
// Background jobs: a module's pass every so often (reminders, a mailbox, a cleanup), on one instance at a time, shown to
// operators (docs/PLUGINS.md "Background jobs"). Register them in a provider's onModuleInit; names start with the plugin's id.
export { JobsService, type JobDefinition, type JobStatus } from './jobs.service';
// Database and history
export { DbService, type Db } from './db.service';
export { VersionsService } from './versions.service';
// Record history people read (ApiPlugin.historySources): the shown fields' changes, newest first.
export { historyEntries, type HistoryChange, type HistoryEntry, type HistorySource, type HistoryValue } from './history';
// Exchange rates (the core's, Organization settings): the rates in force for an organization and its reporting currency.
export { exchangeRatesOf, FALLBACK_REPORTING_CURRENCY, reportingCurrencyOf } from './exchange-rates';
export { AuditService } from './audit.service';
// A push to the operator's phone (ntfy, NTFY_TOPIC_URL): never personal data.
export { pushToOperator, type OperatorPush } from './operator-push';
// Support conversations (Super Admin -> Support), e.g. a website chatbot's hand-over to a person (channel `website`).
export { SupportService, cleanSupportText, cleanSupportToken, supportLink } from './support.service';
// The product's website: the origins allowed to call the API's public website endpoints (CONTACT_SITE_ORIGINS), and
// the address check the sign-up uses.
export { allowedOrigins } from './site-contact.controller';
export { isValidEmail } from './auth.controller';
// Sealed fields: a record's sensitive values encrypted with a key wrapped by the organization's (key-store.ts).
export { isSealed, openValue, readValue, sealValue, sealingAvailable, type Sealed } from './sealed';

// Authentication and authorization (CLAUDE.md: every org-scoped handler authorizes itself)
export { Public, type AuthenticatedRequest } from './jwt.guard';
export {
  callerUserId, can, canSeeUserData, canEditUserData, canEditBeyondOwn, isOrgMember, isManagerOf, isOperator,
  listableUserIds, membershipManagerId, actingManagerId, permissionIdsOf, projectBookingError, reachesAll, visibleUserIds,
} from './access';

// Documents, form templates, approval workflows
export { DocumentsService, MAX_DOCUMENT_BYTES, type DocumentRow, type PersonalDocument, type PersonalDocumentSource } from './documents.service';
export { FieldsService } from './fields.service';
// Personal data (users.basicdata): a direct edit with its history entry, as HR's on the Employees page.
export { BasicDataService } from './basicdata.service';
// Auslöser (triggers): the events a plugin offers (ApiPlugin.triggers).
export type { TriggerEventDef, TriggerLang, TriggerOccurrence, TriggerSource } from './triggers';
export { WorkflowsService, type WorkflowEvent, type SourceRecordLoader, type WorkflowActionContext, type WorkflowActionHandler, type SourceOrgResolver, type WorkflowKind } from './workflows.service';

// Notifications (the bell; a click opens the section the web part's `notificationSections` names
// for the source table) and mail (best effort: catch and log, never fail a request on it).
export { NotificationsService } from './notifications.service';
export type { NoticeText, NoticeValue } from './notification-text';
export { holdForTestMailbox, redirectedAddress, sendMail, type MailOptions } from './mailer';
export { appBaseUrl } from './app-url';
/** The client's address behind the edge proxy (for limits; never store it with a record). */
export { clientIp } from './client-ip';
export { publicApiRoot } from './news-newsletter';
export { membersPageUrl } from './members-page';
// A license's plan (organization_licenses.plan): a module sets its limits by it (e.g. a club's member count).
export { licensePlan } from './licenses';

// Who records no working time in a period (no working-time timesheet to wait for).
export { notRecordingUserIds } from './time-recording';
// Which modules are on in an organization (e.g. without `workTime` there are no targets to plan against).
export { modulesOf } from './modules-of';

// Flows as tasks: a plugin opens a Free Flow a task to a department (`openTask`, one per key; e.g. a deadline)
// and resolves the ones that no longer apply (`closeTasks`); past its due date an open task alerts its
// handlers by e-mail. 'flows-off' when the organization has the flows module off.
export { FlowsService, type SystemTaskInput, type SystemTaskResult } from './flows.service';
// The Auslöser, for a module that runs them when one of its records became due (enabledFor, run).
export { triggerRunner, type TriggerRunner } from './trigger-runner';
// Projects for plugins: customers with their projects, a new customer project or subproject (e.g. one case), a subproject's summary.
export { ProjectsService, type CustomerProjects, type ProjectRecord, type SubprojectSummary } from './projects.service';
// The core's data for plugins, instead of its tables (docs/PLUGINS.md): people, customers.
export { PeopleService } from './people.service';
export { OrganizationsService } from './organizations.service';
export { StructureService, type StaffMember } from './structure.service';
export { AbsencesReadService, type ApprovedAbsence, type AbsenceRecord } from './absences-read.service';
export { EmploymentService, type Employment, type AssignmentRecord, type PermitRecord } from './employment.service';
// Salary continuation in sickness and protection against dismissal, by the country's rules (docs/dev/COUNTRIES.md "Incapacity").
export { IncapacityService, type IncapacityCalculator } from './incapacity.service';
export { PersonnelFilesService, type PersonnelEntry, type PersonnelFiling } from './personnel-files.service';
export { TimesheetsReadService, type ProjectMonth } from './timesheets-read.service';
export { StaticDataService, type StaticDataEntry } from './static-data.service';
export { CustomersService, type CustomerNoteInput, type CustomerRecord } from './customers.service';
// Billables: what modules offer to bill (expenses), read by another module (billing) through the core only.
export { BillablesService, type BillableItem, type BillableSource } from './billables.service';
export { ReturnablesService, type ReturnableItem, type ReturnableSource } from './returnables.service';
// Bookings: what modules hand over to the accounting, put into one file by the core's booking export.
export { BOOKING_LANGS, bookingLinesForBooks, type BookingLang, type BookingSource, type BookingSourceResult } from './bookings.service';
export type { BookingLine, BookingVat, SourcedBookingLine } from '@apensum/shared/bookings';
// Payments: the credits of a bank file, handed by the books' bank import to the modules that take payments.
export { PaymentTakersService, type PaymentClaim, type PaymentTaker, type PaymentTakerContext } from './payment-takers.service';
// The ledger: the organization's books, kept by one module (accounting), booked into by others through the core only.
export {
  LedgerService, accountUsedByModules, bookerChart, canKeepBooks, ledger, ledgerInstalled, ledgerParties, type LedgerAccountInput, type LedgerBooker, type LedgerEntryFields, type LedgerEntryFilter, type LedgerProvider, type LedgerResult } from './ledger.service';
export type {
  AccountType, Chart, ChartAccount, ChartGroup, CostCentre, DatedLine, LedgerAccount, LedgerCause, LedgerEntry, LedgerGroup, LedgerLanguage, LedgerLine, LedgerParty, LedgerRole,
  LedgerLineInput, LineVat, VatClass, VatCode, VatReturn, VatSettings, VatTurnover,
} from '@apensum/shared/ledger';
// The core's lists as a member sees them, e.g. a list's inventory as PDF (docs/PLUGINS.md "Lists").
export { ListsReadService } from './lists-read.service';
export { ProjectBillingService, PROJECT_BILLING_STATES, type ProjectBillingSource, type ProjectBillingState, type ProjectBillingStatus } from './project-billing.service';
// The vault: end-to-end encryption for modules (docs/VAULT.md): key pairs, objects' keys, sharing and rotation.
export { VaultService, type ObjectKey, type VaultObjectSource } from './vault.service';

// Time balances (Time balances page): a person's year and their year-end closings (`balance_years`).
export { BalancesService, type YearBalances, type YearClosing } from './balances.service';
// The work-time model: a person's schedules, holidays (their location's canton) and approved absences per day
// (`model`, `targets`; with packages/shared/src/worktime.ts `dayTargets`). Callers authorize first.
export { WorkTimeModelService } from './work-time-model.service';

// A person's Personalien as the payroll export reads them (the organization's section over the shared one).
export { payrollPersonalien } from './payroll-personalien';
// A month's payroll data per active member as the payroll export reads it (`getPayrollData`: hours, overtime paid out,
// unpaid leave, the plugins' payroll items) and the registered items with their wage types. Callers authorize first.
export { ImportExportService, payrollItems, type PayrollRow } from './import-export.service';

// AI: Azure OpenAI (Switzerland) only, every call through AiBudgetService
export { azureOpenAiClient, azureOpenAiConfig, chatErrorCode, retryStaleConnection } from './ai-client';
export {
  AiBudgetService, azureAllowed, azureOpenAiAvailable, azurePrices, chatChf, chatParams, estimateChatChf, estimateTranscribeChf, instanceBudgetChf,
  targetChf, targetClient, targetEstimateChf, transcribeChf, type AiUsageKind, type AzurePrices, type ChatTarget,
} from './ai-budget.service';
// Swiss E-Signature BYOK (Skribble / DeepSign)
export { EsignService, type EsignRequestRow, type EsignPublicConfig } from './esign.service';
export type { EsignSource } from './esign-sources';
export {
  ESIGN_PROVIDERS, ESIGN_QUALITIES, ESIGN_STATUSES,
  type EsignProvider, type EsignQuality, type EsignStatus, type EsignSourceTable,
} from './esign';
export { extractPdfText, isPdf, tidyExtractedText } from './case-document-text';
// Receipt reading (a photo or PDF to date, amount, currency, merchant, text, category), through AiBudgetService.
export { ReceiptReaderService } from './receipt-reader.service';
export { buildReceiptMessages, isHeic, parseReceiptAnswer, receiptImageMime, type ReceiptSuggestion } from './receipt-reader';

// The Swiss QR bill's payment part on a PDFKit page (the rules: `@apensum/shared/qrBill`, the CH country pack).
export { drawQrBill, qrAddressLines, QR_BILL_TEXTS, type QrBillLanguage, type QrBillTexts } from './qr-bill-pdf';
export { drawTransferSlip, TRANSFER_SLIP_TEXTS, type TransferSlip, type TransferSlipTexts } from './transfer-slip-pdf';
