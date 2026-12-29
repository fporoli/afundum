# Plugins

A plugin adds pages, API endpoints, settings and texts to afundum without changing the core.\
It lives in `plugins/<id>`; the core finds it there when it builds and starts.\
`plugins/notes` is the bundled example plugin (in this repository, see its README): the smallest complete plugin, to copy for a new module; `node scripts/plugins.mjs new <id>` makes a new one from the plugin template (below).\
Any other plugin is a clone of its own repository in that folder.

## A new plugin

`node scripts/plugins.mjs new <id>` makes `plugins/<id>` from `scripts/plugin-template`: a working plugin to replace with your own.\
It has a page in the Organization group (a searchable, sortable table, an edit dialog, each row's history), its permission object `nav.<id>` and module (off by default), its schema and table with the permission rows and default grants, a controller whose handlers check the caller and record history, a background job, texts in the four languages and tests (the controller's checks, the changelog against the manifest, the texts).\
The id is 2 to 30 lowercase letters and digits and must not be a module, a permission object or a plugin already there; `test/api/plugin-template.test.ts` keeps the template in step.\
The folder is ignored by the core's repository (`plugins/*`): keep the plugin in a repository of its own, or bundle it by adding `!plugins/<id>` to `.gitignore`.\
Then build and test it with the others (`node scripts/plugins.mjs build`, `test`), migrate (`npm run dev:migrate`) and switch the module on (its README says the steps).\
For a complete step-by-step walkthrough with Claude from cloning the repo to sending invoices by e-mail, see [docs/TUTORIAL.md](TUTORIAL.md).

## Layout

```
plugins/<id>/
  package.json        name, license, and the manifest under "apensum" (below)
  tsconfig.json       editor + tests for api/ and test/ (core sources via the `source` condition)
  tsconfig.api.json   the build: api/ -> dist/api (against the core's built declarations)
  shared/             optional: code both parts import (e.g. a report's definition and texts)
  changelog/          Liquibase: db.changelog-master.xml + NNN-name.sql, run after the core's (below)
  api/index.ts        export default defineApiPlugin({ id, controllers, providers, reports, teamViews, payroll, plannedMinutes, calendarItems, calendarPeople, calendarAnswers, listKeepers, workflows, forms, documents, documentsSeenWith, libraryFolders, websiteBlocks, assistantTools, assistantHint, flowAssignees, permitReminders, triggers, billables, bookings, ledger, ledgerBooker, paymentTaker, returnables, projectBilling, vaultObjects, esignSources, historySources, coreEvents, demoCompany, move, restore, basicDataKeys })
  web/index.tsx       export default defineWebPlugin({ id, texts, informalTexts, pages, navGroups, usesOrgSettings, orgSettings, publicRoutes, workflowKinds, teamViews, documentCategories, bookingObjects, ledgerViews, backupCounts, reports, notificationSections, notificationPages, encryptedFields, projectDialog, projectActions, customerCards, customerTabs, customerFiles, homeCards, stepActions })
  web/tsconfig.json   editor only: extends apps/web/tsconfig.json
  web/texts.ts        the plugin's UI texts, en/de/fr/it with the same keys
  test/*.test.ts      API tests (tsx, node:test), like test/api
  test/*.test.mjs     plain Node tests (web helpers, texts)
```

```json
"apensum": {
  "id": "notes",
  "apensumApi": 4,
  "dbSchema": "notes",
  "permissions": [
    { "id": "nav.notes", "kind": "nav", "scopes": ["own"], "caption": "nav.notes" },
    ...
  ],
  "module": { "id": "notes", "caption": "modules.notes", "defaultEnabled": true,
              "objects": ["nav.notes"] },
  "api": "dist/api/index.js",
  "web": "web/index.tsx"
}
```

- `id` must equal the folder name.
- `apensumApi` is the plugin API version the plugin was built for (`packages/shared/src/pluginApi.ts`, `PLUGIN_API_VERSION`).\
  The API's start, the web build and `scripts/plugins.mjs` refuse a plugin with none or another one.\
  The core bumps it when a change can break a plugin built against the previous version (something removed or renamed, a type or behavior changed), not for additions.
- A permission object may say `"owner": ["see", "edit"]` (with the scope `all`): the `owner` role, which has no rows, holds it on `all` (`ownerPermissions()`); only for what tells nothing about people, e.g. a register of record numbers and dates.
- `requires` (optional) lists the ids of the plugins this one needs, e.g. `["notes"]`.\
  The plugin then loads, migrates and seeds after them (otherwise every step goes by id), and the API's start, the web build and `scripts/plugins.mjs` stop with a clear message when one is not installed or when plugins require each other in a circle (`pluginOrder` in `packages/shared/src/pluginApi.ts`).\
  The order reaches the migrate image and the VPS seeder as an `ORDER` file written by `stage-changelogs` / `stage-seeds`.\
  It is about installation, not about the module switch: a required plugin's module may still be off in an organization, so code that reads another plugin's data copes with none.
- `module` (optional) appears under Organization settings -> Modules.\
  Switching it off removes the listed permission objects for everyone in the organization, so the plugin's pages disappear and its endpoints refuse (`can()` fails).\
  Its texts are `modules.<id>` and `modules.<id>.description`.\
  `"licensed": true` makes it a paid module: off by default, on only with a license from the instance's operator (`organization_licenses`, the operator CLI) and switched on by the admin (`PUT organizations/:id/modules` returns `module-licensed` without a license; SQL of your own that looks at the module switch checks the license too).\
  `"countries": ["CH", …]` names the countries (ISO codes) the module is made for: elsewhere it is not offered (`offered: false` in `GET organizations/:id/modules`), and switching it on, a trial and an order are refused (`module-not-in-country`); one that is on stays until it is switched off, so what it holds can still be read.\
  `"seats": true` (only with `licensed`) lets its license also lift a hosted instance's limit of people (`HOSTED_SEAT_LIMIT`), as the license `core` does: for a module whose price covers the organization's accounts.\
  `"plans": ["free", …]` (only with `licensed`) names the plans a license can carry (`organization_licenses.plan`, captions `<caption>.plan.<id>` in the plugin's texts), and `"freePlan": "free"` the one an organization gets by switching the module on (docs/dev/FEATURES.md); the plugin reads the plan with `licensePlan(db, orgId, module)` (`undefined` without a license, `null` one without a plan) and sets its limits, and `ownDomain` in its `ApiPlugin` may hold the website's own domain back by it.
- `permissions` (optional) adds permission objects to the catalogue (`packages/shared/src/permissions.ts`, `registerPermissionObjects`): the API grants and checks them, the roles editor lists them (navbar objects under Pages, sections under "Plugin sections").\
  Grant others' data to HR (and by reporting line to managers), never to admin or developer; `owner` holds none.\
  An id the core or another plugin already uses is refused.\
  Their rows come from the plugin's changelog, their default grants from `grants`.
- `grants` (optional) gives the plugin's permission objects to the core's roles by default, e.g. for a made-up plugin `demo` `{ "hr": ["nav.demo:edit:all"], "member": ["nav.demo:see:own"] }` (`registerModuleGrants`): every organization's copy of the role gets them with its template (role-templates.ts; a copy nobody changed at the next start of the API, a changed one is offered them on the Roles page).\
  Only the plugin's own objects, never for `owner`; never a changelog's `INSERT INTO role_permissions`, since organizations have their own roles.
- `staticData` (optional) names a JSON file of the plugin's static data lists (`"templates/static-data.json"`, the shape of the core's `apps/api/templates/static-data.json`; their entity is the plugin's id or its module's): every organization gets them as its own lists (new ones at registration and after the demo seed, existing ones are offered what is new in Admin settings); never a changelog's `INSERT INTO static_data`.\
  A list may start with other values in a country (`countries`, docs/dev/COUNTRIES.md).
- `roles` (optional) brings roles for the people who work only in the plugin's module, beside their usual role, e.g. `[{ "name": "sales", "appointedBy": "admin", "grants": ["nav.sales:edit:all", "nav.customers:edit:all"] }]` (`registerModuleRoles` in `packages/shared/src/permissions.ts`).\
  The name starts with the plugin's id; the grants are the plugin's own objects and, of the core's, only `MODULE_ROLE_CORE_GRANTS` (customers, directory, projects), never people's data.\
  `appointedBy: "admin"` (an admin gives and takes it, like `manager`) only when no grant's object follows people (no `team` or `reports` scope, navbar entries only); otherwise `"owner"`.\
  Every organization gets its copy with these grants (role-templates.ts, as for `grants`; `description` in the manifest is the role's text in the database); its name and description are the web texts `roles.builtin.<name>` and `roles.builtinDescription.<name>` in the plugin's texts.\
  Where the module is off, the role is not offered (its grants count nowhere then anyway); an organization may copy and change it like any default role, and is offered what its default gains later (docs/dev/ACCESS.md).
- `api` and `web` are both optional.

## Names

Every name a plugin adds starts with its id, so plugins never collide with each other or with the core.\
For a plugin `demo`:

| What | Examples |
|---|---|
| tables (`apensum.tables`) | `demo`, `demo_documents` |
| its own Postgres schema (`apensum.dbSchema`) | `demo`, `demo_archive` (its tables: any name) |
| permission objects | `nav.demo`, `nav.demoTemplates`, `section.demo.notes` |
| module, report, team view, payroll item, document category | `demo`, `demoArchive` |
| workflow actions, source tables, record fields | `demo.approve`, `demo_reviews`, `demo_review` |
| pages and nav groups (web) | `demo`, `demoTemplates` |

The id is followed by nothing, `.`, `_`, `-` or a capital letter.\
The API's start and the web app check it (`namespaceMismatch` in `packages/shared/src/pluginApi.ts`) and refuse a plugin that breaks it, naming each offending name.\
Text keys need no prefix but may not override a core text.

The organization chooses how the app addresses its people ("Sie" or "du", docs/dev/FEATURES.md "Modules").\
A plugin writes its texts formal and gives `informalTexts` (`{ de: { key: 'informal text' } }`) for those that differ; the plugin's `texts.test.mjs` checks them with `informalProblems` of `@apensum/shared/addressForm`.\
Its mails and notices to the organization's people take `orgAddressForm(db, orgId)` and `addressed(form, formal, informal)` from `@apensum/api/plugin`; what it sends to outsiders (customers, the public) stays formal.

`"legacyNames": true` turns the check off.\
It is only for a plugin carved out of the core that keeps the names it had there (e.g. tables in `public` and `nav.*` objects not named after its id).\
A new plugin never sets it.

## Pages and the navbar

The core describes its own pages the same way (`apps/web/src/corePages.tsx`); the navbar, the location hashes and who may open a page are built from the core's and the plugins' pages alike.

```tsx
{
  section: 'notes',               // unique id
  hash: '#/notes',
  object: 'nav.notes',            // permission behind the page; none = everyone
  allowedByRole: (r) => r.isAdmin, // fallback until permissions load (or offline); default everyone
  nav: {
    group: 'personal',            // a core group or one of the plugin's navGroups
    label: 'nav.notes',           // i18n key
    icon: <EditIcon fontSize="small" />,
    color: '#eab308',             // optional: the icon's color in the colorful look; else one by the section's name
    after: 'home',                // the entry it follows; at the end when unset/unknown
    last: true,                   // optional: at the end of its group, behind every other entry
    parent: 'users',              // optional: a sub-entry of that page's entry
    showForChildren: true,        // optional: shown while one of its sub-entries is allowed
    ownOnly: { parent: 'myData', label: 'nav.myDashboard' }, // optional: where and how it shows for someone holding `object` only for themselves
    club: { parent: null, after: 'directory' },             // optional: in a club no entry ({ hidden: true }) or another place and label (parent null: on its own)
    badge: async ({ orgId, authHeaders, permissions, roles }) => 3, // optional count, reloaded on notifications
    links: async ({ orgId, authHeaders }) => [{ id: 'n1', label: 'Ideas', hash: '#/notes?note=n1' }], // optional own sub-entries, loaded like badge
  },
  render: (ctx) => <Notes orgId={ctx.orgId} ... />,
}
```

Own sub-entries (`links`, `NavLink`: `{ id, label, hash, icon? }`, the label shown as it is) come under the entry, after its sub-pages, loaded like `badge` (on a page change, a notification, a live change); a click opens the hash, and the link is marked while the address shows it: a page that changes what it shows on its own (e.g. a list chosen on the page) keeps the address with `setNavHash` (`navHash.ts`), e.g. the core's Lists, a link per list.\
Core groups: `myWork`, `projectTracking`, `organization`, `administration`, `personal`.\
A plugin's group (`navGroups`: `{ id, header, after, adopts? }`) can take in core pages while the plugin's module is on (`adopts: [{ section, after? }]`, `navigation.ts` `adoptPages`), e.g. the club's group takes the Website behind its own entries; where the module is off they stay in the core's group.\
The app learns which modules are on with the caller's permissions (`GET organizations/:orgId/me/permissions` gives `modules`).

A project dialog part (`projectDialog`: `{ id, render(ctx) }`) adds fields below the core's in the project and subproject dialogs of Projects & Teams (`ProjectDialogContext`: `orgId`, `authHeaders`, `kind`, `projectId`, `subprojectId`, `onSave`).\
A project action (`projectActions`: `{ id, render(ctx) }`, `ProjectActionContext`: `orgId`, `authHeaders`, `projectId`, `subprojectId`) is a button wherever a page shows a project or subproject through the core's `ProjectActions` (a plugin's page too); it renders nothing where it does not apply (e.g. only for whoever may edit the plugin's records, the project having a customer).\
A step action (`stepActions`: `{ id, render(ctx) }`, the id `<plugin>.<action>` as a flow step names it, `StepActionContext`: `orgId`, `authHeaders`, `flowId`, `action`, `data` = the flow's (its trigger's) data, `onDone`) is the button of a flow's step that names the action (a Vorlage's `then[].action`), shown instead of "Erledigt" to whoever does the step; it opens the plugin's screen, and the plugin's API marks the step done when the work is (`FlowsService.completeAction`).\
A plugin whose record just became due for one of its Auslöser runs them at once with `triggerRunner()` (`enabledFor(db, orgId, event)`, `run(db, orgId, by)`; also `PluginCore.triggers`; null outside the API's process), so the flow opens without waiting for the hourly run.\
A customer card (`customerCards`: `{ id, render(ctx) }`, `CustomerCardContext`: `orgId`, `authHeaders`, `customerId`, `permissions`) is a card on a customer's overview (the core's Customers page, `CustomerCards`), e.g. a module's records for that customer; it loads its data from the plugin's API part, which checks the caller's right, and renders nothing where it does not apply.\
A customer tab (`customerTabs`: `{ id, label, icon, object, render(ctx) }`, `label` an i18n key) is a tab of its own on that overview, after Times, shown to whoever sees `object` (the module on); a customer files section (`customerFiles`: `{ id, object, render(ctx) }`) comes on its Files tab after the customer's own files, e.g. billing's invoice PDFs.\
A Home card (`homeCards`: `{ id, title?, slot?, defaultHidden?, object, render(ctx) }`, `slot` `'top' | 'main' | 'side'` defaulting to `'top'`, `HomeCardContext`: `orgId`, `userId`, `authHeaders`, `navigate`) is a customizable card on Home (`HomeCards`), shown to whoever sees its permission object (the module on).\
While it is shown, `hidesByDefault` (ids such as `core.kpis`, `core.weekChart`, `core.recentEntries`, `core.balances`, `core.timesheet`) starts those cards hidden, e.g. the work-time cards in a club; only the default: a layout the person or the organization saved still decides.\
The customers are the core's (`customers`, `customer_contacts`, the projects' customer fields, docs/dev/FEATURES.md): a plugin reads them, opens `CustomerDialog`, and names them as the organization does with `useTermT` / `termKeyOf` (its texts' `.client` / `.principal` variants).\
The API's `ProjectsService` (plugin contract) gives the customers with their projects and makes a customer project or a subproject (its customer reference and contact checked against the project's customer, recorded in the versions); the plugin authorizes first.\
It renders nothing where it does not apply (its API refuses, the module is off), and registers with `onSave(fn)` what to save once the core saved the project (`fn({ projectId, subprojectId })` returns an error text or null, shown after the save; `onSave(null)` when it unmounts).

A settings section (`orgSettings`) is a section of Organization settings of its own (on its tab Modules), or with `within: 'org.ai' | 'org.vault'` a part of the core's "AI and costs" (e.g. a module's AI providers) or "Encryption" section.\
A plugin's sections show only while its module is on; core sections that serve some modules only (`orgSettingsModules.ts`: Work time for work time, absences and project time; Exchange rates for none of the core's) show while one of them is on, and a plugin names those it needs with `usesOrgSettings` (e.g. expenses: `['org.exchangeRates']`).

## Reports

A plugin adds reports to the Reports page (and so to saved and scheduled reports).\
Its definition and texts live in one file both parts import (`shared/report.ts`); the API part adds the rows:

```ts
// shared/report.ts
export const MY_REPORT = { definition: { id: 'myReport', object: 'nav.myPage', dimensions: [...], measures: [...],
  labels: { kind: { staticData: { entity: 'my', enum: 'my_kind' } }, status: { textPrefix: 'reports.myStatus.' } },
  projectFilter: true, ... }, texts: { en: { 'reports.report.myReport': '...', ... }, de: ..., fr: ..., it: ... } };
// api/index.ts
defineApiPlugin({ ..., reports: [{ ...MY_REPORT, rows: async ({ db, orgId, people, first, last, projectId }) => [...] }] });
// web/index.tsx
defineWebPlugin({ ..., reports: [MY_REPORT] });
```

- **Who is in it:** the core works out the people first (`listableUserIds` of the definition's `object`, narrowed by the filters) and passes them in `people`; rows of anyone else are dropped.
- **Rows:** one per finest combination of the dimensions, `person` = the person's id, `personName` from `people`; the core groups, totals and labels them (`packages/shared/src/reports.ts`, `reportTable.ts`).
- **Texts:** `reports.report.<id>`, `reports.report.<id>.description`, `reports.note.<id>`, and `reports.dim.<dim>` / `reports.measure.<key>` where the core has none yet.\
  They are added to the web dictionaries and, for scheduled reports, to the API's texts (`registerAvailablePluginTexts`); a key the core already has with another text is refused.
- A saved report of a plugin that is no longer installed fails with `unknown-report`.

## Documents page

A plugin's files that belong to a person (e.g. receipts) appear on that person's Documents page:

- API: `documents: { '<category>': (db, orgId, userId) => ... }` in `defineApiPlugin` returns that person's own documents (`PersonalDocument`: document id, source id, file, date, context).\
  The page lists them with the core's, and a download is allowed only for what the list holds.
- Others: `documentsSeenWith: { '<category>': '<permission object>' }` shows a category on another person's Documents (the HR dashboard, `GET people/:userId/documents`) to whoever has `see` on that person for the object (or is above them in the reporting line); a category without one stays its owner's.
- Web: `documentCategories: [{ category, color, after, seenWith?, staticData?, describe }]`; `describe` turns the context into the line under the file name; its name is the text `documents.category.<category>`.\
  `seenWith` (the permission object that brings the category, e.g. `nav.expenses`) lets the Documents page go away where nothing fills it (a club); a category without it keeps the page always there.

## Website blocks

`websiteBlocks: [{ id, names: { en, de, fr, it }, render(ctx) }]` in `defineApiPlugin` (ids start with the plugin's id): blocks a page of the core's website may hold while the plugin's module is on (`[[id]]` on a line of its own; docs/dev/FEATURES.md "Website").\
`render` gets the organization, its slug, the site's language, the app's address, the site's base path, the time zone, today, the page's path and the address's query, and returns HTML with everything from data escaped (`escapeHtml`) and nothing that runs ('' shows nothing), e.g. the club's sign-up form or its board.\
A block may take a form of its own, still without a script: `post(ctx, form)` beside `render`, the form posting to `<ctx.base>/block/<id>` with `ctx.formFields` first (when it was drawn, signed; the page; a field only bots fill in).\
The core turns bots away as for the contact form (they come back as if it went) and gives `post` the text fields sent (`blockFormValues`) and the visitor's address `ctx.ip` for limits; `post` answers `sent` (back to the page with `?<id>=sent#<id>`) or an error code, and the page is drawn again (422) with `ctx.query[<id>]` the code and `ctx.form` what was sent, so `render` fills the fields in again.\
`ctx.orgName` is the organization's name.\
The ids `columns`, `next` and `end` are the pages' layout lines (`LAYOUT_BLOCKS`), never a block's.

## Library folders

`libraryFolders: [{ level: 'public' | 'members' | 'board', names: { en, de, fr, it } }]` in `defineApiPlugin`: the folders the core's library starts with while the plugin's module is on (made once, the first time the library is opened, in the opener's language; docs/dev/FEATURES.md "Library"), e.g. the club's.

## Static data properties

A plugin's static data lists may map each key to properties instead of a label (labels then in the list's translations), e.g. a category's account and default VAT type:

- Describe them in the list `static_data` / `properties`: add `"<entity>.<list>.<property>": { "type": "checkbox" | "radio" | "select" | "text", ... }` (radio: one value of the list) and their labels to its translations, in all four languages (its template is the core's `apps/api/templates/static-data.json`; a plugin's own lists are its `staticData` file).\
  A `checkbox` may set `"default": true` (it is stored only when it differs), a `select` names the list its choices come from (`"list": "<entity>.<list>"`, a static data list of its own), a `text` may set a `pattern`; `"sort"` orders them.\
  Admin settings → static data shows a control for each, with no code of the plugin's; the core describes absence and request types the same way, and the list describes its own fields, so the same editor edits it.
- Read labels with `staticValueLabel` (a property object is never a label) and the properties from the values; check them where they are used, since an organization's copy holds whatever its admin saved.

## Notifications, mail and balances

A plugin's providers and controllers may inject the core's `NotificationsService` (`notifyMany`: one row per recipient, pushed live; `changed(userIds, table, id)`: a silent push so their open lists load again, `useLive` in the web contract; the web part's `notificationSections` maps the source table to the section a click opens, `notificationPages` to a hash that opens the record itself, e.g. `#/hr-reviews?id=<id>`) and `BalancesService` (a person's `year` and `closings`, the year-end closings of the Time balances page), and `WorkTimeModelService` (a person's `model` and day `targets`: schedule, holidays of their location, approved absences; with `dayTargets` of `@apensum/shared/worktime`).\
The business clock comes from the contract too (`clock`, `sqlNow`, `sqlToday`, `todayIn`): a plugin's "now" and "today" are `clock.now()` and, in SQL, `sqlNow()` / `sqlToday(orgId)`, and its inserts write their times; real time only where it must be real, marked `// real time: <why>` (the core's `clock.test.ts` checks the plugins' code as well).\
"Today" is the organization's, in its time zone (docs/dev/COUNTRIES.md): `sqlToday(orgId)` or `sqlToday(sql\`x.organization_id\`)` in SQL, `todayIn(await orgTimeZone(db, orgId))` in code, and `orgCountry(db, orgId)` for its country; never a fixed `Europe/Zurich`.\
In the web, `regionalLocale(locale)` writes numbers and dates as the organization's country does and `orgTimeZone()` is its zone (`swissLocale` is the old name).\
`sendMail` sends through the instance's SMTP (`fromName` shows a name, such as a club's, with the instance's own address) and `appBaseUrl()` gives the web app's address for links; mail is best effort: catch and log, never fail a request on it.\
A document goes along as a file (`attachments`) only where the recipient is meant to get that file, such as a customer's invoice; otherwise the mail carries a link to it in the app.\
Mail to many of an organization's people (a mailing, bills to all members) passes `bulk: { organizationId }`, so it waits in the queue and goes out within the organization's limit (docs/dev/FEATURES.md "Mail sending"); `MailQueueNotice` shows the organization's people what waits.

Tasks for people go through the flows module (`FlowsService`, injected like the others): `openTask({ organizationId, source: '<id>', key: '<id>:...', section, departmentId, subject, message, dueDate, flowType?, aboutUserId?, data? })` opens one Free Flow per key to a department, or brings an open one up to date (with `flowType` naming a type that has its own steps, the task goes through them; `aboutUserId` is the person it is about, `data` the values of its steps' e-mail templates, see `docs/dev/FLOWS.md`); `closeTasks(db, orgId, '<id>', keepKeys, dueFrom)` resolves the open ones that no longer apply.\
The `key` starts with the source's id; `target` (`'department'`, the default, `'manager'`: the acting manager of `aboutUserId`, or `'person'`: that person) says who gets the task, and `confidential` keeps it to them (not to `nav.flows:edit:all`), its notifications and alert mails then carry neither subject nor text.\
`openTask` answers `{ ok: true, id, created, changed }` or an error: `flows-off`, `unknown-department`, `invalid-task`, `unknown-person`.\
The flow shows the module's name (`modules.<id>`) as its sender and an "Open in" button for `section`; past its due date an open task mails its handlers once.\
A task resolved or archived by a person is never opened again; `flows-off` means the organization has the flows module off.

## Team tab (TeamView)

A plugin page wrapped in `TeamView` (`kind` = its team view) gets the Team tab for managers and HR:

- API: `teamViews: [{ kind, object, rows }]` in `defineApiPlugin`.\
  The core works out whose records the caller may see (`listableUserIds` of `object`, without the caller) and asks `rows(db, { orgId, userIds, from, toExclusive })` for that month; rows of anyone else are dropped (each row has `user_id`).
- Web: `teamViews: [{ kind, opensPerson?, table }]`.\
  `table({ rows, month, t, locale, byUser, money, date })` returns the columns (`headers`, `cells(userId)`) and the expanded `details(userId)`; `StatusChip`, `TeamDetailTable` and `totalsByCurrency` from the contract keep it looking like the core's tables.

## Forms and the Home page

- **Configurable forms** (docs/FIELD_CONFIG.md): `forms: [MY_FORM]` in `defineApiPlugin` registers the form (`registerForm`, checked by `formDefinitionProblems`), so its org templates (field_config) work as the core's; the web part renders it with `useFormTemplate(orgId, MY_FORM, ...)`.\
  Keep the definition in `shared/` (e.g. `shared/form.ts`).
- **Home quick action:** `homeAction: { label, icon, after }` on a page adds a button to the Home page for whoever may open the page (`after`: `time`, `absences`, `timesheet` or another page's section).

## Seed (demo data)

A plugin's `seed.sql` (in its folder) runs after the core's `infra/postgres/seeds/seed.sql`, in the same psql session and transaction: Acme, its people and projects exist, and the core's `pg_temp.seed_*` helpers (deterministic ids and random values, working days, managers) can be used.\
Same rules as the core's seed: fixed or md5-derived ids, `ON CONFLICT DO NOTHING`, re-runnable.

- `npm run dev:seed` / `db:seed` (`infra/postgres/run-seed.mjs`) adds every plugin's seed.
- The VPS and Azure seeders get them staged (`node scripts/plugins.mjs stage-seeds`, into `infra/postgres/seeds/plugins`) by the `vps` and `build-push` workflows.

## Demo company

`demoCompany: (ctx) => part` is the module's part in the simulated demo company (`apps/api/src/demo-company.ts`, docs/dev/DEMO_DATA.md "Demo companies"): the core plays the company's life day by day (people, customers, projects, time, absences, flows) and licenses and switches on every installed module (a plugin without a module of its own, such as the website's chatbot, is none).\
The function is called once per company built (the part may keep its own state) with a context (`DemoCompanyContext`, `apps/api/src/demo-company-part.ts`): the cast by key (`person`, `hired`, `people`, `working`, `hr`, `hrFor`), the simulation's random numbers and days (`chance`, `pick`, `isWorkday`, `workdayFrom`, `schedule`), the customers and projects, `call(label, fn)` and `as(userId)` to call a controller as that person, `get(Class)` for the plugin's own controllers, and what a module may ask of the core (`decide`, `approver`, `addCustomer`, `newProject`, `staticData`, `triggerTemplate`, `vault`).\
The part's hooks are all optional: `rolePermissions` (added to the company's own roles, e.g. `finance`), `founded`, `hired(p)`, `projectCreated(project, rate)`, `month(first, prev)`, `booking(p)` (where someone books a day), `workDay(p, date, booking)`, `handedIn(p, periodStart)`, `leaving(p)` and `story(at)` (the last weeks, `at(daysAgo, fn)`).\
Everything goes through the controllers as the person who acts, so their checks run as in the app; the part reads only its own tables.\
`plugins/notes/api/demo-company.ts` is the short example (three notes in the last weeks).

## Import/Export

- **Payroll export:** `payroll: [{ key, caption, amounts, abacus, columns }]` in `defineApiPlugin`.\
  `amounts(db, { orgId, from, to })` gives each person's amount for the month; the core rounds it and adds an Abacus line (`abacus.wageType`, when above zero), a column in the Bexio CSV (before `Abteilung`), the generic CSV and the Excel file (at the end), and a preview column (`caption`).

## Target working time from a plan

`modulesOf(db, orgId)` (plugin contract) tells which modules are on in an organization, e.g. whether it records working time (`workTime`), so a module shows no targets where there are none (e.g. planned hours only).\
`plannedMinutes(db, { orgId, userId, from, toExclusive })` in `defineApiPlugin` returns minutes per day that a plan sets for a person (e.g. a published shift plan; 0 = a day off).\
Such a day's target is the plan's instead of the work schedule's, and a holiday doesn't reduce it (the plan decided who works it); a day with an approved absence keeps the schedule's, so vacation and sickness are credited and debited as before.\
Days the plugin leaves out keep the schedule.\
The core's work-time model reads it (`WorkTimeModelService.model`, `WorkTimeModel.planned`, `dayTargets`), so balances, timesheets, reports and the day view all follow; a plugin that fails is logged and left out.\
Split a shift that passes midnight across both days, as attendance is.

## Calendar

`calendarItems(db, { orgId, callerId, userIds, from, to })` in `defineApiPlugin` adds a module's entries to the Termine calendar (`calendar-items.ts`; e.g. a plan's published shifts): those of `userIds` (the caller, or the people picked in the calendar's filter) from `from` to `to` (local days), only what the caller may see by the module's own permission object.\
Each entry has an id, whose it is (null for the organization's, no one person's, e.g. a club's event: shown whoever is picked), title, start and end (or all day), a colour, the `hash` of the page its card links, and for answers `answerable` (the caller's own, still to come), `answer` and `reason`; the core asks only while the module is on, prefixes the ids with it and leaves out a source that fails (logged).\
Termine shows them in its lists and its calendar, the team calendar (`#/calendar`) in its band of dates; an answer (`POST organizations/:orgId/events/items/answer` `{id, answer, reason}`, or a mail calendar's REPLY to the module's invitation, read by the core's inbox) goes to the module's `calendarAnswers(db, { orgId, userId, answer, reason, via, itemId | uid }, { notifications })`, which checks the entry is that person's and still open (codes `unknown-item`, `item-past`); for a reply from an address that is no member's `userId` is null, and a module whose UIDs are per person may go by the UID alone.\
`calendarPeople(db, { orgId, callerId })` says whose entries the caller may see (`'all'` or ids, e.g. everyone for whoever has "see all" of the module); the calendar's filter by people offers them besides whom the caller may set dates for.\
`CalendarMailService` (plugin contract) sends one person a calendar mail from the organization's mailbox (`mailbox`, `send`: iTIP REQUEST or CANCEL, `askResponse` for an answer, the module's texts in the person's language, `true` when it went out); the UID is `<module>-<uid>@<PRODUCT.domain>`, so the inbox never takes an answer to it for a Termin's, and the module keeps what it sent.

## Event audiences

`eventAudiences` in `defineApiPlugin` (`EventAudienceSource`, `event-audiences.ts`) offers groups the module keeps as whom a Termin is for (e.g. a club's Gruppen), besides the core's teams; the core keeps the dates, the answers and the mails, the module only says who is in what, asked while its module is on (a source that fails is logged and left out).\
A reference is `<module>:<kind>:<id>`, the module giving `<kind>:<id>` (`group:<id>`, a person `person:<id>`), the id a row of its table `<kind>s` (moving an organization maps it so).\
`list(db, { orgId })` gives the audiences (key, name, `parentKey` to indent it); whoever sets dates for everyone picks any, others those they lead.\
`people(db, { orgId, keys, day })` gives their people on that local day (no keys: everyone the module counts, e.g. a club's members, for a date for everyone): key, name, the address an invitation goes to, language, and the account linked to them by hand; the core ties a person to an account also when their address is an active member's proven one, and one tied so is that account (one answer, the account's first).\
`account(db, { orgId, userId, email, day })` gives an account's part: its people (linked by hand, or by its proven address `email`), the audiences they are in, and those they lead, whose dates they set (with `nav.events` see or `edit:own`).\
`byEmail(db, { orgId, email, day })` gives the people of an address, for a mail calendar's answer from one without an account; `answerLink(db, { orgId, email })` the module's page where they see and answer their dates (in the invitation, instead of the app).\
The module's page reads and answers for its people through the plugin contract: `guestEvents(db, orgId, personRefs, from, to)` (the dates they are among those they are for, their answers, who else comes where that is public) and `answerAsGuest(db, orgId, eventId, personRef, answer, reason)` (only a date they are for, that asks and stands); the module checks first that the caller speaks for them (e.g. a personal link of their address).

## Approvals (Workflow page)

An approval a plugin owns is a workflow like the core's (`WorkflowsService`: `ensureDefinition`, `start`, `findPending`, `resolve`; the plugin's controller starts it).\
The rest is declared in `defineApiPlugin`:

```ts
workflows: {
  // what a decision does to the record; `core` = { versions, audit }
  actions: { 'demo.approve': async (db, ctx, core) => ..., 'demo.reject': ... },
  sources: {
    demo_things: {
      records: { field: 'demo_thing', load: async (db, ids) => [...] },  // GET workflows/assigned-to-me
    },
  },
  managerRouted: ['approve demo thing'],        // goes to the person's manager, follows manager changes
}
```

Its web part's `workflowKinds` entry (same `recordField` as `records.field`) gives the item its label, title and Inspect dialog.\
A kind whose steps are done on the plugin's own page gives it as `page: { sourceTable, hash: (id) => ... }`: the notification of a step opens the record there instead of on the Flows page, and the item gets an "Open" button (e.g. `#/<id>?id=`); with `ownOnly` (a page of one's own records) the button is on the items one submitted, and notifications stay on the Flows page.

### Configurable workflows

A plugin can let each organization arrange its workflow (Admin settings -> Workflows, owners only): it declares a kind in `workflows.kinds` and starts it with `WorkflowsService.start(db, { kind, organizationId, sourceTableUuid, actorUserId, workflowData, notification })` instead of `ensureDefinition` + `createWorkflow`.\
A kind is a catalogue (`@apensum/shared/workflowConfig`, `WorkflowKindCatalogue`): its building blocks (the action each runs, `returnAction` when it can be sent back, which assignees it allows, `once`, `after`, `last`), the facts a condition may test (with their types), the reject modes and the default configuration; plus `facts(db, id)`, which reads a record's facts when a step with a condition comes up.\
The organization's JSON only arranges what the catalogue offers; the checker (`validateWorkflowConfig`) refuses anything else, in the editor and in the API.\
When the plugin's own page does a block's work, it calls `completeBlock(db, table, id, block, eventKey, callerId)`.\
A kind can also have variants (`variants(db, orgId)`: one configuration each, e.g. per type of record; a variant without one has no workflow and `start` returns null), a catalogue per organization (`catalogueFor`, e.g. facts from the organization's form fields) and `onFinished(db, id, actorUserId)` when its last step is done.\
`onTaken(db, sourceTableUuid, actorUserId, step, released)` hears when someone takes over the pending step or gives it back, and `alwaysSteps` are steps every workflow of the kind has after the configured ones, unless one of their key is there (`withAlwaysSteps`; e.g. the absences' approval by HR).\
Assignees name departments and teams by their code (`department:<code>`, `team:<code>`), if the block allows them.

## AI assistant tools

`assistantTools: [{ name, description, parameters, object?, readOnly?, destructive?, run(args, ctx) }]` gives the assistant (header sparkle button) tools for the plugin's data, and the AI clients people connect (MCP, docs/dev/AI.md).\
Names start with the plugin's id (`notes_add`).\
A tool is offered only to whoever may see `object` (a module switched off hides it).\
Mark a tool that only reads `readOnly: true`: a client that may only read gets only those; one that removes or undoes something `destructive: true` (the client asks before).\
`run` calls the plugin's own controller method as the caller, `ctx.get(MyController).create(ctx.orgId, body, ctx.req)`, so the endpoint's checks run unchanged; it returns `{ data, action? }` (`data` goes to the model, `action` is a line in the "done" list).\
`ctx` also has `today`, `timeZone`, `instant(date, 'HH:MM')`, `local(iso)`, `findPerson(name)` and `findProject(name)`.\
Never read or write the database around the controller's checks.\
`plugins/notes/api/assistant-tools.ts` is the example (list, add, delete one's notes).\
Leave out what must not reach the model: end-to-end encrypted data gets no tools.

`assistantHint` is one line for the assistant's instructions about the plugin's data (what its tools cover, what not to mix up), given while the caller is offered one of its tools; the core's prompt names no module.\
`flowAssignees` names the module's permissions a flow's step may go to in the Flow-Designer (e.g. `permission:nav.billing`, Finance for billing's flows); the core's list knows only the core's.

`triggers` (a `TriggerSource`, types in the contract): events for Auslöser, the core's triggers (docs/dev/FLOWS.md).\
Its `events` have ids that start with the plugin's id (`demo.anniversary`), labels in four languages, the placeholders they give the flow types' e-mail templates, a default lead time (`false`: as soon as known), the section their flows link to (`?user=<id>`) and `sensitive` (a permission object: only who edits it for everyone sees and sets up their triggers).\
`templates` (optional, `TriggerTemplate` from `@apensum/shared/triggerTemplates`) are Vorlagen for its own events: the Auslöser tab offers them while the module is on, and the core creates the flow type with its e-mail step and the trigger.\
`due(db, orgId, today, horizons)` returns the occurrences of the events asked for (key, the person, date, optional due date and department, values, `text(lang)`); the core opens, updates and closes the flows, and runs a plugin's events only while its module (`triggers.module`, else the plugin's id) is on.\
The web part may show the same panel (`FlowTriggers` in `@apensum/web/plugin`), e.g. in its settings.\
`permitReminders(db, orgId)` (deprecated): true when the plugin reminds of residence permits ending itself; an enabled `permitExpires` trigger silences the core's reminder now.\
A plugin that changes someone's personal data does it through `BasicDataService` (in the contract), so the core keeps its history.

Everything a plugin adds to the API is declared in `defineApiPlugin`, so its `api/index.ts` shows all of it; the core registers it at startup (`plugins.ts`, `plugin-registrar.ts`).\
A plugin calls no top-level `register*` helper itself (background jobs still call `jobs.register` inside `onModuleInit`).

## Database changes

A plugin with `changelog/db.changelog-master.xml` brings its own Liquibase changelog, with the same rules as the core's (CLAUDE.md): a new `NNN-name.sql` per change, listed in the master, never edit an applied changeset.\
Use the plugin id as changeset author.

- **Order:** the migrate image's entrypoint (`infra/liquibase/apensum-migrate.sh`) runs the core's changelog, then each plugin's, in one `migrate` step: an `update` is a single Liquibase run over a master that includes them all.\
  Everything shares `DATABASECHANGELOG`; a plugin's changesets are recorded as `<id>/changelog/<file>`, the same whether they run together or one by one.
- **Contexts:** every run carries the Liquibase context `plugin-<id>` of each plugin changelog it includes, also a run of the core's changelog alone.\
  A core changeset that must not run where a module is installed names them negated (`context:"!plugin-expenses and ..."`), plus a precondition on the module's rows in `DATABASECHANGELOG` for a database migrated without the plugin's files; see `149-drop-module-leftovers.sql`.
- **Where the files come from:** compose (dev, local) and `npm run dev:migrate` mount `plugins/`; the Azure and VPS workflows copy the changelogs into the image first (`node scripts/plugins.mjs stage-changelogs`, into `infra/liquibase/plugins`).
- **`npm run dev:status`** checks the core's and every plugin's changelog.\
  A changeset that no changelog of the checkout has (e.g. a plugin that was removed) is reported.
- **Permissions:** insert the `permissions` rows of the manifest's objects, with `ON CONFLICT DO NOTHING`; see `plugins/notes/changelog/001-notes.sql` and its test.\
  Who holds them by default is the manifest's `grants` (older changelogs granted to the global roles, which 171 removed).
- **Row-Level Security:** every request of an organization (a route with `:orgId`) runs in its scope: what the plugin reads and writes through `getDb()` there goes as the role `app_tenant` for that organization (docs/dev/ACCESS.md "Row-Level Security").\
  It may use the plugin's schema and tables (default privileges); a read across organizations on purpose goes through `runAsSystem`.\
  Every table of the plugin with `organization_id` gets RLS: a changeset after the tables calls `SELECT org_isolation_schema('<schema>');` (the core's 172; tables in `public` by name with `org_isolation('<table>')`), again after a changeset that adds such a table.\
  A table whose rows belong to an organization through another's (a case's documents) gets `SELECT org_isolation_via('<table>', '<column>', '<parent>')` (173): a row is seen while its parent is.\
  Rows without an organization are everyone's only with `org_isolation('<table>', true)` (readable, never written from inside an organization).\
  CI fails a table without RLS (`npm run db:checkisolation`).
- **Tables** may live in `public`.\
  List them in the manifest (`"tables": ["<id>", "<id>_items", ...]`): `npm run dev:introspect` then leaves them out of the core's `schema.ts` and writes them into the plugin's own `api/db/schema.ts` (generated, never edit; it imports the core's tables it refers to from `@apensum/api/schema`).\
  `db:checkschema` checks both.\
  The plugin imports its tables from `./db/schema`, the core's from `@apensum/api/schema`.
- **Or a schema of its own** (`"dbSchema": "notes"`, instead of `tables`): the plugin's changelog creates the Postgres schema and its tables; introspection leaves the whole schema out of the core and writes it into the plugin's `api/db/schema.ts` (`export const notes = pgSchema("notes")`, tables named `<table>In<Schema>`).\
  The schema's name starts with the plugin's id; its tables need no prefix.\
  A plugin uses either `tables` or `dbSchema`, not both.
- **Moving existing tables into a plugin**: the changesets that created them stay in the core's changelog, since applied changesets cannot move; new changes go into the plugin's.\
  A database without the plugin still has the (empty) tables.

## Encrypted objects (the vault)

A plugin that encrypts records end to end declares them in `vaultObjects` (`{ kind: '<id>.<kind>', module, access }`, `access` says whether a person may see or edit one): the core's vault keeps the key pairs and each object's keys, lets a holder share them and lists who may be given one (docs/VAULT.md).\
The web part uses the contract's keyring (`objectKeyFor`, `newObjectKey`, `shareObjectKey`, ...) and `VaultControl`; the API uses `VaultService` (e.g. `grant` for an object's first key, `replaceKeys` in its rotation).\
The notes plugin's private notes are the example (one holder, the author).

## Sealed fields

A record's sensitive values that the server still has to read (for the people allowed, the assistant, a PDF) are sealed, not end to end: `sealValue(orgId, { table, id }, value)` gives an envelope to store in a JSONB column (null when the instance seals nothing: then store the value plain), `readValue(orgId, { table, id }, stored)` opens it after the handler's access check, or returns a plain value from before as it is.\
The organization's key never leaves the key store (docs/dev/ACCESS.md "Sealed fields"); a module seals its old plain rows in a background pass.\
Sealed columns cannot be searched in SQL.\
A sealed field's label gets the quiet grey lock `EncryptedFieldMark` (`@apensum/web/plugin`; `kind="e2e"` with `lock` for end-to-end values, in the confidential documents' colors by the caller's key), and a confidential document's row `DocumentLockIcon`.\
The web part lists what it encrypts in `encryptedFields` (`{ id: '<id>.<what>', module, level: 'sealed' | 'e2e' | 'sealedOrE2e', label, why }`, text keys), for Organization settings -> What is encrypted how (docs/VAULT.md).

### A person's data a module keeps for itself

A module may keep per-person data in the organization's section of the person's basic data (`users.basicdata.orgs.<orgId>.<key>`, e.g. payroll's sealed pay data) instead of a table of its own: it names the key in `basicDataKeys` (starting with its id), and the core leaves it out of the basic data it shows, exports and moves (`scopeToOrg`).\
It reads the values with `PeopleService.basicData` and writes them with `BasicDataService.applyDirectEdit` (a history entry), both after its own access check; `BasicDataService.storeOrgKey` replaces a value by the same content in another form (a plain value by its sealed envelope) without a history entry.

## E-signature

A plugin whose records can be signed electronically (the organization's own Skribble or DeepSign account, Organization settings) declares them in `esignSources` (`{ kind: '<id>.<kind>', module, access, endToEnd, onSigned }`, `esign-sources.ts`).\
It makes the PDF and starts a request itself, in its own route with its own checks (`EsignService.initiateSigning` with `sourceTable` = its kind, a `title` the app keeps and shows, and the provider's `documentTitle`).\
The core keeps the request, follows the provider (on a sync, or when the provider's callback says something changed: the status is always asked of the provider, never taken from the callback) and asks the plugin instead of reading its tables: `access` who may see the requests and the signed PDF, `endToEnd` whether the signed PDF must stay off the server (then the browser fetches it through `signed-pdf` and keeps it itself), and `onSigned` once it is signed.\
An end-to-end encrypted record gets a `title` that says nothing of it.\
The web part uses the contract's `EsignDialog` (`endToEnd` asks the person to confirm the plain-text way to the provider; `onSignedPdf` adds a button that hands the signed PDF to the plugin).

## Billables

A plugin offers what may be billed to a customer (`billables: BillableSource[]` in its API plugin; `apps/api/src/billables.service.ts`): each source has a `kind` (named like the plugin, `<id>`), an optional `module` that must be on, `open` (what is ready to bill on given projects, one subproject, up to a date) and `byIds` (its records by id, for what was billed or written off).\
Whoever bills (a billing module) asks `BillablesService` (`open`, `byIds`, `kinds`), never the owner's tables; a source of a module switched off offers nothing, one that fails is logged and left out.\
An item carries the project, the date, the text the customer may see (never an internal note), amount and currency, the person, and its receipt (a core `documents` id, read through `DocumentsService`).

## Bookings

A plugin hands over what its records mean for the organization's accounting (`bookings: BookingSource[]` in its API plugin; `apps/api/src/bookings.service.ts`, the core's booking export, docs/dev/FEATURES.md "Booking export"): each source has a `key` (named like the plugin; the CSV's Source column), a `caption` (a text key of the plugin), the `objects` whose holders (`see`) get its lines, an optional `module` that must be on (the plugin's own when not given) and `lines(db, { orgId, from, to, lang })`.\
`lines` answers `{ ok: true, lines }` (each a `BookingLine` of `@apensum/shared/bookings`: date, document, description in `lang`, debit and credit account, gross amount, currency, VAT code and amount, cost centre, its `vat` (`BookingVat`: `side` output or input, `kind` of `@apensum/shared/vat` or `exempt`, null for a rate the country does not have that day, `abroad` (`eu`, `other`) on an exempt sale to a customer abroad that is not taxed at home, with `eu` the `customerVat` for the recapitulative statement, the `rate` where the line has one, the `amount`: the VAT as the module knows it, for the own books, absent when it knows of none), and its `cause` `{ kind, table, id }`, the row it is about, so that the organization's books make one entry of the lines of one row) or `{ ok: false, problem: { key, vars } }` when it cannot book (an account missing), a text key of the plugin's dictionaries; one that throws is logged and named, the others still come.\
Round money with `cents` of `@apensum/shared/money`, never with a `Math.round` of your own: half a cent goes up also where the binary number lies just below it, so an invoice, its booking and the VAT return agree; `asSettled` works out again what was issued or booked so that it keeps its amount.\
The web part names the same objects in `bookingObjects`: who holds one gets the Booking export page.\
`bookingLinesForBooks(db, { orgId, from, to, lang })` gives the ledger provider the lines of every source whose module is on, without a caller, with the sources that `answered` and those that `failed`; it books them itself (an accounting module, while it is on).

## Ledger

An organization's double-entry books are kept by one plugin, the ledger provider (`ledger: LedgerProvider` in its API plugin, e.g. Apensum's accounting; `apps/api/src/ledger.service.ts`, the contract's types in `@apensum/shared/ledger`); a second one stops the start.\
A plugin that books requires it (`requires` in its manifest) and reads and writes the books only through the core: `LedgerService` (injected, `.books`) or `ledger()` where it holds only a `db`, always in its own transaction; never the provider's tables.\
The provider keeps what makes the books: accounts of five types with an optional number and a role (`bank`, `cash`, `fees`, `opening`, `debtors`, `creditors`, `reminders`), their groups by number, cost centres, entries whose lines balance (checked at commit) and get the next number of their year, opening balances against the `opening` account, the budgets per account and cost centre, the closed years.\
VAT at flat rates is optional per organization and off until it is switched on (`VatSettings`): an income account's VAT class (`vat`: `rate1`, `rate2`, `exempt`, `subsidy`, `donation`), the settings (number, period, one or two rates in percent, the tax and the liability account), and each period's return booked as one entry (cause `accounting.vat`); `vatPeriods`, `vatTurnover` and `vatTax` in `@apensum/shared/ledger` compute it, the layout of a country's form is the booking plugin's.\
Or VAT by the effective method (`method: 'effective'`, from `effectiveFrom`, a 1 January, with the liability and two input tax accounts `inputAccountId`, `investAccountId`): a line may carry its VAT (`vat: LineVat`, a `VatCode` of `VAT_CODES` with the rate and the tax, its amount then net) and a tax line says so (`vatTax`); an account proposes a code (`vatCode`), and an entry's lines may come gross with one (`LedgerLineInput`, `cleanLedgerEntry` answers `invalid-vat-code`), which the provider books net with the tax on lines of their own.\
A code of reverse charge or an acquisition from another member state (`rc-*`, `rcother-*`, `rcinv-*`, `acq-*`) comes net and makes two tax lines of equal amount, the tax owed and the input tax (`rcnone-*`: only the tax owed, the tax being part of the line); `smallBusiness` (Germany's § 19 UStG, Austria's § 6 Abs. 1 Z 27) and `cashBasis` (Ist-Versteuerung) are the settings a German or Austrian form reads, and `period` may be a `month`.\
Errors come back as codes (`number-exists`, `name-exists`, `in-use`, `not-found`, `period-booked`); an account a booking plugin's row still names (its own foreign key to the provider's table, which the introspection leaves out of the TypeScript) is `in-use`.\
An entry a plugin made names its cause (`{ kind, table, id }`: `club.payment` on `club.payments`), one cause one entry, so the plugin finds, writes anew and deletes it by its cause; one about a person names its party (the plugin's `table` and `id`, else a name and an address).\
What a plugin's rules ask (a closed year, an automatic entry kept as it is, who may see the books) is the plugin's to check first: the provider checks no permissions.\
The provider's rows name a booking plugin's only by table and id, so that plugin's changelog deletes the entries of a row it deletes and clears the party of a person it deletes (triggers; the club's changeset 030).\
Without a ledger provider `LedgerService` throws `ledger-not-installed`; `ledgerInstalled()` says whether one is there.

The provider may be a module of its own (`module` in its manifest, e.g. `accounting` with `nav.accounting`), and a plugin that books says what it is to the books with `ledgerBooker: LedgerBooker` in its API plugin, counted while its module is on:\
- `objects`: the permission objects whose holders keep the books there besides the provider module's (the club's `nav.club`); `canKeepBooks(db, orgId, userId, 'see' | 'edit')` asks both, and the provider's endpoints use it.
- `parties` (optional): the people an entry may name as its party (`table` and `list`, the club's register for donors); `ledgerParties(db, orgId)` lists them.
- `accountUsed` (optional): whether a row of the plugin names an account (an outlay's item), so its type stays; `accountUsedByModules`.
- `chart` (optional): the chart of accounts the organization's books start on, by its country (`(country) => { id, chart }`, the club's Swiss or German one); `bookerChart(db, orgId, country)` gives it, else the provider uses its own for the country.

The provider's web part shows the books (`ledgerViews: LedgerViews` in its web plugin: `Books` with the journal, the chart, an account's sheet and the cost centres, `Reports`, `Vat`, `VatSettings`); a plugin that books shows them only through `ledgerViews()` of `@apensum/web/plugin` (the club's Kassabuch in its full view), never by importing the provider, and adds its own buttons to the journal's and the chart's toolbar (`journalActions`, `chartActions`).

## Returnables

A plugin that lends people things (`returnables: ReturnableSource[]` in its API plugin; `apps/api/src/returnables.service.ts`) says what a person still has and takes it back: each source has a `kind` (named like the plugin), an optional `module` that must be on (the plugin's own when not given), `open` (what the person has not returned, with a title and the day it is due back) and `setReturned` (returned on a day, or out again with null).\
Whoever handles a departure (the hr module's offboarding checklist) asks `ReturnablesService` (`open`, `setReturned`), never the lender's tables; a source of a module switched off offers nothing, one that fails is logged and left out.

## List keepers

A plugin that knows people who may keep a list's things without an account (`listKeepers: ListKeeperSource` in its API plugin; `apps/api/src/list-keepers.ts`), e.g. a club's register, offers them as "Kept by" in lists with stock: `people` gives whom the caller may pick, under a heading in the caller's language (none when the caller may not see them), `names` their names now for whoever sees the list.\
The entry stores `<module>:<id>` (`keeperRef`) with the name as it was then (`keeperName`), shown when the module is off or no longer knows them; asked only while the module is on, a source that fails is logged and left out.\
A plugin reads the core's lists as a member sees them only through `ListsReadService`: `inventoryPdf` gives a list's inventory as PDF (totals by category and every entry, never who keeps a thing) when the member sees the list and it has stock, e.g. a club attaching it to the general assembly's invitation.

## Billing state

The module that bills (one at most, `projectBilling: ProjectBillingSource` in its API plugin; `apps/api/src/project-billing.service.ts`) says how far each subproject's work is billed: `nothing`, `open`, `partly`, `billed` or `paid`, and whether someone reported it ready to bill.\
Any other module asks `ProjectBillingService` (`available`, `states`, `closed`) and never learns about invoices: it may show the state on its records and filter "completed, not billed", and calls `closed` when its work is completed (the billing module then tells whoever bills when work is left).\
Without such a module, or with it off in the organization, `available` is false and `states` answers nothing.

## Payments

A module that waits for payments it billed (customer invoices, members' fees) takes them from a bank statement another module reads (`paymentTaker: PaymentTaker` in its API plugin; `apps/api/src/payment-takers.service.ts`): `credits(ctx, credits, apply)` gets the statement's credits (`CamtCreditEntry` of `@apensum/shared/camt`) and answers the ones it claims, each with the bank's id, `matched` (one of its bills, recorded when `apply`) or `duplicate` (paid already), and a label without personal words (`#17 · Customer`).\
`ctx` holds `db`, `orgId`, the caller's `req` and `get(Type)` for the module's own services; the module checks the caller's permissions itself, as its own import does, and records the payment exactly as there.\
Whoever reads the statement (the accounting module's bank import) asks `PaymentTakersService.credits(db, orgId, req, credits, apply)`: only modules on are asked, in the order of the plugins, and the first claim of a credit keeps it; one that fails is logged and left out.\
A statement is read with `parseCamtMovements` (credits and debits, the counterparty, the end-to-end id) or `parseCamtXml` (credits only); a payment file is written with `pain001` of `@apensum/shared/pain001` (pain.001.001.09 in the format of the debtor account's bank: from a Swiss or Liechtenstein account the Swiss Payment Standards, a QR reference as `QRR`, another as `SCOR`, with the text beside it; from any other the German banks' subset, DK GBIC_5, a reference without the text; else free text).

## Rules

- **Import the core only through the contracts.**
  - API: `@apensum/api/plugin` (services, access helpers, AI budget, ...) and `@apensum/api/schema` (tables).
  - Web: `@apensum/web/plugin` (i18n, formatting, components, icons, form fields, TeamView, tables, imports, loading, ...).

  A plugin's page loads with `useApi` and sends with `apiRequest`, and shows an error with `errorText` or `ApiErrorAlert`.\
  A list that grows searches, sorts and exports through `TableView` / `useTableView` with `SortHeader`, `TableSearch` and `TableExport` (`ExportColumn`), and imports rows through `ImportDialog` (`ImportColumn`, `ImportFile`, `ImportAnswer`; `readXlsx`, `excelDayIso` for Excel), as described in docs/dev/FEATURES.md "Tables" and "Imports".\
  An address's postcode and place are entered with `PlaceField` (docs/dev/FEATURES.md "Addresses").

  If a plugin needs something more, add it to `apps/api/src/plugin.ts` or `apps/web/src/plugin.ts`.\
  Those files are the public surface, so change them with care.
- **Another module only through the core.** A plugin reads its own tables and the core's, never another plugin's (its manifest's `tables` or `dbSchema`), and imports no other plugin's code; `test/api/plugin-boundaries.test.ts` fails on either.\
  What one module offers another goes through an interface of the core: billables (above), document categories, reports, the web's slots (`projectDialog`, `projectActions`, `customerCards`).\
  A module then works without the other.
- **The core's data through its services.** A plugin reads and writes the core's data through the services of the contract, not its tables: `PeopleService` (names, members, profiles, a member's proven e-mail address, basic data), `CustomersService` (customers, contacts, the term, `create` for a new customer a module imports or generates, checked and numbered as the customers page does (the module records its history), `addNote` for an entry in a customer's history such as a mail sent, with its day and optionally its time `happenedTime`, e.g. `timeIn(zone)`), `ProjectsService` (projects with their owner and cost item, subprojects, names, those matching a word, "Ihre Referenz"/"z. H.", who booked, project time with its approval), `OrganizationsService` (the organization, its modules and settings), `StructureService` (departments, teams, leaders, management), `EmploymentService` (start, probation and exit, assignments and managers, workloads, work permits), `AbsencesReadService` (`approved`, `list`), `TimesheetsReadService` (the working-time and project months' status), `PersonnelFilesService` (follow-ups, entries, filing a document), `BalancesService` (`year`, `closings`, `yearClosings`), `ImportExportService` (`getPayrollData`: a month's hours, overtime paid out, unpaid leave and the plugins' payroll items per active member, as the payroll export reads them; with `payrollItems()` for the items' wage types), `StaticDataService` (an entry, the organization's own values), `WorkflowsService` (`latestOf`, `latestIds`, `finishPendingSteps`), `DocumentsService` (`rowsOf`, `read`, `send`; `store`/`upload` with the `person` a document is about, so it gets that person's key), `VersionsService` (histories), `BillablesService`, `VaultService` (encrypted objects' keys); the queries are the same, they run in the core.\
  `test/api/plugin-boundaries.test.ts` fails on any SQL of a plugin on a core table and on any import of the core's generated schema.\
  A service a plugin needs is added to the core.\
  A plugin's page may call the core's own endpoints, which check the caller as for the core's pages: e.g. the core's invitation (`POST organizations/:orgId/invite` `{email, roleId}`, with `GET organizations/:orgId/roles` and `assignableRoles`/`roleLabel` from `@apensum/web/plugin`), so an invitation's rules (who gives which role, the seats, the link only by mail) stay the core's.
- **No dependencies of its own.** Plugins are not npm workspaces.\
  React, MUI, Nest, drizzle and so on resolve from the repository's `node_modules`, so there is exactly one copy of each: two Reacts break hooks, two Nests break dependency injection.\
  A cloned plugin therefore changes neither `package-lock.json` nor `npm ci`.\
  A library a plugin's web part needs is added to `apps/web` (as Tiptap was, `@tiptap/*`, for a rich-text editor), its API part's to `apps/api`.
- **Authorization works as in the core** (CLAUDE.md): every org-scoped handler checks the caller with `callerUserId` + `can` / `canSeeUserData` / ... from the contract.
- **Texts are the plugin's own.** They are merged into the dictionaries at startup; a key may not override a core text (see `plugins/notes/test/texts.test.mjs`).

## Licence of a plugin

A plugin imports the core's contract (`@apensum/api/plugin`, `@apensum/web/plugin`) and runs in the core's process, so the core and the plugin are one work under the core's licence, the GNU AGPL-3.0.\
What that means for a plugin of your own:

- You may write, run and change plugins without asking and without paying, in a private repository too.
- Run only by you for your own people, nothing has to be published; the people who use it may ask you for its source (AGPL section 13).
- Offered to others over the network (customers, clients, the other companies of a group, a hosted service), the plugin's source goes to those users under the AGPL-3.0, like the core's.
- Keeping a plugin confidential while others use it, running afundum under another name, or operating it for third parties without publishing needs the commercial licence of the core (dual licensing, README "License").

A plugin's own `package.json` names its licence (`"license"`): `AGPL-3.0-only` for an open one; a confidential one under the commercial licence states its own (e.g. `UNLICENSED`).\
The core's licence never depends on the plugins installed: it runs without any (CI job `core-only`).

## Developing a private plugin locally

```sh
git clone git@github.com:<you>/<plugin-repo>.git plugins/<id>   # gitignored in the core repo
npm run build --workspace=@apensum/api    # builds the core API and every plugin's api/
npm run dev:api                             # log: "Loaded plugins: notes, <id>"
npm run dev:web                             # Vite bundles plugins/*/web, with hot reload
npm test                                    # core tests, then each plugin's test/
```

- **Debugging:** VS Code's "Development Full Stack: API + Web" stops at breakpoints in `plugins/<id>/api` (source maps, `outFiles` includes `plugins/*/dist`) and in `plugins/<id>/web` (Chrome).
- **Git:** `plugins/<id>` is its own repository.\
  VS Code's Source Control shows both, and commits there never touch the core repository.
- **Rebuilds:** after a change in `api/`, restart the API launch (its pre-launch task rebuilds).\
  Web changes reload on their own.

## The core without plugins

The core must build, test and run with no plugin at all.\
CI's `core-only` job checks it with an empty `APENSUM_PLUGINS_DIR` and `scripts/smoke-no-plugins.mjs`; locally:

```sh
mkdir -p /tmp/no-plugins && APENSUM_PLUGINS_DIR=/tmp/no-plugins npm run build && APENSUM_PLUGINS_DIR=/tmp/no-plugins npm test
```

Grants the database still holds for a missing plugin's objects grant nothing: a person's permissions are limited to the catalogue (`mergePermissionRows` in access.ts).

## Moving an organization

An organization's owner exports it into a file and imports it into an empty organization of another installation (docs/dev/FEATURES.md "Moving an organization").\
A module takes part by declaring `move` (`ApiPluginMove`); its tables are those of its schema (`apensum.dbSchema`) or, in schema `public`, those its manifest lists (`apensum.tables`, the expenses'), each with `organization_id` (or `scopedVia`).\
The core reads each of those tables of the organization and writes them back in the order of their foreign keys, each row with a new id; every column a single-column foreign key names is mapped: to the organization, a user, a document, a role, a team, a membership, a row of the module's own tables, or a row of another moving part (the core's customers, projects, departments, locations, time and absence records, another module's tables: a lead's customer); a column to any other table is refused.\
All moving parts are written in one order of their foreign keys, and every row gets its new id before the first insert; a reference to a part that does not move (its module off) becomes null, and the import refuses where it may not be.\
What no foreign key says, the module declares:

- `onlyWhereNull`: `table` -> a column; its rows move only where that column is empty (`lists: 'owner_user_id'`: a person's private lists stay).
- `skip`: tables that stay behind (e.g. personal links' hashes, unique across organizations and served at this installation's address).
- `starters`: tables the module fills by itself on first use (default categories, its settings row); the target may hold them, and the import replaces them, while every other table must be empty there.
- `refs`: `table.column` of `uuid` or `uuid[]` -> the table of its schema they name (or `users`, `documents`, or another part's `schema.table`, e.g. `public.customers`); an id whose row did not move is dropped from an array, else set to null (a NOT NULL column then refuses the import).
- `json`: `table.column` -> a function giving the value with its ids mapped (`id(table, old)`, a table of its schema or `schema.table`), JSON or text built from an id; its third argument is the row as the target gets it (with its new id), e.g. sales' Message-IDs, unique on the installation.
- `scopedVia`: its tables without `organization_id` -> the column naming the row they belong to (in a table that has it); they move with those rows.
- `staticData`: the organization's static data lists its rows name by key (`entity.enum_name`, e.g. `expenses.expense_category`); they come along and replace the target's when the importer edits static data.
- `settings`: keys of `organizations.settings` its rows are counted or booked by (e.g. `expenses`, the accounting); they come along and replace the target's.
- `settingsJson`: of those keys, the ones holding ids -> the value with its ids mapped, as `json` (hr's exit steps name departments).
- `objects`: the permission objects its tables are seen and edited with, when not all of its module's are (hr: `nav.hr`, `nav.hrChecklists`; its dashboard only shows).
- `sealed`: `table.column` -> the record its sealed value is bound to (`{ table, id }` as the module passes to `sealValue`); the export opens it, the import seals it again for the new organization and row.

Who moves a module must reach all of its data: `see` on every permission object of its module (or of its `objects`) to export, `edit` to import.\
A plugin with no module and no permissions of its own, or one that another plugin requires (the ledger provider), moves with every organization; who moves it must reach all of the data of each module on there whose plugin requires it, and of its own module when that is on (`objectsOf`), and its starters are cleared after theirs (a module's settings may name its accounts).\
It is listed among the organization's modules only when its own module is on.\
A row that cannot be without a document that stays (a NOT NULL reference to a confidential one, end to end) stays with it, and so do the rows that cannot be without that row.
The import checks the columns: every column the file holds must exist on the target, and every column the target requires (NOT NULL without default) must be in the file; so a target newer than the source takes a file, an older one refuses it (`move-schema-mismatch`).

## Taking things back

Who may edit a kind of thing for everyone takes things of it back from the organization's loaded backup, only what is missing today (Organization settings, "Take back from a backup"; docs/dev/BACKUP.md "Taking things back").\
A module takes part by declaring `restore` (`ApiPluginRestore`, `backup-restore.ts`); it needs its tables in a schema of its own (`apensum.dbSchema`).\
With it, while its module is on, its tables come back with the things they hang on by `ON DELETE CASCADE` (its own and the core's: a project's rates in billing), and its `ON DELETE SET NULL` links to them are set again where still empty; without it, its tables stay out.\
The core finds all of this through the foreign keys; the module says only:

- `kinds`: its things one picks: `id` (`<plugin>.<thing>`), `table` (of its schema, without the schema), `label` (SQL over the row `t`, read in the loaded backup: it may read other tables of its own schema), `person` (a column naming the person it is about: the core puts their name before the label), `caption` (a text key of its dictionaries), `object` (who takes it back: `reachesAll(object, 'edit')`), `vault` (its end-to-end object kind: the thing's wrapped keys in the core's vault tables come back with it).
- `leaveOut`: tables of its schema that never come back with a thing (personal links of this moment; what says something happened that must not seem to happen again).

Rows come back with their old ids, so sealed values open again; a row whose required reference is gone today stays out (counted), a nullable one comes back without it; documents never come back (their files are not in the API's reach).\
What is erased for good must never come back: the code that erases it calls `buryRows(db, orgId, 'schema.table', ids)` (backup_tombstones) in the same transaction, e.g. the cases plugin's purge.

## Record history

A plugin that records history (`core.versions.record`, `VersionsService.record` with its table's name, `<id>.items`) lets people read it by declaring the table in `historySources`: `{ table, fields, people?, refs?, access }` (`HistorySource`, docs/dev/FEATURES.md "Record history").\
`fields` are the recorded fields shown, `access(db, { orgId, userId, id })` says whether the caller may see this record's history and must check that the record is the organization's.\
The table starts with the plugin's id; its module must be on (`module`: the plugin's module, else its id; it may name another).\
The page shows it with `RecordHistoryButton` (or `RecordHistoryDialog`) from `@apensum/web/plugin`, with `labels` for the fields and `format` for values of its own (an enum's texts).

## Events

A plugin that reacts to what happens in the core (a month approved, someone joining) subscribes in `coreEvents`, one handler per event:

```ts
// plugins/notes/api/welcome.ts: whoever joins an organization finds a welcome note, in their language.
export const welcomeNewMember: CoreEventHandler = async (db, event, core) => {
  // event: { id, type, organizationId, recordTable, recordId, userId, actorUserId, occurredAt }
  if (!event.userId) return;
  const profile = (await core.people?.profiles(db, event.organizationId, [event.userId]))?.get(event.userId);
  if (!profile) return;
  // The note's id is the event's: a delivery that comes again writes nothing twice.
  await db.execute(sql`INSERT INTO notes.notes (id, organization_id, user_id, text, created_at)
    VALUES (${event.id}::uuid, ${event.organizationId}::uuid, ${event.userId}::uuid, ${welcomeText(profile.locale)}, ${sqlNow()})
    ON CONFLICT (id) DO NOTHING`);
};

// plugins/notes/api/index.ts
coreEvents: { 'member.joined': welcomeNewMember },
```

The events (`CORE_EVENT_TYPES` in `apps/api/src/core-events.ts`, in the contract): `member.joined`, `member.exit-set`, `timesheet.submitted`, `timesheet.approved`, `timesheet.rejected`, `timesheet.reopened`, `absence.approved` (also one recorded without approval; read it with `AbsencesReadService`); an unknown name stops the start.\
An event carries ids only, never what the record says: the handler reads it through the core's services, as any other code of the plugin.\
The core writes the event in the same transaction as the change (table `core_events`, 155), so a change rolled back announces nothing, and the job `core.events` delivers it within a second or so, at the latest at its next pass (30 seconds).\
A handler runs in the background, not in the request; it gets the database (no transaction: open one if it needs one) and `PluginCore` (versions, audit, notifications, people).\
It runs only while the plugin's module (else its id) is on in the organization; an event that came while it was off is not delivered later.\
Delivery is at least once: a handler that throws is tried again after 1, 2, 4, ... minutes (at most six hours) and given up after 8 tries, and it may also see an event again after a restart, so it does a thing once by `event.id`.\
Events of one organization can arrive out of order after a retry: a handler reads the record's state now instead of trusting the event's type alone.\
Its error is logged with the event's id and type, so it should not carry people's data.\
Events to other servers (webhooks) are not offered yet.

## Background jobs

A plugin that does something every so often (reminders, reading a mailbox, a cleanup) registers a job with the core's `JobsService` in a provider's `onModuleInit` instead of a timer of its own:

```ts
constructor(private readonly jobs: JobsService) {}
onModuleInit() {
  this.jobs.register({ name: 'demo.count', everyMs: 60 * 60_000, firstAfterMs: 120_000, envSwitch: 'DEMO_JOBS', run: () => this.countInactive() });
}
```

The name starts with the plugin's id.\
The job runs on one API instance at a time (with `everyInstance` on every one, for work that looks after the instance itself) and never twice at once, and operators see its last run and start it under Super Admin -> Instance (docs/dev/FEATURES.md "Background jobs").\
What `run` resolves to is shown as its result when it is a number, a short text or a list (its length); a failure is logged and shown with its message, so it should not carry people's data.

## Builds and deploys

- The API image (`apps/api/Dockerfile`) and the web image (`apps/web/Dockerfile`) copy the repository, `plugins/` included, and build every plugin in it.
- **Private plugins** are named in the repository variable `PRIVATE_PLUGINS`, separated by spaces or new lines: `<id>=<owner>/<repo>[@<ref>]`, e.g. `demo=<owner>/<repo>@main`.\
  The secret `PLUGINS_TOKEN` (a fine-grained token with read access to their contents) lets `.github/actions/private-plugins` clone them into `plugins/<id>`:
  - `build-push` before building, so they are in the api and web images and, when Azure image generation is enabled, the migrate and seed images (its first job pins their commits, so every job of a run builds and tests the same ones);
  - `vps` before staging, so their changelogs and seeds reach the server.

  CI (`ci.yml`) leaves them out: the core's CI tests the core and the bundled example plugin, and its logs are public.\
  A private plugin has its own CI that checks the core out and itself into `plugins/<id>` (its own `.github/workflows/test.yml`).
- A build includes the configured private plugins.\
  Rebuilding it from source needs their source trees or authorized access to their private repositories; the public core checkout alone is not that build's complete source.
- An image that contains a private plugin contains its code, so its registry package must be **private**.\
  `build-push` refuses to publish while one of the images it is building can be pulled anonymously.\
  Make the GHCR packages `api`, `web`, `migrate`, `seed` and `web-azure` private (package settings), then the VPS environments need `GHCR_USERNAME` (variable) and `GHCR_TOKEN` (secret, `read:packages`) to pull them; Azure has them already.
- A plugin's module that is `licensed` stays off in every organization until the operator licenses it and an admin switches it on there, so deploying it changes nothing for customers who have not bought it.

## Not yet supported

- **Removing a plugin** leaves its tables in the database; the core's introspection then picks them up again (they are no longer listed by an installed plugin), so `db:checkschema` reports them.
