// The organization's kind (organizations.settings.kind: company or club, Organization settings -> Modules). App.tsx
// loads it when the organization changes (GET organizations/:id/kind); the modules page sets it. A club calls its
// people members: a text that names them has a variant `<key>.club` (e.g. nav.users.club "Mitglieder"), which
// `kindKeyOf` picks for a club.
import { useSyncExternalStore } from 'react';
import { parseKind, type OrganizationKind } from '@worktime3/shared/modules';
import { DICTIONARIES } from './dictionaries';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

let kind: OrganizationKind = 'company';
const listeners = new Set<() => void>();

export function setOrgKind(next: OrganizationKind) {
  if (next === kind) return;
  kind = next;
  for (const l of listeners) l();
}

export function useOrgKind(): OrganizationKind {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => kind);
}

/** The organization's kind from the API (every member may read it); a company when it cannot be read. */
export async function loadOrgKind(orgId: string, authHeaders: () => Promise<Record<string, string>>): Promise<void> {
  try {
    const res = await fetch(`${API}/organizations/${orgId}/kind`, { headers: await authHeaders() });
    const data = await res.json().catch(() => null);
    setOrgKind(parseKind(data?.kind));
  } catch {
    setOrgKind('company');
  }
}

/** A key with the club's variant (`<key>.club`), where a club has one and the English dictionary knows it. */
export function kindKeyOf(key: string, k: OrganizationKind = kind): string {
  return k === 'club' && `${key}.club` in DICTIONARIES.en ? `${key}.club` : key;
}
