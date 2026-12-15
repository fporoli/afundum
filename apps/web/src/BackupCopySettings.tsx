import { useState } from 'react';
import { Alert, LinearProgress, Stack, Typography } from '@mui/material';
import { Button } from './Button';
import { useI18n } from './i18n';
import { useApi } from './useApi';
import { errorText } from './errorText';
import { formatLocaleDateTime } from './localeFormat';
import { stampToIso } from './backupCopy';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

/**
 * Organization settings -> Copy for looking things up (docs/dev/BACKUP.md): when the operator has opened a copy of
 * this organization from a backup, its owners open it in a new tab, signed in there through a ticket.
 */
export function BackupCopySettings({ orgId, authHeaders }: { orgId: string; authHeaders: () => Promise<Record<string, string>> }) {
  const { t, locale } = useI18n();
  const { data } = useApi<{ owner: boolean; configured: boolean; open: boolean; stamp?: string; until?: string }>(`${API}/organizations/${orgId}/backup-copy`, authHeaders);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ error?: string; ref?: string } | null>(null);

  if (!data) return <LinearProgress />;
  if (!data.owner) return <Alert severity="info">{t('backupCopy.ownerOnly')}</Alert>;
  const stamp = stampToIso(data.stamp);

  async function openCopy() {
    setBusy(true);
    setError(null);
    // Opened now, while the click counts, else the browser blocks it; the link follows.
    const tab = window.open('about:blank', '_blank');
    try {
      const res = await fetch(`${API}/organizations/${orgId}/backup-copy/ticket`, { method: 'POST', headers: await authHeaders() });
      const answer = (await res.json()) as { ok?: boolean; url?: string; error?: string; ref?: string };
      if (answer.ok && answer.url && tab) {
        tab.opener = null;
        tab.location.href = answer.url;
      } else {
        tab?.close();
        setError(answer.ok ? { error: 'popup-blocked' } : answer);
      }
    } catch {
      tab?.close();
      setError({});
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack spacing={1.5}>
      <Typography variant="body2">{t('backupCopy.intro')}</Typography>
      {data.open && stamp && data.until ? (
        <>
          <Alert severity="success">{t('backupCopy.isOpen', { stamp: formatLocaleDateTime(stamp, locale), until: formatLocaleDateTime(data.until, locale) })}</Alert>
          <div><Button onClick={() => void openCopy()} disabled={busy}>{t('backupCopy.open')}</Button></div>
        </>
      ) : (
        <Alert severity="info">{t(data.configured ? 'backupCopy.none' : 'backupCopy.notOffered')}</Alert>
      )}
      {error && <Alert severity="error">{errorText(t, error)}</Alert>}
    </Stack>
  );
}
