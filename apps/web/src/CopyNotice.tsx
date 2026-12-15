import { useEffect, useState } from 'react';
import { Alert } from '@mui/material';
import { useI18n } from './i18n';
import { formatLocaleDateTime } from './localeFormat';
import { stampToIso, type CopyInfo } from './backupCopy';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

/** On the copy of one organization (docs/dev/BACKUP.md): which backup it shows, until when, and that changes are lost. */
export function CopyNotice() {
  const { t, locale } = useI18n();
  const [info, setInfo] = useState<CopyInfo | null>(null);
  useEffect(() => {
    let cancelled = false;
    void fetch(`${API}/copy/info`).then((r) => r.json()).then((d: CopyInfo) => { if (!cancelled) setInfo(d); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);
  const stamp = stampToIso(info?.stamp);
  if (!info?.copy || !stamp || !info.until) return null;
  return <Alert severity="warning">{t('backupCopy.banner', { stamp: formatLocaleDateTime(stamp, locale), until: formatLocaleDateTime(info.until, locale) })}</Alert>;
}
