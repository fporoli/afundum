# Backup and rollback of an organization

A concept, decided on 2026-12-13 and not built yet: until it is, there is no backup or restore of an organization (CLAUDE.md), only the move to another installation (docs/dev/FEATURES.md "Moving an organization").\
It is about an organization's own copy of its data and going back to it; the instance's backups (docs/OPERATIONS.md "Backups") stay as they are, for the loss of a server.

## Scenarios

- **A. The server is lost** (crash, the database cannot be restored): the whole instance comes back from the instance's backups, with "Moving an instance to another server" in docs/OPERATIONS.md: a new server, `VPS_HOST` pointed at it, a deploy of the tag that ran, `backup.yml` `restore` of the newest backup from the storage, the new server's address in the Key Vault's firewall, DNS switched.\
  Everything comes back, end-to-end data included (ciphertext and wrapped keys), since it is the operator's backup of the instance, not an organization's; what was entered after the newest backup is lost.\
  Not this concept's: it only has to keep working (practised on a scratch environment, a second server ready, the DNS TTL low).
- **B. One organization is damaged** (e.g. malware used a member's account to delete or change data): first contain it (the accounts locked, passwords reset, sessions ended with `forgetSessions`), then find from the audit log and the history when it began, then go back to before it for that organization alone, as a rollback below.\
  Its source is usually the instance's backup from before the damage, not a file of the organization's (it often has none, or an older one): restored into a scratch database (the same version as today, so no replay), the organization exported from there as its backup is, then loaded beside today's.\
  Mostly only part of the data is damaged: then the selective restore (single things taken over from the copy beside) keeps the real work done since, and a whole rollback is the exception.\
  End-to-end data is left out here too, although the instance's backup holds its ciphertext: the line below holds whatever the source.

## The line

What the operator answers for, and what an organization answers for itself, is drawn by what the server reads.

- In the backup: the core's records (work time, absences, flows, history, audit log, news, library, lists, …), the modules' tables a module declares for it (`ApiPlugin.backup`, as `ApiPlugin.move`), the documents encrypted at rest (decrypted into the file, as the move does) and the sealed values (opened, as the move does).
- In the backup as ciphertext: the confidential documents (docs/VAULT.md "Confidential documents": doctor's notes, personnel file uploads), with their wrapped keys and the groups' sealed keys.\
  The operator still cannot read them; HR opens them again after a restore.\
  A personnel file is kept for years and is the organization's duty, not the person's: that is why these come along.
- Never in it: a module's vault objects (docs/VAULT.md), whatever their level, Standard included although the server holds its key, and whatever else is encrypted end to end (a note somebody encrypted, a case's file, transcript or assessment).\
  They are the people's and the organization's to keep: they export them (e.g. a case module's case export, built in the browser) before they archive or delete.\
  A module still backs up the plain rows others need, e.g. for a case its id, reference number, customer, subproject, status, dates and booked time and expenses (accounting, projects); never its subject.
- Never in it either: logins, passwords, two-step secrets, sessions, tokens and personal links.
- The organization accepts the line when it takes such a module, and in the terms: what is encrypted end to end cannot be restored from its backup or by a rollback.\
  The instance's own backups are not affected: after the loss of a server they bring back the whole instance, ciphertext included, and age out (docs/OPERATIONS.md "Backups"), which is what a module's purge relies on ("once backups age out").

## Backup

- Organization settings, beside the move; for an owner whose roles reach all of each module's data (`reachesAll`, as for the move), in the audit log with counts only.
- The file is the move's (`org-move.ts`: a passphrase of at least 12 characters, AES-256-GCM, never stored), extended by the core's records above and the confidential documents' ciphertext.
- Its manifest names the build it comes from (the commit of the image) and the changesets applied, core and modules, so a later version knows what it holds.
- The organization keeps the file where it likes; the operator keeps no copy.

## Rollback

A service of the operator, on request, not a button: the organization's state of a backup in place of today's.

- The source: the organization's own file, or the instance's backup of a given time (scenario B), from which the organization is first exported in a scratch database.
- Into a new organization beside today's, never over it: the owner checks it, then the two swap (name, slug, the links that name the organization), and today's stays aside for 30 days before it is deleted, so a rollback can itself be undone.
- An older file is brought up to today's version by replaying, never by converting formats: a scratch database and the image of the file's build (`ghcr.io/.../api:sha-…`) import it, the migrations of today's build run over it (the same changesets every instance went through, data migrations included), today's image exports it again, and the scratch database is dropped.\
  It runs on a separate machine as a job, not on the instance; the images are kept long enough for it (how long is still to be decided), and a file whose image is gone is refused.
- People: accounts, logins, two-step login and sessions are today's, never the file's; roles come from the file, and the owner sees where they differ from today and confirms them before the swap.
- What had to be deleted since stays deleted: every organization keeps tombstones, ids only (a person erased on request, a record a module purged), and the import leaves them out.
- Confidential documents: their keys are only ever served to today's holders (every read checks again, docs/VAULT.md), and after the swap each group's keys are replaced at the next unlock of one of its members (a hand-over in the browser, as `onKeyringUnlocked` does), so a key somebody kept from before opens nothing new.
- Selective restore: the copy loaded beside today's organization as above, and only single things taken over (a deleted project, a person's entries, what malware changed), which keeps the work done since; for damage (scenario B) and mistakes it is the usual way, a whole rollback the exception.

## Steps

1. A module's case export (the case module's, in the browser), offered on the case and before archiving.
2. The backup (the move's file extended; `ApiPlugin.backup`; the build in the manifest).
3. What the organization accepts: on taking a module with end-to-end data, and in the terms (the product's).
4. Tombstones.
5. The organization's copy beside today's from either source (its file with the replay, or the instance's backup), the selective restore from it, and the whole rollback (the swap, the role check, the group keys).
