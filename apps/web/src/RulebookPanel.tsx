import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Chip, CircularProgress, Link, MenuItem, Paper, TextField, Typography } from '@mui/material';
import { packText, rulebooks, type Rulebook } from '@apensum/shared/country';
import { MAX_RULEBOOK_CONTEXT, type KnownCircumstance, type RulebookDays, type RulebookVerdict } from '@apensum/shared/rulebook';
import { addDays } from '@apensum/shared/worktime';
import { ApiErrorAlert } from './ApiErrorAlert';
import { apiRequest } from './apiRequest';
import { Button } from './Button';
import { ConfirmDialog } from './components';
import { errorText } from './errorText';
import { useI18n } from './i18n';
import { AutoAwesomeIcon } from './icons';
import { formatLocaleDate, orgTimeZone, regionalLocale, todayInZone } from './localeFormat';
import { useApi } from './useApi';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface Result {
  verdicts: RulebookVerdict[];
  known: Record<string, KnownCircumstance>;
  aiError: string | null;
  /** The text is the one saved about the person. */
  saved: boolean;
  checkedDays: number;
  days: { date: string; sessions: { start: string; end: string }[]; worked: number }[];
}

interface Listed { id: string; name: string; saved: boolean }

interface Saved { context: string; known: Record<string, KnownCircumstance>; confirmedOn: string | null }

export interface RulebookFocus { key: string; month: string; person: string }

/** The check a link to the Reports page opens, or null. */
export function rulebookFocusOf(): RulebookFocus | null {
  const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
  const month = q.get('month') ?? '';
  return q.get('rulebook') && /^\d{4}-\d{2}$/.test(month) ? { key: q.get('rulebook') as string, month, person: q.get('person') ?? '' } : null;
}

const COLORS = { against: 'error', unclear: 'warning', excepted: 'success' } as const;
/** Limits that are a time of day, and those that are a length in minutes, shown in hours; the others are a number. */
const TIMES = new Set(['earliestStart', 'latestEnd']);
const LENGTHS = new Set(['daySpan', 'dayBreaks', 'dayWorked', 'weekWorked', 'restAfter']);
const clock = (minutes: number) => `${String(Math.floor((minutes % 1440) / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/**
 * The country's rulebooks (docs/dev/AI.md "Rulebooks") under the working-time law report: a month of a person's recorded
 * times against rare rules, for young workers. What the times do not show the caller writes in their own words; the AI
 * reads it, the page shows how it was understood, and what the caller confirms is kept for the months to come, which the
 * API then checks on its own. Hints only; nothing where nobody is concerned or the caller may not know.
 */
export default function RulebookPanel({ orgId, country, authHeaders, focus }: { orgId: string; country: string | null | undefined; authHeaders: () => Promise<Record<string, string>>; focus?: RulebookFocus | null }) {
  const { t } = useI18n();
  const [month, setMonth] = useState(() => focus?.month ?? addDays(`${todayInZone(orgTimeZone()).slice(0, 7)}-01`, -1).slice(0, 7));
  const list = useApi<{ rulebooks: { key: string; people: Listed[] }[] }>(month ? `${API}/organizations/${orgId}/rulebooks?month=${month}` : null, authHeaders);
  const books = rulebooks(country).flatMap((book) => {
    const people = list.data?.rulebooks?.find((r) => r.key === book.key)?.people ?? [];
    return people.length ? [{ book, people }] : [];
  });
  // Nobody this month: no panel, unless another month was picked here.
  const [touched, setTouched] = useState(!!focus);
  if (!books.length && !touched) return null;
  return (
    <Paper sx={{ p: 2, display: 'grid', gap: 2 }}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'center' }}>
        <Typography variant="h6" component="h2" sx={{ flex: 1, minWidth: 220 }}>{t('rulebook.title')}</Typography>
        <TextField size="small" type="month" label={t('reports.month')} value={month} onChange={(e) => { setTouched(true); setMonth(e.target.value); }} slotProps={{ inputLabel: { shrink: true } }} />
      </Box>
      <ApiErrorAlert error={list.error} errorRef={list.errorRef} onRetry={list.reload} />
      {!list.loading && !list.error && books.length === 0 && <Typography variant="body2" color="text.secondary">{t('rulebook.nobody')}</Typography>}
      {books.map(({ book, people }) => <RulebookCheck key={`${book.key} ${month}`} orgId={orgId} month={month} book={book} people={people} authHeaders={authHeaders} person={focus?.key === book.key && focus.month === month ? focus.person : ''} changed={list.reload} />)}
    </Paper>
  );
}

function RulebookCheck({ orgId, month, book, people, authHeaders, person, changed }: { orgId: string; month: string; book: Rulebook; people: Listed[]; authHeaders: () => Promise<Record<string, string>>; person: string; changed: () => Promise<unknown> }) {
  const { t, locale } = useI18n();
  const [userId, setUserId] = useState(people.length === 1 ? people[0].id : people.some((p) => p.id === person) ? person : '');
  const [context, setContext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ error: string; ref?: string } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [showLaw, setShowLaw] = useState<string | null>(null);
  const [confirmForget, setConfirmForget] = useState(false);
  /** The text the result was read from: only that one can be saved with it. */
  const [checkedText, setCheckedText] = useState('');
  const url = `${API}/organizations/${orgId}/rulebooks/${book.key}/people/${userId}`;
  const stored = useApi<{ saved: Saved | null }>(userId ? `${url}?month=${month}` : null, authHeaders);
  const saved = stored.data?.saved ?? null;
  // The saved text goes into the field once per person, never over what is being typed.
  const filled = useRef('');
  useEffect(() => {
    if (!userId || stored.loading || !stored.data || filled.current === userId) return;
    filled.current = userId;
    if (saved) setContext((typed) => typed || saved.context);
  }, [userId, stored.loading, stored.data, saved]);

  async function keep(method: 'PUT' | 'DELETE') {
    setBusy(true);
    setError(null);
    const answer = await apiRequest(method === 'PUT' ? url : `${url}?month=${month}`, { method, headers: await authHeaders(), ...(method === 'PUT' ? { body: { month, context: checkedText, known: result?.known } } : {}) });
    setBusy(false);
    if (!answer.ok) {
      setError(answer);
      return;
    }
    if (method === 'DELETE') setContext('');
    setResult((r) => (method === 'PUT' && r ? { ...r, saved: true } : null));
    await Promise.all([stored.reload(), changed()]);
  }

  async function check() {
    setBusy(true);
    setError(null);
    setResult(null);
    const answer = await apiRequest<Result>(`${API}/organizations/${orgId}/rulebooks/${book.key}/check`, { method: 'POST', headers: await authHeaders(), body: { userId, month, context } });
    setBusy(false);
    if (answer.ok) {
      setCheckedText(context.trim());
      setResult(answer.data);
    }
    else setError(answer);
  }

  const day = (date: string) => new Intl.DateTimeFormat(regionalLocale(locale), { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
  // 5 January 2026 was a Monday.
  const weekday = (i: number) => new Intl.DateTimeFormat(regionalLocale(locale), { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 0, 5 + i)));
  const label = (key: string) => packText(book.circumstances.find((c) => c.key === key)?.label ?? { en: key, de: key, fr: key, it: key }, locale);
  const value = (key: string, v: string | RulebookDays) => {
    if (typeof v === 'string') {
      if (book.circumstances.find((c) => c.key === key)?.kind === 'date') return formatLocaleDate(v, locale);
      const option = book.circumstances.find((c) => c.key === key)?.options?.find((o) => o.key === v);
      return option ? packText(option.label, locale) : v;
    }
    if (v.all) return t('rulebook.days.all');
    return [...v.weekdays.map(weekday), ...v.dates.map(day)].join(', ') || t('rulebook.days.none');
  };
  const limitValue = ({ key, allowed }: NonNullable<RulebookVerdict['limit']>) => (
    TIMES.has(key) ? clock(allowed) : LENGTHS.has(key) ? (allowed / 60).toLocaleString(regionalLocale(locale)) : String(allowed));
  const reason = (v: RulebookVerdict) => {
    if (v.status === 'unclear') return t('rulebook.missing', { what: v.missing.map(label).join(', ') });
    const exception = book.exceptions.find((e) => e.id === v.exception);
    if (!exception) return '';
    if (v.limit) return t('rulebook.beyond', { article: exception.article, limit: t(`rulebook.limit.${v.limit.key}`, { value: limitValue(v.limit) }) });
    return `${t('rulebook.covered', { article: exception.article })}${exception.more ? ` ${t('rulebook.more')}` : ''}`;
  };
  // What counts as none because the text does not say it.
  const notSaid = result && book.circumstances.filter((c) => c.otherwiseNone && !result.known[c.key]).map((c) => packText(c.label, locale)).join(', ');
  const times = new Map(result?.days.map((d) => [d.date, d.sessions.map((s) => `${s.start}–${s.end}`).join(', ')]));

  return (
    <Box sx={{ display: 'grid', gap: 1.5 }}>
      <Box>
        <Typography variant="subtitle1">{packText(book.title, locale)}</Typography>
        <Typography variant="body2" color="text.secondary">{t('rulebook.source', { source: packText(book.source, locale), date: formatLocaleDate(book.asOf, locale) })}</Typography>
      </Box>
      <TextField select size="small" label={t('reports.person')} value={userId} onChange={(e) => { setUserId(e.target.value); setContext(''); setResult(null); }} sx={{ maxWidth: 320 }}>
        {[...people].sort((a, b) => Number(b.saved) - Number(a.saved)).map((p) => <MenuItem key={p.id} value={p.id}>{p.saved ? t('rulebook.personSaved', { name: p.name }) : p.name}</MenuItem>)}
      </TextField>
      <TextField
        multiline minRows={2} size="small" label={t('rulebook.context')} value={context} onChange={(e) => setContext(e.target.value)}
        placeholder={packText(book.contextHint, locale)} helperText={t('rulebook.contextHelp')}
        slotProps={{ htmlInput: { maxLength: MAX_RULEBOOK_CONTEXT }, inputLabel: { shrink: true } }}
      />
      {book.note && <Typography variant="body2" color="text.secondary">{packText(book.note, locale)}</Typography>}
      <ApiErrorAlert error={stored.error} errorRef={stored.errorRef} onRetry={stored.reload} />
      {saved && (
        <Alert severity="info" action={<Button size="small" color="inherit" disabled={busy} onClick={() => setConfirmForget(true)}>{t('common.delete')}</Button>}>
          {t('rulebook.saved', { date: saved.confirmedOn ? formatLocaleDate(saved.confirmedOn, locale) : '–' })}
        </Alert>
      )}
      <ConfirmDialog
        open={confirmForget} title={t('rulebook.forgetTitle')} message={t('rulebook.forgetText')}
        confirmLabel={t('common.delete')} cancelLabel={t('common.cancel')}
        onClose={() => setConfirmForget(false)} onConfirm={() => { setConfirmForget(false); void keep('DELETE'); }}
      />
      <Box>
        <Button variant="contained" startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <AutoAwesomeIcon />} disabled={busy || !userId || stored.loading} onClick={() => void check()}>{t('rulebook.check')}</Button>
      </Box>
      <ApiErrorAlert error={error?.error} errorRef={error?.ref} onClose={() => setError(null)} />
      {result && (
        <Box sx={{ display: 'grid', gap: 1.5 }} aria-live="polite">
          {result.aiError && <Alert severity="warning">{t('rulebook.aiFailed', { error: errorText(t, result.aiError) })}</Alert>}
          {Object.keys(result.known).length > 0 && (
            <Box>
              <Typography variant="subtitle2">{t('rulebook.understood')}</Typography>
              {Object.entries(result.known).map(([key, k]) => (
                <Typography key={key} variant="body2">{label(key)}: <strong>{value(key, k.value)}</strong> <Box component="span" sx={{ color: 'text.secondary' }}>«{k.quote}»</Box></Typography>
              ))}
              <Typography variant="caption" color="text.secondary">{t('rulebook.understoodHelp')}{notSaid && ` ${t('rulebook.notSaid', { what: notSaid })}`}</Typography>
              {!result.saved && context.trim() === checkedText && (
                <Box sx={{ mt: 1 }}>
                  <Button variant="outlined" disabled={busy} onClick={() => void keep('PUT')}>{t('rulebook.save')}</Button>
                  <Typography variant="caption" color="text.secondary" component="p">{t('rulebook.saveHelp')}</Typography>
                </Box>
              )}
            </Box>
          )}
          {result.checkedDays === 0 && <Alert severity="info">{t('rulebook.noDays')}</Alert>}
          {result.checkedDays > 0 && !result.verdicts.some((v) => v.status !== 'excepted') && <Alert severity="success">{t('rulebook.nothing', { count: String(result.checkedDays) })}</Alert>}
          {result.verdicts.map((v, i) => {
            const rule = book.rules.find((r) => r.id === v.rule);
            const exception = book.exceptions.find((e) => e.id === v.exception);
            if (!rule) return null;
            const id = `${v.rule} ${i}`;
            return (
              <Box key={id} sx={{ p: 1.5, border: 1, borderColor: 'divider', borderRadius: 1, display: 'grid', gap: 0.75 }}>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
                  <Chip size="small" color={COLORS[v.status]} variant="outlined" label={t(`rulebook.status.${v.status}`)} />
                  <Typography variant="subtitle2">{t(`rulebook.rule.${v.rule}`)}</Typography>
                  <Link href={rule.url} target="_blank" rel="noreferrer" variant="body2">{rule.article}</Link>
                </Box>
                {v.days.map((d) => <Typography key={d} variant="body2">{day(d)} · {times.get(d)}</Typography>)}
                {reason(v) && <Typography variant="body2">{reason(v)}</Typography>}
                <Box>
                  <Link component="button" type="button" variant="body2" aria-expanded={showLaw === id} onClick={() => setShowLaw(showLaw === id ? null : id)}>{t('rulebook.law')}</Link>
                  {showLaw === id && [rule, exception].map((x) => x && <Typography key={x.id} variant="body2" color="text.secondary" lang="de" sx={{ mt: 0.5 }}>{x.article}: {x.text}</Typography>)}
                </Box>
              </Box>
            );
          })}
          <Typography variant="caption" color="text.secondary">{t('rulebook.hint')}</Typography>
        </Box>
      )}
    </Box>
  );
}
