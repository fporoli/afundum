# Vault: end-to-end encryption in the core

The vault encrypts a module's records in the browser, so the server stores only ciphertext, public keys and wrapped keys.\
It serves any module that declares encrypted objects.\
The server never holds a passphrase, a private key or an object key.

## Keys

```
passphrase --PBKDF2-SHA256 (600 000)--> KEK --AES-GCM--> the person's RSA-OAEP 3072 private key   (vault_user_keys)
object key (random AES-256-GCM, one per encrypted object) --RSA-OAEP, one copy per holder--> vault_object_keys
file key   (random, one per file) --sealed inside its row's envelope
```

- Code: `packages/shared/src/vault.ts` (`@apensum/shared/vault`, WebCrypto only, the same file in browser and Node tests).
- A person has one key pair per account row (`vault_user_keys`, keyed by the user row), so one per organization: since 178 a person in two organizations is two rows, and 178 copied an existing pair to each of them.\
  A lost passphrase cannot be recovered, not even by an administrator; changing it re-seals the same private key, so every object key stays valid.
- An object is `<module>.<kind>` and its id (`notes.note` and the note's id).\
  `vault_object_keys` holds one wrapped copy of its key per holder, with the organization and who granted it.\
  A module's object rows carry the envelope `{v, iv, ct}` (AES-GCM, bound to the row) and blanked plaintext columns.

## Two levels

An object's level is fixed when it is created and never changes (a different level means a new object):

- **Confidential** (end to end): the object's key is wrapped for each holder (`vault_object_keys`); only holders read it, not even the operator, and opening it needs the passphrase.
- **Standard**: the same envelopes, but the server holds the key, sealed with the instance's master key (`DOCUMENTS_KEY`, `vault_object_escrow`, changeset 131, rotated by `db:encrypt-documents -- --rewrap`).\
  Whoever the module lets see the object gets the key from the server (`objects/:kind/:id/keys` answers `standard: true` and the key), without a passphrase; there are no holders to share with or remove.\
  A database dump or backup alone stays unreadable; the operator could read it.\
  Without `DOCUMENTS_KEY` there is no level Standard (`VaultService.standardAvailable`).
- The browser code is the same for both: `objectKeyFor` and `objectKeyFromList` take a Standard key as it comes, `newStandardObjectKey` makes one for a new object.

## Who may hold a key

A plugin declares its objects in `ApiPlugin.vaultObjects`: the kind (its id as prefix), the module that must be on, and `access(db, {orgId, objectId, userId, action})`, which says whether the person may see or edit the object (null: no such object).\
The core's routes (`vault.controller.ts`, `organizations/:orgId/vault/...`) store the keys and enforce the rule:

- `me` (GET, PUT), `me/passphrase` (POST): the caller's own key pair, for any member of the organization.
- `users/:userId`: a member's public key.
- `objects/:kind/:id/keys`: who holds the key and the caller's own copy, empty for someone who may not see the object.
- `objects/:kind/:id/keys/:userId` (PUT): the first key is made by someone who may edit the object, for themselves; after that a holder gives one to a member who may see it and has a key pair, never replacing someone else's.
- `objects/:kind/:id/candidates`: who may be given the key, for a sharing dialog.
- `settings` (GET, PUT): read or update `organizations.settings.vault.idleMinutes`.

Removing a holder replaces the object's key: the module re-seals its own rows and swaps the keys with `VaultService.replaceKeys` in the same transaction.\
A module reads and writes keys only through `VaultService` (plugin contract: `keyRecord`, `holders`, `wrappedFor`, `grant`, `replaceKeys`, `withKeys`, `escrow`, `escrowed`, `standardAvailable`), never the tables (`test/api/plugin-boundaries.test.ts`).

## In the browser

- `apps/web/src/vaultKeyring.ts` (plugin contract): the unlocked private key and object keys live in memory only, gone on reload, on lock, on logout and after the organization's idle minutes without use.
- `VaultControl` (plugin contract), where a module shows encrypted data, shows "Entsperren" while the keys are locked and "Verschlüsselung einrichten" the first time; once unlocked it shows nothing.
- While the keys are unlocked, the header shows a key after the logo (`VaultIndicator.tsx`): its tooltip says in how many minutes they lock themselves, a click offers "Jetzt sperren".
- The user menu's Security (`SecurityDialog.tsx`) shows the two secrets side by side: the password (sign in, changed through a link by e-mail, two-step login) and the encryption passphrase (set up, unlock, lock now, change; the `VaultDialog`).\
  A new passphrase re-seals only the private key, so no object is decrypted or encrypted again, however many there are.\
  Modules still ask for it where it is needed (`VaultControl`'s "Entsperren").
- Organization settings -> End-to-end encryption sets the idle minutes (`organizations.settings.vault.idleMinutes`, 5 to 480, default 30; `GET/PUT organizations/:orgId/vault/settings`, `nav.orgSettings`).

## Modules using it

- Notes (`notes.note`, notes changeset 004): a private note ("Nur für mich, Ende-zu-Ende verschlüsselt") has its author as the only holder; the browser picks the note's id, the page creates it, takes its key (`createObjectKeyFor`) and stores the envelope (`{v, iv, ct}`, bound to the note's id) with `PUT`; the server keeps `text` empty, never shares or mails it, and a deleted note takes its key along (trigger).

Values the server still has to read are not end to end but sealed with the organization's key (docs/dev/ACCESS.md "Sealed fields").

## What is encrypted how

Organization settings -> What is encrypted how (`EncryptionOverview.tsx`, read only) lists what is encrypted, at which level and why: the core's entries (`CORE_ENCRYPTED_FIELDS` in `apps/web/src/encryption.ts`) and the plugins' (`encryptedFields` in the web plugin contract), those of modules that are on.\
The levels: `sealed` (encrypted at rest, the server opens it after the access check because it reads it itself: a PDF, the AI, a mail login), `e2e` (end to end), `sealedOrE2e` (sealed, or end to end when chosen: an upload marked confidential, a case's level).\
A note says what is not encrypted field by field (names, addresses, social security number, IBAN, times, absences, projects: listed, searched or sorted values).\
The forms carry the same marks (`EncryptedFieldMark`): a small grey lock for `sealed`, a lock in the confidential documents' colors for `e2e` (`lock`: the key the caller opens it with, default their own); grey means no key of one's own everywhere.\
A new encrypted value gets its entry and its mark in the same change.

## Confidential documents

A doctor's note on an absence (`Absences.tsx`) or a personnel file upload (`PersonnelDocumentsPanel.tsx`) can be marked "Vertraulich (Ende-zu-Ende verschlüsselt)" when it is uploaded.\
The browser encrypts the file (`confidentialDocuments.ts`, AES-GCM, `DOCUMENT_AAD`) before it leaves, with a fresh key wrapped for the person it is about and for one group key; the server stores the ciphertext and the wrapped keys and can never read it.\
All other documents stay encrypted at rest by the server (docs/dev/FEATURES.md "Documents"), because the server makes or reads them (timesheet PDFs, receipts for the AI, invoices).

```
group key pair (RSA-OAEP 3072, made in the browser of its first member)
access key (AES-256-GCM) --seals--> the group's private key          (vault_groups.sealed_private_key, bound to org and department)
access key --wrapped with each member's public key-->                (vault_group_members)
document key --wrapped with the person's public key-->               (vault_object_keys, object_kind core.document)
document key --wrapped with the group's public key-->                (vault_object_group_keys)
```

- Groups (`vault-groups.service.ts`): one per department, held by its leader and HR, and one for the organization, held by HR only.\
  HR is whoever's `see` on the personnel file (`section.people.documents`) reaches everyone; never a role name, never admin as such.\
  A member who is no longer leader or HR keeps their row but is no longer served it (every read checks again); a key they saved elsewhere would still open what was stored before.
- Who a document is for: a doctor's note the person and their department's group; a personnel file upload the person when it is shared with them, and the department's group when their manager sees it, else the organization's.\
  Who sees a confidential document is fixed when it is encrypted (`confidential-sharing-fixed`).\
  The upload sends the keys (`vault` field); the server takes it only when they are exactly for today's recipients (`keysMatch`, else `recipients-changed`), and refuses while the group does not exist yet (`confidential-unavailable`).
- `documents.key_id` is `e2e:<orgId>:<personId>` (the person when it is for them), `encrypted_key` `e2e`; `DocumentsService.read` refuses such a document, `send` hands the ciphertext out with `X-Document-Encryption: e2e` and `X-Document-Id` (exposed by CORS), and the pages decrypt with `documentBlob`, preview included.\
  Server features that read files (signing, mail) refuse it (`confidential-document`); a deleted document takes its keys along (trigger).
- Hand-overs only a browser can do run after each unlock (`onKeyringUnlocked`, `vault/confidential/pending`): HR's first unlock makes the groups, a member hands a group's access key to a new leader or HR person who has set up encryption, and a document to the person it is about once they have set up theirs.\
  Opening a confidential document while locked opens the unlock dialog (`requestUnlock`, `VaultUnlockPrompt` in the user menu).
- The lists (absences, approvals, the personnel file, Documents) show a lock by the key the caller opens it with (`DocumentLock`, `VaultGroupsService.documentLocks`, `DocumentLockIcon` in `ConfidentialMarks.tsx`): green their own, blue their department's, violet the organization's (HR), grey none (yet).
- Routes (`vault-documents.controller.ts`, `organizations/:orgId/vault/confidential/...`): `recipients` (`person`, `me` for the caller; `forPerson`; `group`), `documents/:id/key` (the caller's copy, or a group's with what opens it), `pending`, `groups` (POST), `groups/:id/members/:userId` (PUT), `documents/:id/keys/:userId` (PUT, the person it is about only).

## Database

Core changeset 130 (`vault_user_keys`, `vault_object_keys`), 131 (`vault_object_escrow`), 161 (`vault_groups`, `vault_group_members`, `vault_object_group_keys`, the documents' trigger).

## Tests

`test/api/vault.test.ts` (who may hold a key, own key pair, idle minutes, the sharing list), `test/api/confidential-documents.test.ts` (person, HR and leader open a confidential document; a group's seal is bound to it; the upload's keys; read and send).
