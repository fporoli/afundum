# Operations

Running afundum: single sign-on, e-mail, monitoring, backups, two-step login, the operator and deploys (VPS, moving an instance, the website, Azure, releases).\
Development, architecture and roles are in the [README](../README.md).\
`<slug>` below is the product's slug (`packages/shared/src/product.ts`, docs/dev/PRODUCT.md): `afundum`, or a product's own slug in its repository.

## Single sign-on

Optional, one identity provider per instance, chosen by the GitHub Environment variable `SSO_PROVIDER`:

| Value | What runs |
| --- | --- |
| `none` (default, also when unset) | Nothing: no SSO button, nothing at `AUTH_SUB`. |
| `dex` | [Dex](https://dexidp.io) (about 10 MB of memory), a broker to the customers' own directories (Microsoft Entra ID, Google, LDAP, ...). |
| `keycloak` | Keycloak 25 with the realm `worktime` (`infra/keycloak/realm-worktime.json`, its data in the `auth` schema), about 0.6-1 GB of memory. |

The web app asks `GET auth/sso` whether there is one and signs in there (OIDC code flow with PKCE, client `worktime-web`), then hands the ID token to `POST auth/sso/exchange` once.\
The API checks it (signature against the provider's keys, issuer, audience, at most 10 minutes old) and returns a session like a password login's: the account linked to the token's `sub`, else the one of its verified e-mail (created if there is none).\
The provider's own second step stands in for two-step login.\
People can also link a Google or Microsoft login of another address to their account in Security, where their organizations allow it (docs/dev/ACCESS.md "Linked logins").

For Google and Microsoft, `DEX_CONNECTORS` holds a `google` and a `microsoft` connector (their ids name them in Security), each with `clientID`, `clientSecret`, `redirectURI: https://__AUTH_HOST__/callback` and `promptType: select_account` (so linking can pick another account than the browser's); Microsoft with `tenant: consumers` for personal accounts.\
`remote.sh` puts each instance's Dex host in place of `__AUTH_HOST__`, so one repository secret `DEX_CONNECTORS` serves every instance (an environment's own secret of that name wins), with each instance's `https://<AUTH_SUB>.<DOMAIN>/callback` entered as a redirect URI at Google and Microsoft.\
Don't open Microsoft to every directory (`common`, `organizations`): there an address is whatever that directory's admin enters, and an SSO login finds an account by its address.

Dex's configuration is written by `remote.sh` on every deploy: issuer `https://<AUTH_SUB>.<DOMAIN>`, the web host as the only client, and the connectors of the secret `DEX_CONNECTORS` (a YAML list as in [Dex's connector docs](https://dexidp.io/docs/connectors/), e.g. Microsoft Entra ID through the `oidc` connector).\
Without `DEX_CONNECTORS` Dex offers only its test login (no password; it signs in as `kilgore@kilgore.trout`, a new account without organizations).\
A connector Dex cannot open (wrong tenant, secret or address) stops Dex from starting: check `docker logs <slug>-<env>-dex` after changing them.\
Switching away from Keycloak removes its container; its `auth` schema stays in the database.

On dev and local, `COMPOSE_PROFILES=dex` and `SSO_PROVIDER=dex` in `.env.dev` / `.env.local` start Dex with its test login (`infra/dex/test-login.yaml.tpl`, a template Dex's image renders with the env file's `DEX_PORT` and `WEB_PORT`; on dev also `JWT_ISSUER=http://localhost:8093`).\
For real Google or Microsoft logins there, `DEX_CONFIG` names a private copy of `infra/dex/private.example.yaml.tpl` with the keys (`infra/dex/*.private.yaml.tpl`, never committed), and the apps at Google and Microsoft list `http://localhost:8093/callback` (local `8094`; a product's stacks have their own ports, docs/dev/PRODUCT.md) as a redirect URI.

## Email

The API sends mail via [nodemailer](https://nodemailer.com), configured from `SMTP_HOST/PORT/FROM/USER/PASSWORD/SECURE` (see `env.example.dev.cfg`).\
Sends are best-effort: a missing or misconfigured server never fails a request.

| Environment | Where mail goes |
| --- | --- |
| `dev` | Own [Mailpit](https://github.com/axllent/mailpit) catcher: SMTP `localhost:1027`, inbox UI `:8027` (`MAILPIT_SMTP_PORT`, `MAILPIT_UI_PORT`). The host-run API points at it via `.env.dev`. |
| `local` | Own Mailpit: SMTP `:1028`, inbox UI `:8028` (offset so the core's stacks and a product's can run at once). The `api` container is wired to it in the compose file. |
| `vps` | Without `SMTP_HOST`, the instance's own Mailpit (`<slug>-<env>-mailpit`). Set `MAIL_SUB` to publish its inbox at `<MAIL_SUB>.<DOMAIN>` behind basic auth (user `admin`). |
| `azure` | `SMTP_HOST` is unset by default, so mail silently no-ops. See below to use a real relay. |

Mailpit has no auth and nothing real is sent.

**Real relay (e.g. on Azure):** set `SMTP_HOST/PORT/FROM/USER` as environment variables and `SMTP_PASSWORD` as a secret (plus `SMTP_SECURE=true` for an implicit-TLS relay, typically port 465). nodemailer negotiates STARTTLS/AUTH itself, so any standard relay (SES, SendGrid, Mailgun, etc.) works without code changes.

**Bulk mail** (docs/dev/FEATURES.md "Mail sending"): mail to many of an organization's people waits in a queue and goes out within limits a day, so one club's mailing never uses up the sending account's own limit (an Infomaniak mailbox sends some hundred mails a day, each recipient counting).\
`BULK_SMTP_HOST/PORT/FROM/USER/SECURE` (variables) and `BULK_SMTP_PASSWORD` (secret) give it an account of its own, e.g. Amazon SES in Zurich (`email-smtp.eu-central-2.amazonaws.com`, port 587, `BULK_SMTP_FROM` a verified identity, SPF and DKIM on the domain, out of the sandbox); without them it goes over `SMTP_*`.\
`MAIL_BULK_PER_DAY_ORG` (100), `MAIL_BULK_PER_DAY` (300 over `SMTP_*`, none over a bulk account) and `MAIL_BULK_PER_RUN` (20 a minute) set the limits, Super Admin -> E-Mail-Versand one organization's; `MAIL_OUTBOX=off` stops sending.\
An organization may use its own SMTP account instead (Organization settings -> E-Mail-Versand).\
An organization's mails to test addresses (`.example`, `.test`, ...) never go out on an instance with a real relay; they land in its test mailbox, and with its test mode on all of its mails do (docs/dev/FEATURES.md "Mail sending"): a customer tries a setup there without anyone getting mail.

**Endpoints that trigger mail or account flows**

| Endpoint | Purpose |
| --- | --- |
| `POST /api/v1/auth/register` | Welcome mail |
| `POST /api/v1/organizations/:id/invite` | Org-invite mail |
| `POST /api/v1/auth/reset` | Forgot password: mails a 30-minute, one-time link if the address has a password login (always `ok`) |
| `POST /api/v1/auth/reset/confirm` | Sets the new password from that link's token |

## Monitoring

Outside: `.github/workflows/monitor.yml` checks every 10 minutes the targets in the repository variable `MONITOR_TARGETS` (a JSON list of `{ id, url, kind: health | page }`: each instance's `GET health`, its web app, the websites) and their TLS certificates (`scripts/monitor.mjs`, logic in `scripts/monitor-lib.mjs`).\
A product's repository runs it with its own product name in the alert's subject (its `product/product.ts`); a repository without `MONITOR_TARGETS` (afundum's own) skips it.\
A check failing twice in a row (20 minutes, so a demo reset or a blip mails nobody), its recovery and a certificate within 14 days of its end are mailed to `OPERATOR_EMAIL` of the `prod` environment (else prod's sender address) through prod's SMTP; the state between runs is in the Actions cache.\
The check job holds no secret and its public log shows only public addresses and ok/failed; the alert job uses the `prod` environment only when there is something to send.\
GitHub runs scheduled workflows best effort: a frequent schedule is thinned out under load, at times to a few runs a day; a product starts it from its own server instead (see "Schedules from outside GitHub"), and it stays a second line besides an uptime service.\
For timely alerts an outside uptime service (UptimeRobot, Better Stack, ...) checks every few minutes by HTTP status alone: `GET health/db` (public) answers 200 while the instance's database answers `SELECT 1` within 3 seconds and 503 otherwise, with nothing more than `{ status }`; `GET health` answers 200 whenever the API runs, and Caddy answers 502 when the container is down.\
Such a service checks the instance's hosts every few minutes by HTTP status (a free plan has no keyword checks): prod's API `health/db` and its web app, the website, the demo's web app only (the demo's API is away for a minute at each scheduled reset) and one more instance's API `health/db`, which stands in for the server; test and the website preview can be left to `monitor.yml`.\
A new instance or host is added there by hand.\
The API and web containers restart with Docker (`restart: unless-stopped`), e.g. after an upgrade of docker-ce, and a connection that Postgres drops is only logged (`db.service.ts`), never the end of the process.

Inside: the API (`monitor.service.ts`, every hour, `MONITOR=off` disables it) reports to the operators (and, with `NTFY_TOPIC_URL`, to the operator's phone), by mail and as a notification in the Admin organization, at most once a day each: free disk space under 10 % or 2 GB (also shown under Super Admin → Instance) and a failing mail relay (as a notification only, since mail does not get through then).

Background jobs (reminders, due flows, triggers, report schedules, mailboxes, the monitor, the modules' own) run in the API on the core's scheduler (`jobs.service.ts`, docs/dev/FEATURES.md "Background jobs"): each on one instance at a time, so a second instance of the API sends nothing twice.\
Super Admin → Instance lists them with their last run, result and error, and starts one at once ("Run now").\
`JOBS=off` switches every job off on an instance, `JOBS_OFF=core.monitor,<plugin>.<job>` single ones by name; the older switches (`TRIGGERS=off`, `MONITOR=off`, `REQUEST_ALERTS=off`, ...) still work.\
These switches are read from the API's environment only: dev and a host-run API take them from the env file or the shell, but `vps.yml`, `infra/vps/remote.sh` and the VPS compose file do not pass them on, so a GitHub Environment variable does not reach a VPS instance (nor an Azure one).

## Backups

`.github/workflows/backup.yml` backs up a VPS instance every night at 01:30 UTC and every hour from 04:00 to 23:00 UTC (05:00 to midnight in Zurich in winter, clubs work in the evening), so at most an hour of work is lost (prod; an environment without `BACKUP_S3_ENDPOINT` is skipped): the whole database (`pg_dump`, Keycloak's `auth` schema included) and the documents volume, as two objects `<stamp>-db.dump.age` and `<stamp>-documents.tar.age` under `BACKUP_PATH/<environment>/` in an S3-compatible bucket (e.g. MinIO on another server).\
On the server (`infra/vps/backup.sh`, sent over SSH) both are encrypted with the [age](https://age-encryption.org) public key `BACKUP_AGE_RECIPIENT` while they are read: the runner and the storage see only ciphertext, and nothing on the server can decrypt it.\
The runner moves the files (AWS CLI, path-style addressing); the server has no key for the storage, so a compromised server can't delete the backups.\
Kept: every backup of the 48 hours before the newest, then the newest of each of the 7 newest days, 4 newest weeks and 12 newest months (`scripts/backup-retention.mjs`).\
A backup does not stop the instance: `pg_dump` reads a consistent snapshot while people work.\
A failed run is mailed to `OPERATOR_EMAIL` (else the sender address) through the environment's SMTP.

On the 1st of each month the workflow tests the newest backup (`verify`): it restores it into a scratch database on the server, checks it and drops it, and reads the documents archive through.\
`restore` (manual, confirmation `RESTORE <environment>`, from main) replaces the instance's database and documents with a backup (input `backup` = its stamp, empty = the newest): restored next to the live database first, then swapped while the API and Keycloak are stopped; the database before stays as `worktime_before_<time>` (the next restore drops it), the documents before as a tar in `~/<slug>-<env>-db-backups`.\
A backup of an older version is brought up to date by the next `deploy` (its migrations).\
The documents stay encrypted inside the backup: a restore needs `DOCUMENTS_KEY` and the instance's Key Vault too.\
Sealed fields stay sealed in the backup: a restore needs the instance's Key Vault too (the keys are not in the backup; the vault keeps them).\
`verify` and `restore` send the private key to the server for the run only.\
Both take `source`, another environment whose backups they read (`restore` then asks for the confirmation `RESTORE <environment> FROM <source>`, `verify` for none): that fills a copy of an instance (see "A copy of an instance").

Each backup also backs up every organization on its own (`backup.sh orgs`), as `BACKUP_PATH/<environment>/orgs/<organization id>/<stamp>-org.tar`: only its rows, since `pg_dump` runs as the role `app_tenant` with `app.org_id` set, so Row-Level Security (docs/dev/ACCESS.md) shows it nothing else, and a new table is in it by itself.\
The tar holds parts encrypted one by one on the server with the same age key: `manifest.age` (format, organization, changesets), `db.dump.age` (the schema and its rows, Keycloak's `auth` schema left out), `copy.<table>.age` for the tables without RLS (its row of `organizations`), `documents.tar.age` (its folder of the documents volume, encrypted at rest as it is).\
Liquibase's tables and `permissions` come whole (reference data); other tables without RLS (`newsletter_subscribers`, `instance_settings`) not at all.\
End-to-end encrypted data comes along as ciphertext with its wrapped keys (docs/dev/BACKUP.md "The line").\
They are kept as the instance's backups, each organization's on its own; a deleted organization's are counted by the calendar from the run and are gone after the 12 months (`backup-retention.mjs --orgs`).\
`verify` restores each organization backup of its stamp too (`backup.sh orgverify`): into a scratch database, its rows of the tables without RLS before the constraints, foreign keys that point outside the organization (e.g. the operator who created it) added `NOT VALID` and counted; it checks that the organization and its people are the only ones there.\
CI does the same with the seeded organizations ("Organization backups restore").\
Single things come back from an organization's backup in the app: the operator loads it (`backup.yml` `orgload`, below), and who may edit a kind for everyone takes things of it back under Organization settings, "Take back from a backup" (the core's projects, customers, lists, news and flows, the modules' through `ApiPlugin.restore`; docs/dev/BACKUP.md "Taking things back"); what is not offered there (a person's times, documents' files) its owners look up in a copy of their organization ("A copy of one organization") and enter again.

Setup, once per environment (keys made on your own computer, never pasted anywhere but GitHub and the storage).\
The storage belongs on another server than the instance, its API (MinIO: port 9000) behind TLS, its console (9001) not open to the internet.\
On the storage, a bucket and a user that may use only that bucket (MinIO client `mc`):

```sh
mc alias set backup https://<host>:9000 <root user>      # asks for the root password
mc mb backup/<slug>-backups
cat > afundum-backup-policy.json <<'EOF'
{ "Version": "2012-10-17", "Statement": [
  { "Effect": "Allow", "Action": ["s3:ListBucket", "s3:GetBucketLocation"], "Resource": ["arn:aws:s3:::<slug>-backups"] },
  { "Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], "Resource": ["arn:aws:s3:::<slug>-backups/*"] } ] }
EOF
mc admin policy create backup afundum-backup afundum-backup-policy.json
mc admin user add backup afundum-backup                 # asks for its secret key (a long random one)
mc admin policy attach backup afundum-backup --user afundum-backup
```

Then in GitHub:

```sh
age-keygen -o afundum-backup.age          # prints the public key (age1...); keep the file in a password manager
gh secret set BACKUP_AGE_KEY --env prod < afundum-backup.age
gh variable set BACKUP_AGE_RECIPIENT --env prod --body age1...
gh variable set BACKUP_S3_ENDPOINT --env prod --body https://<host>:9000
gh variable set BACKUP_S3_BUCKET --env prod --body <slug>-backups
gh variable set BACKUP_PATH --env prod --body <slug>-backups      # optional, the default
gh secret set BACKUP_S3_ACCESS_KEY --env prod --body afundum-backup
gh secret set BACKUP_S3_SECRET_KEY --env prod                      # asks for the user's secret key
```

`BACKUP_S3_REGION` is optional (default `us-east-1`, MinIO's).\
Then run the workflow by hand (`backup`, then `verify`).\
The first run installs `age` on the server (`sudo apt-get install age`, else it says to run it once).\
Without the age private key the backups can't be read: it is in the secret and in the password manager only.

### Schedules from outside GitHub

GitHub starts scheduled workflows best effort, and for a product's repository it dropped nearly all of them: in December 2026 two or three of 21 hourly backups a day and one or two of 144 monitor runs, without an error, while runs started by hand begin at once.\
So a cron on a server other than the instances' (e.g. the server of a copy) starts them by hand, through `infra/scheduler/dispatch.sh`; the workflows' own schedules stay as a fallback, and a second run does no harm.\
It starts them as a GitHub App, the scheduler: a person's token would be indistinguishable from the person.\
The product's caller workflows (`scripts/product.mjs` `SCHEDULER_MAY`) skip every run of that app except `backup.yml` with `action` `backup` or `verify` and `monitor.yml`, so its key, if it leaked, could restore, deploy or destroy nothing; it could still start backups and monitor runs, and cancel or disable workflows, which the missing backups would show.\
The app has no other permission (no secrets, no variables, no contents).

Setup, once per repository:

1. GitHub → Settings → Developer settings → GitHub Apps → New GitHub App: a name (e.g. `<slug>-scheduler`), any homepage URL, webhook off, repository permission Actions: Read and write (Metadata: read comes with it), "Only on this account".
   Then "Generate a private key" (a `.pem` file, into the password manager) and note the App ID.
2. Install the app on the product's repository only; the installation's number is the last part of its settings page's URL (`.../installations/<id>`).
3. `gh variable set SCHEDULER_BOT --body '<app name>[bot]'` (the name as GitHub writes it, in small letters): from then on the callers skip what the app may not start.
4. On the server, as the deploy user, with the key copied over (`scp <key>.pem <user>@<server>:`):

   ```sh
   install -d -m 700 ~/.config/scheduler ~/scheduler
   install -m 600 ~/<key>.pem ~/.config/scheduler/key.pem && rm ~/<key>.pem
   printf 'REPO=%s\nAPP_ID=%s\nINSTALLATION_ID=%s\n' <owner>/<repo> <app id> <installation id> > ~/.config/scheduler/env
   chmod 600 ~/.config/scheduler/env
   ```

   `scp infra/scheduler/dispatch.sh <user>@<server>:scheduler/` from a checkout of the core, then try it: `~/scheduler/dispatch.sh monitor.yml` prints `-> 204` and a monitor run appears in GitHub.
5. The crontab (`crontab -e`; the times are the server's, here Zurich's):

   ```sh
   17 0,5-23 * * * $HOME/scheduler/dispatch.sh backup.yml action=backup environment=prod >> $HOME/scheduler/log 2>&1
   30 2 * * *      $HOME/scheduler/dispatch.sh backup.yml action=backup environment=prod >> $HOME/scheduler/log 2>&1
   30 5 1 * *      $HOME/scheduler/dispatch.sh backup.yml action=verify environment=prod >> $HOME/scheduler/log 2>&1
   3-59/10 * * * * $HOME/scheduler/dispatch.sh monitor.yml >> $HOME/scheduler/log 2>&1
   ```

The key never leaves that server and the password manager; a new key (GitHub App → Private keys) replaces it, and deleting the old one there ends it.

## Two-step login

Everyone who signs in with a password can add a second step in Settings: a code from an authenticator app (scan the QR code, confirm one code), with ten one-time recovery codes for a lost phone.\
An organization's admin decides under Organization settings → Security who must use it: nobody, admins and HR (Admin settings, HR's employment data or the data export), or everyone; nobody needs it by role alone, operators neither (unless the Admin organization's stored rule is `all`), and whoever turned it on for themselves is always asked.\
An account spans organizations, so the rule applies at login: whoever an organization requires it of sets it up before getting in (sessions already running last until they end, at most 12 hours), and nobody can turn it off while it is required.\
No organization can turn off or reset someone's second step; for a lost phone without recovery codes the operator runs `twofactor reset <e-mail>` on the server (check who is asking first).\
SSO logins keep their identity provider's own second step.\
The authenticator secrets are encrypted with a key derived from `API_JWT_SECRET`: changing that secret leaves everyone with their recovery codes only.

```sh
docker exec <slug>-<env>-api node apps/api/dist/cli/operator.js twofactor status <e-mail>
docker exec <slug>-<env>-api node apps/api/dist/cli/operator.js twofactor reset <e-mail>
```

## Sealed fields and the Key Vault

Sensitive values in database rows (performance reviews, the reporting office's subjects and messages) are sealed: encrypted with a key per record, wrapped by the organization's key (docs/dev/ACCESS.md "Sealed fields").\
Documents' keys are wrapped there too: by the key of the person a document is about (`org-<orgId>-p-<userId>`), else by the organization's (docs/dev/FEATURES.md "Documents"); each download unwraps once in the vault (cached a minute); storing wraps in the API with the key's public half (kept ten minutes), so it costs no call.\
On the VPS instances the organizations' keys live in an Azure Key Vault per instance, never in the database: `<slug>-<env>-keys` (in a resource group `<slug>-keys`, Switzerland North, tier Standard).\
Each vault: RBAC, soft delete and purge protection for 90 days (a deleted key stays recoverable that long, nobody can destroy it sooner; the keys themselves never expire), firewall admitting only the server's address.\
Each instance reaches only its own vault, through its own service principal `<slug>-<short>-api` with the role Key Vault Crypto Officer on that vault (it makes an organization's or a person's key on first use, reads its public half to wrap with itself, and unwraps in the vault).\
The GitHub Environment secrets `KEY_VAULT_URL`, `KEY_VAULT_TENANT_ID`, `KEY_VAULT_CLIENT_ID`, `KEY_VAULT_CLIENT_SECRET` reach the API through `vps.yml` and `remote.sh`; without them the instance seals with a key derived from `DOCUMENTS_KEY` (dev and local do the same), and without that either nothing is sealed.\
**The service principals' secrets expire on 2028-12-01**: before then make a new one (`az ad sp credential reset --id <appId> --years 2`) and put it into `KEY_VAULT_CLIENT_SECRET`, or the instance can no longer open its sealed fields.\
Every key operation goes to the Log Analytics workspace `<slug>-keys-logs` (category AuditEvent, kept 365 days), in Azure, outside the VPS: who unwrapped, when, which organization's or person's key (wrapping happens in the API with the public half and is not logged; reading the key is).\
Alerts by e-mail to the operator (action group `<slug>-keys-alerts`): a vault's settings or firewall changed, a vault deleted, a role given on the vaults (activity log), more than 500 unwraps in 15 minutes on one vault, an organization's key deleted or purged, access refused (401/403, e.g. a stolen secret from another address, or someone trying from outside the firewall) (log queries every 15 minutes).\
Moving an instance to another server means adding the new address to its vault's firewall (`az keyvault network-rule add --name <vault> --ip-address <ip>/32`) before the move.\
Deleting an organization's key (crypto-shredding) makes its sealed fields and organization documents unreadable, in backups too, and deleting a person's key their documents (its people's keys are deleted one by one); a vault set up after values were sealed with `DOCUMENTS_KEY` still opens them (`ks: local`), new ones go to the vault.

## Operator

An organization's owners decide who is owner, admin and HR; an organization without an owner gets one from the instance's operator, who also gives the licenses of paid modules, on the server (no GitHub workflow: this repository's run logs are public).

```sh
docker exec <slug>-<env>-api node apps/api/dist/cli/operator.js owner list <slug or id>
docker exec <slug>-<env>-api node apps/api/dist/cli/operator.js owner set <slug or id> <e-mail>
docker exec <slug>-<env>-api node apps/api/dist/cli/operator.js license list <slug or id>
docker exec <slug>-<env>-api node apps/api/dist/cli/operator.js license grant <slug or id> <module> [--until YYYY-MM-DD] [--plan <plan>]
docker exec <slug>-<env>-api node apps/api/dist/cli/operator.js license revoke <slug or id> <module>
docker exec <slug>-<env>-api node apps/api/dist/cli/operator.js operators list
docker exec <slug>-<env>-api node apps/api/dist/cli/operator.js operators grant <e-mail>
docker exec <slug>-<env>-api node apps/api/dist/cli/operator.js operators revoke <e-mail>
```

An owner has to be an active member.\
A license runs through the day given; without one the module is off and its data stays, and the organization's admin switches a licensed module on.\
On Super Admin -> Licenses, "All modules" grants every licensable module of the instance at once, through the same day (`PUT operator/organizations/:orgId/licenses/*`, one audit entry per module).\
Every change is in the organization's audit log.

The operators (superusers) are the active members of one fixed organization, "afundum Admin" (`OPERATOR_ORG_ID` in `packages/shared/src/operator.ts`, changelogs 098 and 150).\
In it they see only the Super Admin pages (`SuperAdmin.tsx`, API `operator/*` in `operator.controller.ts`): Instance (what runs and is configured, counts; no people's data), Support (`SupportInbox.tsx`, `support.controller.ts`, website/assistant hand-overs), Licenses (every organization with its members, owners and licenses, granted, changed and removed), AI limits (each organization's monthly limit and this month's spend, the instance budget), Product news (written, published, sent to the newsletter; organizations only read it), Default lists (the static data every organization starts from: operators add values and lists and change translations, a migration's values stay; `operator-static-data.controller.ts`), Jobs (`SuperAdminJobs.tsx`, `jobs.controller.ts`) and Superusers.\
The whole app has a thick red frame while the Admin organization is selected.\
They have no right inside any other organization, and the pages never show people's data.\
Nobody joins the Admin organization through registration, invitations or roles: only `operators grant` above or an operator on the Superusers page makes someone one (an existing account; the last one stays), and each change is in the Admin organization's audit log.\
The first grant creates the organization.\
Each VPS instance, the public demo included, also gets its own operator account on every deploy and reset (`remote.sh` `ensure_operator`, CLI `operators ensure`): `OPERATOR_EMAIL` (GitHub Environment variable, default `admin@admin.local`) with the password of the GitHub Environment secret `OPERATOR_PASSWORD` (at least 8 characters; without it, nothing happens).\
It is created when missing, its password set to the secret each time, and it belongs to the Admin organization alone; the password never appears in a command line or the (public) run logs.\
On servers `PUBLIC_API_URL` (the API host, set by the VPS compose file) keeps the links in newsletter mails and calendar feeds on the public API.

## Deploy

The `vps` and `azure` workflows are manual (`workflow_dispatch`) and take all their config from GitHub Environments (Settings > Environments), not from files on a server or laptop.\
`dev` and `local` keep using `.env.dev` / `.env.local`.

What guards a deploy:
- **Green CI:** `vps.yml` `deploy` and `deploy-reset` wait (up to 25 minutes) for the `ci` run of the commit they ship and refuse one that failed or never started; `skip_ci` (`npm run stack -- <env> start --skip-ci`) is for emergencies only and says so in the run's summary.\
  The private plugins, which the public CI never sees, are tested in `build-push` before their images get their real tags: a failing test leaves nothing new to deploy.
- **`build-push` in four jobs** (`.github/workflows/build-push.yml`), so the slow parts run side by side: `prepare` clones the private plugins and pins their commits (the other jobs fetch exactly those, `.github/actions/build-source`); `test` builds the API and the plugins, type-checks the web's pages and runs the plugins' tests while `images` builds the api and web images, each under a tag of the run only (`build-<run>-<attempt>`, its own build cache); `publish` tags them `sha-<commit>` and the image tag (`latest`) once the tests passed, without building again; the Azure-only images (`azure`) come after the tests.
- **Docker Hub's images through Google's mirror** (`mirror.gcr.io`), since Docker Hub limits the pulls of GitHub's runners (429 Too Many Requests, which failed CI and `build-push` for hours): `build-push` starts BuildKit from the mirror and gives it the mirror for `docker.io` (an image it lacks still comes from Docker Hub); CI's Postgres service is the mirror's, and its migrations' base images are pulled from the mirror under their Docker Hub names before `db:migrate` builds them.
- **One job at a time per server:** each workflow has its own GitHub queue (`worktime3-vps-<environment>`, `worktime3-site-<domain>`), since GitHub keeps one waiting run per group and a newer one cancels it; on the server `infra/vps/remote.sh` and `infra/site/remote.sh` take a lock (`flock`, `/tmp/apensum-server.lock`, up to 20 minutes) before they touch the edge Caddy or an instance, as does the demo's scheduled reset.\
  Each run ships its files to a directory of its own (`/tmp/<slug>-release-<run id>`), so one waiting for the lock is not overwritten.

### VPS

**One GitHub Environment = one instance.**\
Production is the environment named `prod`; create another (e.g. `preprod`) to get a second instance, on the same server or another one: production (`wt`), `preprod` (`wtpp`) and `test` (`wttest`) can all run on one host.\
An Environment without its own variables takes the repository's, i.e. another instance's hostnames and `PG_PORT`: a deploy (and `deploy-reset`) therefore first checks that no other instance on the server already serves one of its hostnames (in `/opt/edge/sites`) or holds its port, and stops before creating anything if one does (`check_unique` in `infra/vps/remote.sh`).

**Whale simulation** (a company's life, test and preprod only; `test/simulation/README.md` says what it does and how): manually dispatch `test-simulation.yml` from main, e.g. `gh workflow run test-simulation.yml --ref main -f environment=preprod -f confirmation='SIMULATE preprod'` (preprod needs that confirmation), after `build-push` of that commit is done.\
It resets the instance first (`vps.yml` `reset-seed`, the demo seed), then plays the companies Whale (200 people) and Dolphin (20) day by day from their founding (2015, `founded`) to yesterday through the API's own services inside the API container, and checks them over HTTP; `admin@whale.com` and `admin@dolphin.com`, password `admin`, are their owners.

**Secrets**

| Name | Notes |
| --- | --- |
| `VPS_SSH_KEY` | Private key, no passphrase |
| `POSTGRES_PASSWORD` | Hex only, it goes into a URL |
| `OPERATOR_PASSWORD` | Optional, password (at least 8 chars) ensured for `OPERATOR_EMAIL` on every deploy/reset |
| `KEYCLOAK_ADMIN_PASSWORD` | Only with `SSO_PROVIDER=keycloak` |
| `DEX_CONNECTORS` | Optional, with `SSO_PROVIDER=dex`: Dex's connectors, a YAML list (see Single sign-on) |
| `API_JWT_SECRET` | |
| `DOCUMENTS_KEY`, `DOCUMENTS_KEY_PREVIOUS` | Encryption key at rest for uploaded documents (`DOCUMENTS_KEY_PREVIOUS` for key rotation) and fallback for sealed fields when Key Vault is unset |
| `KEY_VAULT_URL`, `KEY_VAULT_TENANT_ID`, `KEY_VAULT_CLIENT_ID`, `KEY_VAULT_CLIENT_SECRET` | Optional, Azure Key Vault credentials for the organization and person keys of sealed fields and documents (else `DOCUMENTS_KEY`) |
| `SMTP_PASSWORD` | Optional |
| `BULK_SMTP_PASSWORD` | Optional, the password of the bulk mail account (with the variables `BULK_SMTP_*`, see Email) |
| `IMAP_PASSWORD` | Optional, prod: the password of the mailbox answers to Termine are read from (with the variables `IMAP_HOST`, `IMAP_USER`). |
| `ZEFIX_PASSWORD` | Optional: the password for the Swiss commercial register (Zefix PublicREST), with the variable `ZEFIX_USER`; modules that look companies up (e.g. sales) answer `zefix-not-configured` without it. Free, asked for at zefix@bj.admin.ch. |
| `GOOGLE_SIGNIN_CLIENT_SECRET`, `MICROSOFT_SIGNIN_CLIENT_SECRET` | Optional: the client secrets for signing in with Google or Microsoft on a module's public page (a club's helper page, say), with the variables `GOOGLE_SIGNIN_CLIENT_ID` and `MICROSOFT_SIGNIN_CLIENT_ID`; without a pair its button is not shown. |
| `AZURE_OPENAI_KEY` | Optional, Azure OpenAI in Switzerland (with the `AZURE_OPENAI_*` / `AI_*` variables) |
| `AZURE_SPEECH_KEY`, `AZURE_SPEECH_UPLOAD_URL` | Optional, transcription (Cases) on Azure AI Speech in Switzerland: the Speech resource's key and the upload container's URL with its SAS (with the variable `AZURE_SPEECH_ENDPOINT`; `infra/azure/ai-provision.sh github`) |
| `BACKUP_S3_ACCESS_KEY`, `BACKUP_S3_SECRET_KEY`, `BACKUP_AGE_KEY` | Optional, S3 credentials and `age` private key for the nightly backup and restore workflows |
| `NTFY_TOPIC_URL` | Optional, prod: the operator's phone gets a short hint through ntfy (`https://ntfy.sh/<long random topic>`, or the topic alone for one on ntfy.sh; the ntfy app subscribed to it; `apps/api/src/operator-push.ts`) on a message through the website's contact form, a registration, a module trial/expiring license, unusual review access, a finding of the API's monitor and a support conversation (tapped, it opens the conversation on Super Admin → Support). A secret: whoever knows a public topic reads and writes it. The push carries no personal data, only what happened (the public server is not in Switzerland). |
| `PLUGINS_TOKEN` | Optional repository secret: token to clone private repositories named in `PRIVATE_PLUGINS` during `build-push` |
| `GHCR_TOKEN` | Optional, `read:packages`, only for private images |

**Variables**

| Name | Notes |
| --- | --- |
| `VPS_HOST`, `VPS_USER` | Server and deploy user |
| `OPERATOR_EMAIL` | Optional, operator account created/updated on deploy/reset (default `admin@admin.local`) |
| `PG_PORT` | This instance's Postgres loopback port; unique per server, e.g. 5434/5435/5436 |
| `DOMAIN` | e.g. `afundum.com` |
| `WEB_SUB`, `API_SUB`, `AUTH_SUB` | e.g. `apppp`, `apipp`, `authpp` |
| `SSO_PROVIDER` | Optional, `none` (default), `dex` or `keycloak` (see Single sign-on) |
| `KEYCLOAK_ADMIN` | Only with `SSO_PROVIDER=keycloak` |
| `SHOW_DEMO_ACCOUNTS` | Optional, `true`/`false` |
| `TWO_FACTOR` | Optional, `off` turns two-step login off on the instance (set on demo and test; never on prod or preprod) |
| `ORG_SCOPE` | Optional, `off` runs every request as the database owner again, without the organization's scope: Row-Level Security's emergency brake (docs/dev/ACCESS.md); unset normally |
| `EMAIL_VERIFY` | Optional, `off`: no address is proven by a link (the instance's mail goes to its Mailpit), registrations and new invited accounts sign in at once (set on demo and test; never on prod or preprod) |
| `HOSTED_SEAT_LIMIT` | Optional, the operator's hosted production only: an organization's free test allows that many active people (2 on prod: free for up to 2 people, the website's pricing); beyond them it needs the license `core` (the operator's, or a 30-day trial it takes itself; docs/dev/FEATURES.md "Modules"). Unset: no limit (self-hosted, demo, test). Set it only once the website says so. |
| `TERMS_URL` | Optional, the operator's hosted production only: the terms a registration accepts (an https address, e.g. the website's AGB page); set, the registration form takes a tick on them and the new organization keeps who accepted which terms when (`organizations.settings.terms`). Unset: no terms (self-hosted, demo, test). |
| `MAIL_REDIRECT` | Optional: where the mail to the demo seeds' made-up addresses goes, so the operator reads what they would get (`redirectedAddress`, `apps/api/src/mailer.ts`; also a module's own mailbox, as the sales module's): an address of `acme.com`, `social.com`, `globx.com`, `example.ch`, `example.com` or any `*.example` becomes the rule with `{local}` its part before the @ and `{company}` the domain's first label, e.g. `info+test+{local}+{company}@<your domain>` turns `admin@acme.com` into `info+test+admin+acme@<your domain>` (a mailbox that takes `+` addresses). Logins stay as seeded; only where the mail goes changes. Unset: every mail goes as addressed. |
| `DEMO_POOL` | Optional, demo, test and preprod (dev and local: 2 by `scripts/with-env.mjs`): how many demo companies of their own the instance keeps ready for visitors (docs/dev/DEMO_DATA.md "Demo companies", the start page's "Eigene Demo"); with it the instance never resets as a whole, only its shared demo organizations |
| `RESET_BACKUP` | Optional, `false` skips the backup before `reset-seed` (set on demo, preprod, test; only prod is backed up) |
| `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_REGION`, `BACKUP_PATH`, `BACKUP_AGE_RECIPIENT` | Optional, the nightly backup (see Backups) |
| `DEMO_RESET_EVERY_HOURS` | Optional, demo only (`2`): each deploy puts an entry into the deploy user's crontab that resets the instance every that many hours at minute 7 UTC, skipped within an hour of the last reset (`remote.sh` `demo_reset_timer`, log `/opt/<slug>-<env>/demo-reset.log`; without the variable the entry is removed), and the app warns before and waits through the reset; `demo-reset.yml` resets by hand; with `DEMO_POOL` only the shared demo organizations start over (the visitors' companies stay) |
| `DEMO_INSTANCE_WEB`, `DEMO_INSTANCE_API` | Optional, prod: the demo instance's web app and API (`https://appdemo.<domain>`, `https://apidemo.<domain>/api/v1`); the start page of an instance without the demo seed then lists the demo's shared organizations, and picking a person opens the demo signed in as them (docs/dev/DEMO_DATA.md) |
| `WORKFLOW_RECALL_DAYS` | Optional, every instance (empty = `5`, `0`..`365`): how many days a flow someone did a step of (approved, sent back, done) stays under Flows -> Done for them after it moved on to someone else or finished (`workflows.controller.ts` `workflowRecallDays`, from the flow's history) |
| `PRIVATE_PLUGINS`, `GHCR_USERNAME` | Optional; repository variable `PRIVATE_PLUGINS` lists private plugins built into images (`GHCR_USERNAME` if pulling private GHCR images) |
| `SMTP_HOST/PORT/FROM/USER/SECURE` | Optional |
| `BULK_SMTP_HOST/PORT/FROM/USER/SECURE`, `MAIL_BULK_PER_DAY_ORG`, `MAIL_BULK_PER_DAY`, `MAIL_BULK_PER_RUN`, `MAIL_OUTBOX` | Optional, bulk mail's own account and its limits (see Email) |
| `SITES_DOMAIN` | Optional, the domain of the organizations' websites (`<name>.<SITES_DOMAIN>`, see "Organizations' websites"); empty = no websites on the instance |
| `SITES_OWN_DOMAINS` | Optional, `on`: the websites' own domains (`www.<a club's domain>`) come to this instance (see "Organizations' websites"); only one instance per server. |
| `WEBSITE_MAX_PAGES` | Optional: how many pages a website holds per language, and how many an import of an old site brings along (empty = 40, at most 5000); lowering it later takes no page away. |
| `SITES_NOINDEX` | Optional, `on`: every answer of the instance's websites tells search engines not to list it (`X-Robots-Tag: noindex, nofollow`; for a test instance); no protection, whoever knows an address still sees the page |
| `MAIL_PRIVATE_HOSTS` | Optional, `on` lets an organization's own SMTP host be on a private network (`public-host.ts`; development, Mailpit on localhost); unset, such hosts are refused |
| `CONTACT_SITE_ORIGINS`, `CONTACT_EMAIL` | Optional, website contact form / newsletter allowed origins and recipient address |
| `MAIL_SUB`, `MAILPIT_ADMIN_PASSWORD` | Optional, publishes the instance's Mailpit inbox at `<MAIL_SUB>.<DOMAIN>` behind basic auth (user `admin`, password `MAILPIT_ADMIN_PASSWORD` or default `admin`) |
| `PORTAINER_SUB` | Optional, Portainer hostname `<PORTAINER_SUB>.<DOMAIN>`, default `portainer`. Set it per server when servers share a `DOMAIN`, e.g. `portainerpp`. |
| `EVENTS_MAILBOX`, `EVENTS_INBOX` | Optional, Termine by e-mail (docs/dev/FEATURES.md "Events"): calendar invitations come from `<EVENTS_MAILBOX>` with the tag `+<instance>_<organization's slug>` (e.g. `info+prod_acme@afundum.com`; empty = `info@afundum.com`, `off` = no invitations and no reading), and calendars answer there. `EVENTS_INBOX=off` stops reading answers only. |
| `SIGNUP_PURGE` | Optional, `off` stops the job `core.signupPurge`, which deletes the sign-ups to dates 30 days after they ended (docs/dev/FEATURES.md "Events", "Sign-ups"). |
| `IMAP_HOST`, `IMAP_USER`, `IMAP_PORT`, `IMAP_SECURE`, `IMAP_FOLDER`, `IMAP_DONE_FOLDER` | Optional, prod: the mailbox the answers to Termine are read from every minute (`event-inbox.service.ts`, with the secret `IMAP_PASSWORD`; port 993 and TLS by default, folder `INBOX`); only mails to this instance's tag (`+prod_`) are read, then moved to `IMAP_DONE_FOLDER` (default the product's name, `PRODUCT.name`), so several instances can share one mailbox. Without IMAP an instance reads its own Mailpit instead, where no real answer arrives; `node scripts/event-reply.mjs` sends one there as a calendar would. |
| `COPY_API_URL`, `COPY_WEB_URL`, secret `COPY_LOGIN_KEY` | Optional, the source of a copy of one organization (`instance:copy keys`, "A copy of one organization"): its owners open the copy with a ticket signed by the key |
| `COPY_LOGIN_PUBLIC_KEY` | Optional, the copy: checks those tickets |
| `ZEFIX_USER` | Optional: the user for the Swiss commercial register (Zefix PublicREST), with the secret `ZEFIX_PASSWORD`. |
| `GOOGLE_SIGNIN_CLIENT_ID`, `MICROSOFT_SIGNIN_CLIENT_ID` | Optional: the OAuth clients for signing in with Google (Google Cloud, a web application client) or Microsoft (Entra, an app registration for personal Microsoft accounts only) on a module's public page, with the secrets `GOOGLE_SIGNIN_CLIENT_SECRET` and `MICROSOFT_SIGNIN_CLIENT_SECRET`; the redirect URIs to register are under the API (`PUBLIC_API_URL`) and named in the module's docs. Only the confirmed address is asked for (`openid email`). |
| `ROUTING_URL` | Optional: the OSRM server of modules that plan routes, `http://osrm:5000` once the action `routing` ran on the instance's server; without it they estimate driving times from the distance. Only coordinates are sent to it. |
| `OSRM_REGION` | Optional, for the action `routing`: the region of OpenStreetMap's data, a Geofabrik path (default `europe/switzerland`). |
| `OSRM_REFRESH` | Optional, for the action `routing`: `1` downloads and prepares the region anew (fresher roads); unset it afterwards. |
| `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_DEPLOYMENT`, `AZURE_SPEECH_ENDPOINT`, `AI_MONTHLY_BUDGET_CHF`, `AI_AZURE_ENABLED`, `AZURE_TRANSCRIBE_CHF_PER_HOUR`, `AZURE_OPENAI_CHF_PER_1M_INPUT`, `AZURE_OPENAI_CHF_PER_1M_OUTPUT` | Optional, Azure OpenAI and Azure AI Speech configuration, kill switch (`AI_AZURE_ENABLED`), monthly cap and unit prices (`AZURE_TRANSCRIBE_CHF_PER_HOUR`: Speech batch transcription per audio hour) |

**Workflow actions.**\
Run the `vps` workflow from `main`, naming the environment and an `image_tag` (prefer a `sha-` tag over `latest`):

| Action | What it does |
| --- | --- |
| `deploy` | Ships the deploy files over SSH and runs `infra/vps/remote.sh`. At the end (also of `deploy-reset`) it removes the server's images and build cache that no container uses and that are older than a day (`prune_images`), since every deploy pulls a new tag. |
| `portainer` | (Re)deploys Portainer, the Docker UI for the whole server, at `portainer.<DOMAIN>`. It is its own stack in `/opt/edge/portainer`, so instance deploys never touch it. Run it once per server, with any environment of that server (it uses that environment's `DOMAIN`). |
| `portainer-remove` | Takes Portainer down and keeps its data volume. |
| `routing` | (Re)deploys the routing server (OSRM, `infra/osrm`), one per server, shared by its instances over the edge network at `http://osrm:5000` (their `ROUTING_URL`). Its own stack in `/opt/edge/osrm`; no host port and no site, only the instances reach it. The first run downloads OpenStreetMap's `OSRM_REGION` (Switzerland: about 550 MB) and prepares it, a few minutes and up to 4 GB of memory (Switzerland: 3.2 GB at its peak) (`mem_limit`, so the instances beside it are safe); later runs only restart the server (about 650 MB). |
| `routing-remove` | Takes the routing server down and keeps its prepared data (volume `osrm_data`). |
| `destroy` | **Destructive.** Removes the instance (containers, its Postgres and volume, `/opt/<slug>-<env>`, its Caddy site, a demo's reset timer in the crontab, and its database on a leftover `edge-pg` if there is one). A last dump stays in the deploy user's home. The shared edge stack and other instances stay. Confirmation text: `DESTROY <environment>`. |
| `seed` | Loads the demo data into a deployed instance, adding only what is missing: nothing is dropped, and demo data changed since (passwords, reporting lines) is kept. Use it after a release adds demo rows. It creates demo users with known passwords, so not for production. Confirmation text: `SEED <environment>`. |
| `drop-seed-demo` | **Destructive.** Removes the seed's demo organizations (Acme, Globx, Social, Acme DE, Social DE, the modules' Assess and Vendo) with their people and the login screen's demo accounts (for an instance such as production that got them from an earlier `seed`); other organizations stay. Backs up the database first, shows what would go (dry run), then drops it; it refuses if one of their people belongs to another organization. Confirmation text: `DROP DEMO <environment>`. |
| `showcase` | Loads the product's showcase organizations (its `seeds/*.sql`, docs/dev/PRODUCT.md "Showcase seeds"), adding only what is missing, then the templates. No known passwords and no deliverable addresses, so also for production. Confirmation text: `SHOWCASE <environment>`. |
| `reset-seed` | **Destructive.** Backs up and recreates the `public` schema, migrates, loads the demo data and checks a demo login. Confirmation text: `RESET worktime3 public schema`. A new instance has no users until you run it once. |
| `deploy-reset` | **Destructive.** `deploy` and `reset-seed` in one run: the new images are pulled, the schemas dropped (backed up unless `RESET_BACKUP=false`), the new containers started (the migrations run once, on the empty database), then the demo data. Same confirmation text as `reset-seed`. The demo's scheduled reset takes its image from the newest `deploy` or `deploy-reset`. |

**What `remote.sh` does.**\
It derives everything instance-specific from the environment name:

- Containers (`<slug>-<env>-api`, ...), Compose project and `/opt/<slug>-<env>`.
- Its own Postgres (`<slug>-<env>-pg`, role and database `worktime`, volume per Compose project), bound to `127.0.0.1:PG_PORT` on the server.
- Its own Caddy site at the three hostnames.
- Writes `compose/.env` and `/opt/edge/.env`, creates the `edge` network if missing and brings up the edge stack (`infra/caddy/edge`: just the Caddy shared by all instances) before the instance's `pg`, `mailpit`, `migrate`, `api` and its single sign-on (Dex or Keycloak, if any).

Other things to know:

- The server keeps no git checkout and no hand-edited config.
- One web image serves every instance: its API URL is filled in when the container starts; the single sign-on comes from the API.
- Values must not contain a single quote.
- A leftover `edge-pg` (the old shared Postgres) is not used any more: remove it with `docker rm -f edge-pg`.

**Server prerequisites**

Step by step on a fresh Ubuntu server: [docs/SERVER_SETUP.md](SERVER_SETUP.md).

- Docker with the compose plugin.
- `VPS_USER` is in the `docker` group and owns `/opt/edge` and each `/opt/<slug>-*` directory.\
  `remote.sh` creates a missing one with passwordless `sudo` (as `ubuntu` has on cloud images); without it, run `sudo install -d -o "$USER" /opt/<slug>-<env>` once (and `sudo chown -R "$USER": /opt/edge /opt/<slug>-*` after anything root created).
- DNS A records pointing at the server for the three hostnames, `<PORTAINER_SUB>.<DOMAIN>` (default `portainer`) and, if set, each `MAIL_SUB` hostname.
- Create the Portainer admin right after its first start: it locks itself after 5 minutes without one (an existing admin survives the move out of the edge stack, because the data volume is reused).

**Reaching an instance's Postgres.**\
It listens on the server's loopback only, so use an SSH tunnel:

```sh
ssh -N -L 15432:127.0.0.1:<PG_PORT> <VPS_USER>@<VPS_HOST>
```

Then connect a normal client to `localhost:15432` (any free local port; 5434 is the local stack's Postgres) as role `worktime`, database `worktime`, with that environment's `POSTGRES_PASSWORD`.

### Moving an instance to another server

For a planned move, or when the server is lost (example: `prod`).\
Nothing is needed from the old server: the backups are in the S3 storage, the keys and settings in the GitHub Environment (`BACKUP_AGE_KEY`, `DOCUMENTS_KEY`, `API_JWT_SECRET`, ...), the images in the container registry, the sealed fields' keys in the instance's Key Vault (add the new server's address to its firewall).\
What was entered after the newest backup is lost (see Backups: hourly through the day, nightly at 01:30 UTC).\
Prepared, it takes about an hour; the slowest part is DNS.

**Before it is needed**

- Lower the TTL of the instance's DNS records (`WEB_SUB`, `API_SUB`, ...) to 300 seconds, so a change reaches everyone within minutes instead of an hour.
- Keep a second server ready, set up as below (it may carry another instance, e.g. `test`).
- Practise once: deploy a scratch environment on that server, restore prod's newest backup into it and sign in (it needs the same `DOCUMENTS_KEY` and `BACKUP_*` settings as prod, and its own hostnames).
- Keep the public key of `VPS_SSH_KEY` with the private one: GitHub shows no secret again (else make a new key pair and replace the secret).

**1. Prepare the server** (20–40 minutes, skipped when it is ready): [docs/SERVER_SETUP.md](SERVER_SETUP.md), which covers the prerequisites above and:

- The public key of `VPS_SSH_KEY` in `~/.ssh/authorized_keys` of `VPS_USER`.
- Ports 80 and 443 open (Caddy), SSH reachable from GitHub's runners.
- `sudo apt-get install age` (the restore decrypts on the server).

**2. Point the environment at it**

```sh
gh variable set VPS_HOST --env prod --body <new server>
gh variable set VPS_USER --env prod --body <user>
gh variable set PG_PORT --env prod --body <port>     # only if another instance on that server uses it
```

**3. Deploy** (about 10 minutes) the tag that ran before; the newest `vps` runs name it in their title:

```sh
gh run list --workflow vps.yml --limit 5
gh workflow run vps.yml --ref main -f action=deploy -f environment=prod -f image_tag=sha-<tag>
```

The instance starts with an empty, migrated database.\
Caddy cannot get its certificates until DNS points at the server (step 5); it keeps trying.

**4. Restore the newest backup** (5–15 minutes; `backup` = a stamp for an older one):

```sh
gh workflow run backup.yml --ref main -f action=restore -f environment=prod -f confirmation='RESTORE prod'
```

**5. Switch DNS**: the A records of `WEB_SUB`, `API_SUB` (and `AUTH_SUB`, `MAIL_SUB`, `PORTAINER_SUB` where used) to the new server.\
Within the TTL everyone reaches the new server; Caddy fetches the certificates by itself.

**6. Check**

- `https://<API_SUB>.<DOMAIN>/api/v1/health` answers, with `smtp` `ok`.
- An operator signs in (two-step login) and a person opens a document: that proves the database and `DOCUMENTS_KEY`.
- "Forgot password" sends a mail.
- Run the `portainer` action once if the server should have it.

**Afterwards**

- The scheduled backups and `monitor.yml` follow by themselves (they use `VPS_HOST` and the public URLs).
- If the old server comes back, stop its instance by hand (`docker compose -p <slug>-<env> -f /opt/<slug>-<env>/compose/docker-compose.vps.yml down`), so it sends no reminders or mails twice; the workflows reach only the new one now.

### A copy of an instance

A copy of an instance (e.g. prod, to try a release or look into a question on real data) is a VPS instance of its own, on its own server and hostnames, filled from the source's newest backup; the source keeps running and is not touched.\
`scripts/instance-copy.mjs` sets it up and refreshes it:

```sh
npm run instance:copy -- setup prodcopy --host <server> --web appcopy --api apicopy [--auth authcopy] [--mail mailcopy]
npm run instance:copy -- refresh prodcopy [--fresh] [--backup <stamp>]
```

`setup` makes the GitHub Environment: the server and hostnames, the source's backup settings (variables copied; `BACKUP_AGE_KEY` and the storage's keys asked for, GitHub shows no secret again), the source's `DOCUMENTS_KEY` (asked for), its own `POSTGRES_PASSWORD`, `API_JWT_SECRET` and deploy key (`~/.ssh/<slug>-<copy>-deploy`).\
The source's Key Vault opens the copy's sealed fields and documents: the source's principal gets a second secret, the copy's (`az ad app credential reset --append`, two years; the source's stays valid), and the server's address goes into the vault's firewall.\
The copy therefore has the source's rights on its keys, and its unwraps are logged with the source's.\
Nothing of the source's mail, IMAP, ntfy or seat limit is copied: the copy's mail stays in its own Mailpit (`--mail` publishes it), and `refresh` refuses an environment that has any of them.\
Then the server (docs/SERVER_SETUP.md, with the deploy key `setup` prints) and the DNS records.

`refresh` deploys the tag the source runs (its newest successful `vps` deploy), so the backup fits without migrations, then restores the source's newest backup into the copy (`backup.yml` `restore` with `source`; `--fresh` makes a new backup of the source first, `--backup` takes an older one).\
An older backup has the schema of its day and a restore does not migrate, so after one `refresh` deploys the tag once more, whose Liquibase brings the schema up to date (a backup two weeks old: about 3½ minutes in all).\
People sign in as on the source, with their passwords and two-step login.\
The copy holds the source's personal data: give it to no one who may not see the source, and remove it when it is no longer needed (`vps` `destroy`, then `gh api -X DELETE repos/{owner}/{repo}/environments/<copy>`, the vault's firewall rule and the principal's secret named `<slug>-<copy>`).

### A copy of one organization

The same copy holds, on request, a single organization from its own backup (docs/dev/BACKUP.md), for its owners to look up what was lost; one organization at a time:

```sh
npm run instance:copy -- keys prodcopy          # once, then deploy prod and prodcopy
npm run instance:copy -- org prodcopy --org <organization id> [--backup <stamp>] [--days 7]
npm run instance:copy -- close prodcopy         # empties it now
```

`keys` makes an Ed25519 key pair: the private half `COPY_LOGIN_KEY` (secret) and the copy's addresses `COPY_API_URL` and `COPY_WEB_URL` (variables) on the source, the public half `COPY_LOGIN_PUBLIC_KEY` (variable) on the copy.\
`org` deploys the tag the source runs, then `backup.yml` `orgcopy` (confirmation `COPY <organization id> TO <copy>`, a copy only: never the environment whose backups it reads) restores the organization's backup (its newest, or `--backup`), migrates it with the instance's migrate image, removes every password, SSO link and two-step secret, writes `copy.org` (organization, stamp, until) into `instance_settings`, and replaces the copy's database and documents with it; what the copy held before is dropped, the databases an earlier `restore` kept too.\
A cron entry of the deploy user (`~/<slug>-<copy>-backup.sh orgexpire now`, every 15 minutes) empties it when its days are up (`--days`, at most 30): the database emptied, the documents removed, the API stopped; `close` does that at once (`orgclose`), `refresh` or `org` fills it again.\
Nobody signs in there with a password or SSO (`auth/login` and the others answer `copy-login-only`): the source's owners open it under Organization settings, Copy for looking things up, which asks the copy what it holds (`GET copy/info`) and gives a ticket (`POST organizations/:orgId/backup-copy/ticket`: EdDSA, a minute, once, in the link's fragment) that `auth/copy-login` turns into a session of the same person there, with their roles of then; a person who is not in the backup is refused (`copy-not-member`).\
Only owners for now; others, with a permission of their own, come with taking things back (docs/dev/BACKUP.md "Steps").\
The audit log of the source notes `backup-copy.open`; the copy shows a banner with the backup's time and until when, and what is changed there is lost.

`backup.yml` `orgload` loads an organization's backup beside the instance's own database instead (`worktime_org_<id's first 8>`, migrated, `--days` in its comment), for taking things back in the app (Organization settings, "Take back from a backup"); the hourly backup drops it when its time is up, `orgclose` at once.

### Website

The marketing website is `apps/site`: static pages in English, built by a dependency-free Node script (texts in `apps/site/src/i18n/en.mjs`, templates in `src/pages.mjs`).\
`npm run site:dev` previews it on http://localhost:3010 with rebuilds on save.\
`apps/site/site.config.mjs` holds the domain (`domain`), the demo link (`demoUrl`, every "Demo" button), the "Log in" target (`appUrl`), the contact form's API (`contactUrl`; `CONTACT_EMAIL` on the API side receives what is sent), the source code's address (`sourceUrl`), the contact address (`email`), the operator for the legal notice (`operator`; a `--strict` build, the deploy's, fails while its name, street or place is empty) and the About page (`about`).\
An optional portrait for the About page goes in `static/assets/` (`about.photo`), and demo videos/screenshots/story media come from the `site-media` GitHub release (`npm run site:videos:publish`).

Deploy with `npm run site:deploy -- [site|sitetest|all] [--remove]` (`scripts/site-deploy.mjs`) or the `site` workflow (Actions -> site -> Run workflow): `environment` picks the server (that GitHub Environment's `VPS_HOST`/`VPS_USER`/`VPS_SSH_KEY`; it must already run an afundum instance, for the shared edge Caddy), `domain` the hostname, `app_url` the optional "Log in" target, `contact_url` the contact form's API.\
For the main domain (`afundum.com`) `infra/site/remote.sh` installs it at `/opt/edge/afundum-site` as its own Caddy container (`afundum-site`) and adds `afundum-site.caddy` to the edge, which gets the certificates for the domain and `www.` (both DNS records must point at the server).\
Any other host is a preview that runs next to it as `afundum-site-<first label>`, without `www.` and sent with `X-Robots-Tag: noindex`.\
`npm run site:deploy -- site` deploys afundum.com to the server of the `demo` environment (afundum has only `demo` and `test`, no prod), with `app_url` `https://appdemo.afundum.com` (its "Log in" leads to the demo) and `contact_url` empty (`scripts/site-deploy.mjs`): no afundum API serves the website yet, so it has no contact form, newsletter or news feed; the contact page shows the address.\
An empty workflow input takes the input's default, so `site.yml`'s defaults for `domain`, `app_url` and `contact_url` are these values too; its `environment` defaults to `preprod`, which afundum does not have, so a run started by hand names `demo` or `test`.\
A contact form later needs an instance's `public/contact` as `contact_url` and the site's origin in that instance's `CONTACT_SITE_ORIGINS` (the API accepts only listed origins).\
`npm run site:deploy -- sitetest` deploys the noindex preview `wwwtest.afundum.com` to the `test` environment's server.\
Its Demo link goes to `https://appdemo.afundum.com` (`site.config.mjs` `demoUrl`; `SITE_DEMO_URL=''` builds without it).\
Each deploy is a new release in `www/releases/`, switched atomically via `www/current`; `remove` takes it down.

### Organizations' websites

An organization's website (module "website", docs/dev/FEATURES.md "Website") lives at `<name>.<SITES_DOMAIN>`: the GitHub Environment variable `SITES_DOMAIN` (a subdomain of its own, e.g. `sites.<DOMAIN>` for prod, `demo.<DOMAIN>` for the demo; empty = no websites on the instance) and a wildcard DNS record to the instance's server (`A *.<SITES_DOMAIN>` -> the server's address).\
`SITES_DOMAIN` must never be `DOMAIN` or one of the instance's hosts: its wildcard on the shared edge would take the TLS of every instance's `app.`/`api.` host on the server; `remote.sh` refuses it before it changes anything.\
`infra/vps/remote.sh` appends `infra/caddy/edge/sites/worktime3-sites.caddy.tpl` to the instance's site file (every `*.<SITES_DOMAIN>` to its API, rewritten to `public/site/...`) and writes `sites/<prefix>.ask` from `worktime3-sites.ask.tpl`.\
Certificates come on demand (Let's Encrypt, HTTP challenge), the first time a host is asked for, and only for a host the edge's ask server confirms (`infra/caddy/edge/Caddyfile`, `localhost:9123`): each `.ask` file sends the hosts one label below its instance's `SITES_DOMAIN` to that API's `public/site-ask`, which answers 200 only for a published website of an organization with the module on; any other host gets a 404 and no certificate.\
The names `app`, `api`, `www` and the like (`RESERVED_SITE_NAMES`) and the instance's own app and API hosts are never a website's.\
Own domains (`www.<a club's domain>`, docs/dev/FEATURES.md "Website", "Own domain"): the edge cannot tell which instance a host it does not know belongs to, so on a server only one instance takes them, the one with the Environment variable `SITES_OWN_DOMAINS=on` (`remote.sh` refuses a second: two catch-all site blocks break Caddy).\
For it `remote.sh` appends `worktime3-own-domains.caddy.tpl` (a catch-all `https://` site to its API with on-demand certificates, and `http://` redirecting to https) and `worktime3-own-domains.ask.tpl` (a handle without matcher in its `.ask` file, which Caddy puts after every instance's own matchers): a certificate comes only for a domain a published website has verified by DNS.\
Both templates send a site's members' page (`/mitglieder`, `/membres`, `/soci`, `/members`) and `/assets/*` to the instance's web container (`<prefix>-web`, its `public.html`) and name the API host in that page's CSP (`__API_HOST__`); docs/dev/FEATURES.md "Website", "Members' page".
A club points `www.<domain>` by CNAME to its site's `<name>.<SITES_DOMAIN>` (the wildcard record leads it to this server) and adds the TXT record the Website page shows; a site of another instance on the same server cannot have an own domain there.\
To test on the demo before prod: `SITES_OWN_DOMAINS=on` in the demo's Environment, a CNAME `www.<a test domain>` -> `<site>.demo.<DOMAIN>` and the TXT record, then "Check DNS"; move it to prod by switching it off there first.\
In development `SITES_DOMAIN` defaults to `localhost`: `http://<name>.localhost:<API_PORT>/api/v1/public/site/` (browsers send `*.localhost` to this machine).

### Azure environment

The `azure` GitHub Environment uses the same names as `azure.yml` lists (`AZURE_CLIENT_ID/TENANT_ID/SUBSCRIPTION_ID`, `POSTGRES_PASSWORD`, …).\
AI (the assistant) is Azure OpenAI in Switzerland only, transcription Azure AI Speech in Switzerland: their keys are repo-level, the budget and prices are Environment variables (`infra/azure/ai-provision.sh github`); they reach the API when `azure.yml` provisions the apps (`azure-deploy` only swaps images, so rerun the apps phase after changing them).\
Environment values override repo-level ones, so existing repo secrets keep working until you move them.

### Releases

Push a `v*` tag to cut a release (`git tag v1.2.0 && git push origin v1.2.0`).\
`build-push` then publishes images tagged `v1.2.0`, without moving `latest`; deploy them by passing that as `image_tag`.\
Every image also records its nearest tag (`git describe`, so `v1.2.0-3-g97d21cd` for a later commit on main), commit and commit date, which the app shows under the user menu's **Information** (web and API separately, since they are deployed as separate images).\
Images built before any tag exists show as untagged; host builds as local.

### Azure Container Apps

The apps run as Container Apps in a plain Consumption environment (no custom VNet, which would add an always-on load balancer): `worktime3-auth` (Keycloak), `worktime3-api`, `worktime3-web`, plus the `worktime3-migrate`, `worktime3-seed` and `worktime3-dbtools` jobs.\
Postgres is an Azure Database for PostgreSQL Flexible Server (Burstable B1ms, public endpoint open only to Azure services, TLS required, `citext`/`uuid-ossp` allowlisted via `azure.extensions`).\
`build-push` publishes the Azure-only `migrate`, `seed`, `dbtools` and `web-azure` images; `web-azure` has the API hostname baked in from the repo variable `AZURE_API_URL` (the single sign-on comes from the API).\
The repository variable `AZURE_GITHUB_GENERATION_ENABLED` defaults to enabled; set it to `no` to skip these images on normal pushes, while the VPS `api` and `web` images still build.\
To build Azure images while that variable is `no`, manually dispatch `build-push` with `include_azure_images=true` and an `image_tag` you intend to deploy; this also republishes `api` and `web` under that tag.

First deploy, from Git Bash with the Azure CLI logged into the target tenant:

```sh
cp infra/azure/env.example.azure.cfg infra/azure/.env.azure   # fill in
bash infra/azure/provision.sh base     # network, Postgres, storage, environment; prints gh commands
#   set the printed repo variables, then run build-push and wait for it
#   if AZURE_GITHUB_GENERATION_ENABLED=no, dispatch build-push with include_azure_images=true
bash infra/azure/provision.sh apps     # migrations, keycloak, api, web
bash infra/azure/provision.sh seed     # optional demo data, fresh database only
bash infra/azure/provision.sh github   # deploy identity; prints gh secret commands
bash infra/azure/provision.sh secrets  # copies .env.azure to the secrets the azure-* workflows read
```

After that, `azure-deploy` (manual) runs migrations and rolls api/web to an image tag.\
Backups are Flexible Server's built-in daily ones (7 days).

Day-to-day operations are `provision.sh` phases.\
Run them from the Actions tab with the single `azure` workflow: pick an action from the dropdown.\
They run from `main` only, which is the one ref the deploy identity trusts.\
A code rollout is the separate `azure-deploy` workflow.

| Action | What it does |
|---|---|
| `freeze` | Stops the apps and Postgres. Storage is still billed, and Azure restarts a stopped server after 7 days, so re-run it before then. |
| `unfreeze` | Starts Postgres and the apps. |
| `deepfreeze` | Stops the apps, dumps the database to the `db-dumps` blob container, then deletes the Postgres server. The server is kept if the dump fails. |
| `deepunfreeze` | Recreates the server, restores the newest dump, starts the apps. |
| `dropdb` | Stops the apps and deletes the server with no dump. All data is lost; you must type the server name in `confirm`. |
| `initdb` | Creates an empty server, runs migrations, starts the apps. Refuses if a server exists. The `seed` checkbox also loads the demo data. |
| `seed` | Loads the demo data, fresh database only. |
| `apps` | Re-applies the app specs after a config or secret change. |

`base` and `github` have no workflow: they need more rights than the deploy identity has.\
`azure-deploy` needs a running database, so unfreeze first.

To reach the database from a laptop (psql, DBeaver, ...), open the firewall for your IP while you need it, and close it again afterwards:

```sh
az postgres flexible-server firewall-rule create -g <rg> -n <server> -r laptop \
  --start-ip-address <your ip> --end-ip-address <your ip>
az postgres flexible-server firewall-rule delete -g <rg> -n <server> -r laptop --yes
```

Connect to `<server>.postgres.database.azure.com` as `worktime` with `POSTGRES_PASSWORD` and `sslmode=require`.
