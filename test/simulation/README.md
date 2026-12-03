# Whale and Dolphin simulation: two companies' life

`life.cjs` plays the companies **Whale** and **Dolphin** day by day from their founding (2015-01-01, `SIM_FOUNDED`) to yesterday, one after the other, through the API's own services, and then checks each over real HTTP.\
It is meant to show the app as it is after years of real use: realistic volumes, every flow and permission exercised, and where the time goes.\
It runs on **test** or **preprod** (GitHub workflow), on a developer's **dev** database, or on a scratch database (`local-check`).

## What happens

**The company** (spec by Fabio, 2026-11-27):
- Whale is founded on 2015-01-01 and grows from a handful of people to **200** today (both can be changed: `founded`, `headcount`).\
  **Dolphin** (`admin@dolphin.com` / `admin`), a small consultancy founded the same day, grows to **20** (`dolphin`, `SIM_DOLPHIN`; 0: no Dolphin), with six departments (Management, HR, Finance, IT Support, Consulting, Development) and the same roles, life and checks.
- **Roles:** 5% HR, 5% finance (Whale's own role `finance`: payment runs and billing), 10% leads (`manager`), 5% IT support (`admin`, at least one of them also `developer`), the rest members (a tenth of them also developers).
- **Admin:** `admin@whale.com` with the password `admin` is owner and admin, and does HR from the founding on: the first HR person records the founder's start date, department and personnel number (nobody records their own); the founder stays HR's deputy, who records an HR person's exit and moves and closes their year when no other HR person is there.
- About 10% give notice each year (HR records the last day some weeks ahead); people join on their first day through an invitation they accept.
- Ten departments at the founding, more later (Data & Analytics 2013, Security 2018, AI Lab 2023); a team per business department; people move between departments and teams; customer projects come and go (each with its customer and rate in billing).

**Every working day:**
- Everyone at work books their time, and project hours where they work on projects (only projects of their team).
- **Overtime comes and goes:** a day is about the target (8 hours), and people keep an eye on their balance: from 30 hours of overtime on their days are shorter, below minus 10 hours longer; from 25 hours on they now and then take a day off from it (Kompensation, decided by the manager); now and then someone on customer projects has a crunch week of ten-hour days (beyond the weekly maximum: Überzeit).
- Some are ill (recorded that morning); some forget a day (the manager notices it at the month's end).
- People ask for vacation weeks ahead (about 25 days a year, more in summer); the manager decides one to three days later and now and then says no (asked again later).
- Expenses: travel and meals with customers (billable on the customer's project), supplies and software in the office.
- Free Flows by the company's size, 0 to 10 a day for 200 people (more in January and on Mondays, fewer in summer and on Fridays): to the manager or a department (HR, IT support, finance, customer service; never one's own, never one where nobody works yet), sometimes with a due date (set by the asker or later by whoever handles it); most are taken, answered and resolved in the next days, a quarter in a normal week get no first answer.
- **Flows don't stay put** (spec by Fabio, 2026-11-27): a flow to a department that waited ten days without anyone acting, or is overdue and quiet for two days, is taken over now and then by a colleague of that department, who answers it and resolves it; a flow to the manager that waited two weeks gets a late answer from whoever manages the asker by then (as the API decides it: the newest assignment).
- **Busy weeks:** each department (and the managers) has a share of its time for flows that changes week by week (a random walk between a quarter and all of it, less in July, August and from 20 December): a busy department answers fewer flows at first, later, and takes over less, so the open flows rise and fall (the year's line shows the range at month-end).

**Each month:**
- On the first working days everyone hands in the month before: the timesheet (to the manager), the project hours (to each project's owner) and an expense report; the decisions come some days later; now and then one is sent back, completed and handed in again.
- HR follows up around the 20th (reminds, decides, completes), so **every month is closed within a month**.
- HR makes a payment run around the 12th, finance pays it; finance invoices each customer for the month before (hours and billable expenses), paid some weeks later.
- Each quarter HR looks at the time balances: Überzeit is mostly paid out with the salary, overtime above 60 hours (now and then above 40) down to 20 hours (payouts among the balance's adjustments); the check: nobody's overtime goes beyond 100 hours either way.
- Now and then someone moves (an address change, a flow to HR) or forgets their password (the real reset link).

**Each year:** HR closes the year before for everyone else (HR's own year another HR person or the founder) in late January, the rest in late February, so **every year is closed a month after its last month**.

**At the end, over HTTP** (real logins: admin, a member, their manager, an HR person):
- **Data:** row counts and consistency, nobody books after their last day, every approved month has its closing, every month closed within a month, every person-year closed.
- **Paging:** the expense lists page correctly.
- **Security:** a member does not see another company's directory (Acme of the demo seed) and cannot decide someone else's step.
- **Timings:** three serial calls each of the directory, the approvals, the timesheet and expense-report lists, the monthly balances and the year-end overview (loopback, not a load test).

## How it works

- `life.cjs` boots the API's Nest application **without HTTP** (`NestFactory.createApplicationContext(AppModule)`, the plugins included) and calls its controllers as the person who acts (`{ kind: 'local', sub: <user id> }`), so every check, flow and permission runs as in real use.
- A day has an **agenda**: the company's things first (people come and go, structure), then what people do (in parallel, `SIM_PARALLEL`), then everyone at work books the day.
- **Decisions** go to whoever the record's open flow step waits for (`decide()`), step by step, with the step's rules (a work step such as paying cannot be sent back).
- **SQL** only where no service can act in the past or the spec asks for something the service refuses; each place says `SQL:` in the code:
  - the admin's 8-character-short demo password `admin`, set once (as the demo seed does), never changed after;
  - the billing licence where the instance has no operator (a fresh dev database; on test and preprod the operator grants it).
- **Time:** every simulated day runs inside the API's business clock (`clock.at`, `apps/api/src/clock.ts`), from 8:00 with the time running on (a real second ten simulated minutes, at most until 18:00): whatever the services write (join dates, flows and their history, decisions, notifications, the audit log, documents) carries the simulated day, and "today" in every rule (the manager in force, overdue, the last 30 days) is that day.
- Mails are read as the person's mailbox would show them (invitation token, password reset link); the instance's mail goes to its Mailpit.
- The API's own timers (reminders, HR tasks) are off in the simulation's process; the instance itself keeps them.
- Random but reproducible: the same `SIM_SEED` gives the same company.

## Running it

**On test or preprod (GitHub):**

```sh
gh workflow run test-simulation.yml --ref main -f environment=preprod -f confirmation='SIMULATE preprod'
gh workflow run test-simulation.yml --ref main -f environment=test -f founded=2020-01-01 -f headcount=80   # quicker
gh run list --workflow test-simulation.yml
```

It resets the instance first (`vps.yml` `reset-seed` with the image of the commit it runs from: wait until `build-push` of that commit is done), then runs `life.cjs` inside the API container; it refuses when Whale exists already.\
`founded` (optional, `YYYY-MM-DD` from 2000 to yesterday, checked before it reaches the instance) sets Whale's founding day, `SIM_FOUNDED` (empty: 2015-01-01), and `headcount` (10 to 2000) how many work there today, `SIM_HEADCOUNT` (empty: 200): Whale grows from a handful to that many by today.\
It takes about an hour from 2015 (mostly the daily bookings of the last, largest years), about half as long from 2020; on dev about 13 and 7 minutes.

**On dev** (your own database; it is reset first):

```sh
npm run dev:resetdb
node scripts/with-env.mjs dev node test/simulation/life.cjs dev     # checks over HTTP against the dev API on 8001
```

**On a scratch database** (nothing of yours touched):

```sh
createdb apensum_simulation_check                                   # in the dev Postgres
DATABASE_URL=postgresql://…/apensum_simulation_check npm run db:migrate
# an API on it (for the HTTP checks), e.g. API_PORT=8012, then:
SIM_API=http://127.0.0.1:8012/api/v1/ DATABASE_URL=… node test/simulation/life.cjs local-check
```

**Options:** `SIM_FOUNDED=YYYY-MM-DD` moves the founding (2015-01-01), `SIM_HEADCOUNT` sets the people today (200), `SIM_DOLPHIN` those at Dolphin (20; 0: none), `SIM_UNTIL=YYYY-MM-DD` stops early (no checks then), `SIM_SEED` changes the randomness, `SIM_PARALLEL` sets how many people act at once (8), `SIM_API` the API for the checks.

## What it found so far

- **A leaver's year could never be closed** (months after the exit counted as open): fixed, months after the employment are `after-end`.
- **Where the time goes** (database sampled during a run, 78% busy): writing the history (`versions`, about a quarter, now written in batches: about a third faster overall), the overlap checks of bookings, looking up roles and permissions for every call, the flow definition written again at every flow start, the manager re-routing over all open flows at every decision.
- **Tasks scheduled for the same day were lost** in the simulation itself (a resolve "today" after the day's agenda had run): they now go to the next day.
- **A flow to the manager follows the newest assignment, also one planned ahead** (`membershipManagerId` reads up to the real today): when HR records a move for next month, the new manager handles the flows to the manager at once.
- **The balance reports took 16 s** for 354 people (date arithmetic, not SQL): now about half a second on dev for 204 people.
