// The copy of one organization (docs/dev/BACKUP.md, the API's backup-copy.ts): what the web needs of it.

/** What `copy/info` answers on an instance. */
export interface CopyInfo {
  copy: boolean;
  organizationId?: string;
  stamp?: string;
  until?: string;
}

/** A backup's stamp (20261215T100000Z) as an ISO time, else null. */
export function stampToIso(stamp: string | undefined): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(stamp ?? '');
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z` : null;
}

/** The ticket in a link into the copy (`#copy-login=<ticket>`), else null. */
export function copyTicketOf(hash: string): string | null {
  const m = /^#copy-login=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(hash);
  return m ? m[1] : null;
}
