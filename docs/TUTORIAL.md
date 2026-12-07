# Tutorial: Build your first plugin with Claude

This walkthrough takes you from a fresh clone of afundum to a working plugin built with Claude: a catalog of the 20 most sold grocery articles in Switzerland with CHF prices, a sales table linked to afundum's customers, and one-click invoice delivery by e-mail.\
Everything runs on your machine with Postgres and [Mailpit](https://github.com/axllent/mailpit), so you can read the invoice e-mails without an external mail server.

## Prerequisites

- **Node.js >= 24** and npm
- **Docker** (with Docker Compose) for Postgres, Liquibase migrations and Mailpit
- **Git**
- **Claude** (for example Claude Code opened in your checkout, where it reads [CLAUDE.md](../CLAUDE.md) and [docs/PLUGINS.md](PLUGINS.md))

## 1. Clone the repository and start the dev stack

Clone afundum, copy the dev environment config, install the dependencies, start the Docker services (Postgres on port `5433`, Mailpit's SMTP on `1027` and its inbox on `8027`), load the demo data and build:

```sh
git clone https://github.com/fporoli/afundum.git afundum-store
cd afundum-store
cp env.example.dev.cfg .env.dev        # Windows: copy env.example.dev.cfg .env.dev
npm install
npm run dev:up
npm run dev:seed
npm run build
```

`npm run dev:seed` loads demo organizations and people (among them **Acme Corp** in Switzerland, currency CHF) and two customers of Acme's, `Fussballverband Muster` and `Banque Exemple SA`.

Start the API and the web app, in one of two ways:

- In two terminals:

  ```sh
  npm run dev:api    # http://localhost:8003
  ```

  ```sh
  npm run dev:web    # http://localhost:3003
  ```

- Or in Visual Studio Code, with the launch configuration **Development Full Stack: API + Web** (it also stops at breakpoints in the API and in your plugin).

Open http://localhost:3003 and sign in with one of the demo accounts on the login screen, for example `admin@acme.com` with the password `admin`.

## 2. Scaffold a new plugin

Run the plugin generator from the repository's root to create `plugins/groceries`:

```sh
node scripts/plugins.mjs new groceries
```

It makes a complete working example under `plugins/groceries/` from `scripts/plugin-template/`:

| Path | Purpose |
| --- | --- |
| `package.json` | Manifest (key `apensum`) with the id `groceries`, the plugin API version, `dbSchema`, the permission `nav.groceries`, its default grants for the core's roles (`grants`) and the module (`defaultEnabled: false`) |
| `changelog/` | Liquibase `db.changelog-master.xml` and `001-groceries.sql`: the `groceries` schema, a starter table and the permission rows |
| `api/` | `index.ts` (`defineApiPlugin`), `items.controller.ts` (authorized CRUD with record history) and `items.jobs.ts` (a background job) |
| `web/` | `index.tsx` (`defineWebPlugin`), `Groceries.tsx` and `texts.ts` (`en`, `de`, `fr`, `it`) |
| `test/` | The controller's tests, `changelog.test.mjs` and `texts.test.mjs` |

The core's `.gitignore` ignores `plugins/*`, so your plugin stays out of the core's history.\
Keep it in a repository of its own (`git init` in `plugins/groceries`), or add it to the core's repository by adding the line `!plugins/groceries` to `.gitignore`.

Build and test once to see that the scaffold works before you change it:

```sh
npm run build --workspace=@apensum/api    # the core API and every plugin's api
node scripts/plugins.mjs build
node scripts/plugins.mjs test
```

> [!NOTE]
> Don't run `npm run dev:migrate` before step 3 if you want Claude to edit `changelog/001-groceries.sql` directly.\
> Liquibase checksums every changeset it has applied and refuses a changed one: once you have migrated, ask Claude for a new `002-*.sql` in `changelog/` instead.

## 3. Ask Claude to build products, sales and invoice mail

Open Claude in the repository.\
[CLAUDE.md](../CLAUDE.md) and [docs/PLUGINS.md](PLUGINS.md) tell it the architecture, so you don't have to.\
Claude keeps to the plugin contracts (`@apensum/api/plugin` and `@apensum/web/plugin`), Liquibase changelogs, the authorization checks, texts in four languages and the plugin's tests.

A short prompt is enough:

```text
In plugins/groceries, replace the starter items with:
1. A products table seeded with the 20 most sold grocery articles in Switzerland and their prices in CHF.
2. A sales table linked to afundum's customers, where we can record a sale and send the invoice to the customer by e-mail.
```

Claude reads the scaffolded plugin and changes its Liquibase changelog, adds a `seed.sql` with the products, and updates the NestJS controller (with `CustomersService` and `sendMail`), the React page's tabs, the texts and the tests.

## 4. Migrate, seed and test

When Claude is done, apply the changelog, load the products, and test:

```sh
npm run dev:migrate        # the core's changelogs, then each plugin's
npm run dev:introspect     # writes plugins/groceries/api/db/schema.ts for the plugin's tables
npm run dev:seed           # infra/postgres/seeds/seed.sql, then plugins/groceries/seed.sql
node scripts/plugins.mjs build
node scripts/plugins.mjs test
npm run dev:checkschema    # the committed schema files match the database
```

Restart the API (`npm run dev:api` builds the core and the plugins again), or restart the VS Code launch configuration.\
Its startup log says `Loaded plugins: groceries, notes`.\
The web app can keep running: Vite reloads `plugins/*/web` by itself.

## 5. Switch the module on, record a sale, and read the invoice in Mailpit

1. Open http://localhost:3003 and sign in as **Admin** (`admin@acme.com` / `admin`).
2. Open **Admin settings → Organization settings → Modules** and switch **Groceries** on.\
   A new plugin starts with `"defaultEnabled": false`, so each organization switches it on itself.
3. Open http://localhost:3003 and sign in as **Alice** (`alice@acme.com` / `alice`) as she is the owner.
4. Open **Admin settings → Roles & Permission** and search for **User**. Edit it. Search **Products** and **Sales** and Allow Edit permissions to All. 
4. Reload the page if needed, then open **Groceries** in the sidebar's Organization group (`#/groceries`).
4. Check that the products list shows the 20 Swiss grocery articles with their CHF prices.
5. In the sales list, record a sale:\
   Pick one of Acme's customers, **Fussballverband Muster** (`buchhaltung@fussballverband.example`) or **Banque Exemple SA** (`factures@banque.example`), or add your own under **Projects → Customers**.\
   Choose a product, enter a quantity and save.
6. Send the invoice for the new sale.
7. Open Mailpit at http://localhost:8027.\
   `.env.dev` sets `SMTP_HOST=localhost` and `SMTP_PORT=1027`, so Mailpit catches every e-mail the app sends and shows the invoice addressed to the customer, without anything leaving your machine.

## Next steps

See: ![alt text](<CleanShot 2026-12-02 at 23.45.46.png>)

1. No file has been touched on the main repository apart .gitignore. All files are in the plugin.
2. API started via Launch Config
3. Web started via Launch Config
4. Plugin group appeared on nav bar after module has been activated and role assigned.
5. In this case a normal end user could access the module and create sales
6. Log from Claude


- **Production e-mail**: set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` and `SMTP_FROM` as described in [docs/OPERATIONS.md](OPERATIONS.md#email).
- **More of the plugin contract**: [docs/PLUGINS.md](PLUGINS.md) shows how to attach a PDF invoice (`MailOptions.attachments`), add workflows (`workflows`), reports (`reports`), tools for the AI assistant (`assistantTools`) or billables for a billing module (`billables`, `BillablesService`).
- **Deployment**: [docs/PLUGINS.md](PLUGINS.md#builds-and-deploys) covers building the Docker images with plugins and pulling private plugin repositories through `PRIVATE_PLUGINS`.
