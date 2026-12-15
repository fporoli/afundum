# afundum — Comprehensive System Review & Architecture Assessment

**Author:** Antigravity Engineering Review  
**Date:** November 2026  
**Scope:** Core Web & API (`apps/web`, `apps/api`), Website (`apps/site`), Plugin Framework (`plugins/*`), Shared Core (`packages/shared`), Infrastructure & Deployment.

---

## 1. Executive Summary

afundum has matured from an enterprise time-tracking application into a **modular, extensible, open-source (AGPL) enterprise framework and business suite**, with Switzerland's rules built in as the first country. It solves two core enterprise pain points simultaneously:
1. **Strict Swiss Regulatory & Payroll Precision:** Uncompromising adherence to Swiss labor law (ArG — Arbeitsgesetz), cantonal public holidays (26 cantons), Pensum proration, and standard Swiss payroll exports (Abacus AbaSalary, Bexio).
2. **Extensible Modular Architecture:** A clean plugin system (`plugins/<id>`) allowing organizations to add domain-specific business applications without touching or destabilizing the core.

The code quality across all workspaces is notably high: typed throughout, modularized, highly automated with Liquibase changelogs, and supported by fast, isolated unit and integration tests.

---

## 2. Core Architecture Assessment

### 2.1 The Plugin System (`plugins/<id>`)
- **Design:** Plugins are folders loaded from `plugins/`, not independently installed npm workspaces.
  Their manifests declare the plugin API version (currently 3), optional module and permissions, database ownership, and API/web entry points.\
  `defineApiPlugin` and `defineWebPlugin` register the plugin's API, pages, texts, settings and extension points.
- **Extension points:** Plugins can contribute pages, reports, team views, payroll items, documents, workflow kinds, workflow actions, assistant tools, settings, and planned work-time minutes.\
  The core checks plugin API compatibility at API startup and web build, and validates namespaced plugin contributions.
- **Modules and licensing:** Organizations can enable or disable registered modules in Organization Settings.
  Disabled module permissions are removed from the effective permissions, which hides plugin pages and makes corresponding permission checks fail.\
  Licensed modules also require an operator-granted license before an organization can enable them.
- **Schema ownership:** A plugin can own a Postgres schema (`apensum.dbSchema`) or declare tables in `public` (`apensum.tables`).\
  Its Liquibase changelogs run after the core changelog, and declared tables are introspected into that plugin's `api/db/schema.ts`, not the core's generated schema.
- **Deployment:** Builds include the bundled plugins and any configured private ones; core-only CI is a separate check that afundum also runs without plugins.\
  Building from source with a private plugin needs its source tree or authorized repository access.\
  Installed code does not by itself enable a module or satisfy its license requirement.

### 2.2 Swiss Compliance & Business Logic
- **ArG Überzeit vs. Flextime:** afundum tracks Überzeit (statutory overtime beyond 45 or 50 hours per week) in a distinct account from regular flextime, honoring Swiss labor law requirements.
- **Cantonal Holiday Engine:** Evaluates floating and fixed holidays across all 26 Swiss cantons, respecting regional variations and part-time employee workload percentages.
- **Payroll Interfaces:** Built-in payroll exports include Abacus wage types; other exports and plugin-provided payroll items are registered through the plugin API.
- **Absence Calendar Feeds:** Implements compliant RFC 5545 iCalendar feeds (`personal`, `team`, `all`) with secure capability tokens, allowing employees and managers to subscribe via Apple Calendar, Outlook, and Google Calendar.

### 2.3 Security, Privacy & End-to-End Encryption
- **Client-Side Envelope Encryption (the core's vault, `docs/VAULT.md`):**
  - A module's encrypted objects are sealed in the browser with the object's AES-256-GCM key; that key is wrapped to its holders' RSA public keys.
  - The user's RSA private key is wrapped under a key derived from their passphrase with PBKDF2; the server does not receive passphrases or unwrapped keys.
  - This protects stored content from database-only access, but does not make a compromised browser or delivery of malicious client code harmless.
- **Identity, Vault & Sealed Fields:**
  - Local HS256 JWT authentication via `jwt.guard.ts`; optional single sign-on (`SSO_PROVIDER`: `none`, `dex`, or `keycloak`) verifies the provider ID token once at `POST auth/sso/exchange`, plus optional two-step TOTP (`two-factor.controller.ts`), SCIM 2.0 provisioning (`134-scim-tokens.sql`, `scim.controller.ts`), and linked SSO logins (`linked-logins.controller.ts`).
  - Core client-side **Vault** (`packages/shared/src/vault.ts`, `vault.controller.ts`) supports Confidential (per-holder wrapped keys) and Standard (escrow) levels for a module's encrypted objects, e.g. private Notes (`notes.note`), while server-side **Sealed Fields** (`key-store.ts`, `sealed.ts`, Azure Key Vault or `DOCUMENTS_KEY`) protect a module's sensitive values.
  - Granular RBAC permissions with scoped checks (`own`, `team`, `reports`, `all`).
- **Audit Trail:** Security-sensitive actions and writes are audited, with metadata describing the event rather than storing sensitive values or notes.
  Row history is recorded separately through the versioning system.

### 2.4 AI Transcription & Synthesis Pipeline
- **Swiss Provider Only:** Azure in Switzerland: AI Speech for audio transcription (batch, de-CH) and OpenAI for LLM inference; no other AI provider receives data.
- **Cost & Budget Control:** Azure calls reserve and settle usage through the shared AI budget service, with instance and organization CHF limits, configurable prices, and a global kill switch.

---

## 3. Website & Product Positioning Review (`apps/site`)

### 3.1 Framework vs. Single App Narrative
- The website now clearly positions afundum as a **Modular Business Suite & Framework**:
  - The core delivers time-tracking, ArG compliance, employee management, and payroll exports.
  - The site has the plugin developer guide; afundum bundles the personal notes plugin.
  - Module settings and, for licensed modules, operator-granted licenses determine which organizations can use those installed features.
- **Review point:** Keep public product claims aligned with the modules available and licensed for each organization.

### 3.2 Performance & Technical Architecture of `apps/site`
- **Static Generator (`apps/site`):** Built with `build.mjs` and native Node.js. Generates 118–130 pre-rendered static HTML pages across 4 languages with small, focused enhancement scripts (`reveal.js`, `contact.js`, `news.js`, `zoom.js`, `hero.js`, `chat.js`) and no frontend runtime framework.
- **Lighthouse Performance:** Near-instantaneous loading times (sub-100ms TTFB), optimal for SEO and mobile discovery.
- **Multilingual Support:** High-quality translations across 4 languages (`de`, `en`, `fr`, `it`) adhering to Swiss orthography rules (no `ß`, correct quotation marks `«...»`).

---

## 4. Key Strengths & Technical Highlights

1. **Robust Build & CI Pipeline:** Fast builds across workspaces using Vite, Rolldown, and TypeScript. All tests run in milliseconds without heavyweight container overhead.
2. **High Database Discipline:** Liquibase enforces immutable, verifiable changelogs; Drizzle provides typed SQL queries without the performance overhead of full-featured ORMs.
3. **PWA Mobile-First Experience:** The web app functions as an installable Progressive Web App with app-shell asset caching (`sw.js`), 1-click mobile home-screen installation, and database-offline fallback behavior in development/offline runs.
4. **Data Sovereignty:** Payroll and report exports as CSV and Excel; a whole organization's data comes from the operator's database dump.

---

## 5. Prioritized Roadmap & Recommendations

### Short-Term (Completed & Validated)
- [x] **Plugin Developer Page:** The website has the plugin guide.
- [x] **Correct VPS Port Documentation:** Updated `README.md` (`compose/docker-compose.vps.yml` conventions: e.g. `5433` Production, `5434` Preprod, `5435` Test, configured per server via `PG_PORT`).
- [x] **Plugin API Compatibility:** The current plugin API version is checked at API startup and web build, and core-only CI validates operation without plugins.

### Medium-Term (Feature & Architecture Improvements)
- [x] **Plugin CLI & Scaffolding Generator:** `node scripts/plugins.mjs new <id>` (`scripts/plugin-template/`) scaffolds a plugin directory with manifest, sample controller, sample page, changelog, and test suite.
- [ ] **Offline PWA Time Logging:** Allow employees to log clock-in/out and basic notes when completely offline (e.g. in remote alpine areas or underground facilities) with background sync when connectivity returns.
- [x] **Event Dispatcher for Plugins:** Plugins subscribe to core events (`ApiPlugin.coreEvents`: `member.joined`, `member.exit-set`, `timesheet.submitted` / `approved` / `rejected` / `reopened`), written with the change (outbox `core_events`, 155) and delivered at least once by the job `core.events` (docs/PLUGINS.md "Events").
- [ ] **Outgoing webhooks:** The same events to an organization's own servers (signed, to allowed addresses only, ids only).

### Long-Term (Ecosystem & Enterprise Scaling)
- [ ] **Public / Private Plugin Marketplace:** Provide a registry for verified external plugins (e.g. customized industry calculators, billing integrations, ERP connectors).
- [x] **Enterprise SSO Provisioning (SCIM 2.0):** Implemented SCIM 2.0 endpoints (`134-scim-tokens.sql`, `apps/api/src/scim.controller.ts`, `scim.ts`) to provision/deactivate members and memberships.
