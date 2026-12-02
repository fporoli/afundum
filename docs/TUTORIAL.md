# Tutorial: Build your first plugin with Claude

This walkthrough takes you from a fresh clone of afundum to a working plugin built with Claude: a catalog of the 20 most sold grocery articles in Switzerland with CHF prices, a sales table linked to afundum's customers, and one-click invoice delivery by e-mail.\
Everything runs locally with Postgres and [Mailpit](https://github.com/axllent/mailpit), so you can inspect sent invoice e-mails without an external mail server.

## Prerequisites

- **Node.js >= 24** and npm
- **Docker** (with Docker Compose) for Postgres, Liquibase migrations, and Mailpit
- **Git**
- **Claude** (for example Claude Code opened in your `afundum` checkout, where it reads [CLAUDE.md](../CLAUDE.md) and [docs/PLUGINS.md](PLUGINS.md))

## 1. Clone the repository and start the dev stack

Clone afundum, copy the dev environment config, install dependencies, and start the Docker services (Postgres on port `5433`, Mailpit SMTP on `1027` and inbox UI on `8027`, and Dex on `8093`):

```sh
git clone https://github.com/fporoli/afundum.git afundum-store
cd afundum-store
cp env.example.dev.cfg .env.dev        # Windows: copy env.example.dev.cfg .env.dev
npm install
npm run dev:up
npm run dev:seed
npm run build
```

`npm run dev:seed` loads demo organizations and people (including **Acme Corp** in Switzerland, currency CHF) plus sample customers (`Fussballverband Muster` and `Banque Exemple SA`).

Start the API and the web app:

* Either in two separate terminals:

```sh
npm run dev:api    # http://localhost:8003
```

```sh
npm run dev:web    # http://localhost:3003
```

* Or via Visual Studio Code launch configuration: `Development Full Stack: API + Web`

Open http://localhost:3003 in your browser and verify you can sign in using one of the demo accounts on the login screen (for example `admin@acme.com` with password `admin`).

## 2. Scaffold a new plugin

Run the plugin generator from the repository root to create `plugins/groceries`:

```sh
node scripts/plugins.mjs new groceries
```

The command scaffolds a complete working example under `plugins/groceries/` from `scripts/plugin-template/`:

| Path | Purpose |
| --- | --- |
| `package.json` | Manifest (`apensum`) with id `groceries`, plugin API version, `dbSchema`, permission `nav.groceries`, and module switch (`defaultEnabled: false`) |
| `changelog/` | Liquibase `db.changelog-master.xml` and `001-groceries.sql` creating the `groceries` schema, starter table, permissions, and default grants |
| `api/` | `index.ts` (`defineApiPlugin`), `items.controller.ts` (authorized CRUD + version history), and `items.jobs.ts` |
| `web/` | `index.tsx` (`defineWebPlugin`), `Groceries.tsx`, and `texts.ts` (`en`, `de`, `fr`, `it`) |
| `test/` | Controller unit tests plus `changelog.test.mjs` and `texts.test.mjs` |

Because `plugins/*` is ignored by the core repository's `.gitignore`, your new plugin never touches the core's git history.\
You can keep it in its own repository by running `git init` inside `plugins/groceries` or you could add the whole project to git by adding the line: `!plugins/groceries` in `.gitignore`.

Run the initial build and plugin tests once to confirm the scaffold works before modifying it:

```sh
npm run build --workspace=@worktime3/api
node scripts/plugins.mjs build
node scripts/plugins.mjs test
```

> [!NOTE]
> Hold off on running `npm run dev:migrate` until after Step 3 if you want Claude to edit `changelog/001-groceries.sql` directly.\
> If you already ran `npm run dev:migrate`, tell Claude to add a new `002-*.sql` file in `changelog/` instead, because Liquibase checksums every applied changeset and refuses modified files.

## 3. Ask Claude to build products, sales, and invoice mail

Open Claude in the `afundum` repository.\
Because [CLAUDE.md](../CLAUDE.md) and [docs/PLUGINS.md](PLUGINS.md) are already in the repo, you do not need to spell out the architecture.\
Claude automatically follows afundum's plugin contracts (`@apensum/api/plugin` and `@apensum/web/plugin`), Liquibase changelogs, authorization checks, four-language texts, and plugin tests.

A short prompt is enough:

```text
In plugins/groceries, replace the starter items with:
1. A products table seeded with the 20 most sold grocery articles in Switzerland and their prices in CHF.
2. A sales table linked to afundum's customers, where we can record a sale and send the invoice to the customer by e-mail.
```

From that prompt, Claude reads the scaffolded plugin and updates the Liquibase changelog, seed data, NestJS controller (using `CustomersService` and `sendMail`), React UI tabs, translations, and tests.

## 4. Migrate, build, and test

Once Claude finishes editing `plugins/groceries`, apply the Liquibase changelog, seed the 20 grocery articles, rebuild the API and plugin, and run the tests:

```sh
npm run dev:migrate
npm run dev:introspect                     # generates plugins/groceries/api/db/schema.ts if using Drizzle tables
npm run dev:seed                           # loads infra/postgres/seeds/seed.sql + plugins/groceries/seed.sql
npm run build --workspace=@apensum/api
node scripts/plugins.mjs build
node scripts/plugins.mjs test
npm run dev:checkschema
```

Restart `npm run dev:api` so the NestJS process loads the compiled plugin.\
Check the startup output for `Loaded plugins: notes, groceries`.\
Keep `npm run dev:web` running in its terminal (Vite hot-reloads `plugins/*/web`).

## 5. Enable the module, record a sale, and inspect the invoice in Mailpit

1. Open http://localhost:3003 and sign in as **Admin** (`admin@acme.com` / `admin`) or **Super** (`super@acme.com` / `super`).
2. Open **Organization settings → Modules** and turn on **Groceries**.\
   Newly scaffolded plugins start with `"defaultEnabled": false`, so each organization enables them explicitly.
3. Reload the page if needed, then open **Organization → Groceries** (`#/groceries`) in the sidebar.
4. In the products view, verify that the 20 Swiss grocery articles and their CHF prices appear.
5. In the sales view, create a sale:\
   Pick one of Acme's seeded customers — for example **Fussballverband Muster** (`buchhaltung@fussballverband.example`) or **Banque Exemple SA** (`factures@banque.example`) — or add your own customer under **Projects → Customers**.\
   Select a product, enter a quantity, and save the sale.
6. Trigger the send-invoice action on the new sale.
7. Open Mailpit at http://localhost:8027.\
   Because `.env.dev` points `SMTP_HOST=localhost` and `SMTP_PORT=1027`, Mailpit catches every outgoing e-mail locally and displays the invoice addressed to the customer's e-mail address without sending anything over the internet.

## Next steps

- **Production e-mail**: Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_FROM` as described in [docs/OPERATIONS.md](OPERATIONS.md#email).
- **Plugin capabilities**: See [docs/PLUGINS.md](PLUGINS.md) to add PDF invoice attachments (`MailOptions.attachments`), approval workflows (`workflows`), reports (`reports`), AI assistant tools (`assistantTools`), or billable exports (`billables` / `BillablesService`) if you later connect a dedicated billing module.
- **Deployment**: See [docs/PLUGINS.md](PLUGINS.md#builds-and-deploys) for building Docker images with plugins or pulling private plugin repositories via `PRIVATE_PLUGINS`.
