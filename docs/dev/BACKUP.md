# Backup and restore of an organization

Decided on 2026-12-15 (replacing the concept of 2026-12-13, whose organization's own backup file is dropped): every organization is backed up on its own every hour, and it takes single things back from such a backup itself.\
The backup is built (step 1 below, docs/OPERATIONS.md "Backups"), and so are loading it and the copy of one organization (step 2, "A copy of one organization"); taking things back in the app is not yet.\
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

## Taking things back (to be built)

- An owner loads a backup's time (a new permission, first the owner's) under the organization's settings; a job restores it into a database beside the instance's (`backup.sh` `orgload`, `restore_org_into`: the schema and rows, the foreign keys pointing outside the organization `NOT VALID`), migrates it to today's version (the changesets only append, so the backup's own state migrates like any instance) and keeps it 7 days or until the organization is done.
- The app lists the things of that time by kind (project, a person's times of a period, list, flow, customer, news, library page, document; a module's through `ApiPlugin.restore`, which names a thing and its parts), each marked missing today, changed since or unchanged, read only and with today's permissions.
- Taking one back, with a preview of its parts and of what cannot come (a person who is gone, a locked period, a tombstone): missing today, it comes back with its old ids, so its history and references fit again; still there, it comes as a copy with new ids; nothing is ever overwritten.\
  One transaction as `app_tenant`, noted "from the backup of …"; the audit log holds the kind and the count only.\
  Only who may create each thing in it may take it back (HR data HR, a person's times who may edit them).
- Tombstones: every organization keeps the ids of what had to be deleted (a person erased on request, a record a module purged, a case past its keeping time), and taking back leaves them out.
- For searching when it is not clear what is lost: a copy of the instance holding only this organization (built: `instance:copy org`, docs/OPERATIONS.md "A copy of one organization"), signed in through a ticket from the instance (so SSO accounts too), its passwords and SSO links removed, emptied after its days (7 by default).\
  Its owners open it for now; changes there are lost (it is not read only yet).

## Steps

1. The organization's backup, hourly, its retention and its restore check (built: `backup.sh` `orgs` / `orgverify`, `backup.yml`, CI "Organization backups restore").
2. Loading a backup beside the instance (built: `backup.yml` `orgload`), and the copy of one organization (built: `instance:copy keys / org / close`, the ticket `backup-copy.ts`).
3. "Take back from a backup" in the core, the tombstones, and the core's things.
4. The modules' things (`ApiPlugin.restore`): cases with their vault objects, HR, sales, club, then the others.
5. The terms, the data processing agreement and the app's help.
