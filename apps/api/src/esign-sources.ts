import type { Db } from './db.service';

/** The core's own records that can be signed (EsignController's personnel route); every other kind is a module's. */
export const CORE_ESIGN_SOURCE = 'personnel_documents';

/**
 * A module's records that can be sent for an electronic signature (ApiPlugin.esignSources), e.g. `cases.assessments`.
 * The module makes the PDF and calls `EsignService.initiateSigning` itself (its own route, its own checks); the core
 * keeps the request, follows the provider and asks the module here instead of reading its tables (docs/PLUGINS.md).
 */
export interface EsignSource {
  /** `<module>.<kind>`, stored as `esign_requests.source_table`; its prefix is the plugin's id. */
  kind: string;
  /** The module that must be on in the organization; none = always. */
  module?: string;
  /**
   * Whether the person may see the record's signature requests (sync them, fetch the signed PDF); null when the
   * organization has no such record. Starting one is the module's own route, with its own checks.
   */
  access: (db: Db, q: { orgId: string; objectId: string; userId: string }) => Promise<boolean | null>;
  /**
   * Whether the record is end-to-end encrypted: then the signed PDF is never stored on the server (the browser fetches
   * it through the server and keeps it sealed), and the module gives the request a title that says nothing of it.
   */
  endToEnd: (db: Db, q: { orgId: string; objectId: string }) => Promise<boolean>;
  /** Once the provider reports it signed (e.g. the record's status). Errors are logged, never fail the request. */
  onSigned?: (db: Db, q: { orgId: string; objectId: string }) => Promise<void>;
}

const SOURCES = new Map<string, EsignSource>();

export function registerEsignSource(source: EsignSource): void {
  if (!/^[a-z][a-z0-9]*\.[a-z][a-z0-9_]*$/.test(source.kind)) throw new Error(`e-signature source ${source.kind} must be <module>.<kind>`);
  if (SOURCES.has(source.kind)) throw new Error(`e-signature source ${source.kind} is registered twice`);
  SOURCES.set(source.kind, source);
}

export function esignSource(kind: string): EsignSource | undefined {
  return SOURCES.get(kind);
}

/** Whether requests of this kind may exist: the core's own or a registered module's. */
export function isEsignSourceKind(kind: unknown): kind is string {
  return typeof kind === 'string' && (kind === CORE_ESIGN_SOURCE || SOURCES.has(kind));
}

/** For tests: forgets the registered sources. */
export function clearEsignSources(): void {
  SOURCES.clear();
}
