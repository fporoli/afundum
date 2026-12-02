# The product: one core, several products

afundum is the open-source core; a product is built on it, with its own name, addresses and look.\
afundum itself is one, apensum (afundum with its paid modules) another: its repository is a copy of afundum's that merges afundum's changes, plus its modules (`plugins/<id>`, their own repositories) and its own files.

## What a product owns

These files are the product's: each product has its own version, and a merge of afundum keeps the product's (in apensum `.gitattributes` marks them `merge=ours`).

| File | What it holds |
| --- | --- |
| `packages/shared/src/product.ts` | `PRODUCT`: name, website, site host, mail domain, the absence feeds' UID host, contact address, source code |
| `apps/web/src/ProductMark.tsx` | The mark in the app bar, on the login and elsewhere |
| `apps/web/public/favicon.svg`, `apps/web/public/icons/*`, `apps/web/public/manifest.webmanifest` | The browser's and the installed app's icons and name |
| `README.md`, `apps/site/` | The repository's front page and the product's website |

Everything else is the core's and stays the same in every product.

## How the core names the product

- Texts say `{{product}}` (the name) and `{{productSite}}` (the website's host); `t()` (`i18n.tsx`) and the report texts (`textsOf`, `reportTable.ts`) fill them in every text, also in the plugins' texts.
- Code takes `PRODUCT` from `@worktime3/shared/product` (plugins too): mail subjects and texts, the assistant's prompt, calendar names, the two-step login's issuer, the default contact address.
- `index.html` says `%PRODUCT_NAME%`, which `vite.config.ts` fills.
- Texts stored in the database (trigger templates, the seed) don't name the product at all.
- `test/api/product-name.test.ts` fails on the product's name or domain anywhere else in the core.

## Calendar UIDs

The UIDs of Termine and module entries (`<uuid>@<domain>`, `<module>-<uid>@<domain>`) and of the absence feeds (`absence-<id>@<feedUidHost>`) come from `PRODUCT.domain` and `PRODUCT.feedUidHost`.\
People's calendars hold them: a running product never changes either, or every entry shows twice.\
apensum keeps `apensum.ch` and `apensum`.

## apensum's values

`name` Apensum, `website` https://www.apensum.ch, `siteHost` and `domain` apensum.ch, `feedUidHost` apensum, `mail` info@apensum.ch, `sourceUrl` https://github.com/fporoli/apensum.
