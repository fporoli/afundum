import { useEffect, useRef, useState } from 'react';
import { Box, Paper, Stack, Typography } from '@mui/material';
import { SITE_BACKGROUNDS, siteBackgroundStyle, type SiteBackground } from '@apensum/shared/website';
import { Button } from './Button';
import { DeleteIcon, ImageIcon } from './icons';
import { useI18n } from './i18n';
import { errorText } from './errorText';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

/**
 * The site's background (docs/dev/FEATURES.md "Website", `siteBackgroundStyle`): none (the design's ground), one of the
 * drawn ones in the organization's color, a photo that comes with the sites (`SITE_PHOTOS`, small from the API), or
 * its own picture, each shown as the site draws it behind a small page.
 * The own picture is uploaded at once (`POST website/background`) and removed the same way; the choice is saved with
 * the other settings.
 */
export function BackgroundPicker({ value, onChange, accent, dark, picture, onPicture, base, authHeaders, disabled }: {
  value: SiteBackground | null;
  onChange: (v: SiteBackground | null) => void;
  /** The organization's color (#rrggbb). */
  accent: string;
  /** The design is dark (the drawn grounds go dark too). */
  dark: boolean;
  /** The own picture's document, if there is one. */
  picture: string | null;
  onPicture: (documentId: string | null) => void;
  /** The website's API address (`…/organizations/:orgId/website`); null while the site is not saved yet. */
  base: string | null;
  authHeaders: () => Promise<Record<string, string>>;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pictureUrl = usePicture(base && picture ? `${base}/images/${picture}` : null, authHeaders);

  async function upload(file: File) {
    if (!base) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file, file.name);
      const res = await fetch(`${base}/background`, { method: 'POST', headers: await authHeaders(), body: form });
      const answer = await res.json().catch(() => ({ ok: false, error: `http-${res.status}` }));
      if (!answer?.ok) {
        setError(errorText(t, { error: answer?.error ?? 'unknown' }));
        return;
      }
      onPicture(answer.documentId);
      onChange('picture');
    } catch {
      setError(t('common.cannotReachApi'));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function remove() {
    if (!base) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${base}/background`, { method: 'DELETE', headers: await authHeaders() });
      const answer = await res.json().catch(() => ({ ok: false, error: `http-${res.status}` }));
      if (!answer?.ok) {
        setError(errorText(t, { error: answer?.error ?? 'unknown' }));
        return;
      }
      onPicture(null);
      if (value === 'picture') onChange(null);
    } catch {
      setError(t('common.cannotReachApi'));
    } finally {
      setBusy(false);
    }
  }

  const options: (SiteBackground | null)[] = [null, ...SITE_BACKGROUNDS];
  return (
    <Stack spacing={1}>
      <Typography variant="subtitle2">{t('website.background')}</Typography>
      <Typography variant="body2" color="text.secondary">{t('website.background.hint')}</Typography>
      <Box role="radiogroup" aria-label={t('website.background')} sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', sm: 'repeat(3, 1fr)', md: 'repeat(5, 1fr)' }, gap: 1.5 }}>
        {options.map((kind) => {
          const selected = value === kind;
          const select = () => !disabled && onChange(kind);
          return (
            <Paper key={kind ?? 'none'} variant="outlined" role="radio" aria-checked={selected} tabIndex={0} onClick={select}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(); } }}
              sx={{ p: 0.75, cursor: disabled ? 'default' : 'pointer', borderWidth: 2, borderColor: selected ? 'primary.main' : 'divider', '&:focus-visible': { outline: 2, outlineColor: 'primary.main' } }}>
              <Swatch kind={kind} accent={accent} dark={dark} picture={pictureUrl} />
              <Typography variant="body2" sx={{ mt: 0.75, fontWeight: selected ? 600 : 400 }}>{t(`website.background.${kind ?? 'none'}`)}</Typography>
            </Paper>
          );
        })}
      </Box>
      {value === 'picture' && (
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
          <Button size="small" variant="outlined" startIcon={<ImageIcon />} disabled={disabled || busy || !base} onClick={() => fileRef.current?.click()}>
            {t(picture ? 'website.background.uploadOther' : 'website.background.upload')}
          </Button>
          {picture && (
            <Button size="small" color="error" startIcon={<DeleteIcon />} disabled={disabled || busy} onClick={() => void remove()}>{t('website.background.remove')}</Button>
          )}
          <Typography variant="caption" color="text.secondary">{t(base ? 'website.background.pictureHint' : 'website.background.saveFirst')}</Typography>
        </Stack>
      )}
      {error && <Typography variant="body2" color="error">{error}</Typography>}
    </Stack>
  );
}

/** A background behind a small page (header, card with a title and two lines), as the site draws it. */
function Swatch({ kind, accent, dark, picture }: { kind: SiteBackground | null; accent: string; dark: boolean; picture: string | null }) {
  const style = kind ? siteBackgroundStyle(kind, accent, { dark, picture, photoUrl: (p) => `${API}/public/site/_photos/${p}-small.jpg` }) : null;
  const layers = style ? style.layers.filter((l) => l.image !== 'none') : [];
  const ground = style
    ? { backgroundColor: style.color, backgroundImage: layers.map((l) => l.image).join(',') || 'none', backgroundSize: layers.map((l) => l.size).join(','), backgroundPosition: layers.map((l) => l.position).join(','), backgroundRepeat: layers.map((l) => l.repeat).join(',') }
    : { backgroundColor: dark ? '#101317' : '#f1f3f6' };
  const card = dark ? '#1b1f25' : '#fff';
  const line = dark ? '#3a414b' : '#c5ccd3';
  return (
    <Box aria-hidden sx={{ height: 84, borderRadius: 1, overflow: 'hidden', position: 'relative', ...ground }}>
      <Box sx={{ position: 'absolute', left: '16%', right: '16%', top: 12, height: 40, bgcolor: card, borderRadius: '4px', boxShadow: '0 1px 4px rgba(0,0,0,.15)', p: 0.75 }}>
        <Box sx={{ height: 5, width: '55%', bgcolor: accent, borderRadius: 0.5, mb: 0.5 }} />
        <Box sx={{ height: 3, width: '90%', bgcolor: line, borderRadius: 0.5, mb: 0.4 }} />
        <Box sx={{ height: 3, width: '70%', bgcolor: line, borderRadius: 0.5 }} />
      </Box>
    </Box>
  );
}

/** A picture of the site loaded with the caller's credentials, as an address the swatch can draw; null until then. */
function usePicture(url: string | null, authHeaders: () => Promise<Record<string, string>>): string | null {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    setSrc(null);
    if (!url) return;
    let cancelled = false;
    let made: string | null = null;
    void (async () => {
      try {
        const res = await fetch(url, { headers: await authHeaders() });
        if (!res.ok || cancelled) return;
        made = URL.createObjectURL(await res.blob());
        setSrc(made);
      } catch {
        /* the swatch shows the ground */
      }
    })();
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [url, authHeaders]);
  return src;
}
