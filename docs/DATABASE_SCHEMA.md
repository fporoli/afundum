# Worktime Database Schema

Postgres · Liquibase · Drizzle ORM

90 core tables in `apps/api/src/db/schema.ts` (plus the `audit` view and 10 enum types) are covered below across subsystems; the open example plugin's table (`notes`) is listed separately below, and each private module documents its own.\
Many tenant-owned tables carry `organization_id` directly; global tables and tables scoped through a parent relationship do not.\
Every table with `organization_id` is under Row-Level Security (164-172 and each plugin's changeset, docs/dev/ACCESS.md "Row-Level Security"), and so is every table whose rows belong to one through a parent row (173, `org_isolation_via`); rows without an organization are shared only in `news_posts` and `cases.assessment_templates`.\
`project_times.organization_id` is required because every entry belongs to an organization whether or not it is tagged to a project.\
Each section below is a self-contained entity-relationship diagram for one subsystem; tables that also appear elsewhere (mainly `organizations` and `users`) are shown with just their primary key for context — their full column list lives in the section where they're introduced.

**Notation:** `PK` primary key · `FK` foreign key · `UK` unique constraint.
Routine creation/update timestamps are omitted for clarity; timestamps that are
part of a table's domain data or history are shown.

## Identity & Organizations (4 tables)

Users, how they authenticate, and the tenant tree they belong to. Security
settings and SSO federation live directly on the organization row, not in side
tables. `organizations.settings` (jsonb) also holds `branding`: the organization's
header/page/sidebar colors and logo (see `packages/shared/src/branding.ts`), and
`twoFactor` (`off` / `privileged` / `all`): who must use two-step login.
A user row is one person in one organization (`organization_id`, 178; the same address may have a row in
several, unique per organization; Row-Level Security by it, 179); `login` holds how it signs in (password hash, SSO logins; docs/dev/ACCESS.md
"Logins"), and the person's two-step login (`login.twoFactor`, 180; one per address, on one of its rows): the
authenticator secret (encrypted with a key derived from `API_JWT_SECRET`), whether a first code confirmed it, the
one-time recovery codes as hashes and the last time step used (each code works once).
`user_identities` went in 180, `user_two_factor` (099) in 197 (180 and 197 copied it into `login.twoFactor`).
`organizations.enforce_mfa` is not read.

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ USERS : "organization_id"
    USERS ||--o| USER_TWO_FACTOR : "no longer read (180)"
    USERS ||--o{ ORGANIZATIONS : "created_by_user_id"
    ORGANIZATIONS ||--o{ ORGANIZATION_DOMAINS : "claims"
    ORGANIZATIONS ||--o{ ORGANIZATIONS : "parent_organization_id"

    USERS {
        uuid id PK
        uuid organization_id FK "nullable; UK with email"
        citext email
        jsonb login "password hash, SSO logins"
        timestamptz email_verified_at "nullable"
        varchar display_name
        varchar avatar_url "nullable"
        enum status
        varchar locale
        varchar timezone
        varchar first_name "nullable"
        varchar middle_name "nullable"
        varchar last_name "nullable"
        jsonb settings
        jsonb basicdata "personal data"
    }
    USER_TWO_FACTOR {
        uuid user_id PK "FK users"
        text secret_enc "AES-256-GCM"
        boolean enabled
        text_array recovery_hashes
        bigint last_step
    }
    ORGANIZATIONS {
        uuid id PK
        uuid parent_organization_id FK "self-referencing, nullable"
        citext slug UK
        varchar name
        enum type "personal / team / enterprise"
        varchar avatar_url "nullable"
        uuid created_by_user_id FK "nullable (179)"
        boolean is_active
        varchar country
        text time_zone "154: business date, default Europe/Zurich"
        boolean enforce_sso
        boolean enforce_mfa
        text_array allowed_email_domains
        int session_duration_minutes "default 1440"
        inet_array ip_allowlist
        jsonb sso_config "protocol, idp_entity_id, idp_sso_url, is_active…"
        jsonb settings "generic per-org feature bucket"
    }
    ORGANIZATION_DOMAINS {
        uuid id PK
        uuid organization_id FK
        citext domain UK
        varchar verification_token
        timestamptz verified_at "nullable"
        boolean auto_join_enabled
    }
```

> Folded in from two 1:1 tables that used to sit beside `organizations` —
> `organization_settings` (flattened into real columns) and
> `sso_configurations` (kept as the `sso_config` JSON blob, same field names).

## Basic Data History (in `versions`)

Each user has a JSON document for personal data on `users.basicdata`.
Change requests and approved/rejected revisions are recorded in one history per user: the `versions` row with `source_table = 'basicdata'` and the user's id (116; before, the table `basicdata_versions`).
The application owns the shape and status values in its `history` array (`basicdata.service.ts`); the row is created with the first entry.

## Access Control / RBAC (8 tables)

Every role belongs to one organization (`organization_id NOT NULL`: 169 copied the former system-wide roles into
every organization, 171 removed them). A membership holds **any number** of roles at once, through
`membership_roles` — permissions are additive across them.

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ ROLES : "defines"
    ROLES ||--o{ ROLE_PERMISSIONS : "grants"
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : "granted via"
    ORGANIZATIONS ||--o{ ORGANIZATION_MEMBERSHIPS : "admits"
    USERS ||--o{ ORGANIZATION_MEMBERSHIPS : "joins"
    ORGANIZATIONS ||--o{ DEPARTMENTS : "has"
    USERS ||--o{ DEPARTMENTS : "leader_user_id"
    USERS ||--o{ EMPLOYEE_ASSIGNMENTS : "user_id / manager_user_id"
    DEPARTMENTS ||--o{ EMPLOYEE_ASSIGNMENTS : "department_id"
    ORGANIZATION_MEMBERSHIPS ||--o{ MEMBERSHIP_ROLES : "holds"
    ROLES ||--o{ MEMBERSHIP_ROLES : "granted as"
    USERS ||--o{ MEMBERSHIP_ROLES : "granted_by_user_id"
    ORGANIZATIONS ||--o{ ORGANIZATION_INVITATIONS : "sends"
    ROLES ||--o{ ORGANIZATION_INVITATIONS : "pre-assigns"
    USERS ||--o{ ORGANIZATION_INVITATIONS : "invited_by_user_id"

    ROLES {
        uuid id PK
        uuid organization_id FK
        varchar name
        varchar description "nullable"
        boolean is_system_role
        jsonb settings
        jsonb translations "locale -> display_name"
        uuid_array admin_user_ids "legacy, no longer read"
    }
    PERMISSIONS {
        varchar id PK "e.g. teams:manage"
        varchar description
    }
    ROLE_PERMISSIONS {
        uuid role_id PK "FK -> roles"
        varchar permission_id PK "FK -> permissions"
    }
    ORGANIZATION_MEMBERSHIPS {
        uuid id PK
        uuid organization_id FK
        uuid user_id FK
        enum status "active / invited / suspended"
        varchar scim_external_id "nullable"
        timestamptz joined_at "nullable — when the account joined"
        boolean is_active
        date start_date "nullable — employment start (balances count from it)"
        date probation_until "nullable"
        timestamptz exit_at "nullable — membership end; must be after joined_at when both are set"
        uuid deputy_user_id FK "nullable — substitute for flows when absent"
        jsonb permit_note "nullable — sealed, HR's note on the residence permit (163)"
        jsonb settings "free-form per-membership bucket: validity dates, planned holidays, etc."
    }
    DEPARTMENTS {
        uuid id PK
        uuid organization_id FK
        text name "unique per org"
        text code "unique per org"
        uuid leader_user_id FK "nullable — default leader, only suggested as manager"
        boolean is_active
        int sort_order
    }
    EMPLOYEE_ASSIGNMENTS {
        uuid id PK
        uuid organization_id FK
        uuid user_id FK
        date valid_from "unique per (org, user); in force until the next row"
        uuid department_id FK "nullable"
        text job_function "nullable"
        uuid manager_user_id FK "nullable — who approvals route to; null = top of chain"
        uuid location_id FK "nullable"
        boolean is_management
    }
    MEMBERSHIP_ROLES {
        uuid membership_id PK "FK -> organization_memberships"
        uuid role_id PK "FK -> roles"
        timestamptz granted_at
        uuid granted_by_user_id FK "nullable"
    }
    ORGANIZATION_INVITATIONS {
        uuid id PK
        uuid organization_id FK
        citext email
        uuid role_id FK "single role — extra roles are granted after acceptance"
        varchar token UK
        uuid invited_by_user_id FK
        enum status "pending / accepted / revoked / expired"
        timestamptz expires_at
    }
    USERS { uuid id PK }
    ORGANIZATIONS { uuid id PK }
```

> One membership row per `(organization_id, user_id)` — `uq_org_user_membership`
> — but any number of rows in `membership_roles` for it. Granting or revoking a
> role is governed by `canManageRole`: a role only owners appoint (`roleNeedsOwner`, `ownerAppoints`: `owner`, `admin`,
> `hr`, `billing_admin` and the organization's own roles) takes an owner; any other role whoever may edit `nav.users`
> for everyone (`reachesAll`) or an owner (`roles.admin_user_ids` is not read for access; only moving an organization
> carries it along). A member's
> manager is the `manager_user_id` of their `employee_assignments` row in force
> (latest `valid_from` on or before the day): who their timesheet and absence
> submissions route to (see Timesheets below); a change is a new dated row, so the
> history stays.

## Teams (2 tables)

A team rosters existing org memberships, not users directly. Each team has one
designated lead (an org admin's call, not the members' own) who — along with
org admins — is the only one allowed to onboard/offboard members on that team;
a team-specific role can additionally be layered on each seat.

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ TEAMS : "has"
    USERS ||--o{ TEAMS : "lead_user_id"
    TEAMS ||--o{ TEAM_MEMBERS : "rosters"
    ORGANIZATION_MEMBERSHIPS ||--o{ TEAM_MEMBERS : "placed as"
    ROLES ||--o{ TEAM_MEMBERS : "team_role_id"

    TEAMS {
        uuid id PK
        uuid organization_id FK
        varchar name "unique per org"
        text code "unique per org"
        varchar description
        uuid lead_user_id FK "nullable — onboard/offboard rights on this team"
    }
    TEAM_MEMBERS {
        uuid team_id PK "FK -> teams"
        uuid membership_id PK "FK -> organization_memberships"
        uuid team_role_id FK "nullable"
    }
    ORGANIZATION_MEMBERSHIPS { uuid id PK }
    USERS { uuid id PK }
    ROLES { uuid id PK }
    ORGANIZATIONS { uuid id PK }
```

## Projects & Time Tracking (4 tables)

Work entries tag an optional project/subproject; both fall back to null on
delete rather than orphan the entry. `projects.team_ids` (219) limits a project to
teams: only their members and leads, and the project's owner, book time on it;
an empty list is open to everyone. A team a project still names
can't be deleted (`teams.controller.ts`).

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ PROJECTS : "owns"
    PROJECTS ||--o{ SUBPROJECTS : "breaks into"
    USERS ||--o{ PROJECTS : "owner_user_id"
    USERS ||--o{ SUBPROJECTS : "owner_user_id"
    USERS ||--o{ PROJECT_TIMES : "logs"
    ORGANIZATIONS ||--o{ PROJECT_TIMES : "scopes"
    PROJECTS ||--o{ PROJECT_TIMES : "tags"
    SUBPROJECTS ||--o{ PROJECT_TIMES : "tags"
    PROJECTS ||--o{ PROJECT_TEAMS : "limited to"
    TEAMS ||--o{ PROJECT_TEAMS : "team_id"

    PROJECT_TEAMS {
        uuid project_id PK,FK
        uuid team_id PK,FK
    }
    PROJECTS {
        uuid id PK
        uuid organization_id FK
        varchar name
        uuid owner_user_id FK "nullable"
        varchar cost_item "nullable"
        enum type "internal / customer / research"
        uuid customer_id FK "nullable"
        text customer_reference "nullable"
        uuid customer_contact_id FK "nullable"
    }
    SUBPROJECTS {
        uuid id PK
        uuid project_id FK
        uuid organization_id FK
        varchar name
        uuid owner_user_id FK "nullable"
        varchar cost_item "nullable"
        enum type "phase / work_package / task"
        text customer_reference "nullable"
        uuid customer_contact_id FK "nullable"
        timestamptz closed_at "nullable"
    }
    PROJECT_TIMES {
        uuid id PK
        uuid user_id FK
        uuid organization_id FK "required — every entry is org-scoped"
        uuid project_id FK "nullable"
        uuid subproject_id FK "nullable"
        timestamptz start_time
        timestamptz end_time "check: end_time > start_time"
        text comment "nullable, internal"
        text description "nullable, item text a customer sees (129)"
    }
    ORGANIZATIONS { uuid id PK }
    USERS { uuid id PK }
```

`customers` and `customer_contacts` (127): whom the organization works for, with address, language and contact people; a project names its customer (`projects.customer_id`), the customer's reference (`customer_reference`, e.g. an authority's file number) and the contact it goes to (`customer_contact_id`); a subproject may have its own reference and contact.\
143 adds a customer's `number` (unique per organization, the next free one on creation), `category` (customer, prospect, supplier, partner), `website`, `vat_number`, `register_number`, `owner_user_id` (whom of the organization it deals with) and `notes`; `customer_notes` is its history (kind note, call, meeting, mail or chat (188), `happened_on`, subject, text, optionally one of its projects, the author).\
160 adds `customer_notes.happened_time`, an entry's time of day (the organization's), optional.\
`customer_documents` (158) are a customer's own files: the document (`document_id`, cascade), an optional `title` and who added it (`uploaded_by_user_id`); when it was added is the document's `created_at`.\
What the organization calls them (Kunde, Auftraggeber, Mandant) is `organizations.settings.customers.term`.

## Timesheets (2 tables)

Month-end lock/approve state for a person's booked hours.

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ TIMESHEET_PERIODS : "locks by month"
    USERS ||--o{ TIMESHEET_PERIODS : "owns"
    USERS ||--o{ TIMESHEET_PERIODS : "reviewed_by_user_id"

    TIMESHEET_PERIODS {
        uuid id PK
        uuid organization_id FK
        uuid user_id FK
        date period_start
        date period_end "check: period_end > period_start"
        enum status "open / submitted / approved / rejected"
        timestamptz submitted_at "nullable"
        uuid reviewed_by_user_id FK "nullable"
        timestamptz reviewed_at "nullable"
        text review_note
    }
    ORGANIZATIONS { uuid id PK }
    USERS { uuid id PK }
```

> One period per `(organization_id, user_id, period_start)` —
> `uq_timesheet_period`. Work-time and absence writes are rejected once the
> covering period is `submitted` or `approved`.
>
> `project_time_periods` is the project timesheet: one row per
> `(organization_id, user_id, project_id, period_start)`
> (`uq_project_time_periods`), with the same statuses, approved by the
> project's owner. A `submitted` or `approved` row locks that person's
> project time on that project in that month; the working-time timesheet
> does not lock project time.

## Attendance & Balances (8 tables)

`work_times` is the attendance clock (check-in/check-out stamps) — distinct
from `project_times`, which tags hours against a project/activity rather
than recording whether someone was at work at all. A person's daily target
comes from `work_schedules` (minutes per weekday, with history), public
holidays (the built-in days of the region in `organizations.settings.holidayRegion` or of the
person's location, from the pack of `organizations.country` (151, docs/dev/COUNTRIES.md), plus
`org_holidays`) and approved `absences` (see `packages/shared/src/worktime.ts`).
A schedule with `time_recording = 'none'` (095, with `exemption_reason`
`senior_executive` or `waiver`) has no target, timesheet or overtime; `daily`
is reserved. `organization_memberships.probation_until` is a person's end of
probation where it differs from `settings.vacation.probationMonths`;
`deputy_user_id` (117) is who takes the person's flow steps while they are away.

Balances are derived (`apps/api/src/balances.service.ts`). Approving a
working-time timesheet closes its month: `work_time_months` freezes target,
attendance, holiday and absence minutes (per absence type), vacation days
taken and Überzeit (`legal_overtime_minutes`; NULL for months closed before
046, computed from attendance); reopening the timesheet deletes the row. Months not closed are computed
live. The overtime balance is the sum of the months' differences plus
`balance_adjustments` (opening balance, correction, payout; minutes for
overtime, full-time days for vacation). Überzeit (legal overtime, Swiss ArG) is
the share of attendance beyond `settings.legalMaxWeeklyMinutes` (45 h default)
per calendar week; it is part of the overtime balance, tracked as its own
account against `settings.legalOvertimeYearLimitMinutes` (170 h / 140 h), and
`legal_overtime` adjustments (e.g. a payout) move both. Vacation is counted in full-time days:
the yearly entitlement follows the rules in `settings.vacation` (095: dated
base days, management days for `employee_assignments.is_management`, age steps;
without rules `settings.vacationDaysPerYear`, default 25, less a twelfth per
full 21.75 working days of absence types marked `unpaid`, 096) prorated
by the schedule's workload and the counting start, unless `vacation_entitlements`
sets that year's days for the person; days taken come from approved
`vacation` absences; the rest carries over to the next year. Balances count
from `settings.balancesStartDate`, else from each person's first recorded
activity. The earlier ledger (`work_time_balance_entries` / `work_time_balances`), migrated by 042, was dropped by 116.

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ WORK_TIMES : "scopes"
    USERS ||--o{ WORK_TIMES : "logs"
    ORGANIZATIONS ||--o{ ABSENCES : "scopes"
    USERS ||--o{ ABSENCES : "requests"
    USERS ||--o{ ABSENCES : "reviewed_by_user_id"
    ORGANIZATIONS ||--o{ ABSENCE_BLOCKS : "scopes"
    USERS ||--o{ WORK_SCHEDULES : "works to"
    ORGANIZATIONS ||--o{ ORG_HOLIDAYS : "observes"
    USERS ||--o{ WORK_TIME_MONTHS : "closed month"
    TIMESHEET_PERIODS ||--o| WORK_TIME_MONTHS : "approval closes"
    USERS ||--o{ BALANCE_ADJUSTMENTS : "adjusted"
    USERS ||--o{ VACATION_ENTITLEMENTS : "entitled"

    WORK_TIMES {
        uuid id PK
        uuid user_id FK
        uuid organization_id FK
        timestamptz check_in
        timestamptz check_out "nullable — null means still checked in"
        text comment "nullable"
        boolean home_office
        varchar client_ip "nullable"
        text late_reason "nullable — why a session was recorded late, 1-500 characters (152)"
    }
    ABSENCES {
        uuid id PK
        uuid organization_id FK
        uuid user_id FK
        date date_start
        date date_end "check: date_end >= date_start"
        varchar absence_type "default 'vacation' — static_data-backed (entity=absences, enum_name=absence_type)"
        boolean half_day "default false — check: only true when date_start = date_end"
        uuid document_id FK "nullable -> documents; evidence for this request"
        enum status "pending / approved / rejected"
        uuid reviewed_by_user_id FK "nullable"
        timestamptz reviewed_at "nullable"
        text review_note "nullable"
        text note "nullable — requester's own note"
    }
    ABSENCE_BLOCKS {
        uuid id PK
        uuid organization_id FK
        varchar name
        text note "nullable"
        date date_start
        date date_end "check: date_end >= date_start"
        varchar scope "organization / department / team / project"
        uuid department_id FK "nullable — set only for scope department"
        uuid team_id FK "nullable — set only for scope team"
        uuid project_id FK "nullable — set only for scope project"
        varchar mode "warn / approval / block"
        uuid created_by_user_id FK "nullable"
    }
    WORK_SCHEDULES {
        uuid id PK
        uuid organization_id FK
        uuid user_id FK
        date valid_from
        numeric workload_percent
        int_array day_minutes "Mon..Sun"
        text time_recording
        text exemption_reason "nullable"
    }
    ORG_HOLIDAYS {
        uuid id PK
        uuid organization_id FK
        date date
        text name
        numeric fraction
        boolean observed "false = canton holiday worked"
        uuid location_id FK "nullable"
    }
    WORK_TIME_MONTHS {
        uuid id PK
        uuid organization_id FK
        uuid user_id FK
        date month
        uuid timesheet_period_id FK
        int scheduled_minutes
        int holiday_minutes
        jsonb absence_minutes "per absence type"
        int target_minutes
        int actual_minutes
        int delta_minutes
        int legal_overtime_minutes
        numeric vacation_days
        uuid closed_by_user_id FK "nullable"
        timestamptz closed_at
    }
    BALANCE_ADJUSTMENTS {
        uuid id PK
        uuid organization_id FK
        uuid user_id FK
        text balance "overtime | legal_overtime | vacation"
        text kind "opening | correction | payout"
        date effective_date
        numeric amount "minutes or days"
        text note "nullable"
        uuid created_by_user_id FK "nullable"
    }
    VACATION_ENTITLEMENTS {
        uuid id PK
        uuid organization_id FK
        uuid user_id FK
        int year
        numeric days
        text note "nullable"
    }
    TIMESHEET_PERIODS { uuid id PK }
    ORGANIZATIONS { uuid id PK }
    USERS { uuid id PK }
```

> One open session per person and organization (a user row is one person in one
> organization since 178) — enforced by `uq_work_times_one_open_session`, a unique index on `user_id` where
> `check_out IS NULL`. `work_time_months` has one row per
> `(organization_id, user_id, month)` (`uq_work_time_months`); absences are
> refused for days in a submitted or approved month, whose numbers are frozen.

## Documents (3 tables)

Generic uploaded-file metadata (e.g. a doctor's note for an absence)
— one table reused by any record that needs at most one
evidence attachment, rather than a bespoke table per attachment kind. The
owning record (e.g. `absences`) holds the relationship, via its own
nullable `document_id` FK into this table; access control is always
checked through that owning row (its own owner/manager/admin rules), never
through `documents` directly. The file itself lives on local disk under
the API server (path controlled by `DOCUMENTS_DIR`), keyed by
`storage_path`.

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ DOCUMENTS : "scopes"
    USERS ||--o{ DOCUMENTS : "uploaded_by_user_id"

    DOCUMENTS {
        uuid id PK
        uuid organization_id FK
        text file_name
        text mime_type
        integer size_bytes
        text storage_path "relative path under DOCUMENTS_DIR"
        text source_table "polymorphic — no FK, like versions.source_table; diagnostics/cleanup only"
        uuid source_table_id "polymorphic — no FK; diagnostics/cleanup only"
        uuid uploaded_by_user_id FK "nullable"
        timestamptz created_at
        text encrypted_key "wrapped per-file key (AES-256-GCM); NULL = plain file"
        text key_id "ks:<store>:<version>:<org>[:<person>] (key store), e2e:<org>:<person> (confidential), or the DOCUMENTS_KEY fingerprint (older)"
    }
    ORGANIZATIONS { uuid id PK }
    USERS { uuid id PK }
```

> `source_table`/`source_table_id` are a reverse pointer to whatever row
> this was uploaded for (e.g. `('absences', <absence id>)`) — useful for
> "every document ever attached to record X" queries, but not what access
> control or the UI's "does this record have a document" check goes
> through; that's always the owning row's own `document_id` FK (a record
> can only ever have the *one* document that FK currently points to).
> Uploading a replacement deletes the previous `documents` row and file
> rather than keeping history.

`timesheet_documents` (057, 059) links an issued PDF to a person and a month:
`kind = 'timesheet'` is the working-time timesheet of `timesheet_period_id`;
`kind = 'project_timesheet'` is the monthly project report (all of the
person's projects that month, each with its approval status), identified by
person and `period_start`. Approving or reopening a month issues a new
version and sets `superseded_at` on the previous one, so at most one row per
timesheet / person-month is current (partial unique indexes). The Documents
page lists these with the person's absence evidence, the
attachments of their flows and the personnel-file documents shared with
them.

Files are encrypted at rest (060): each with its own key (`encrypted_key`, `key_id`),
wrapped in the key store by the key of the person the document is about, else the
organization's; older files by the master key `DOCUMENTS_KEY` (docs/dev/FEATURES.md).

`personnel_documents` (061) is HR's personnel file: one row per document HR
keeps for a person (`category` evaluation, bonus, contract, certificate,
salary, other; optional `document_date`), shared with the person when
`visible_to_employee`.

```mermaid
erDiagram
    DOCUMENTS ||--o| PERSONNEL_DOCUMENTS : "document_id"
    USERS ||--o{ PERSONNEL_DOCUMENTS : "user_id / uploaded_by_user_id"

    PERSONNEL_DOCUMENTS {
        uuid id PK
        uuid organization_id FK
        uuid user_id FK "whose file"
        uuid document_id FK "unique"
        text title
        text category
        date document_date "nullable"
        date effective_date "nullable"
        date follow_up_date "nullable"
        boolean visible_to_employee
        boolean visible_to_manager
        boolean require_ack
        timestamptz acknowledged_at "nullable"
        uuid uploaded_by_user_id FK "nullable"
    }
    DOCUMENTS { uuid id PK }
    USERS { uuid id PK }
```

```mermaid
erDiagram
    DOCUMENTS ||--o| TIMESHEET_DOCUMENTS : "document_id"
    USERS ||--o{ TIMESHEET_DOCUMENTS : "user_id"
    TIMESHEET_PERIODS ||--o{ TIMESHEET_DOCUMENTS : "timesheet_period_id"

    TIMESHEET_DOCUMENTS {
        uuid id PK
        uuid organization_id FK
        uuid user_id FK
        uuid document_id FK
        text kind "timesheet | project_timesheet"
        uuid timesheet_period_id FK "kind timesheet only"
        date period_start
        timestamptz issued_at
        timestamptz superseded_at "set when a newer version is issued or the month reopened"
    }
    DOCUMENTS { uuid id PK }
    USERS { uuid id PK }
    TIMESHEET_PERIODS { uuid id PK }
```

## Workflows & Notifications (3 tables)

Generic, definition-driven approval/request workflows (e.g. "reopen my
approved month") that can be assigned to one or more users or to a whole
team, plus the per-recipient notification rows they — and other events —
generate.

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ WORKFLOW_DEFINITIONS : "defines"
    WORKFLOW_DEFINITIONS ||--o{ WORKFLOWS : "instantiates"
    TEAMS ||--o{ WORKFLOWS : "assigned_to_team_id"
    ORGANIZATIONS ||--o{ NOTIFICATIONS : "scopes"
    USERS ||--o{ NOTIFICATIONS : "recipient_user_id"
    WORKFLOWS ||--o{ NOTIFICATIONS : "raised by"

    WORKFLOW_DEFINITIONS {
        uuid workflow_def_id PK
        uuid organization_id FK
        text name
        text description "nullable"
        jsonb steps "ordered step definitions — shape owned by the app, not enforced here"
        jsonb config "nullable — configurable workflow JSON"
    }
    WORKFLOWS {
        uuid workflow_id PK
        uuid workflow_def_id FK
        uuid organization_id FK "required since 107"
        text source_table "polymorphic — no FK, like versions.source_table"
        uuid source_table_uuid "polymorphic — no FK"
        jsonb workflow_data
        jsonb steps "nullable — snapshot at start"
        timestamptz workflow_started "nullable"
        timestamptz workflow_finished "nullable"
        timestamptz workflow_to_be_finished_until "nullable"
        text step "nullable — current step name"
        text step_status "nullable — free text, no CHECK"
        timestamptz workflow_step_started "nullable"
        timestamptz workflow_step_finished "nullable"
        timestamptz workflow_step_to_be_finished_until "nullable"
        uuid_array assigned_to_user_id "nullable, no FK (array)"
        uuid assigned_to_team_id FK "nullable"
        jsonb notification
    }
    NOTIFICATIONS {
        uuid id PK
        uuid organization_id FK
        uuid recipient_user_id FK
        text type
        text title
        text body "nullable"
        text source_table "polymorphic — no FK"
        uuid source_table_uuid "polymorphic — no FK"
        uuid workflow_id FK "nullable"
        jsonb data
        timestamptz read_at "nullable"
        timestamptz created_at
    }
    ORGANIZATIONS { uuid id PK }
    USERS { uuid id PK }
    TEAMS { uuid id PK }
```

> `chk_workflows_assignee_required`: a workflow must have `assigned_to_user_id`
> and/or `assigned_to_team_id` set. Notifications get one row per
> `(recipient, event)` rather than a single JSON blob on `workflows` — a
> team-assigned step must notify every member independently, each with their
> own read state. `NotificationsGateway` (WebSocket) only pushes a live copy
> of a row that already exists here, so a missed push is never a lost
> notification, only a delayed one.

## Flows (2 tables)

The "flows" module (052, renamed from requests in 110): a Free Flow a person
sends to their line manager or to a department, or a flow of the organization's
own type with set steps (`target_kind = 'workflow'`), with a message thread. Who handles it is not stored: for
`target_kind = 'manager'` it is the requester's manager in force
(`employee_assignments`), for `'department'` everyone whose assignment in force
is in `target_department_id` plus its leader. Changes notify the other side
through `notifications` (`source_table = 'flows'`). Since 069 a flow has
a type (`flow_type`, a key of the `flows`/`flow_type` static_data row),
an `urgent` flag (urgent open flows are listed first) and an optional
`link_url` (http(s) only).
A message's attachments are the documents that name it (`documents.source_table = 'flow_messages'`, `source_table_id` = the message; 115 dropped the link table `flow_message_documents`).

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ FLOWS : "scopes"
    USERS ||--o{ FLOWS : "requester_user_id"
    USERS ||--o{ FLOWS : "assignee_user_id"
    DEPARTMENTS ||--o{ FLOWS : "target_department_id"
    FLOWS ||--o{ FLOW_MESSAGES : "thread"
    FLOW_MESSAGES ||--o{ DOCUMENTS : "attachments (source_table_id)"
    USERS ||--o{ FLOW_MESSAGES : "author_user_id"

    FLOWS {
        uuid id PK
        uuid organization_id FK
        uuid requester_user_id FK "nullable — NULL for module/trigger tasks"
        text target_kind "manager | department | workflow | person"
        uuid target_department_id FK "nullable — set iff target_kind = department"
        uuid about_user_id FK "nullable — person the flow or task is about"
        text subject
        text status "open | in_progress | resolved"
        text flow_type "nullable — key of static_data flows/flow_type"
        boolean urgent
        boolean confidential
        text link_url "nullable — http(s) link, e.g. another ticket"
        date due_date "nullable"
        timestamptz overdue_alerted_at "nullable"
        timestamptz urgent_alerted_at "nullable"
        text source "nullable — trigger or plugin id"
        text source_key "nullable"
        text source_section "nullable"
        jsonb task_data "nullable"
        jsonb custom
        uuid assignee_user_id FK "nullable — the handler who took it"
        timestamptz opened_at
        timestamptz last_activity_at
        timestamptz resolved_at "nullable"
        timestamptz archived_at "nullable — out of the inboxes, read-only"
    }
    FLOW_MESSAGES {
        uuid id PK
        uuid flow_id FK
        uuid author_user_id FK "nullable"
        text kind "message | event"
        text body "nullable — a message needs text or an attachment (checked by the API)"
        jsonb data "event details: status, assignee, archived"
        timestamptz posted_at
    }
    ORGANIZATIONS { uuid id PK }
    USERS { uuid id PK }
    DEPARTMENTS { uuid id PK }
    DOCUMENTS { uuid id PK }
```

## News (3 tables)

The "news" module (080): posts an organization's admin or HR (`nav.news:edit`)
publishes to everyone, or to the departments in `department_ids` (115; empty = everyone; whoever's
assignment in force is in one of them, and its leaders; worked out per call).
`texts` holds a title and a Markdown text per language. `published_at` NULL is a
draft. Publishing notifies the audience (`notifications.source_table = 'news_posts'`)
and optionally mails them a link. `news_post_reads` records when each person
opened a post and, for a post with `require_ack`, confirmed reading it. Pictures
are the documents that name the post (`documents.source_table = 'news_posts'`, 115) and are shown as `![alt](doc:<id>)`.
A post with `organization_id` NULL (082) is product news: written by a
operator for the admins of every organization, never with departments.
A product post with `is_public` (083) is also on the website (`public/news`)
and can be sent to the newsletter's confirmed subscribers; `newsletter_deliveries`
records who got it, so no one gets it twice.

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ NEWS_POSTS : "scopes"
    USERS ||--o{ NEWS_POSTS : "author_user_id"
    NEWS_POSTS ||--o{ NEWS_POST_READS : "read by"
    USERS ||--o{ NEWS_POST_READS : "user_id"
    NEWS_POSTS ||--o{ DOCUMENTS : "pictures (source_table_id)"
    NEWS_POSTS ||--o{ NEWSLETTER_DELIVERIES : "sent to"

    NEWS_POSTS {
        uuid id PK
        uuid organization_id FK "nullable — NULL = product news"
        uuid author_user_id FK "nullable"
        jsonb texts "{ lang: { title, body } }, at least one language"
        boolean require_ack "readers confirm they read it"
        timestamptz published_at "nullable — NULL = draft"
        boolean is_public "product news only: website and newsletter"
        uuid_array department_ids "the audience; empty = everyone (no FK: a deleted department is removed from it)"
        boolean on_website "also on the organization's website (186)"
    }
    NEWSLETTER_DELIVERIES {
        uuid post_id PK, FK
        uuid subscriber_id PK, FK "newsletter_subscribers"
        timestamptz sent_at
    }
    NEWS_POST_READS {
        uuid post_id PK, FK
        uuid user_id PK, FK
        timestamptz read_at
        timestamptz acknowledged_at "nullable"
    }
    ORGANIZATIONS { uuid id PK }
    USERS { uuid id PK }
    DEPARTMENTS { uuid id PK }
    DOCUMENTS { uuid id PK }
```

## Events (4 tables)

```mermaid
erDiagram
    organizations ||--o{ events : "has"
    events ||--o{ event_responses : "answered by"
    users ||--o{ event_responses : "answers"
    events ||--o{ event_guest_responses : "answered by"
    events ||--o{ event_signups : "signed up to"

    events {
        uuid id PK
        uuid organization_id FK
        uuid series_id "weekly series: same id"
        text title
        text description
        text location
        timestamptz starts_at
        timestamptz ends_at "nullable"
        boolean all_day
        boolean ask_response
        uuid created_by FK
        timestamptz cancelled_at "nullable"
        boolean mail_invite "calendar invitation by e-mail"
        timestamptz original_start "RECURRENCE-ID"
        integer ical_sequence
        boolean answers_public "invitees see who comes"
        boolean on_website "also on the organization's website (183)"
        boolean signup_open "sign-ups from the website (200)"
        integer signup_capacity "nullable: no limit"
        timestamptz signup_deadline "nullable: until it begins"
        jsonb signup_spec "the questions"
        uuid[] team_ids "for these teams (219)"
        text[] audience_refs "for a module's audiences: club:group:<id> (219)"
    }
    event_responses {
        uuid event_id PK,FK
        uuid user_id PK,FK
        text answer "yes | no | maybe"
        text reason
        timestamptz answered_at
    }
    event_guest_responses {
        uuid event_id PK,FK
        varchar person_ref PK "a module's person: club:person:<id>"
        text answer "yes | no | maybe"
        text reason
        timestamptz answered_at
        varchar via "link | mail"
    }
    event_signups {
        uuid id PK
        uuid organization_id FK
        uuid event_id FK
        text name
        text email
        text phone
        jsonb answers "label, answer"
        text message
        text status "pending | confirmed | waiting | cancelled"
        text token_hash "SHA-256 of the link's secret"
        timestamptz signed_up_at
        timestamptz confirmed_at "nullable"
    }
```

The tables `event_teams`, `event_audiences` and `project_teams` held the lists before 219; 220 dropped them.

Termine (145, module `events`, `events.controller.ts`): a date for everyone in the organization, or for the members and
leads of its teams (`team_ids`); a weekly series is its occurrences, one row each with the same `series_id` (changed, cancelled
or deleted one at a time or from one on). `event_responses` is each invited person's yes / no / maybe with a reason.
`audience_refs` are the modules' groups a date is for (`<module>:<kind>:<id>`, e.g. a club's Gruppe,
event-audiences.ts); `event_guest_responses` (217) the answers of a module's people without an account (through the
module's page or by mail), which give way to the account's own once they have one.
`mail_invite` (147) sends it as a calendar invitation; `original_start` names an occurrence in the calendars after it
moved, `ical_sequence` counts the changes sent (`event-mail.service.ts`). `answers_public` (148) lets those it is for
see who comes (names and answers, not the reasons).
`event_signups` (200) are sign-ups from the website, anyone's: unconfirmed until the mailed link confirms them, then
with a seat or waiting, moving up when one cancels (`event-signups.ts`).

## Library (2 tables)

```mermaid
erDiagram
    organizations ||--o{ library_folders : "has"
    library_folders ||--o{ library_files : "holds"
    documents ||--|| library_files : "is"
    users ||--o{ library_files : "added"

    library_folders {
        uuid id PK
        uuid organization_id FK
        text level "public | members | board"
        text name
        integer sort_order
    }
    library_files {
        uuid id PK
        uuid organization_id FK
        uuid folder_id FK
        uuid document_id FK
        text name "as the library shows it"
        uuid added_by FK
        timestamptz added_at
    }
```

The library (181, module `library`, `library.controller.ts`): folders at a level (anyone with the public link, the
members, the board) and their files, each a core document (encrypted at rest). A folder with files cannot be removed
(`ON DELETE RESTRICT`); removing a file removes its document.

## Lists (4 tables)

```mermaid
erDiagram
    organizations ||--o{ lists : "has"
    users ||--o{ lists : "owns"
    lists ||--o{ list_entries : "holds"
    users ||--o{ list_entries : "added"
    list_entries ||--o{ documents : "photos"
    list_entries ||--o{ list_entry_interests : "interests"
    users ||--o{ list_entry_interests : "is interested"
    lists ||--o{ list_counts : "stocktakings"

    lists {
        uuid id PK
        uuid organization_id FK
        uuid owner_user_id FK "set: a private list"
        text name
        text description
        text icon
        uuid_array department_ids "empty: everyone"
        text entries_by "viewers | managers"
        jsonb fields "the list's own fields"
        jsonb categories
        jsonb functions "check, contact, statuses, expiryDays, stock, places, numbering, numberPrefix"
        text template
    }
    list_entries {
        uuid id PK
        uuid organization_id FK
        uuid list_id FK
        text title
        text body "Markdown"
        text category
        jsonb values "by field key"
        boolean done
        text status "one of the list's statuses"
        uuid added_by FK
        timestamptz added_at
        timestamptz expires_at "with expiry"
        integer number "running number, unique per list"
        jsonb stock "quantity, place, keeper, last count"
    }
    list_entry_interests {
        uuid organization_id FK
        uuid entry_id PK
        uuid user_id PK
        text message
        timestamptz at
    }
    list_counts {
        uuid id PK
        uuid organization_id FK
        uuid list_id FK
        timestamptz started_at
        uuid started_by FK
        timestamptz closed_at "null: open, one per list"
        uuid closed_by FK
        jsonb lines "by entry id: count, found, before, by, at"
    }
```

Lists (190, module `lists`, `lists.controller.ts`): shared lists (no owner, seen by everyone or the departments named) and private ones (`owner_user_id`, removed with the person), with their entries (`ON DELETE CASCADE`).\
An entry's photos are core documents (`source_table` `list_entries`); the API removes them with the entry or its list.\
192 adds an entry's status and end (`status`, `expires_at`) and who is interested in it (`list_entry_interests`, one per person and entry, with a message for its author).\
193 adds the inventory: an entry's running number (`number`, unique per list where set) and stock (`stock`, a JSON object: quantity, place, who keeps it, the last count) and the stocktakings (`list_counts`, one open per list, its counts in `lines` by entry id; removed with the list).

## Website (5 tables)

```mermaid
erDiagram
    organizations ||--o| websites : "has"
    organizations ||--o{ website_pages : "has"
    organizations ||--o{ website_albums : "has"
    organizations ||--o| website_imports : "has"
    organizations ||--o{ website_views : "has"
    events ||--o{ website_albums : "of"

    websites {
        uuid organization_id PK
        text name UK "the subdomain"
        text title
        boolean published
        boolean members_only "only the organization's members, signed in through the app (199)"
        text own_domain "www.<domain>, nullable (201)"
        text own_domain_token "the TXT record's code"
        timestamptz own_domain_verified_at "nullable: not verified; unique among verified"
        text template "classic | modern | friendly | sporty | journal | dark | sidebar | playful | bold | landing | elegant (SITE_TEMPLATES)"
        text font "the text's typeface, nullable: the design's (SITE_FONTS, 204)"
        text heading_font "the titles' typeface, nullable: the design's"
        boolean members_menu "the members' page in the menu (204)"
        text members_title "its entry's own title, nullable: the language's"
        jsonb redirects "the old site's addresses and where they lead (from, to; at most 3000, 205)"
        text language "de | fr | it | en"
        text contact_email "the contact form's; none: no form"
        text custom_css "after the design's"
        text custom_html "own frame; '' = the design's"
        jsonb footer "text ([[next]]: a further column), links {network: https URL}, imprint page, partners' logos (documents of the website); default {} (195)"
        text background "drawn one in the organization's color, photo that comes with the sites (209), or picture; null: the design's ground (208)"
        uuid background_document_id FK "its own picture, a document of the website (208)"
        jsonb look "own colors, titles, corners, buttons and logo over the design (SiteLook, 223); nullable"
        jsonb look_before "the design an import replaced, to take back (SiteDesign, 223); nullable"
    }
    website_pages {
        uuid id PK
        uuid organization_id FK
        text path "'' = home; unique per language (222) among the live pages and among the drafts (206)"
        text title
        text body "Markdown, pictures doc:<id>, blocks [[id]]"
        boolean in_menu
        integer sort_order
        uuid hero_document_id FK "title picture, one of its own"
        text hero_text
        uuid parent_id FK "the page it stands under, one level; null: on its own (198)"
        text menu_group "the title it stands under in that page's submenu; '': none (224)"
        text seo_title "for search engines, at most 70; empty: its title (205)"
        text seo_description "for search engines, at most 300; empty: the start of its text"

        boolean draft "an import's, not on the site until published (206)"
        text imported_from "the old address it was read from (206)"
        text language "fr | it | en | de, nullable: the site's main language (222)"
        uuid translation_of FK "the page of the main language it translates; SET NULL (222)"
    }
    website_imports {
        uuid organization_id PK
        text address "the old site"
        text status "running | done | failed"
        uuid started_by FK
        text step "read | pictures | tidy | done"
        jsonb footer "what the old site's footer said, for the drafts' publishing (222)"
        jsonb design "the old site's look, for the drafts' publishing (SiteDesign, 223); nullable"
        integer pages_found
        integer pages_done
        integer pictures
        boolean tidied
        text error
        jsonb problems "address and error code each, at most 100"
        timestamptz heartbeat_at "real time: one broken off is seen as such"
    }
    website_views {
        uuid organization_id PK
        date day PK "the organization's day"
        text path PK "the page's path as viewed; '' = home"
        integer views "nothing of the visitor kept; 25 months (207)"
    }
    website_albums {
        uuid id PK
        uuid organization_id FK
        text title
        date day
        uuid event_id FK "optional; SET NULL"
        jsonb captions "picture id to its text, at most 300 characters (210)"
    }
```

The organization's website (183, module `website`, `website.controller.ts`, `public-site.controller.ts`): its name is
unique on the instance (`<name>.<SITES_DOMAIN>`); a page's pictures and an album's are core documents. Its design and the pages' title pictures came with 185,
its language, the contact address and the albums with 186, its own CSS and frame with 187, the footer with 195 and the five further designs with 196, the import of an old site (drafts, `website_imports`) with 206, the pages in other languages with 222, the visitor counts (`website_views`) with 207, the background with 208, its photos with 209, its own look with 223; `events.on_website` (183) and `news_posts.on_website` (186) mark the dates and
posts the site's `events` and `news` blocks show.

## Versioning (1 table)

Generic per-record version history: one row per tracked
`(source_table, source_table_uuid)` entity, holding the current version
number plus a full history of past actions.
`organization_id` (174) is the recorded row's organization (`version_org(table, id)` reads it from that row,
VersionsService writes it with every entry); none for a person's own rows (`users`, `basicdata`).
Row-Level Security on it is 175 (after 221 in the changelog; docs/dev/ACCESS.md).

```mermaid
erDiagram
    USERS ||--o{ VERSIONS : "created_by_user_id"
    USERS ||--o{ VERSIONS : "lastmodified_by_user_id"

    ORGANIZATIONS ||--o{ VERSIONS : "organization_id"

    VERSIONS {
        uuid version_id PK
        uuid organization_id FK "nullable — none for a person's own rows (users, basicdata)"
        text source_table "polymorphic — no FK"
        uuid source_table_uuid "polymorphic — no FK"
        integer version_nr "default 1, check: >= 1"
        timestamptz created
        uuid created_by_user_id FK "nullable"
        timestamptz lastmodified
        uuid lastmodified_by_user_id FK "nullable"
        uuid lastmodified_by_workflow_id "polymorphic — no FK"
        jsonb history "past actions: insert / update / update_delta / delete"
    }
    USERS { uuid id PK }
```

> `uq_versions_source_table_record`: one row per `(source_table,
> source_table_uuid)`. `source_table_uuid` and `lastmodified_by_workflow_id`
> are deliberately plain UUID columns with no FK — this table is polymorphic
> across every other table in the schema, so referential integrity for
> "which record" can't be enforced at the DB level here.

## Audit (1 table + 1 view)

Every administrative action (invites, timesheet review, SSO/domain config,
role grants) writes one row here.

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ AUDIT_LOGS : "scopes"
    USERS ||--o{ AUDIT_LOGS : "actor_user_id"

    AUDIT_LOGS {
        uuid id PK
        uuid organization_id FK
        uuid actor_user_id FK "nullable, set null if the user is deleted"
        varchar action "e.g. sso.upsert, timesheet.approve, invitation.send, role.grant"
        varchar target_type
        varchar target_id
        jsonb metadata
        timestamptz created_at
    }
    ORGANIZATIONS { uuid id PK }
    USERS { uuid id PK }
```

> `audit` is a read-only view over `audit_logs` exposing the same rows under
> legacy column names (`uuid`, `entity`, `actionby`) — not a separate table.

## Static Data (1 table)

Admin-managed dropdown/enum values (e.g. a project type list), each organization's own
(`organization_id NOT NULL`, Row-Level Security): the defaults are templates in Git
(`apps/api/templates/static-data.json` and the plugins' `apensum.staticData`), copied into an
organization when it is made and offered to it when they grow (168 moved the former global rows
into every organization; the demo logins went to `instance_settings`).

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ STATIC_DATA : "defines"

    STATIC_DATA {
        uuid id PK
        uuid organization_id FK "the organization's own (168)"
        varchar entity "the table/resource this enum belongs to, e.g. 'projects'"
        uuid entity_uuid "nullable"
        varchar enum_name "e.g. 'project_type'"
        jsonb values "key -> default label"
        jsonb translation "locale -> (key -> translated label), overrides; default {}"
        text_array operator_keys "keys added by instance operators"
        jsonb description "localized list descriptions; default {}"
        integer dialog_width "nullable — edit dialog width in px, 320-1600"
    }
    ORGANIZATIONS { uuid id PK }
```

> One row per `(organization_id, entity, enum_name)` — `uq_static_data_org_entity_enum`.
> Managing it (create/edit/delete) requires being that organization's admin;
> any member can read it. Nothing references `static_data.id` by foreign key —
> consumers (e.g. `absences.absence_type`, entity `"absences"`/enum_name
> `"absence_type"`) match against its `values` keys at the application layer
> instead, falling back to a built-in default set if an org has no override row.

## Enumerated Types (10 enums)

| Enum | Values |
|---|---|
| `user_status` | `active`, `suspended`, `deactivated` |
| `auth_provider_type` | `password`, `google`, `apple`, `github`, `saml_sso`, `oidc`, `passkey` |
| `organization_type` | `personal`, `team`, `enterprise` |
| `membership_status` | `active`, `invited`, `suspended` |
| `invitation_status` | `pending`, `accepted`, `revoked`, `expired` |
| `project_type` | `internal`, `customer`, `research` |
| `subproject_type` | `phase`, `work_package`, `task` |
| `timesheet_status` | `open`, `submitted`, `approved`, `rejected` |
| `absence_status` | `pending`, `approved`, `rejected` |
| `balance_entry_type` | `overtime`, `vacation` |

`workflows.step`/`step_status` are plain, free-form `text` columns, not DB enums.

## Saved reports

`saved_reports` (064) keeps a report of the Reports page under a name: `report_id`
(`packages/shared/src/reports.ts`), `settings` (period preset or custom months,
grouping, filters) and `shared_roles`, role **names** whose members see it too
(names, so an organization's own copy of a role still matches). Only the owner
changes it; everyone runs it with their own rights.

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ SAVED_REPORTS : "organization_id"
    USERS ||--o{ SAVED_REPORTS : "owner_user_id"

    SAVED_REPORTS {
        uuid id PK
        uuid organization_id FK
        uuid owner_user_id FK
        text name
        text report_id
        jsonb settings
        text_array shared_roles
    }
    ORGANIZATIONS { uuid id PK }
    USERS { uuid id PK }
```

`report_schedules` (065) sends a saved report by itself: weekly (`weekday`
1-7) or monthly (`month_day` 1-28) at `hour` in `time_zone`, as `pdf` or
`xlsx`, to `recipient_user_ids`; `next_run_at` is when it is due (the job
runner claims a row by moving it on). Each run writes one `report_runs` row
per recipient, made with that recipient's rights: the file in `documents`
(listed on their Documents page), or `error` when they may not see the report.

```mermaid
erDiagram
    SAVED_REPORTS ||--o| REPORT_SCHEDULES : "saved_report_id"
    REPORT_SCHEDULES ||--o{ REPORT_RUNS : "schedule_id"
    USERS ||--o{ REPORT_RUNS : "user_id (recipient)"
    DOCUMENTS ||--o| REPORT_RUNS : "document_id"

    REPORT_SCHEDULES {
        uuid id PK
        uuid organization_id FK
        uuid saved_report_id FK "unique"
        text frequency "weekly, monthly"
        int weekday "nullable"
        int month_day "nullable"
        int hour
        text time_zone
        text format "pdf, xlsx"
        uuid_array recipient_user_ids
        boolean is_active
        timestamptz next_run_at
        timestamptz last_run_at "nullable"
    }
    REPORT_RUNS {
        uuid id PK
        uuid organization_id FK
        uuid schedule_id FK "nullable"
        uuid user_id FK
        uuid document_id FK "nullable, unique"
        text title
        text period_from
        text period_to
        timestamptz ran_at
        text error "nullable"
    }
    SAVED_REPORTS { uuid id PK }
    USERS { uuid id PK }
    DOCUMENTS { uuid id PK }
```

## Additional Core Tables (20 tables)

Additional core tables in `apps/api/src/db/schema.ts` omitted from the subsystem ER diagrams above:

- **Security, provisioning & integrations:** `scim_tokens` (134: bearer tokens per org for SCIM 2.0 provisioning), `organization_esign_keys` (135: BYOK Skribble/DeepSign credentials, `sealed_secret`), `esign_requests` (135/136: pending/signed e-signature requests), `organization_ai_keys` (125: organization's own Azure OpenAI key sealed under `DOCUMENTS_KEY`).
- **Configuration, rates, locations & year close:** `field_config` (030/063: the organization's configurable form layer; per organization only since 167), `exchange_rates` (100: global and org currency conversion rates), `locations` (087: office/work locations with canton and municipality for holiday rules), `balance_years` (086: yearly closed overtime, legal overtime, and vacation carry-over snapshots).
- **AI, flow triggers & demo pool:** `ai_usage` (078/125: per-call CHF estimates, actual token/audio costs, status, and AI level), `assistant_prompts` (084: saved/favourite user assistant questions), `flow_triggers` (123: automated flow rules and lead days), `flow_trigger_runs` (124: trigger execution log and counts), `demo_companies` (133: pre-built demo tenant pool status), `mcp_clients`, `mcp_requests`, `mcp_grants`, `mcp_codes`, `mcp_tokens` (218: AI clients connected through OAuth, docs/dev/AI.md "KI-Clients (MCP)"; codes and tokens only as hashes).
- **Rulebooks:** `rulebook_circumstances` (221: what a rulebook has to know of a person beyond the recorded times, one row per organization, person and `rulebook_key`: the sealed `payload` with HR's text and the confirmed circumstances, NULL when none are saved, `confirmed_by`, `confirmed_on`, `checked_month` the last month the monthly pass checked; docs/dev/AI.md "Rulebooks").
- **Mail:** `organization_mail` (189: the organization's own SMTP account, one row per organization: `smtp_host`, `smtp_port` 1-65535, `smtp_secure`, `smtp_user`, `smtp_password` sealed, `from_address`, `from_name`, `use_own`, and the daily limits `own_daily_limit` 1-100000 and `shared_daily_limit` 0-100000 an operator sets), `mail_outbox` (189: bulk mail waiting or sent: `channel` shared or own, the sealed `payload`, `recipients` > 0, `status` pending, sent or failed, `attempts`, `error` at most 200 characters, `queued_at`, `next_attempt_at`, `sent_at`); `organization_mail.test_mode` (202: none of its mails go out, they are held) and `test_mails` (202: a held mail, the test mailbox: `recipients` the held To and Cc in lower case, `personal_link`, the sealed `payload`, `held_at`; kept 30 days); `sent_mails` (211: what the organization sent: `recipients` To and Cc in lower case, `bulk` through the outbox, `status` sent or failed, `error` its code (at most 60 characters), the sealed `payload` without links or codes, `sent_at`; kept 365 days; read with `nav.sentMails`, 212); `received_mails` (213: what came to the organization's address: `from_address` in lower case, the sealed `payload`, `forwarded` to how many people, 215 `forwarded_to` the users it reached (older mails: NULL), 216 `replied_by` and `replied_at` who answered it in the app and when, `received_at`; kept 365 days) and `organization_mail.inbox_forward_to` (213: the users incoming mail goes to; NULL everyone holding `nav.sentMails`, empty nobody).
- **Licenses, instance and newsletter:** `organization_licenses` (093: a licensed module per organization, `valid_until` and the date it was last reminded for, `reminded_for`; 214 `plan`, which of the module's plans, null none), `instance_settings` (168: the instance's own settings by `key`, e.g. `login.demo_accounts`, not an organization's), `newsletter_subscribers` (079: the website newsletter's addresses, `lang`, `status` pending, confirmed or unsubscribed, the confirmation token's hash, the site it came from, when requested, confirmed, unsubscribed and last mailed).
- **Backups:** `backup_tombstones` (194: rows an organization erased for good, by `table_name` as `schema.table` and `row_id`, with `erased_on`, so taking things back from a backup leaves them out; docs/dev/BACKUP.md).
- **Events for plugins:** `core_events` (155: the outbox of the core's events, ids only, written with the change; `pending` names the plugins still to tell, `done_at` once none is left or the retries ran out; kept 30 days; docs/PLUGINS.md "Events").

## Plugin-owned data

The plugin tables below are not part of the core Drizzle schema.\
They are created by each plugin's Liquibase changelog and introspected into that plugin's `api/db/schema.ts`; the tables exist in a database after their changelogs are migrated.\
Installing the code does not by itself enable a module or satisfy its license requirement.\
Tables reference core records where appropriate, but polymorphic references such as `(source_table, source_id)` intentionally have no foreign key.\
Core changeset 149 dropped the leftovers of the modules afundum does not ship (the expense tables in `public` and the `cases` schema).

| Plugin / schema | Tables | Purpose |
|---|---|---|
| `notes` | `notes` | Personal, shared (`shared_with`, `hidden_by`), and private E2EE (`private`, `sealed`) notes per organization and user. |

The core's `vault_user_keys`, `vault_object_keys` (130), `vault_object_escrow` (131, level Standard, sealed with the instance's master key) and the confidential documents' group keys `vault_groups`, `vault_group_members`, `vault_object_group_keys` (161) (docs/VAULT.md) store wrapped key material, never a passphrase or an unwrapped private or object key.

## Support (2 tables)

- `support_conversations` (138): a question handed over to the operators from the assistant (`assistant`: `user_id`, `organization_id`), or from the former website chatbot (`website`: `name`, `email`, `phone`, `transcript`, `token_hash`; removed in afundum, its rows stay readable); `status` open/closed, `last_message_at`, and when the operators and the person last read (`operator_read_at`, `requester_read_at`) and the chat last asked (`requester_seen_at`).\
  Deleted 30 days after the last message; real time.
- `support_messages` (138): `author` requester or operator (`operator_user_id`), `body`, `created_at`.
- A license ordered on Organization settings -> Modules is a conversation of `channel` `order` (141), from the signed-in person like `assistant`.

## Module trials (1 table)

- `organization_module_trials` (141): one 30-day trial per organization and licensed module, ever (`started_at`, `started_by`, `trial_until`); the trial's license itself is a row of `organization_licenses`.

## Not diagrammed

- Liquibase's own bookkeeping tables `databasechangelog` /
  `databasechangeloglock`.

---

Refreshed against the generated core Drizzle schema and the Liquibase changelogs up to 196 on 2026-12-15.\
A styled, interactive version of this reference is also published as a Claude artifact.
