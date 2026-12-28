import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ServerErrorFilter } from './server-error.filter';
import { AccessCacheInterceptor } from './access-cache.interceptor';
import { ModuleGateInterceptor } from './module-gate.interceptor';
import { JwtAuthGuard } from './jwt.guard';
import { HealthController } from './health.controller';
import { AboutController } from './about.controller';
import { ProjectTimeService } from './project-time.service';
import { RbacService } from './rbac.service';
import { ScreenShareController } from './screen-share.controller';
import { ScreenShareService } from './screen-share.service';
import { AuditService } from './audit.service';
import { VersionsService } from './versions.service';
import { WorkflowsService } from './workflows.service';
import { WorkflowDuesService } from './workflow-dues.service';
import { AuthController } from './auth.controller';
import { BackupCopyController } from './backup-copy.controller';
import { BackupRestoreController } from './backup-restore.controller';
import { BackupRestoreService } from './backup-restore.service';
import { UsersController } from './users.controller';
import { OrgsController } from './orgs.controller';
import { PermissionsController } from './permissions.controller';
import { OrgRolesController, RolesController } from './roles.controller';
import { TeamsController } from './teams.controller';
import { ProjectsController } from './projects.controller';
import { CustomersController } from './customers.controller';
import { ProjectTimeController } from './project-time.controller';
import { WorkTimeController } from './work-time.controller';
import { WorkTimeService } from './work-time.service';
import { DocumentsService } from './documents.service';
import { AbsencesController } from './absences.controller';
import { AbsenceBlocksController } from './absence-blocks.controller';
import { BalancesController } from './balances.controller';
import { WorkSchedulesController } from './work-schedules.controller';
import { VacationController } from './vacation.controller';
import { IncapacityController } from './incapacity.controller';
import { IncapacityService } from './incapacity.service';
import { TeamOverviewController } from './team-overview.controller';
import { EmploymentController } from './employment.controller';
import { EmailChangeController } from './email-change.controller';
import { LocationsController } from './locations.controller';
import { FlowsController } from './flows.controller';
import { NewsController } from './news.controller';
import { EventsController } from './events.controller';
import { EventSignupsController } from './event-signups.controller';
import { LibraryController } from './library.controller';
import { ListsController } from './lists.controller';
import { PublicLibraryController } from './public-library.controller';
import { OrgMoveController } from './org-move.controller';
import { OrgMoveService } from './org-move.service';
import { WebsiteController, WebsiteLoginController } from './website.controller';
import { PublicSiteController } from './public-site.controller';
import { EventMailService } from './event-mail.service';
import { CalendarMailService } from './calendar-mail.service';
import { EventInboxService } from './event-inbox.service';
import { EventSignupsPurgeService } from './event-signups-purge.service';
import { PublicNewsController } from './public-news.controller';
import { DocumentsController, PersonDocumentsController } from './documents.controller';
import { DirectoryController } from './directory.controller';
import { ReportsController } from './reports.controller';
import { RulebooksController } from './rulebooks.controller';
import { RulebooksService } from './rulebooks.service';
import { RulebookMonthsService } from './rulebook-months.service';
import { SetupController } from './setup.controller';
import { SavedReportsController } from './saved-reports.controller';
import { ReportsService } from './reports.service';
import { ReportSchedulesService } from './report-schedules.service';
import { MailOutboxService } from './mail-outbox.service';
import { OrgMailController } from './org-mail.controller';
import { TestMailboxController } from './test-mailbox.controller';
import { TestMailboxService } from './test-mailbox.service';
import { SentMailController } from './sent-mail.controller';
import { SentMailService } from './sent-mail.service';
import { ReceivedMailController } from './received-mail.controller';
import { ReceivedMailService } from './received-mail.service';
import { PersonnelDocumentsController } from './personnel-documents.controller';
import { WeekReportController } from './week-report.controller';
import { TimesheetDocumentsService } from './timesheet-documents.service';
import { ForwardMailService } from './forward-mail.service';
import { WorkTimeModelService } from './work-time-model.service';
import { BalancesService } from './balances.service';
import { FlowsService } from './flows.service';
import { ProjectsService } from './projects.service';
import { BillablesService } from './billables.service';
import { PaymentTakersService } from './payment-takers.service';
import { BookingsService } from './bookings.service';
import { LedgerService } from './ledger.service';
import { BookingsController } from './bookings.controller';
import { ReturnablesService } from './returnables.service';
import { ListsReadService } from './lists-read.service';
import { ProjectBillingService } from './project-billing.service';
import { DemoPoolService } from './demo-pool.service';
import { DemoController } from './demo.controller';
import { PeopleService } from './people.service';
import { OrganizationsService } from './organizations.service';
import { StructureService } from './structure.service';
import { AbsencesReadService } from './absences-read.service';
import { StaticDataService } from './static-data.service';
import { EmploymentService } from './employment.service';
import { PersonnelFilesService } from './personnel-files.service';
import { TimesheetsReadService } from './timesheets-read.service';
import { VaultService } from './vault.service';
import { VaultController } from './vault.controller';
import { VaultDocumentsController } from './vault-documents.controller';
import { VaultGroupsService } from './vault-groups.service';
import { CustomersService } from './customers.service';
import { TriggersService } from './triggers.service';
import { CoreEventsService } from './core-events.service';
import { FlowTriggersController } from './flow-triggers.controller';
import { ProjectTimesheetsController } from './project-timesheets.controller';
import { TimesheetsController } from './timesheets.controller';
import { SiteContactController } from './site-contact.controller';
import { SupportController } from './support.controller';
import { ModuleLicensesController } from './module-licenses.controller';
import { LicenseRemindersService } from './license-reminders.service';
import { SupportService } from './support.service';
import { SiteNewsletterController } from './site-newsletter.controller';
import { WorkflowsController } from './workflows.controller';
import { WorkflowConfigsController } from './workflow-configs.controller';
import { FlowSteps } from './flow-steps';
import { FlowComposeService } from './flow-compose';
import { StaticDataController } from './static-data.controller';
import { AuditController } from './audit.controller';
import { AssistantController } from './assistant.controller';
import { AvatarsController } from './avatars.controller';
import { AssistantService } from './assistant.service';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { NotificationsGateway } from './notifications.gateway';
import { BasicDataController } from './basicdata.controller';
import { BasicDataService } from './basicdata.service';
import { FieldsController } from './fields.controller';
import { FieldsService } from './fields.service';
import { DbService } from './db.service';
import { ImportExportController } from './import-export.controller';
import { ImportExportService } from './import-export.service';
import { CalendarFeedController } from './calendar-feed.controller';
import { McpOAuthController } from './mcp-oauth.controller';
import { McpController } from './mcp.controller';
import { McpServerController } from './mcp-server.controller';
import { McpCleanupService } from './mcp-cleanup.service';
import { CalendarFeedService } from './calendar-feed.service';
import { AiSettingsController } from './ai-settings.controller';
import { OperatorController } from './operator.controller';
import { OperatorStaticDataController } from './operator-static-data.controller';
import { TwoFactorController } from './two-factor.controller';
import { LinkedLoginsController } from './linked-logins.controller';
import { ExchangeRatesController } from './exchange-rates.controller';
import { PostcodesController } from './postcodes.controller';
import { ScimController } from './scim.controller';
import { EsignController } from './esign.controller';
import { EsignService } from './esign.service';
import { MonitorService } from './monitor.service';
import { AiBudgetService } from './ai-budget.service';
import { ReceiptReaderService } from './receipt-reader.service';
import { WebsiteImportService } from './website-import.service';
import { WebsiteViewsService } from './website-views.service';
import { loadApiPlugins } from './plugins';
import { TemplatesSyncService } from './templates-sync';
import { OrgScopeInterceptor } from './org-scope.interceptor';
import { HistoryController } from './history.controller';
import { JobsController } from './jobs.controller';
import { JobsService } from './jobs.service';
import { API_PLUGINS, PluginRegistrar } from './plugin-registrar';

// Plugins (plugins/<id>, docs/PLUGINS.md): their controllers and providers join the core's.
const plugins = loadApiPlugins();

@Module({
  controllers: [
    ScreenShareController,
    DemoController,
    HealthController,
    AboutController,
    AuthController,
    BackupCopyController,
    BackupRestoreController,
    UsersController,
    BasicDataController,
    FieldsController,
    OrgsController,
    PermissionsController,
    RolesController,
    OrgRolesController,
    TeamsController,
    ProjectsController,
    CustomersController,
    VaultController,
    VaultDocumentsController,
    ProjectTimeController,
    WorkTimeController,
    AbsencesController,
    AbsenceBlocksController,
    BalancesController,
    WorkSchedulesController, VacationController, IncapacityController,
    TeamOverviewController,
    EmploymentController,
    EmailChangeController,
    LocationsController,
    FlowsController,
    FlowTriggersController,
    NewsController,
    EventsController,
    EventSignupsController,
    LibraryController,
    ListsController,
    PublicLibraryController,
    OrgMoveController,
    WebsiteController,
    WebsiteLoginController,
    PublicSiteController,
    PublicNewsController,
    DocumentsController,
    PersonDocumentsController,
    DirectoryController,
    ReportsController,
    RulebooksController,
    SetupController,
    SavedReportsController,
    PersonnelDocumentsController,
    WeekReportController,
    TimesheetsController,
    ProjectTimesheetsController,
    SiteContactController,
    SupportController,
    ModuleLicensesController,
    SiteNewsletterController,
    WorkflowsController, WorkflowConfigsController,
    StaticDataController,
    AuditController,
    AssistantController,
    AvatarsController,
    NotificationsController,
    ImportExportController,
    CalendarFeedController,
    McpOAuthController,
    McpController,
    McpServerController,
    AiSettingsController,
    OperatorController,
    OperatorStaticDataController,
    TwoFactorController,
    OrgMailController,
    TestMailboxController,
    SentMailController,
    BookingsController,
    ReceivedMailController,
    LinkedLoginsController,
    ExchangeRatesController,
    PostcodesController,
    ScimController,
    EsignController,
    HistoryController,
    JobsController,
    ...plugins.controllers,
  ],
  providers: [
    VaultGroupsService,
    IncapacityService,
    JobsService,
    TemplatesSyncService,
    EsignService,
    FlowSteps,
    FlowComposeService,
    DbService,
    AiBudgetService,
    ReceiptReaderService,
    WebsiteImportService,
    WebsiteViewsService,
    ImportExportService,
    CalendarFeedService,
    ProjectTimeService,
    WorkTimeService,
    BalancesService,
    FlowsService,
    ProjectsService,
    BillablesService,
    PaymentTakersService,
    BookingsService,
    LedgerService,
    ReturnablesService,
    ListsReadService,
    ProjectBillingService,
    DemoPoolService,
    PeopleService,
    OrganizationsService,
    StructureService,
    AbsencesReadService,
    StaticDataService,
    EmploymentService,
    PersonnelFilesService,
    TimesheetsReadService,
    VaultService,
    CustomersService,
    TriggersService,
    CoreEventsService,
    ReportsService,
    RulebooksService,
    RulebookMonthsService,
    ReportSchedulesService,
    MailOutboxService,
    TestMailboxService,
    SentMailService,
    ReceivedMailService,
    WorkTimeModelService,
    DocumentsService,
    OrgMoveService,
    TimesheetDocumentsService,
    ForwardMailService,
    RbacService,
    ScreenShareService,
    AuditService,
    MonitorService,
    VersionsService,
    BackupRestoreService,
    WorkflowsService,
    WorkflowDuesService,
    AssistantService,
    NotificationsService,
    NotificationsGateway,
    SupportService,
    LicenseRemindersService,
    EventMailService,
    CalendarMailService,
    EventInboxService,
    EventSignupsPurgeService,
    McpCleanupService,
    BasicDataService,
    FieldsService,
    { provide: API_PLUGINS, useValue: plugins.plugins },
    PluginRegistrar,
    ...plugins.providers,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    // An unexpected error answers `server-error` with a reference that is also in the log (server-error.filter.ts).
    { provide: APP_FILTER, useClass: ServerErrorFilter },
    { provide: APP_INTERCEPTOR, useClass: OrgScopeInterceptor },
    { provide: APP_INTERCEPTOR, useClass: AccessCacheInterceptor },
    { provide: APP_INTERCEPTOR, useClass: ModuleGateInterceptor },
  ],
})
export class AppModule {}
