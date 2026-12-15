import { useRef, useState } from 'react';
import { Alert, Box, Chip, LinearProgress, Stack, TextField, Typography } from '@mui/material';
import { Button } from './Button';
import { useI18n } from './i18n';
import { useApi } from './useApi';
import { errorText } from './errorText';
import { formatLocaleDateTime } from './localeFormat';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';
const MIN_PASSPHRASE = 12;

interface MoveSummary {
  organization: string;
  exportedAt: string;
  users: { existing: number; created: number; invited: number; elsewhere: number };
  /** Older files lack it. */
  basicdata?: { taken: number; left: number };
  staticData?: { taken: number; left: number };
  roles: { mapped: number; created: number; missing: string[] };
  teams: number;
  documents: number;
  modules: { id: string; rows: number }[];
  notMoved: string[];
}

type Answer = { ok?: boolean; error?: string; ref?: string; applied?: boolean; summary?: MoveSummary; modules?: string[]; module?: string; table?: string; columns?: string[] };

/** The file name the API sends (Content-Disposition), else a plain one. */
function fileNameOf(header: string | null): string {
  const m = header?.match(/filename\*=UTF-8''([^;]+)/);
  return m ? decodeURIComponent(m[1]) : 'organization.orgmove';
}

/**
 * Organization settings -> Move (docs/dev/FEATURES.md "Moving an organization"): owners export the organization into a
 * file encrypted with a passphrase, and import such a file here (checked first, then imported).
 */
export function MoveSettings({ orgId, authHeaders }: { orgId: string; authHeaders: () => Promise<Record<string, string>> }) {
  const { t, locale } = useI18n();
  const { data } = useApi<{ owner: boolean; modules: { id: string; moves: boolean }[] }>(`${API}/organizations/${orgId}/move`, authHeaders);
  const [passphrase, setPassphrase] = useState('');
  const [repeat, setRepeat] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<Answer | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [importPassphrase, setImportPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const input = useRef<HTMLInputElement>(null);

  if (!data) return <LinearProgress />;
  if (!data.owner) return <Alert severity="info">{t('move.ownerOnly')}</Alert>;
  const caption = (id: string) => t(`modules.${id}`);
  const moving = data.modules.filter((m) => m.moves).map((m) => caption(m.id));
  const staying = data.modules.filter((m) => !m.moves).map((m) => caption(m.id));
  const differs = repeat.length > 0 && repeat !== passphrase;

  async function exportFile() {
    setExporting(true);
    setExportError(null);
    try {
      const res = await fetch(`${API}/organizations/${orgId}/move/export`, {
        method: 'POST',
        headers: { ...(await authHeaders()), 'Content-Type': 'application/json' },
        body: JSON.stringify({ passphrase }),
      });
      if ((res.headers.get('Content-Type') ?? '').includes('application/json') || !res.ok) {
        setExportError(await res.json().catch(() => ({ ok: false, error: `http-${res.status}` })));
        return;
      }
      const href = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = href;
      a.download = fileNameOf(res.headers.get('Content-Disposition'));
      a.click();
      setTimeout(() => URL.revokeObjectURL(href), 10_000);
      setPassphrase('');
      setRepeat('');
    } catch {
      setExportError({ ok: false, error: 'cannot-reach-api' });
    } finally {
      setExporting(false);
    }
  }

  async function send(apply: boolean) {
    if (!file) return;
    if (apply && !window.confirm(t('move.confirm'))) return;
    setBusy(true);
    const form = new FormData();
    form.append('passphrase', importPassphrase);
    form.append('apply', apply ? '1' : '0');
    form.append('file', file);
    try {
      const res = await fetch(`${API}/organizations/${orgId}/move/import`, { method: 'POST', headers: await authHeaders(), body: form });
      setAnswer(await res.json().catch(() => ({ ok: false, error: res.status === 413 ? 'file-too-large' : `http-${res.status}` })));
    } catch {
      setAnswer({ ok: false, error: 'cannot-reach-api' });
    } finally {
      setBusy(false);
    }
  }

  const s = answer?.ok ? answer.summary : undefined;
  const details = answer && !answer.ok ? [answer.modules?.map(caption).join(', '), answer.module && answer.table ? `${caption(answer.module)}: ${answer.table}` : null, answer.columns?.join(', ')].filter(Boolean).join(' · ') : '';

  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <Typography variant="body2" color="text.secondary">{t('move.intro')}</Typography>
      <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
        {moving.map((m) => <Chip key={m} size="small" color="success" variant="outlined" label={m} />)}
        {staying.map((m) => <Chip key={m} size="small" variant="outlined" label={m} />)}
      </Stack>
      <Typography variant="body2">{t('move.modules', { moving: moving.join(', ') || '–', staying: staying.join(', ') || '–' })}</Typography>
      <Typography variant="body2" color="text.secondary">{t('move.coreParts')}</Typography>

      <Typography variant="subtitle2">{t('move.exportTitle')}</Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'flex-start' }}>
        <TextField type="password" size="small" label={t('move.passphrase')} value={passphrase} onChange={(e) => setPassphrase(e.target.value)} autoComplete="new-password" />
        <TextField type="password" size="small" label={t('move.passphraseRepeat')} value={repeat} onChange={(e) => setRepeat(e.target.value)} autoComplete="new-password"
          error={differs} helperText={differs ? t('move.passphraseDiffers') : ' '} />
        <Button variant="contained" onClick={exportFile} disabled={exporting || passphrase.length < MIN_PASSPHRASE || repeat !== passphrase}>{t('move.export')}</Button>
      </Stack>
      {exporting && <LinearProgress />}
      {exportError && <Alert severity="error">{errorText(t, exportError)}</Alert>}

      <Typography variant="subtitle2">{t('move.importTitle')}</Typography>
      <Typography variant="body2" color="text.secondary">{t('move.importIntro')}</Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
        <input ref={input} type="file" accept=".orgmove" hidden onChange={(e) => { setFile(e.target.files?.[0] ?? null); setAnswer(null); }} />
        <Button variant="outlined" onClick={() => input.current?.click()}>{t('move.choose')}</Button>
        <Typography variant="body2" sx={{ minWidth: 120 }}>{file?.name ?? ''}</Typography>
        <TextField type="password" size="small" label={t('move.passphrase')} value={importPassphrase} onChange={(e) => { setImportPassphrase(e.target.value); setAnswer(null); }} autoComplete="off" />
        <Button variant="outlined" onClick={() => send(false)} disabled={busy || !file || importPassphrase.length < MIN_PASSPHRASE}>{t('move.review')}</Button>
      </Stack>
      {busy && <LinearProgress />}
      {answer && !answer.ok && <Alert severity="error">{errorText(t, answer)}{details ? ` (${details})` : ''}</Alert>}
      {s && (
        <Alert severity={answer?.applied ? 'success' : 'info'}>
          <Typography variant="body2" sx={{ fontWeight: 500 }}>{t('move.from', { organization: s.organization, date: formatLocaleDateTime(s.exportedAt, locale) })}</Typography>
          <Typography variant="body2">{t('move.sumUsers', { created: s.users.created, existing: s.users.existing, elsewhere: s.users.elsewhere, invited: s.users.invited })}</Typography>
          {!!s.basicdata?.taken && <Typography variant="body2">{t('move.sumBasicdata', { count: s.basicdata.taken })}</Typography>}
          {!!s.basicdata?.left && <Typography variant="body2">{t('move.sumBasicdataLeft', { count: s.basicdata.left })}</Typography>}
          {!!s.staticData?.taken && <Typography variant="body2">{t('move.sumStaticData', { count: s.staticData.taken })}</Typography>}
          {!!s.staticData?.left && <Typography variant="body2">{t('move.sumStaticDataLeft', { count: s.staticData.left })}</Typography>}
          <Typography variant="body2">{t('move.sumRoles', { mapped: s.roles.mapped, created: s.roles.created })}</Typography>
          {s.roles.missing.length > 0 && <Typography variant="body2">{t('move.sumRolesMissing', { list: s.roles.missing.join(', ') })}</Typography>}
          <Typography variant="body2">{t('move.sumData', { teams: s.teams, documents: s.documents, modules: s.modules.map((m) => `${caption(m.id)} (${m.rows})`).join(', ') || '–' })}</Typography>
          {s.notMoved.length > 0 && <Typography variant="body2">{t('move.sumNotMoved', { list: s.notMoved.map(caption).join(', ') })}</Typography>}
          {answer?.applied
            ? <Typography variant="body2" sx={{ mt: 1 }}>{t('move.done')}</Typography>
            : <Box sx={{ mt: 1 }}><Button variant="contained" onClick={() => send(true)} disabled={busy}>{t('move.import')}</Button></Box>}
        </Alert>
      )}
    </Box>
  );
}
