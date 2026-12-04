import type { Db } from './db.service';
import type { DocumentsService } from './documents.service';
import { keysMatch, parseConfidentialKeys, VaultGroupsService, type ConfidentialFor } from './vault-groups.service';

/**
 * A confidential upload (docs/VAULT.md "Confidential documents"): the file came encrypted from the browser, with its
 * key wrapped for each recipient in `body.vault`. The recipients must be exactly whom the rule names today (the person
 * when `forPerson` and set up, and the group), so nobody is left out or slipped in. Returns the document id, or the
 * error to answer.
 */
export async function storeConfidentialUpload(
  db: Db,
  documents: DocumentsService,
  orgId: string,
  callerId: string,
  file: Express.Multer.File,
  body: { vault?: unknown },
  source: { table: string; id: string },
  personId: string,
  rule: ConfidentialFor,
): Promise<string | { ok: false; error: string }> {
  const keys = parseConfidentialKeys(body.vault);
  if (!keys) return { ok: false, error: 'invalid-keys' };
  const recipients = await new VaultGroupsService().recipients(db, orgId, personId, rule);
  if (!recipients.groups.length) return { ok: false, error: 'confidential-unavailable' };
  if (!keysMatch(recipients, keys)) return { ok: false, error: 'recipients-changed' };
  return documents.storeConfidential(db, orgId, callerId, { name: file.originalname, mimeType: file.mimetype, buffer: file.buffer }, source, rule.forPerson ? personId : null, keys);
}
