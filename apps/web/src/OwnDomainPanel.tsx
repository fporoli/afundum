import { useEffect, useState } from 'react';
import { Accordion, AccordionDetails, AccordionSummary, Alert, Box, Chip, Stack, TextField, Typography } from '@mui/material';
import { cleanOwnDomain } from '@apensum/shared/website';
import { Button } from './Button';
import { apiRequest } from './apiRequest';
import { errorText } from './errorText';
import { useI18n } from './i18n';
import { CheckCircleIcon, CloseIcon, ExpandMoreIcon, PublicIcon } from './icons';

/** The site's own domain as the API gives it: the domain, whether it is verified, the two DNS records it needs. */
export interface OwnDomainInfo {
  domain: string;
  verified: boolean;
  cname: { name: string; value: string };
  txt: { name: string; value: string };
}

/** One DNS record to enter at the domain's provider: its kind, name and value, selectable to copy. */
function DnsRecord({ kind, name, value, found }: { kind: string; name: string; value: string; found: boolean | null }) {
  const { t } = useI18n();
  const field = (label: string, v: string) => (
    <TextField size="small" label={label} value={v} fullWidth onFocus={(e) => e.target.select()}
      slotProps={{ htmlInput: { readOnly: true, spellCheck: false, style: { fontFamily: 'monospace', fontSize: 13 } } }} />
  );
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
      <Chip label={kind} size="small" sx={{ minWidth: 64, fontFamily: 'monospace' }} />
      {field(t('website.domain.recordName'), name)}
      {field(t('website.domain.recordValue'), value)}
      {found !== null && (found
        ? <CheckCircleIcon color="success" aria-label={t('website.domain.found')} />
        : <CloseIcon color="error" aria-label={t('website.domain.missing')} />)}
    </Stack>
  );
}

/**
 * The website's own domain (own-domain.ts): `www.` and a domain the club has; two records at its provider (a CNAME to
 * the site, a TXT with a code), then "Check DNS"; once both are found the site answers there.
 */
export function OwnDomainPanel({ base, authHeaders, info, onChanged }: {
  base: string; authHeaders: () => Promise<Record<string, string>>; info: OwnDomainInfo | null; onChanged: () => void;
}) {
  const { t } = useI18n();
  const [domain, setDomain] = useState(info?.domain ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [check, setCheck] = useState<{ txt: boolean; points: boolean; verified: boolean } | null>(null);
  useEffect(() => { setDomain(info?.domain ?? ''); setCheck(null); }, [info?.domain]);
  const cleaned = cleanOwnDomain(domain);

  async function save(value: string) {
    setBusy(true);
    setError(null);
    const answer = await apiRequest(`${base}/domain`, { method: 'PUT', headers: await authHeaders(), body: { domain: value } });
    setBusy(false);
    if (!answer.ok) return setError(errorText(t, answer));
    onChanged();
  }

  async function runCheck() {
    setBusy(true);
    setError(null);
    const answer = await apiRequest<{ txt: boolean; points: boolean; verified: boolean }>(`${base}/domain/check`, { method: 'POST', headers: await authHeaders() });
    setBusy(false);
    if (!answer.ok) return setError(errorText(t, answer));
    setCheck({ txt: answer.data.txt, points: answer.data.points, verified: answer.data.verified });
    if (answer.data.verified && !info?.verified) onChanged();
  }

  return (
    <Accordion variant="outlined" disableGutters defaultExpanded={!!info}>
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <Stack direction="row" spacing={1} alignItems="center">
          <PublicIcon fontSize="small" /><Typography>{t('website.domain.title')}</Typography>
          {info && <Chip size="small" color={info.verified ? 'success' : 'warning'} label={info.verified ? t('website.domain.active') : t('website.domain.pending')} />}
        </Stack>
      </AccordionSummary>
      <AccordionDetails>
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">{t('website.domain.hint')}</Typography>
          {error && <Alert severity="error">{error}</Alert>}
          <Stack direction="row" spacing={1} alignItems="flex-start">
            <TextField size="small" label={t('website.domain.field')} placeholder="www.mein-verein.ch" value={domain} onChange={(e) => setDomain(e.target.value)} sx={{ flex: 1 }}
              error={domain.trim() !== '' && cleaned === null} helperText={domain.trim() !== '' && cleaned === null ? t('errors.website-invalid-domain') : t('website.domain.fieldHint')}
              slotProps={{ htmlInput: { spellCheck: false, inputMode: 'url', maxLength: 253 } }} />
            <Button variant="contained" disabled={busy || cleaned === null || cleaned === (info?.domain ?? '')} onClick={() => void save(cleaned ?? '')}>{t('website.domain.save')}</Button>
            {info && <Button color="error" disabled={busy} onClick={() => void save('')}>{t('website.domain.remove')}</Button>}
          </Stack>
          {info && (
            <Box sx={{ display: 'grid', gap: 1.5 }}>
              {info.verified
                ? <Alert severity="success">{t('website.domain.verified', { domain: info.domain })}</Alert>
                : <Typography variant="body2">{t('website.domain.steps')}</Typography>}
              <DnsRecord kind="CNAME" name={info.cname.name} value={info.cname.value} found={check ? check.points : null} />
              <DnsRecord kind="TXT" name={info.txt.name} value={info.txt.value} found={check ? check.txt : null} />
              <Typography variant="body2" color="text.secondary">{t('website.domain.bare', { bare: info.domain.replace(/^www\./, ''), domain: info.domain })}</Typography>
              {check && !check.verified && <Alert severity="info">{t('website.domain.notYet')}</Alert>}
              <Box><Button disabled={busy} onClick={() => void runCheck()}>{t('website.domain.check')}</Button></Box>
            </Box>
          )}
        </Stack>
      </AccordionDetails>
    </Accordion>
  );
}
