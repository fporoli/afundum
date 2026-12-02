import { Alert } from '@mui/material';
import { useI18n } from './i18n';
import { useApi } from './useApi';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface ModulesAnswer {
  catalogue: { id: string; caption: string; objects?: string[] }[];
  readOnly?: string[];
  /** A hosted instance's free test: more people than its limit without the `core` license reads only. */
  seats?: { limit: number; active: number; readOnly: boolean } | null;
}

/**
 * Above a page of a licensed module whose license (or trial) ended: everything stays visible, nothing can be changed,
 * until the license is ordered on Organization settings -> Modules (resolveModules / withReadOnlyModules, the API).
 */
export function ReadOnlyModuleNotice({ orgId, object, authHeaders, version }: {
  orgId: string | null;
  /** The current page's permission object (corePages / a plugin's page). */
  object: string | readonly string[] | undefined;
  authHeaders: () => Promise<Record<string, string>>;
  /** Bumped when the organization's modules changed. */
  version: number;
}) {
  const { t } = useI18n();
  const { data } = useApi<ModulesAnswer>(orgId ? `${API}/organizations/${orgId}/modules?v=${version}` : null, authHeaders);
  const objects = object === undefined ? [] : typeof object === 'string' ? [object] : [...object];
  const module = data?.catalogue.find((m) => data.readOnly?.includes(m.id) && m.objects?.some((o) => objects.includes(o)));
  // Over the free test's limit without a license: every page reads only, stamping and one's own time excepted.
  if (data?.seats?.readOnly) return <Alert severity="warning" sx={{ mb: 2 }}>{t('seats.readOnlyNotice', { count: data.seats.active, limit: data.seats.limit })}</Alert>;
  if (!module) return null;
  return <Alert severity="warning" sx={{ mb: 2 }}>{t('modules.readOnly.notice', { module: t(module.caption) })}</Alert>;
}
