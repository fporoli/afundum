> **Note:** Sections below up through "Data model" capture the original design proposal (draft names such as `is_superdeveloper`, `ADMIN_ONLY_KEYS`, and `030-*` changeset headers were updated during implementation as recorded in [Implementation steps](#implementation-steps)).

# Configurable form fields

Design for letting people change how edit-form fields look and behave without
changing code: caption, tooltip, size, entry type, order, validation and the
translations of every text. Changes are made in the app itself, in a side
panel, by the organization's `developer` role (instance operators come from `OPERATOR_ORG_ID`, changelog 098).

Status: steps 1–6 built (registry, rendering, templates and their API, design
mode, a plugin's form, custom fields).

## Scope of the first version

- **Edit forms only.** List columns, tables and exports keep their current,
  code-defined columns.
- **Changes go live immediately** when saved. There is no draft or publish
  step; every change is recorded in `versions`, so it can be inspected and
  undone.
- **First target: basic data** (the Home page's personal-data form). Two
  example cases drive the design:
  - an org adds a *place of birth* field, stored in `users.basicdata`;
  - an org does not use *middle name* and hides it.
- Other forms are migrated one at a time.

## Concepts

**Form**: one edit form in the app, with a stable id such as `basicdata`.\
Some forms have no fields of their own, only the custom ones an organization adds: `flow` (the Flows page, values in `flows.custom`; a type's own fields are `flow.<type>`); their values are checked as one object with `customValuesErrors` (`fields.ts`).

**Field**: one input on a form, with a stable id inside that form such as
`middleName` or `placeOfBirth`.

**Template**: the stored settings for the fields of a form. There are three
layers, from least to most specific:

| Layer | Stored in | Edited by | Applies to |
| --- | --- | --- | --- |
| Code defaults | `packages/shared/src/fields.ts` | developers of this repo | everyone, always present |
| Org template | `field_config` rows with an `organization_id` | that org's developer | that organization only |

Each property is taken from the most specific layer that sets it. A layer stores
only the properties it changes, so an org that never touched a tooltip picks up
a later change to the code default automatically.

### Two kinds of field

| | Column-bound | JSON-bound |
| --- | --- | --- |
| Stored in | a real database column, e.g. `users.middle_name` | a key inside a JSONB column, e.g. `users.basicdata.placeOfBirth` |
| Defined by | code only (needs a Liquibase changelog) | code (built-in keys) **or** a template (custom keys) |
| Can be created or deleted in the panel | no | custom keys only |
| Entry type | fixed by the column type; code may allow a compatible alternative | free choice among the five types, with limits on later changes |
| Validation | the column's own constraints, plus the merged template rules | the merged template rules only, so the API must check them |

Basic data already mixes both: `displayName`, `firstName`, `middleName` and
`lastName` map to columns on `users` (`USER_COLUMN_MAP` in
`basicdata.controller.ts`); everything else is a key in `users.basicdata`.
Those existing keys are **built-in JSON fields**: defined in code like a
column-bound field, but stored in JSON. Only fields added through a template are
**custom**.

## Roles

**Developer**: a system role per organization, like `hr` and `billing_admin`
(each organization's own copy of the template role, granted through
`membership_roles`). An org admin grants it. It allows editing that org's
template only. New helper: `isOrgDeveloper(db, orgId, userId)` in `access.ts`.

There is no global template any more (167 removed its rows; `field_config.organization_id` is NOT NULL, with Row-Level Security): what every organization gets is the code defaults.\
Before adding a field to them, check that no organization's template uses its key.

The role does not grant access to data. Seeing a form in design mode still requires
the normal read access to the record behind it.

## Field properties

| Property | Values | Column-bound | Built-in JSON | Custom JSON |
| --- | --- | --- | --- | --- |
| `caption` | text per language | change | change | change |
| `tooltip` | text per language | change | change | change |
| `placeholder` | text per language | change | change | change |
| `group` | group id; group titles are texts per language | change | change | change |
| `order` | integer within the group | change | change | change |
| `newRow` | boolean: field starts a new row | change | change | change |
| `width` | `s`, `m`, `l`, `full` | change | change | change |
| `height` | 1 to 6 rows (text entry only) | change | change | change |
| `type` | see Entry types | only to a type the code allows | only to a type the code allows | compatible changes only |
| `required` | boolean | stricter only | stricter only | change |
| `validator` | named validator, see Validation | stricter only | stricter only | change |
| `pattern` / `patternMessage` | regex, with its error text per language | add only | add only | change |
| `min` / `max` | number, or date for date types | narrower only | narrower only | change |
| `hidden` | boolean | only if the code marks the field optional | only if the code marks the field optional | change |
| `editableBy` | `self` (via HR approval) or `hr` | fixed by code | fixed by code | change |
| `retired` | boolean | n/a | n/a | change (this is how a custom field is deleted) |

"Stricter only" means a template can add a requirement the code does not have,
but never remove one the code sets. The code marks a property as locked by
listing it in the field's `locked` in the registry, e.g. `locked: ['required']`:
`basicdata.displayName` is always required.

`hidden` only removes the field from the form. It never deletes stored values.

`editableBy` follows the existing basic-data split between `BASICDATA_HR_KEYS` (`ALL_KEYS`)
and `BASICDATA_SELF_KEYS` (`SELF_SERVICE_KEYS` in `basicdata.controller.ts`): `self` fields go through the HR change-request flow
when a user edits their own data; `hr` fields can only be changed by HR or
admin. (`birthDate` and `personnelNumber` are also org-scoped in `basicdata.orgs.<orgId>`.)

## Entry types and storage

The panel offers five entry types. The stored form is the same in every
language.

| Type | Input | Stored as (JSON-bound) | Column types it fits |
| --- | --- | --- | --- |
| `checkbox` | checkbox | `true` / `false` | `boolean` |
| `text` | single line, or multi-line when `height > 1` | string | `varchar`, `text`, `citext` |
| `number` | number in the user's format (`12,50`, `1'234.50`) | JSON number | `integer`, `numeric` |
| `date` | date picker in the user's format | `"2026-11-06"` | `date` |
| `datetime` | date and time picker, in the user's time zone | ISO UTC `"2026-11-06T08:30:00Z"` | `timestamptz` |

Allowed type changes for custom JSON fields, because stored values must stay
readable:

| From | To |
| --- | --- |
| `date` | `datetime` |
| `number` | `text` |
| `checkbox` | `text` |
| anything else | not allowed: retire the field and create a new one |

Existing code-defined dropdowns (gender, language, nationality, residence permit,
country, canton, civil status) keep a sixth type, `select`, that the panel shows but
does not offer for new fields. Letting developers create dropdowns is a later
step.

## Internationalization

**Texts.** Every text property (`caption`, `tooltip`, `placeholder`, group
titles, validator messages) is stored as a map from language to text:
`{ "en": "Place of birth", "de": "Geburtsort", "fr": "Lieu de naissance", "it": "Luogo di nascita" }`.
Code defaults are i18n keys into `DICTIONARIES` in `dictionaries.ts`. The text shown is
the first that exists:

1. org template, user's language
2. code default from the dictionary, user's language
3. code default from the dictionary, English
4. the key itself, so a missing text is visible rather than blank

A custom field has no dictionary key: its own English text stands in for steps 2 to 4 (`resolveText`).

Maps may contain languages the app does not support yet; they are kept and
ignored until that language is added.

The panel edits all languages side by side and marks missing ones. Saving a
custom field requires at least an English caption.

**Errors.** The API never returns message text. It returns codes and the web
app translates them:

```json
{ "ok": false, "error": "invalid-field", "fields": [{ "field": "placeOfBirth", "rule": "required" }] }
```

Built-in rules (`required`, `min`, `max`, `type`, and each named validator)
have dictionary keys `validation.<rule>`. A custom regex must come with its own
message in each language, stored in the template.

**Numbers, dates and times** are typed and shown in the user's language
(decimal separator, date order) and stored in the canonical form above. Display
uses `Intl` with the app's selected language, never the browser's.

**Widths.** The `s`/`m`/`l`/`full` presets are sized for the longest language
(German). Long captions wrap; detail goes in the tooltip. Layout uses logical
CSS properties (start/end) so a right-to-left language would work later.

## Validation

Named validators, checked the same way in the browser and the API:

| Validator | Checks | Normalizes |
| --- | --- | --- |
| `email` | address format | trims, lowercases the domain |
| `phone` | international or Swiss format | strips `[\s\-./()]` |
| `iban` | IBAN checksum | removes spaces, uppercases |
| `currency` | an ISO 4217 code (three letters) | trims, upper-cases |

These four are `VALIDATORS` in `packages/shared/src/fields.ts`, the same in every country.\
A country pack adds its own, e.g. `postcode:CH` (four digits) or `ssn:CH` (the Swiss social security number 756.xxxx.xxxx.xx with its checksum, formatted with dots; `ahv` is its old name), through `countryValidators` (docs/dev/COUNTRIES.md).\
Validators are tied to a country, not a language: a Swiss postcode is checked the same way whether the form is in German or French.

A raw regex is allowed as an advanced option. It always runs with the `u` flag
(so names like "Zoë" pass) on the normalized value, must match the whole value,
and is rejected on save if it does not compile or is longer than 200
characters.

## Storing custom JSON fields

Templates are per org. Since 178 a user row belongs to one organization, but org fields are still stored in the
org's own section, as they were when an account spanned several organizations:

| Field defined in | Stored at |
| --- | --- |
| code (built-in) | `users.basicdata.<key>` (unchanged) |
| org template | `users.basicdata.orgs.<organization_id>.<key>` |

This keeps one org's custom data out of other orgs' reads. The basic-data read
endpoint returns only the built-in keys and the calling org's section.

A custom key matches `^[a-z][a-zA-Z0-9]{0,39}$`, is set when the field is
created and never changes; only its caption can change. A key cannot be reused
by a new field once used, even after retirement, within the same layer.

Retiring a custom field hides it from forms and makes the API stop accepting
writes to it. Stored values stay, so history and the HR change-request records
still show them.

Rows that belong to one organization (e.g. `flows`) store custom fields
flat in their form's `customStorage` column (`flows.custom.<key>`).

Basic-data reads (`get`, `versions`, the pending request, the HR review queue)
go through `scopeToOrg`, which flattens the caller's org section in and drops
the others. Change requests store org fields already nested; when HR approves
one, only that org's section is applied (`keepOrgSection`).

## Data model

Draft SQL (actual changelog `030-field-config.sql` uses `--changeset worktime:063-field-config`, `064-superdeveloper`, `065-developer-role`, and `098-operator.sql` later dropped `users.is_superdeveloper`):

```sql
--changeset worktime:030-field-config
CREATE TABLE field_config (
    id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_id  UUID REFERENCES organizations(id) ON DELETE CASCADE,  -- NOT NULL since 167 (no global template)
    form_id          VARCHAR(64)  NOT NULL,
    field_key        VARCHAR(64)  NOT NULL,
    is_custom        BOOLEAN      NOT NULL DEFAULT FALSE,  -- defined here, not in code
    config           JSONB        NOT NULL DEFAULT '{}'    -- only the properties this layer sets
);
CREATE UNIQUE INDEX uq_field_config ON field_config
    (COALESCE(organization_id, '00000000-0000-0000-0000-000000000000'), form_id, field_key);
-- live today: uq_field_config ON field_config (organization_id, form_id, field_key)

--changeset worktime:030-superdeveloper
ALTER TABLE users ADD COLUMN is_superdeveloper BOOLEAN NOT NULL DEFAULT FALSE;

--changeset worktime:030-developer-role
INSERT INTO roles (id, organization_id, name, description, is_system_role) VALUES
    ('00000000-0000-0000-0000-000000000008', NULL, 'developer',
     'Can change the organization''s form layout, captions and translations', TRUE);
```

Group definitions (id, title per language, order) live in rows with
`field_key = '$groups'`, so they follow the same layering.

Changes are recorded with
`VersionsService.record('field_config', id, action, actorUserId, row)`, as
everywhere else. No timestamp columns.

## API

New `fields.controller.ts`, registered in `app.module.ts`:

| Endpoint | Who | Returns / does |
| --- | --- | --- |
| `GET /organizations/:orgId/form-design-access` | any org member | `{ canDesign }` for showing Design Mode |
| `GET /organizations/:orgId/forms/:formId` | any org member | the merged template for that org, ready to render |
| `GET /organizations/:orgId/forms/:formId/layers` | developer of the org | the code defaults and the org layer separately, so the panel can show where each value comes from (`global` is still in the answer, always empty since 167) |
| `PUT /organizations/:orgId/forms/:formId/fields/:fieldKey` | developer of the org | sets the org layer for one field |
| `DELETE /organizations/:orgId/forms/:formId/fields/:fieldKey` | developer of the org | resets the field to inherited (built-in) or retires it (custom) |

Every write checks the result against the code registry before saving and
returns `{ ok: false, error: 'field-config-invalid', reason }` when a rule is
broken (loosening a locked property, an incompatible type change, a key
collision, a bad regex).

The code registry is shared by the API and the web app through
`packages/shared/src/fields.ts`, so both apply the same defaults and locks.
This would be the first real use of `packages/shared`.

**Enforcement.** Each controller that writes a configured form (first:
`basicdata.controller.ts`) loads the merged template and runs a shared
`validateFields(template, patch)` before saving. For basic data this replaces
the hard-coded `ADMIN_ONLY_KEYS`/`SELF_SERVICE_KEYS` lists with each field's
`editableBy`, and allows custom keys from the template in `sanitizePatch`.

**Caching.** The merged template is cached per org and form in the API and
cleared on every write. The web app fetches it once per form per session and
fetches it again after an org switch or after a save in design mode.

## Web app

**Rendering.** `<ConfigFieldGroup form={...} group="personalien" values={...} onChange={...} />`
renders one group's fields from the template: order, new rows, widths,
captions and tooltips in the current language. Pages that need special layout
use `<ConfigField field={...} .../>` one at a time. Inline validation messages come from the shared validator rules.

**Design mode.** The organization's developers get a *Design mode* switch in the user
menu. When it is on:

- every configured field gets a frame; clicking one selects it in the panel;
- a panel opens on the right with:
  - what is edited: the organization's layer (the code default shows as the inherited value);
  - the **field list** for the current form, with drag and drop for order and
    groups, an *Add field* button (custom JSON fields), and hidden and retired
    fields shown greyed out;
  - the selected field's **properties**, each marked with where its value comes
    from (code or org) and a *reset to inherited* button;
  - a **translations** table: one row per text, one column per language,
    missing texts highlighted;
- edits preview live on the form behind the panel; *Save* writes them,
  *Discard* drops them.

## Basic data specifics

- `placeOfOrigin` is currently captioned "Place of origin/birth" in English and
  "Heimat-/Geburtsort" in German. With a separate *place of birth* field, its
  caption should go back to "Place of origin" ("Heimatort").
- `partner`, `children`, `bankAccounts` and `emergencyContacts` are nested
  objects and lists. In the first version they stay code-defined: their inner
  fields can be captioned and resized but not reordered across groups, hidden
  or extended with custom fields. Repeating groups are a later step.
- `companyEmail` is read-only and shown for information only; it can be
  captioned and moved but not changed to an input.
- Custom fields added by an org are always `editableBy: hr` unless the
  developer sets `self`, so a new field never opens self-service by accident.

## Later

- Custom fields in list columns, tables and exports.
- Developer-defined dropdowns backed by `static_data`.
- Repeating groups (lists of sub-records).
- Conditional rules, e.g. *required when nationality is not CH*.
- Draft and publish.
- JSON columns on other records (`project_times`, `absences`,
  `projects`, `teams`), each added with its own changelog when needed.

## Implementation steps

1. Done: French and Italian dictionaries completed, dates and times formatted
   in the app's language, project-time dialogs translated, and
   `dictionaries.test.mjs` checks keys and placeholders. Still open: about 100
   hard-coded English captions on other pages.
2. Done: registry in `packages/shared/src/fields.ts`, `ConfigField` /
   `ConfigFieldGroup` in `apps/web/src/ConfigField.tsx`, number parsing and
   formatting in `localeFormat.ts`, MUI X date pickers in the app's language.
   The basic-data form's simple fields use it; the nested lists (bank
   accounts, contacts, partner, children) are still hand-written.
3. Done: changelog `030-field-config.sql` (changesets 063–065),
   `fields.controller.ts` + `fields.service.ts` (cached merge), `mergeForm`,
   `checkFieldOverride`, `checkGroupsOverride` and `validateFields` in
   `packages/shared/src/fields.ts`, and enforcement in `basicdata.controller.ts`
   (its key lists now come from the registry's `editableBy`). The basic-data
   form loads the org's template, hides hidden fields, uses template texts and
   shows validation errors under each field. The API now uses `module: node20`
   and imports the built shared package. A regex is stored as `pattern` plus
   `patternMessage` (texts), next to the named `validator`. Demo: admin@acme.com
   is developer of Acme. Tests: `test/api/fields.test.ts`.
4. Done: *Design mode* in the user menu for developers
   (`GET organizations/:orgId/form-design-access`, checked again on every org
   switch). `useFormTemplate` (`designMode.tsx`) loads a form's template and,
   in design mode, its layers and an editable draft that the form previews;
   `FormDesignPanel` (`FormDesigner.tsx`) has the sections and
   fields with drag and drop plus up/down buttons, the selected field's
   properties with their source and a reset button, the texts per language,
   and Save/Discard. Fields in the form get a frame and select on click;
   hidden fields show faded. The draft logic is in `formDesign.ts`, tested
   by `formDesign.test.mjs`. Save sends one request per changed field; what
   fails stays in the draft with its reason.
5. Done: a plugin's form (`ApiPlugin.forms` / `registerForm`, docs/PLUGINS.md)
   renders through `ConfigFieldGroup` on the plugin's page, with design mode;
   its controller validates create (all fields, so required ones are checked)
   and update (the fields sent) against the org's template. NOT NULL columns
   are required and cannot be hidden. New validator `currency` (three letters,
   upper-cased). `ConfigFieldGroup` takes
   `disabledKeys` for sub-choices whose parent is empty.
6. Done: custom fields. A template layer defines them in `field_config` rows
   with `is_custom = TRUE`, whose config is the whole definition
   (`CustomFieldDef`: type, texts, section, rules, `editableBy`, `retired`);
   `FormLayer.custom` holds them and `mergeForm` adds them as fields marked
   `custom: 'org'` (the type still allows `'global'`, a leftover of the global layer
   removed by 167). `checkCustomKey` and `checkCustomField` (shared) check new keys
   and definitions (`formWithCustom`). `PUT …/fields/:key` takes `{ config,
   custom: true }` to create one; `DELETE` retires it. Each form names its
   JSON column in `FormDef.customStorage`. The panel has *Add field* (caption, key, type,
   section), *Changed by* for basic data, and Remove (unsaved) / Retire /
   Restore.
