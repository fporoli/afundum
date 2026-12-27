import { useEffect, useMemo, useState } from 'react';
import { Alert } from '@mui/material';
import { countryCodeOf } from '@apensum/shared/country';
import { apiRequest } from './apiRequest';
import { useI18n } from './i18n';
import { useFormatPlace } from './useFormatPlace';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';
const SHOWN = 8;

/**
 * An import's rows whose postcode and place do not belong together: a hint, the rows are imported as they are. For the
 * columns `zip` and `city` (and `country`, else the organization's); only those cells are sent, each pair once.
 */
export function PlaceMismatches({ rows, targets }: { rows: readonly (readonly string[])[]; targets: readonly string[] }) {
  const { t } = useI18n();
  const { country: home } = useFormatPlace();
  const [zip, city, country] = ['zip', 'city', 'country'].map((k) => targets.indexOf(k));
  const pairs = useMemo(() => {
    const found = new Map<string, { pair: [string, string, string]; rows: number[] }>();
    if (zip < 0 || city < 0) return [];
    rows.forEach((r, i) => {
      const [z, c, land] = [r[zip]?.trim() ?? '', r[city]?.trim() ?? '', country < 0 ? '' : r[country]?.trim() ?? ''];
      const code = land ? countryCodeOf(land) : home;
      if (!z || !c || !code) return;
      const key = [code, z, c].join('\t');
      const same = found.get(key);
      if (same) same.rows.push(i + 1); else found.set(key, { pair: [code, z, c], rows: [i + 1] });
    });
    return [...found.values()];
  }, [rows, zip, city, country, home]);
  const [wrong, setWrong] = useState<{ row: number; given: string; places: string }[]>([]);

  useEffect(() => {
    let cancelled = false;
    setWrong([]);
    if (!pairs.length) return undefined;
    void apiRequest<{ mismatches?: { index: number; places: string[] }[] }>(`${API}/postcodes/check`, { method: 'POST', body: { pairs: pairs.map((p) => p.pair) } }).then((r) => {
      if (cancelled || !r.ok) return;
      setWrong((r.data.mismatches ?? []).flatMap((m) => pairs[m.index].rows.map((row) => ({
        row, given: `${pairs[m.index].pair[1]} ${pairs[m.index].pair[2]}`, places: m.places.join(', '),
      }))).sort((a, b) => a.row - b.row));
    });
    return () => { cancelled = true; };
  }, [pairs]);

  if (!wrong.length) return null;
  return (
    <Alert severity="info">
      {t('import.placeMismatch', { count: String(wrong.length) })}
      {wrong.slice(0, SHOWN).map((w) => <div key={w.row}>{t('import.placeMismatchRow', { row: String(w.row), given: w.given, places: w.places })}</div>)}
      {wrong.length > SHOWN && <div>{t('import.placeMismatchMore', { count: String(wrong.length - SHOWN) })}</div>}
    </Alert>
  );
}
