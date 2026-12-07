import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert, Box, IconButton, MenuItem, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import { Button } from './Button';
import dayjs from 'dayjs';
import { useI18n } from './i18n';
import { formatLocaleDate, formatLocaleNumber, parseLocaleNumber } from './localeFormat';
import { currencyOptions } from './currencyOptions';
import { TableEmptyRow } from './components';
import { DeleteIcon } from './icons';
import { SectionPaper } from './SettingsSection';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface RateRow { id: string; currency: string; targetCurrency: string; validFrom: string; rate: number }
interface PendingRate { currency: string; targetCurrency: string; validFrom: string; rate: number }

/**
 * Organization settings -> Exchange rates (exchange-rates.controller.ts): org-owned rates with history,
 * plus a prompt when new Git CSV default rates match this organization's reporting currency.
 */
export default function ExchangeRateSettings({ orgId, authHeaders }: { orgId: string; authHeaders: () => Promise<Record<string, string>> }) {
  const { t, locale } = useI18n();
  const [rates, setRates] = useState<RateRow[]>([]);
  const [pendingDefaults, setPendingDefaults] = useState<PendingRate[]>([]);
  const [reporting, setReporting] = useState('');
  const [editable, setEditable] = useState(false);
  const [currencies, setCurrencies] = useState<{ values: Record<string, string>; translation: Record<string, Record<string, string>> }>({ values: {}, translation: {} });
  const [currency, setCurrency] = useState('');
  const [validFrom, setValidFrom] = useState(dayjs().startOf('month').format('YYYY-MM-DD'));
  const [rateText, setRateText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const errorText = (code: unknown) => {
    const key = `exchangeRates.error.${typeof code === 'string' ? code : ''}`;
    return t(key) === key ? t('exchangeRates.saveFailed', { error: String(code ?? '') }) : t(key);
  };

  const load = useCallback(async () => {
    try {
      const headers = await authHeaders();
      const [res, staticRes] = await Promise.all([
        fetch(`${API}/organizations/${orgId}/exchange-rates`, { headers }),
        fetch(`${API}/organizations/${orgId}/static-data/expenses`, { headers }),
      ]);
      const data = await res.json();
      setRates(Array.isArray(data?.rates) ? data.rates : []);
      setPendingDefaults(Array.isArray(data?.pendingDefaults) ? data.pendingDefaults : []);
      setReporting(typeof data?.reportingCurrency === 'string' ? data.reportingCurrency : '');
      setEditable(data?.editable === true);
      const rows = await staticRes.json();
      const row = Array.isArray(rows) ? rows.find((r: { enum_name: string }) => r.enum_name === 'currency') : null;
      setCurrencies({ values: row?.values ?? {}, translation: row?.translation ?? {} });
    } catch {
      setError(t('common.cannotReachApi'));
    }
  }, [orgId, authHeaders, t]);

  useEffect(() => { void load(); }, [load]);

  const foreign = useMemo(
    () => currencyOptions(currencies.values, currencies.translation, locale, '').filter((o) => o.value !== reporting),
    [currencies, locale, reporting],
  );
  const rate = parseLocaleNumber(rateText, locale);

  const add = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`${API}/organizations/${orgId}/exchange-rates`, {
        method: 'POST',
        headers: { ...(await authHeaders()), 'Content-Type': 'application/json' },
        body: JSON.stringify({ currency, validFrom, rate }),
      });
      const data = await res.json();
      if (!data?.ok) { setError(errorText(data?.error)); return; }
      setRateText('');
      await load();
    } catch {
      setError(t('common.cannotReachApi'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setError('');
    try {
      const res = await fetch(`${API}/organizations/${orgId}/exchange-rates/${id}`, { method: 'DELETE', headers: await authHeaders() });
      const data = await res.json();
      if (!data?.ok) { setError(errorText(data?.error)); return; }
      await load();
    } catch {
      setError(t('common.cannotReachApi'));
    }
  };

  const resolveDefaults = async (action: 'apply-defaults' | 'dismiss-defaults') => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`${API}/organizations/${orgId}/exchange-rates/${action}`, { method: 'POST', headers: await authHeaders() });
      const data = await res.json();
      if (!data?.ok) { setError(errorText(data?.error)); return; }
      await load();
    } catch {
      setError(t('common.cannotReachApi'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SectionPaper title={t('exchangeRates.title')} subtitle={t('exchangeRates.subtitle', { currency: reporting || '—' })}>
      {error && <Alert severity="error" onClose={() => setError('')}>{error}</Alert>}
      {editable && pendingDefaults.length > 0 && (
        <Alert
          severity="info"
          action={
            <Box sx={{ display: 'flex', gap: 1 }}>
              <Button size="small" disabled={busy} onClick={() => void resolveDefaults('dismiss-defaults')}>{t('exchangeRates.dismissDefaults')}</Button>
              <Button size="small" variant="contained" disabled={busy} onClick={() => void resolveDefaults('apply-defaults')}>{t('exchangeRates.applyDefaults')}</Button>
            </Box>
          }
        >
          <Typography variant="body2" fontWeight={600}>{t('exchangeRates.pendingDefaultsTitle', { count: pendingDefaults.length })}</Typography>
          <Box component="ul" sx={{ m: 0, pl: 2 }}>
            {pendingDefaults.map((r) => (
              <li key={`${r.currency}-${r.targetCurrency}-${r.validFrom}`}>
                1 {r.currency} = {formatLocaleNumber(r.rate, locale)} {r.targetCurrency} ({formatLocaleDate(r.validFrom, locale)})
              </li>
            ))}
          </Box>
        </Alert>
      )}
      {editable && (
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
          <TextField id="exchange-rate-currency" select size="small" label={t('expenses.currency')} value={currency} onChange={(e) => setCurrency(e.target.value)} sx={{ minWidth: 180 }}>
            {foreign.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
          </TextField>
          <TextField id="exchange-rate-valid-from" size="small" type="date" label={t('exchangeRates.validFrom')} value={validFrom} onChange={(e) => setValidFrom(e.target.value)} InputLabelProps={{ shrink: true }} />
          <TextField id="exchange-rate-rate" size="small" label={t('exchangeRates.rate', { currency: currency || '…', target: reporting || '…' })} value={rateText}
            onChange={(e) => setRateText(e.target.value)} inputProps={{ inputMode: 'decimal' }} sx={{ width: 220 }} />
          <Button variant="contained" disabled={busy || !currency || !validFrom || !rate || rate <= 0} onClick={() => void add()}>{t('common.save')}</Button>
        </Box>
      )}
      <TableContainer>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>{t('expenses.currency')}</TableCell>
              <TableCell>{t('exchangeRates.validFrom')}</TableCell>
              <TableCell align="right">{t('exchangeRates.rateColumn')}</TableCell>
              {editable && <TableCell align="right">{t('common.actions')}</TableCell>}
            </TableRow>
          </TableHead>
          <TableBody>
            {rates.map((r) => (
              <TableRow key={r.id}>
                <TableCell>{r.currency}</TableCell>
                <TableCell>{formatLocaleDate(r.validFrom, locale)}</TableCell>
                <TableCell align="right">1 {r.currency} = {formatLocaleNumber(r.rate, locale)} {r.targetCurrency}</TableCell>
                {editable && (
                  <TableCell align="right">
                    <Tooltip title={t('common.remove')}>
                      <IconButton size="small" color="error" aria-label={t('common.remove')} onClick={() => void remove(r.id)}><DeleteIcon fontSize="small" /></IconButton>
                    </Tooltip>
                  </TableCell>
                )}
              </TableRow>
            ))}
            {rates.length === 0 && <TableEmptyRow colSpan={editable ? 4 : 3} title={t('exchangeRates.none')} />}
          </TableBody>
        </Table>
      </TableContainer>
      <Typography variant="caption" color="text.secondary">{t('exchangeRates.hint')}</Typography>
    </SectionPaper>
  );
}
