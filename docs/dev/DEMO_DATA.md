# Demo data

The seed's organizations, people and generated history (infra/postgres/seeds/seed.sql and the plugins' seed.sql).\
Moved from CLAUDE.md as it was; CLAUDE.md keeps the rules that apply everywhere and points here.

Demo logins (from `seed.sql`): every `<name>@acme.com` user's password is `<name>` (`admin@acme.com` / `admin`, `marta@acme.com` / `marta`, ...).\
Acme reporting line: Alice manages Adam, Fido (Finance department) and Admin until 2025, from 2026 Super A manages Admin; Adam manages Marta, Marco and Uma; Marta manages Ulla (also hr); Marco manages Ueli; Uma and Admin are also `developer`.\
Alice owns Acme and is also its admin (so roles and who is admin or HR are Alice's, and she sets up request types and their workflows alone), Admin owns Globex.\
Super A (`super@acme.com` / `super`) is a test account in Acme's Finance department under Alice with every role at once: owner, admin, hr and manager, so one login can act on every step of a flow; from 2026 he is Admin's manager, so the flows that go to a manager reach him too.\
Whoever leads a department or manages someone holds the manager role (the seed's last step): Ulla (HR), Fido (Finance) and Admin (Frontdesk) too, and the club's admin at Social.\
Everyone at Acme and Globx has a weekly schedule (Arbeitszeitmodell) from their start: full time, Monday to Friday 8 hours, but Uma, who works 70% (Monday to Wednesday, Thursday morning, Friday off); her history follows it (attendance only on her days, a vacation day in full-time days, her entitlement 70%).\
The Login screen's demo-account dropdown (Admin, Manager = Marta, HR User = Ulla, User = Ueli, Team Lead = Marco, Finance = Fido, Super, Verein = Social's Admin S, Uma S, Ueli S and Urs S) come from the global `static_data` row `login`/`demo_accounts` via public `GET auth/demo-accounts`; each value is a JSON string `{name, user, password}`.\
On the demo and test instances, and in dev and local (`DEMO_AUTO_LOGIN`: GitHub Environment variable; `scripts/with-env.mjs` and the VS Code API launch set `ueli@acme.com` unless the env file does, empty = off; `demo-switch.ts`, web `demoAccounts.ts`) a visitor without a session is signed in as that account (not again after "Log out" in that tab), and the login page and the user menu list the people of its organization with roles and department instead (the login page then adds the listed accounts of other organizations, told apart by the address's domain, e.g. Verein = Social): only accounts whose password is the seed's `<name>`, checked against the hash; switching is an ordinary sign-in and a reload, never a token of someone else's.\
Teams: Platform (Alice), People & Culture (Ulla), Product Development (Marco).\
Customers: Acme's two customer projects bill Fussballverband Muster (Website FIFA Relaunch, reference "Auftrag FV-2026-031", z. H. Herr Marco Vorlage) and Banque Exemple SA (Microsoft 365 Intro @ UBS, "PO 4500-1187", Monsieur Jean Modèle).\
The time on the two customer projects has an item text (the generated comment, which reads as work done for the customer).\
Uma has a B residence permit ending 45 days after the seed ran: Acme's Auslöser for it goes through the flow type "Bewilligung erneuern" (the core's Vorlage: HR, Ulla, writes her an e-mail from the template, she uploads the new permit in the flow, HR records it), so a flow is open for HR.\
Deputies: Marta and Marco stand in for each other, as do Ulla and Fido (a flow step waiting for one of them while they are away goes to the other as well).\
The end of `seed.sql` generates each Acme member's history from their start date to yesterday (absences, attendance, project time, approved timesheets); a plugin's `seed.sql` (notes: a few notes of Acme's people) runs after it in the same transaction and may use its `pg_temp.seed_*` helpers.\
It is deterministic (`pg_temp.seed_rnd`/`seed_id` hash a key), so re-seeding adds only newly passed days.\
It books no more vacation a year than the entitlement (25 days, prorated; management and age rules only add), so no demo balance of vacation is negative; keep that in step if Acme's base days change.\
`seed.sql` makes nobody an operator: each VPS instance gets its own from its deploy (`operators ensure`), and operators must use two-step login, which a published demo login could not; locally run `operators grant` (or `ensure`) yourself.\
Its working days use Zurich's holidays (`pg_temp.seed_workday`); keep that in step with `worktime.ts` if Acme's region changes.\
The seed also writes an open vacation request each from Ueli (to Marco) and Ulla (to Marta) with its workflow, as the API would (only for absences without one).\
Last month stays unsubmitted for Ueli and Uma (`pg_temp.seed_last_month_open`, not in January), so HR's month-end close has something open.\
After the seed, `npm run db:close-years` (`apps/api/src/cli/close-demo-years.ts`, the balance logic, which SQL can't repeat) closes last year (Year-end closing) for every Acme member but Uma, whose year stays open to close in the demo; `dev:seed`, `dev:resetdb`, `local:seed` run it, and `infra/vps/remote.sh` runs the built one in the API container after `seed`/`reset-seed`.

## Demo companies

On the demo instance (`DEMO_POOL`, e.g. 10) every visitor gets a company of their own instead of the shared Acme: `apps/api/src/demo-company.ts` builds it through the API's own controllers, as the person who acts, day by day inside the business clock (`clock.at`, scoped to the build, so requests served meanwhile are untouched), in about 15 seconds.\
It holds Acme's usual people (Alice, Admin, Super, Fido, Ulla, Adam, Marta, Marco, Uma, Ueli) onboarded one after another over the last 13 months (invitation, address proof, roles, department, manager, personal data), the departments and teams, Acme's own role `finance` (customers, see and edit all; project timesheets, see all) for Fido and Super, the customers Fussballverband Muster and Banque Exemple SA with their projects, daily work and project time, absences, monthly timesheets and project reports with their decisions (now and then sent back), Free Flows, the company's own flow type "Hardware bestellen", personal data changes, last year closed, and (the notes plugin) a few notes.\
Each installed module adds its part (`ApiPlugin.demoCompany`, docs/PLUGINS.md "Demo company"): licensed and switched on, its settings, its records as the people would make them and its story in the last weeks; without plugins the company has the core's part only.\
Termine (module on): the weekly team meeting on Mondays for everyone (no answers asked, some already past) and the Christmas dinner on a Friday ahead, answered by most (Uma maybe, Fido no, Marco not yet) (`events`).\
At its end Fido has given notice (HR has recorded his last day), Marco's B permit ends in three weeks (the Auslöser's flow is open for HR) and Ueli's last month is not handed in.\
A company is named by an attribute, an animal and a digit (BlueBird9, 4000 names; organization slug `bluebird9`, settings `demo.name`), and its people's addresses are `<name>@bluebird9.demo` with the password `<name>`.\
`DemoPoolService` (changeset 133 `demo_companies`: building, free, claimed) keeps `DEMO_POOL` companies ready, builds a ready one again after a day (its history would end days ago), removes a claimed one unused for three days and at most 50 are handed out; `DemoController`: `POST demo/start` hands one out and signs in as its Ueli, `POST demo/resume` finds one by its name (10 tries an hour per address), `GET organizations/:orgId/demo-people` lists its people for the user menu's switcher (on an instance without a pool but with the seed's demo accounts, dev, local and test, the people of the organization one is in, e.g. Social's when signed in there) (with their portraits, `withAvatarUrls`, as `GET auth/demo-accounts` for Acme), `GET organizations/:orgId/demo-mail` is its Demo-Postfach (the instance's Mailpit, `MAILPIT_URL`, only mails all of whose recipients are its people).\
The web shows the start page (`DemoStart.tsx`: "Demo starten", "Demo fortsetzen", the way to the ordinary login) instead of signing in as `DEMO_AUTO_LOGIN`; a link `#/demo/BlueBird9` opens that company, also for a colleague; "Acme" (or `#/demo/Acme`) leads to the seed's shared Acme as `DEMO_AUTO_LOGIN` (else Ueli), with its switcher and mailbox (`@acme.com`).\
With a pool the instance never starts over (`infra/vps/remote.sh` keeps the reset timer off, `GET health` reports no reset).\
By hand: `node apps/api/dist/cli/demo-company.js create [<Name>]` / `drop <Name>` (dev: `node scripts/with-env.mjs dev node apps/api/dist/cli/demo-company.js create`); dropping follows every foreign key that refuses.

## Globx (no country pack)

Globx Inc (`globx`, kind `team`) is in the US, a country without a pack (docs/dev/COUNTRIES.md): Admin and Alice, no built-in holidays, only its own days (Independence Day observed, Thanksgiving and Christmas Day 2026).\
Admin and Alice are rows of their own there (ids `md5(Acme row's id || Globx's id)`, as changeset 178 splits an account): the same address and password, so their login asks which organization.\
Its time zone is America/New_York and its currency USD (filled in where a database seeded before has UTC and no currency).\
A database seeded before keeps the Geneva region it had then; the US has no regions, so it gives no built-in days.

## Social (a club)

Social (`social.com`, the end of `seed.sql`) is a small club (organization kind `club`) with four members who all joined this year: Admin S owns it (and is admin and member), Ueli S, Uma S and Urs S are members; passwords as in Acme (the address's local part, `admin@social.com` / `admin`).\
It keeps only what a club keeps (news, Termine, the library, the website, notes, the member register; `CLUB_KEEPS`), with working time, absences, project time, customers, flows and reports off, and the expenses and roster modules licensed but off.\
Switched on again, project time has its members' hours on three club projects (Training & Betreuung, Anlässe with Sommerfest and Weihnachtsessen, Vereinsadministration), on weekday evenings and Saturday mornings, with every month's project timesheet approved by Admin S (Urs's last month still open).\
Its Termine (everyone sees every date, `settings.events.seeAll`): a weekly training this month and next, the general assembly and the Christmas dinner, with a few answers.\
Its website `social` (published, design friendly; `http://social.localhost:8001/api/v1/public/site/` in dev, `social.<SITES_DOMAIN>` on an instance) has a home page with the dates marked for the website (the trainings, the general assembly and the Christmas dinner), the sign-up button and the public library, and a page Über uns.
