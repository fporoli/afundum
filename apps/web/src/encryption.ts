/**
 * What is encrypted how (docs/VAULT.md "What is encrypted how"): the overview under Organization settings lists the
 * core's entries and the plugins' (`encryptedFields` in the web plugin contract), those of modules that are on.
 * - `sealed`: encrypted at rest with the organization's key; the server opens it after the access check, since it
 *   reads it itself (a PDF, the AI, a mail login).
 * - `e2e`: end to end: encrypted in the browser, only those holding its key read it, never the server.
 * - `sealedOrE2e`: sealed, or end to end when chosen (an upload marked confidential, a case's level).
 */
export type EncryptionLevel = 'sealed' | 'e2e' | 'sealedOrE2e';

export interface EncryptedField {
  /** Unique, e.g. `core.permitNote`, `hr.reviews`. */
  id: string;
  /** The module it belongs to (shown only while that is on); the core's have none. */
  module?: string;
  level: EncryptionLevel;
  /** Text keys: what it is, and why it is encrypted this way. */
  label: string;
  why: string;
}

export const CORE_ENCRYPTED_FIELDS: readonly EncryptedField[] = [
  { id: 'core.documents', level: 'sealed', label: 'encryption.core.documents', why: 'encryption.core.documents.why' },
  { id: 'core.doctorsNote', level: 'sealedOrE2e', label: 'encryption.core.doctorsNote', why: 'encryption.core.upload.why' },
  { id: 'core.personnelUpload', level: 'sealedOrE2e', label: 'encryption.core.personnelUpload', why: 'encryption.core.upload.why' },
  { id: 'core.permitNote', level: 'sealed', label: 'encryption.core.permitNote', why: 'encryption.core.permitNote.why' },
  { id: 'core.aiKey', level: 'sealed', label: 'encryption.core.aiKey', why: 'encryption.core.secret.why' },
  { id: 'core.esignKey', level: 'sealed', label: 'encryption.core.esignKey', why: 'encryption.core.secret.why' },
];

/** The entries shown: the core's, and those of the modules that are on (`on`; null while unknown: all). */
export function shownEncryptedFields(all: readonly EncryptedField[], on: ReadonlySet<string> | null): EncryptedField[] {
  return all.filter((f) => !f.module || !on || on.has(f.module));
}

/** The modules on: each one's switch, else its default (`GET organizations/:orgId/modules`). */
export function modulesOn(catalogue: readonly { id: string; defaultEnabled: boolean }[], modules: Readonly<Record<string, boolean>>): Set<string> {
  return new Set(catalogue.filter((m) => modules[m.id] ?? m.defaultEnabled).map((m) => m.id));
}
