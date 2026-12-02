# Countries

What is particular to one country lives in its country pack, behind one interface, so the core works the same for every country.\
Switzerland is the first pack; a country without a pack still works, with none of a pack's built-in rules.

- A country pack (`packages/shared/src/country/`, `CountryPack` in `types.ts`) is one file per country (`ch.ts`) and one entry in `COUNTRY_PACKS` (`index.ts`).\
  It holds the country's name and what it calls its regions (`regionLabel`: Kanton, Bundesland, …) in the app's four languages, its regions (`regions`, the ISO 3166-2 code after the country: `ZH` for CH-ZH; `regionNames` where a code is not enough), each region's built-in public holidays (`holidays(year, region)`, full days, each with a key) and the holidays' names (`holidayNames`, every key in every language), and what a new organization there starts with (`defaults`: currency, time zone).\
  Rules several countries share (Easter, a fixed day, the nth weekday of a month) are in `country/calendar.ts`; dates in `packages/shared/src/dates.ts`.\
  Shared files import each other by their `.ts` name (Node's tests run the sources; the build's `rewriteRelativeImportExtensions` writes `.js`).
- An organization's country is `organizations.country` (ISO 3166-1 alpha-2, one of `COUNTRY_CODES`; Organization settings → Country, `PATCH organizations/:id` `country`, `invalid-country`).\
  None set = `DEFAULT_COUNTRY` (CH): changeset 151 gave every organization from before Switzerland and makes it the column's default.\
  `countryPack(country)` is its pack, or null for a country without one; `countryOf`, `isRegionOf`, `regionName` and `packText` are the helpers, and `orgCountry(db, orgId)` (`apps/api/src/country.ts`) reads it.
- Holidays (docs/dev/TIME.md): `holidaysBetween(from, to, region, orgRows, country)` takes the region's built-in days from the country's pack (none without a pack or a region of it) and puts the organization's rows on top.\
  A built-in day carries its `key`, its `country` (whose pack names it, `holidayName`) and `source: 'region'`; an organization's row `source: 'organization'`.\
  The region is the person's location's (`locations.canton`, 087; 151 widened it to 1-3 letters or digits and made it optional), else the organization's `settings.holidayRegion`; both must be regions of the organization's country (`parseWorkTimeSettings(settings, country)`, `checkLocation(body, country)`: required where the country has a pack, none where it has none; `invalid-canton`, `invalid-region`).\
  Another country later: its pack's regions apply from then on; a region of the former country gives no built-in days until it is changed.\
  The setup checklist's step "holidays" is done once a region is chosen, or at once where the country has no pack.
- The web takes the regions, their label and names from the pack (`WorkTimeSettings.tsx`, its locations editor) and the country's name from the browser (`countryName` in `localeFormat.ts`, `Intl.DisplayNames`); without a pack it says that there are no built-in holidays yet and offers the organization's own days.
- Demo data: Acme and Social are in Switzerland (Zurich); Globx is in the US, without a pack, with three days of its own (docs/dev/DEMO_DATA.md).

## Adding a country

1. A file `packages/shared/src/country/<cc>.ts` exporting a `CountryPack` (look at `ch.ts`), and its entry in `COUNTRY_PACKS`.
2. `country.test.mjs` checks every pack: names and region label in four languages, every holiday named in four languages, holidays in every region, sorted by date.\
   Add a test of a few known dates of the new country, as `worktime.test.mjs` has for cantons.
3. The holidays are a starting point, not legal advice: the organizations correct them with their own rows (Organization settings → Working time and holidays).

## Still Swiss in the core

These move into the pack one by one; until then they apply to every country:

- Labour law: the weekly maximum (45/50 h) and the yearly limit of Überzeit (170/140 h) with its own balance (`legalOvertime`, ArG art. 9, 12), the ArG checker (`working-time-act.ts`: rest, day span, breaks, night) and its report, the reasons for not recording time (ArGV 1 art. 73a/b), the vacation minimum and probation (`vacation.ts`, CO art. 329a, 335b).\
  Plan: a labour-law part of the pack; the core keeps a statutory-overtime account that stays empty, and its columns hidden, where the pack has none.
- Payroll exports: Abacus and Bexio (`import-export.service.ts`); the generic CSV/XLSX stays in the core.
- Personal data: the AHV number and Swiss postcodes (`fields.ts` validators), the residence permits (static data `users`/`residence_permits`).
- Formats and time: `swissLocale` (de-CH, fr-CH, it-CH and en-CH for every country), `Europe/Zurich` as the business date (`clock.ts`) and in several queries, CHF as the fallback currency.
- AI in Switzerland only (`SWISS_REGION`, docs/dev/AI.md): a data-residency choice of the instance rather than a country rule.
