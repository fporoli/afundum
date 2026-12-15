# Backup and restore of an organization

Decided on 2026-12-15 (replacing the concept of 2026-12-13, whose organization's own backup file is dropped): every organization is backed up on its own every hour, and it takes single things back from such a backup itself.\
The backup is built (step 1 below, docs/OPERATIONS.md "Backups"), and so are loading it and the copy of one organization (step 2, "A copy of one organization") and taking the core's things back in the app (step 3); the modules' things are not yet.\
The instance's backups stay as they are, for the loss of a server.

## Scenarios

- **A. The server is lost** (crash, the database cannot be restored): the whole instance comes back from the instance's backups, with "Moving an instance to another server" in docs/OPERATIONS.md: a new server, `VPS_HOST` pointed at it, a deploy of the tag that ran, `backup.yml` `restore` of the newest backup from the storage, the new server's address in the Key Vault's firewall, DNS switched.\
  Everything comes back, end-to-end data included (ciphertext and wrapped keys); what was entered after the newest backup is lost, at most an hour.\
  The operator's alone; the organizations do nothing.
- **B. Something of one organization is lost or damaged** (deleted by mistake, or malware used a member's account): first contain it (the accounts locked, passwords reset, sessions ended with `forgetSessions`), then find from the audit log and the history when it began, then take back what is needed from the organization's backup of before.\
  The organization does this itself; the operator guarantees that the backups are there and can be loaded.

## Who answers for what

- The operator: the backups (hourly, each organization's and the instance's, kept 48 hours, then 7 days, 4 weeks, 12 months), that a backup can be loaded within the time the terms name, and scenario A.
- The organization: noticing what is lost, choosing the time, choosing what comes back and checking it, deleting a damaged version that is still there, and keeping its own keys: what is encrypted end to end comes back only as ciphertext, readable with the keys its members hold.
- In the product's terms and its data processing agreement, with the time to load a backup and its price (open).

## The line

- In an organization's backup: its rows of every table with Row-Level Security, as `app_tenant` with its `app.org_id` sees them (docs/dev/ACCESS.md), so every module's tables come along without code of the module; its row of `organizations` and its history (`versions`, until 175 gives it RLS); its documents, encrypted at rest as they are; the sealed values sealed as they are (they open only on this installation, with its Key Vault).
- In it as ciphertext: whatever is encrypted end to end, the modules' vault objects (a case's file, transcript and assessment, a note somebody encrypted) and the confidential documents, with their wrapped keys and the groups' sealed keys.\
  The operator cannot read them; they open again only for those who hold the keys then (every read checks again, docs/VAULT.md).
- Never taken back from it: logins, passwords, two-step secrets, sessions, tokens, personal links and roles (accounts are today's), issued invoices, and what had to be deleted (tombstones, below).
- Never in it: other organizations' rows, and the tables without RLS that are no organization's (`newsletter_subscribers`, `instance_settings`).

## Taking things back

- The operator loads one of the organization's backups beside the instance's database on its owners' request (`backup.yml` `orgload` with `organization`, `backup` and `days`: `backup.sh` `orgload`, `restore_org_into`, the schema and rows with the foreign keys pointing outside the organization `NOT VALID`, migrated to today's version, as `worktime_org_<the id's first 8>` with the comment `org-backup <organization> <stamp> until <time>`); the hourly backup drops it when its time is up (7 days by default), `orgclose` at once.\
  The API reads it only through that comment, with `DATABASE_URL`'s credentials, in a read-only transaction as `app_tenant` with the organization's `app.org_id`: Row-Level Security shows it the organization's rows only, and it never gets the backups' key.
- Organization settings, "Take back from a backup" (`BackupRestoreSettings.tsx`, `GET/POST organizations/:orgId/backup-restore[/:kind[/preview]]`, `backup-restore.controller.ts`, `backup-restore.service.ts`, pure parts in `backup-restore.ts`): the loaded backup's time, and its things of a kind (projects, customers, lists, news), each marked missing today, changed since or unchanged.\
  Its owners only, for now (`isOrgOwner`, as the copy of one organization); a permission of its own comes with the modules' things.
- What comes with a thing: its row and the rows its deletion took along (the references `ON DELETE CASCADE` into it, followed down: a project's subprojects, teams, periods and blocks, a customer's contacts, documents and notes, a list's entries, interests and counts), and the links its deletion cleared (`ON DELETE SET NULL`: the project times, expenses and notes of a project, the projects of a customer), as the database's own references describe them, so a new table with such a reference comes along by itself.\
  Left out: who read a post and the newsletters sent (`news_post_reads`, `newsletter_deliveries`), a flow's reminders (`notifications`), and the modules' tables (step 4).
- A preview first (`preview`, nothing written): per table the rows that come back and those already there, and the links set again.\
  Then one transaction as `app_tenant` for the organization (`DbService.withOrg`, so RLS checks every row written): the missing rows with their old ids, parents first (`INSERT … SELECT … FROM jsonb_populate_recordset … ON CONFLICT DO NOTHING`, a savepoint per table and then per row, three passes for what refers to rows of the same restore); a row whose nullable reference points to something gone since (a customer, a person no longer here) comes back without it, one whose required reference is gone does not (counted, "could not come back"); then the cleared links, only where they are still empty today and the row they name is there.\
  Nothing that is there today is changed, overwritten or copied: a thing still there brings back only what of it is missing (a list's deleted entries); taking the same back again writes nothing.
- Locked periods are not checked: what comes back are the periods themselves and the links of times that were inside them then, so the lock and the times fit again as they were.
- The history gets an `insert` of each thing taken back (`VersionsService`), the audit log `backup.restore` with the kind and the counts only.
- Tombstones (`backup_tombstones`, 194: organization, `schema.table`, row id, `erased_on`): what erases a row for good (a person's data deleted on request, a dossier purged after its time) writes its id there, and taking things back leaves those rows out; the writers come with the modules' things (step 4).
- For searching when it is not clear what is lost: a copy of the instance holding only this organization (`instance:copy org`, docs/OPERATIONS.md "A copy of one organization"), signed in through a ticket from the instance (so SSO accounts too), its passwords and SSO links removed, emptied after its days (7 by default).\
  Its owners open it for now; changes there are lost (it is not read only yet).

## Steps

1. The organization's backup, hourly, its retention and its restore check (built: `backup.sh` `orgs` / `orgverify`, `backup.yml`, CI "Organization backups restore").
2. Loading a backup beside the instance (built: `backup.yml` `orgload`), and the copy of one organization (built: `instance:copy keys / org / close`, the ticket `backup-copy.ts`).
3. "Take back from a backup" in the core, the tombstones, and the core's things (built: projects, customers, lists, news).
4. The modules' things (`ApiPlugin.restore`, which names a thing and its parts, and the modules' tables hanging on the core's things): cases with their vault objects, HR, sales, club, then the others; the core's flows and a person's times of a period with them (they need today's permissions per person, not the owner's); the tombstones' writers; a permission of its own.
5. The terms, the data processing agreement and the app's help.
