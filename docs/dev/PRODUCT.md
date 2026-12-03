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
```

| In the product folder | Replaces | What it holds |
| --- | --- | --- |
| `product.ts` (required) | `packages/shared/src/product.ts` | `PRODUCT`: name, slug, website, site host, mail domain, the absence feeds' UID host, contact address, source code |
| `ProductMark.tsx` | `apps/web/src/ProductMark.tsx` | The mark in the app bar, on the login and elsewhere |
| `public/favicon.svg`, `public/icons/*`, `public/manifest.webmanifest` | the same under `apps/web/public/` | The browser's and the installed app's icons and name |
| `simulation/life.cjs` | `test/simulation/life.cjs` | The Whale simulation, where the product's modules take part |

Any other file is refused (a `README.md` and dot files aside), and `product.ts` must export what the core's does, with the same keys in `PRODUCT`: a core that gained one fails `apply` until the product has it too.\
Everything else is the core's and the same in every product.\
In a git checkout of the core the replaced files are marked skip-worktree, so `git status` doesn't show them and a core fix made there commits without them; `.product-applied` (ignored) records what was replaced, for `restore`.\
Outside git (a build context) the core's files are kept in that record instead.

What else is a product's lives in its own repository, not in the core: its website (`apps/site`, `infra/site`, `site.yml`, `scripts/site-deploy.mjs`), its environments' files (`env.example.*.cfg` with the numbers N, ports and Docker stack names: afundum 3 and 4, apensum 1 and 2; `.vscode/launch.json`) and its front page (`README.md`).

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
