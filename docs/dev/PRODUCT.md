# The product: one core, several products

afundum is the open-source core; a product is built on it, with its own name, addresses and look.\
afundum itself is one, apensum (afundum with its paid modules) another.\
A product's repository holds only what is its own: a product folder (below), its modules' list, its website and its environments; the core comes from afundum at a version it names.

## The product folder

A product's own files are in one folder (apensum's `product/`), and `scripts/product.mjs` puts them over the core's before a build:

```sh
node scripts/product.mjs apply ../apensum/product   # the product's files over the core's (the previous product's are undone first)
node scripts/product.mjs status                     # which product is applied, from where
node scripts/product.mjs restore                    # the core's own files again
node scripts/product.mjs check ../apensum/product   # can this core build it? (changes nothing)
node scripts/product.mjs workflows ../apensum/.github/workflows <core commit>   # a product's callers of the core's workflows (below)
```

| In the product folder | Replaces | What it holds |
| --- | --- | --- |
| `product.ts` (required) | `packages/shared/src/product.ts` | `PRODUCT`: name, slug, website, its languages (`siteLanguages`: several, "More about" opens the app's language under `/de/`; one, the front page), site host, mail domain, the absence feeds' UID host, contact address, source code |
| `README.md` | `README.md` | The product's front page, also in its images (apensum's chatbot searches it with the docs) |
| `ProductMark.tsx` | `apps/web/src/ProductMark.tsx` | The mark in the app bar, on the login and elsewhere |
| `public/favicon.svg`, `public/icons/*`, `public/manifest.webmanifest` | the same under `apps/web/public/` | The browser's and the installed app's icons and name |
| `simulation/life.cjs` | `test/simulation/life.cjs` | The Whale simulation, where the product's modules take part |
| `site/i18n/*` | `product/site/i18n/*` (a path the core has not; ignored) | The product's website texts, for a plugin that answers from them (apensum's chatbot) |
| `seeds/*.sql` | `infra/postgres/seeds/showcase/*` (a path the core has not; ignored) | The product's showcase organizations (below) |

Any other file is refused (dot files aside), and `product.ts` must export what the core's does, with the same keys in `PRODUCT`: a core that gained one fails `apply` until the product has it too.\
Everything else is the core's and the same in every product.\
In a git checkout of the core the replaced files are marked skip-worktree, so `git status` doesn't show them and a core fix made there commits without them; `.product-applied` (ignored) records what was replaced, for `restore`.\
Outside git (a build context) the core's files are kept in that record instead.

What else is a product's lives in its own repository, not in the core: its website (`apps/site`, `infra/site`, `site.yml`, `scripts/site-deploy.mjs`), its environments' files (`env.example.*.cfg` with the numbers N, ports and Docker stack names: afundum 3 and 4, apensum 1 and 2; `.vscode/launch.json`); its front page (`README.md`) too, which its product folder may link to (apensum's `product/README.md` is a link to `../README.md`) so its builds carry it.

## Showcase seeds

A product may show an organization on an instance where the demo seed never goes, production included: its `seeds/*.sql`, loaded by the VPS action `showcase` (`vps.yml`, confirmation `SHOWCASE <environment>`; `infra/vps/remote.sh showcase`) in one transaction, then the templates, as after the seed.\
Such a file is additive and re-runnable as the seed (fixed keys, `ON CONFLICT DO NOTHING`), touches only its own organizations (never a statement over all of them, as the seed's last steps are), defines the `pg_temp` helpers it uses, and carries no known password and no address that delivers mail (a reserved domain such as `.example`).\
The product generates it from the core's and the plugins' seeds rather than writing it by hand (apensum: `scripts/showcase.mjs`).

## A product's repository

A product's repository holds its product folder, its website, its environments' files and one short workflow per core workflow, which calls afundum's at the core's commit it builds:

```yaml
name: vps
run-name: 'vps: ${{ inputs.action }} on ${{ inputs.environment }} (tag ${{ inputs.image_tag }})'
on:
  workflow_dispatch:
    inputs: { ... the same as afundum's ... }
permissions: { contents: read, actions: read }
jobs:
  vps:
    uses: fporoli/afundum/.github/workflows/vps.yml@<core commit>
    with: { core_ref: <core commit>, action: ..., environment: ..., ... }
    secrets: inherit
```

- `ci`, `build-push`, `vps`, `backup`, `monitor`, `demo-reset`, `test-simulation`, `azure` and `azure-deploy` take `workflow_call` with `core_ref` (and `core_repository`, default `fporoli/afundum`); `site` is each product's own.
- With `core_ref` they check out afundum at that commit, the calling repository into `.product`, and apply its `product/` (`scripts/product.mjs apply .product/product`); without it (afundum's own runs) nothing changes.
- A called workflow runs in the calling repository: its `github` context (commit, images `ghcr.io/<product repository>/*`), variables (`PRIVATE_PLUGINS`), secrets (`secrets: inherit`) and environments are the product's, so its instances and their settings stay where they are.
- The caller keeps afundum's `run-name` (demo-reset finds the demo's last deploy by it), sets no `concurrency` of its own (the called workflow's groups apply; the same group in both would wait for itself) and grants the permissions the called workflow asks for.
- Each caller's job skips a run of the product's scheduler (the GitHub App in the variable `SCHEDULER_BOT`) unless `SCHEDULER_MAY` in `scripts/product.mjs` lets it: backups, their verify and the monitor only (docs/OPERATIONS.md "Schedules from outside GitHub"); without the variable nothing is skipped.
- The images are tagged with the product's commit (`sha-<product commit>`), which names the core's commit it builds; the Information screen shows the product's commit and the core's release.
- `uses: …@<commit>` cannot come from a variable: the commit stands in every caller and in `core_ref`.\
  So a product doesn't write its callers: `node scripts/product.mjs workflows <product>/.github/workflows <core commit>` makes them from the core's workflows at that commit (name, run-name, triggers and inputs as the core's, without `workflow_call`; the permissions the core's jobs ask for), and the product's own script runs it when it moves to another core commit.

## A product's local development

A product's checkout holds its own checkout of the core (apensum: `.core/`, ignored there), at the commit it builds, with its product folder applied and its modules cloned into the core's `plugins/<id>` (a plugin builds against the core's `node_modules` and `tsconfig.base.json`, so it sits there, as in the workflows).\
Its env files (`.env.dev`, `.env.local`, with its numbers N and ports) are linked into the core's checkout, so the core's `dev:*`, `local:*` and `stack` scripts run there as they are, with the product's ports and data (`data-dev`, `data-local` in the core's checkout).\
The product's own scripts run them in its core with `PRODUCT_ROOT` set to its checkout: `stack` then pushes the modules and the product's repository (not the core's), and builds and deploys the product's commit through its workflows (`GH_REPO`), after checking that the core commit it names is on GitHub.\
A core change made in that checkout of the core is committed and pushed to afundum as any other: the files the product replaced are skip-worktree there and stay out of it.

## How the core names the product

- Texts say `{{product}}` (the name) and `{{productSite}}` (the website's host); `t()` (`i18n.tsx`) and the report texts (`textsOf`, `reportTable.ts`) fill them in every text, also in the plugins' texts.
- Code takes `PRODUCT` from `@apensum/shared/product` (plugins too): mail subjects and texts, the assistant's prompt, calendar names, the two-step login's issuer, the default contact address.
- `index.html` says `%PRODUCT_NAME%`, which `vite.config.ts` fills.
- Texts stored in the database (trigger templates, the seed) don't name the product at all.
- `test/api/product-name.test.ts` fails on the product's name or domain anywhere else in the core.

## The deploys

The VPS instances, their backups and the Azure AI resources are named by `PRODUCT.slug`: containers `<slug>-<env>-*`, Compose project `<slug>-<env>`, `/opt/<slug>-<env>`, backups under `<slug>-backups` (unless `BACKUP_PATH`), resource group `<slug>-ai`.\
`scripts/product.sh` reads slug and name from `product.ts` in plain shell (`PRODUCT_SLUG=…`, `PRODUCT_NAME=…`); the `vps`, `backup` and `test-simulation` workflows add them to their environment and hand them to `infra/vps/remote.sh` and `backup.sh` on the server.\
So the workflows and server scripts are the same in every product, and nothing needs setting in GitHub for it.\
apensum's slug `apensum` keeps its instances' names (`apensum-prod-*`, `/opt/apensum-prod`).

## Calendar UIDs

The UIDs of Termine and module entries (`<uuid>@<domain>`, `<module>-<uid>@<domain>`) and of the absence feeds (`absence-<id>@<feedUidHost>`) come from `PRODUCT.domain` and `PRODUCT.feedUidHost`.\
People's calendars hold them: a running product never changes either, or every entry shows twice.\
apensum keeps `apensum.ch` and `apensum`.

## apensum's values

`name` Apensum, `slug` apensum, `website` https://www.apensum.ch, `siteHost` and `domain` apensum.ch, `feedUidHost` apensum, `mail` info@apensum.ch, `sourceUrl` https://github.com/fporoli/apensum.
