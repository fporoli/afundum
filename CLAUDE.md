# CLAUDE.md

afundum, an open-source suite for work time, absences and flows (international; Switzerland's rules built in for now, moving into a country pack): NestJS API (`apps/api`), React 18 + MUI + Vite web (`apps/web`), static marketing site (`apps/site`), plugins (`plugins/<id>`, e.g. `notes`), Postgres, optional single sign-on through Dex or Keycloak (`SSO_PROVIDER`), Caddy edge proxy. npm workspaces, Node >= 24.\
`README.md` covers architecture and development, `docs/OPERATIONS.md` operations and deploys, `docs/PLUGINS.md` plugin authoring, `docs/BUILD_PROMPT.md` the product spec, `docs/DATABASE_SCHEMA.md` the tables, `docs/VAULT.md` end-to-end encryption, `docs/dev/` each area (table below).

## Commands

Run from the repo root.

```sh
cp env.example.dev.cfg .env.dev   # once; Windows: copy
npm install
npm run dev:up             # Docker: pg + migrate + mailpit (+ dex with COMPOSE_PROFILES=dex)
npm run dev:seed           # demo data (infra/postgres/seeds/seed.sql)
npm run build              # all workspaces
npm test                   # all workspaces
npm run audit:deps         # known vulnerabilities in the dependencies (CI fails from high; scripts/audit-deps.mjs)
npm run dev:api            # build + start the API
npm run dev:web            # Vite
npm run dev:migrate        # apply Liquibase changelogs (Docker required)
npm run dev:introspect     # regenerate apps/api/src/db/schema.ts + relations.ts from the live DB
npm run dev:checkschema    # committed schema.ts/relations.ts match the DB?
npm run dev:status         # read-only: does the DB hold exactly this checkout's changesets?
npm run dev:psql           # psql; dev:down / dev:logs
npm run dev:resetdb        # drop + recreate schema public, migrate, seed (localhost only)
npm run local:up           # whole stack in Docker (.env.local); local:down / local:seed / local:psql / local:resetdb
npm run stack -- <env> <push|build|reset|start|stop|all> [--reset] [--skip-ci]   # docs/OPERATIONS.md; PRODUCT_ROOT: docs/dev/PRODUCT.md
npm run site:deploy -- [site|sitetest|all] [--remove]   # the website's workflow; deploys what is pushed
npm run instance:copy -- setup|refresh <copy> [--from prod] ...   # a copy of an instance on another one (docs/OPERATIONS.md)
node scripts/plugins.mjs build|test     # all plugins
node scripts/plugins.mjs new <id>       # a new plugin (docs/PLUGINS.md "A new plugin")
node scripts/product.mjs apply <dir>    # a product's files over the core's; restore / status (docs/dev/PRODUCT.md)
```

Single API test file: `cd apps/api && NODE_PATH=./node_modules npx tsx --conditions=source --test ../../test/api/orgs.test.ts`.

Environments: **dev** (`.env.dev`, stack `afundum-dev`) runs pg/Mailpit (and Dex) in Docker with the API and web on the host; **local** (`.env.local`, stack `afundum-local`) runs everything in Docker behind Caddy.\
Ports come only from the env files (N=3 dev, N=4 local: 5430+N pg, 3000+N web, 8000+N API, 8090+N Dex, 1024+N/8024+N Mailpit), so other stacks run beside these; never hard-code one.\
VS Code launch configs: `docs/dev/ENVIRONMENTS.md`.

The base scripts (`db:migrate`, `db:seed`, `db:introspect`, `build`, `start`) read config only from the process environment, because CI and the deploys give it from GitHub Environments.\
`dev:*` / `local:*` are thin wrappers (`scripts/with-env.mjs <dev|local> <cmd>` loads the env file); add local conveniences that way, and never make CI, workflows or deploy scripts depend on them or on `.env` files.\
Deploy logic lives in the workflows; `scripts/stack.mjs` only dispatches and follows them for VPS and Azure.\
Without `DATABASE_URL` the API runs offline (a WARNING at startup) and every endpoint, login too, answers `{ ok: true, offline: true }`: it looks like success but does nothing.

## Tests

- API tests are `test/api/*.test.ts` (`node:test`, run through `tsx` from `apps/api`): no Nest boot, no database; controllers are constructed with hand-rolled mock services (see `project-time-auth.test.ts`), pure helpers are tested directly.\
  Import the real function rather than mirroring its logic; import `AuthenticatedRequest` from `jwt.guard`.
- `apps/web` and `packages/shared` tests are `src/*.test.mjs` (`node --test`); they import plain `.ts`, not `.tsx`.
- CI builds, tests, then runs `db:migrate` and `db:seed` on a fresh Postgres 16.

## Database: Liquibase owns schema, Drizzle owns queries

- A schema change is a **new** file `infra/liquibase/changelog/NNN-description.sql` (`--changeset author:id`), added to `db.changelog-master.xml`; never edit an existing changeset.\
  A deploy migrates while the old API still runs: a changeset must suit the running code (drop or rename a column over two deploys, `docs/dev/ENVIRONMENTS.md`).
- Then `dev:migrate` and `dev:introspect`, and commit the generated files (also a plugin's `api/db/schema.ts` for its `apensum.tables` / `apensum.dbSchema`).\
  `schema.ts` and `relations.ts` are **generated**: never hand-edit them; `apps/api/scripts/fix-introspected-schema.mjs` patches what drizzle-kit gets wrong.\
  `db:checkschema` must pass (`resetdb` and CI run it).
- `seed.sql` runs on a freshly migrated database: parents before children, fixed keys on every row, `ON CONFLICT DO NOTHING`, UPDATEs that only fill in unset values (`docs/dev/DEMO_DATA.md`).
- Reset a database by recreating schema `public`, then migrate and seed (`dev:resetdb`); don't truncate (that deletes the migrations' reference data), and leave Keycloak's `auth` schema alone.
- Tables have no `created_at`/`updated_at`; history goes through `VersionsService.record(table, id, action, actorUserId, row)` after writes (fire-and-forget, `.catch(() => {})`).

## API conventions (`apps/api/src`)

- Flat layout, `name.controller.ts` / `name.service.ts`, registered in `app.module.ts`; prefix `api/v1`.
- **Every org-scoped handler authorizes itself** (helpers in `access.ts`):
  1. `const db = this.db.getDb(); if (!db) return <offline/empty shape>;`
  2. `const userId = req.user ? await callerUserId(db, req.user) : null;` never a caller id from body or query.
  3. Gate with permissions: `can` / `canSeeUserData` / `listableUserIds` / `reachesAll` / `canEditBeyondOwn` / `canEditUserData`, `isOrgMember`, `isManagerOf`, `isOperator`; Projects & Teams `canManageItem`.\
     No checks on role names (`isOrgDeveloper` for form design is the one left).
  4. Work-time and absence writes check `isPeriodLocked`; project-time writes `isProjectPeriodLocked`.
- Errors are returned, not thrown: `{ ok: false, error: 'kebab-code' }`; success `{ ok: true, ... }`; reads return empty shapes on denial.\
  What a handler throws anyway becomes `{ ok: false, error: 'server-error', ref }` (`server-error.filter.ts`).
- Recurring work is a job on `JobsService`, never a `setInterval`; a change plugins may react to sends a core event (`CoreEventsService.emit`, ids only); a table whose history people read registers a `HistorySource` (docs/dev/FEATURES.md, docs/PLUGINS.md).
- Degrade gracefully: offline without `DATABASE_URL`; mail is best-effort and never fails a request; the assistant answers `assistant-not-configured` without Azure OpenAI.

## Web conventions (`apps/web/src`)

- Flat folder of PascalCase pages; each is an entry in `corePages.tsx` (the same shape as a plugin's `PluginPage`); `App.tsx` builds navbar, hashes and gating from them.
- Pages load with `useApi(url, authHeaders, { live })` and send with `apiRequest`; lists others change reload live (`live: ['<table>']` / `useLive`), never by polling.\
  `const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1'` is declared per file.
- Terms: **Flow**, **Art** / **Flow-Art**, **Free Flow**, **Auslöser**, **Flow-Designer**; never Anfrage, Anliegen or Workflow for the thing (docs/dev/FLOWS.md "Terms"; `dictionaries.test.mjs` checks it).
- Texts through `useT()`; a new key goes into all four dictionaries (`dictionaries.ts`, en/de/fr/it; `dictionaries.test.mjs` checks keys and `{{placeholders}}`).
- Dates, times and numbers with the app's `locale` as the organization's country writes it: the `localeFormat.ts` helpers, or `regionalLocale(locale)` for direct `Intl`/`toLocale*`; never the browser default.\
  Date pickers: `pickerLocale` (`ConfigField.tsx`).
- Lists that grow search and sort through `TableView.tsx` (docs/dev/FEATURES.md "Tables").
- Every tab has an icon; buttons are the app's `Button` (`./Button`, plugins `@apensum/web/plugin`), its text a key naming its action (`.save`, `.delete`, …, `colorful.ts`).
- Show API errors as people read them: `errorText(t, answer)` or `ApiErrorAlert` (with `onRetry`); a common code gets `errors.<code>` in all four dictionaries.\
  Crashes show `ErrorBoundary`; never apply changes optimistically and revert silently.
- Re-resolve the user's role when they switch organizations; never cache one global role.

## Rules that apply everywhere

- Security (`docs/dev/ACCESS.md`): sessions only from `mintSessionToken` (password stamp `pv`, checked by the guard and the WebSocket; a password reset calls `forgetSessions`); logins limited; CORS to known origins; strict CSP from Caddy (no inline scripts; a new origin goes into the CSP).\
  `sql.raw` gets only text written in the code (`sql-raw.test.ts`); every org-scoped handler calls an access helper (`handler-auth.test.ts`).
- Permissions: no checks on role names.\
  A new object about other people's data goes to HR and, by reporting line, to managers, never to admin, developer or owner.\
  Only an owner gives or takes owner, admin, hr, billing_admin and own roles, and changes what a role may do.\
  Operators (members of the Admin organization) get only the Super Admin pages; there is no impersonation.
- The audit log says that something happened, never what it says (no notes, reasons, file names or values).\
  An invitation's link goes only by mail to the invited address.\
  Ids from a request body are checked against the organization and the caller.
- Documents only through `DocumentsService.read`/`send` (encrypted at rest); sensitive values in rows are sealed (`sealValue`/`readValue`) and opened only after the access check; an organization's own backup is hourly through Row-Level Security, its end-to-end data as ciphertext, and who may edit a kind for everyone takes things back from a loaded one (only what is missing today; modules through `ApiPlugin.restore`; what is erased for good calls `buryRows`; docs/dev/BACKUP.md); the move to another installation (`org-move.ts`) only by an owner whose roles reach all of each moving module's data.
- AI is Azure OpenAI in Switzerland only, every call through `AiBudgetService`; assistant tools call the controllers (`docs/dev/AI.md`).\
  An AI client a person connects (MCP) is no AI the server calls: it fetches data only where an owner switched it on (`docs/dev/AI.md` "KI-Clients (MCP)").\
  End-to-end encrypted data: never read, log or index it on the server, never store a passphrase or key; modules use the core's vault (`vaultObjects`, `VaultService`, `docs/VAULT.md`), never their own key crypto.
- Holidays count per person (their location's); what is particular to one country goes into its country pack (`packages/shared/src/country/`, `docs/dev/COUNTRIES.md`).
- Business time comes from `clock.ts`: `clock.now()`, `sqlNow()` / `sqlToday(org)`, never `new Date()`, `now()`, `CURRENT_DATE` or a column's `DEFAULT now()`.\
  Technical time (sessions, tokens, rate limits, links, licenses, caches, the AI budget) stays real and says why: `// real time: <why>` (`clock.test.ts`).
- Modules can be off per organization and licensed ones need a license; the core works without plugins.\
  A plugin imports the core only through the `plugin` contracts; a module reaches another's data or the core's only through the core's interfaces and services, and the core asks modules only through such interfaces (`plugin-boundaries.test.ts`; `docs/dev/MODULES.md`).
- ntfy pushes to the operator never carry personal data.
- The core names the product only through `packages/shared/src/product.ts` (`{{product}}`, `{{productSite}}`, `PRODUCT`; `docs/dev/PRODUCT.md`).
- What the website says must match the app (`docs/dev/WEBSITE.md`).

## Where each area is described

Read the file of the area you change before changing it, and keep it up to date in the same commit.

| File | What it covers |
| --- | --- |
| `README.md` | Overview, architecture, development, roles |
| `docs/TUTORIAL.md` | Walkthrough: clone, scaffold a plugin, prompt Claude |
| `docs/OPERATIONS.md` | SSO, mail, monitoring, backups, operators, deploys, VPS, Azure, jobs, the website's deploy |
| `docs/dev/ACCESS.md` | Sessions, SSO, two-step login, invitations, permissions, roles, reporting lines, sealed fields |
| `docs/dev/FLOWS.md` | Terms, the workflow engine, configurable workflows, static data, Free Flows, flow types, Auslöser |
| `docs/dev/TIME.md` | Work time, holidays, balances, year-end, vacation, timesheets, import/export |
| `docs/dev/COUNTRIES.md` | Country packs |
| `docs/dev/FEATURES.md` | Tables, fields, modules, Home, events, customers, e-signature, news, documents, reports, history, jobs, branding, … |
| `docs/dev/MODULES.md` | The plugin system and the bundled plugins |
| `docs/dev/AI.md` | Azure OpenAI, the budget, the assistant |
| `docs/dev/BACKUP.md` | An organization's backup (hourly, through RLS) and taking things back from it: what is in it, who answers for what, the steps |
| `docs/dev/DEMO_DATA.md` | The seed's organizations, people and history |
| `docs/dev/ENVIRONMENTS.md` | Compose files, VPS instances, the demo's reset, Keycloak |
| `docs/dev/PRODUCT.md` | One core, several products |
| `docs/dev/WEBSITE.md` | afundum.com |

## Other

- Markdown docs: every sentence on its own line, never wrapped; a sentence followed by another in the same paragraph or list item ends with a backslash; continuation lines indented to the list item's text.
- `packages/shared` stays erasable TypeScript (no enums) so Node tests can import it; its `exports` has a `source` condition (Vite, web type check, tests) and a built `dist/` (the CommonJS API, whose `build` builds it first).
