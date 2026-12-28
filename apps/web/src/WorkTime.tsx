import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Checkbox,
  Chip,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  LinearProgress,
  MenuItem,
  Paper,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { Button } from './Button';
import BalanceOverview from './BalanceOverview';
import { useI18n } from './i18n';
import { packText, type Texts } from '@apensum/shared/country';
import { formatDurationMinutes, formatLocaleDate, formatLocaleDateTime, formatSignedMinutes, formatWeekdayDate, regionalLocale } from './localeFormat';
import { CollapsibleCard, ConfirmDialog, PageHeader, PersonPicker, TableEmptyRow } from './components';
import { LateReasonDialog } from './LateReasonDialog';
import { HoursByDayChart, WorkDaysChart } from './HoursByDayChart';
import { bucket, entryDay, groupByDay, todayDate } from './aggregate';
import { useApi } from './useApi';
import { gapDays, workDayBars, type WorkDay } from './workDays';
import { BalancesPanel, formatDays } from './BalancesPanel';
import { AddIcon, ChevronLeftIcon, ChevronRightIcon, DeleteIcon, EditIcon, HistoryIcon, HomeIcon, PlayArrowIcon, StopIcon, TimerIcon, ScheduleIcon, AccountBalanceWalletIcon } from './icons';
import { SessionHistoryDialog, SessionHistoryLine } from './SessionHistoryDialog';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import dayjs, { type Dayjs } from 'dayjs';
import { ClockTimeField, DurationField } from './TimeFields';
import { sessionFromParts } from './timeInput';
import { holidayName, type Holiday } from '@apensum/shared/worktime';
import { errorText } from './errorText';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';
/** Which of the page's blocks are folded (CollapsibleCard), and whether the sessions are grouped by day, per browser. */
const FOLD_KEY = 'workTime.collapsed';
const GROUP_KEY = 'workTime.groupByDay';
const WEEKENDS_KEY = 'workTime.showWeekends';

interface Session {
  id: string;
  check_in: string;
  check_out: string | null;
  comment: string | null;
  home_office?: boolean;
  /** Why it was added or changed after the country's deadline for entering time (152); null = in time. */
  late_reason?: string | null;
  /** Its month is submitted/approved or its year closed (the list says): read-only until the month is reopened. */
  locked?: boolean;
}

/** What the entry dialog shows under the session (`work-time/day`): the day's sessions and absences, overlaps, Act hints. */
interface DayContext {
  entries: Session[];
  absences: { id: string; absence_type: string; status: string; half_day: boolean }[];
  /** The public or organization holiday on the day, if any. */
  holiday: Holiday | null;
  overlaps: string[];
  findings: { check: string; minutes: number; after?: boolean }[];
  /** The law the findings come from, in each language. */
  law?: Texts | null;
}

function formatTime(iso: string | null, locale: string): string {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString(regionalLocale(locale), { hour: '2-digit', minute: '2-digit' });
}

interface Balance {
  /** Booked at timesheet approval. */
  overtimeMinutes: number;
  /** Running actual − target of the days no approved timesheet covers yet. */
  pendingOvertimeMinutes: number;
  /** Vacation days left this year, after approved future vacation. */
  vacationDays: number;
}

type RangeKey = '14d' | 'month' | '90d';

/**
 * The range the sessions list shows: two weeks, a calendar month or 90 days ending today, moved by `offset` whole
 * ranges (‹ › on the page: -1 = the one before).
 */
function rangeBounds(range: RangeKey, offset = 0): { from: string; to: string } {
  const now = new Date();
  if (range === 'month') {
    const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1);
    return { from: start.toISOString(), to: end.toISOString() };
  }
  const span = range === '90d' ? 90 : 14;
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1 + offset * span);
  const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - span);
  return { from: start.toISOString(), to: end.toISOString() };
}

function formatDuration(startIso: string, endIso: string | null): string {
  if (!endIso) return '—';
  const mins = (new Date(endIso).getTime() - new Date(startIso).getTime()) / 60000;
  return formatDurationMinutes(mins);
}

function formatDateTime(iso: string | null, locale: string): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString(regionalLocale(locale), { dateStyle: 'short', timeStyle: 'short' });
}

/** The time of day only, where a heading already names the day (sessions grouped by day). */
function formatClock(iso: string, locale: string): string {
  return new Date(iso).toLocaleTimeString(regionalLocale(locale), { hour: '2-digit', minute: '2-digit' });
}

/** A session as the dialog edits it: a day, a start, and an end time and duration kept in step. */
interface SessionDraft {
  id: string;
  date: string;
  start: string | null;
  end: string | null;
  duration: number | null;
  /** Which of end and duration the user set last; it stays fixed when the start or day changes. */
  source: 'end' | 'duration';
  /** The stored session is still running (no check-out yet). */
  open: boolean;
  comment: string;
  homeOffice: boolean;
  /**
   * The day, start, end or duration was changed in the dialog. A new entry's default times (08:00-16:00)
   * are not counted for the day below until then, so no hint appears before anything was entered.
   */
  touched: boolean;
}

function draftFromSession(s: Pick<Session, 'id' | 'check_in' | 'check_out' | 'comment' | 'home_office'>): SessionDraft {
  const start = dayjs(s.check_in);
  const end = s.check_out ? dayjs(s.check_out) : null;
  const duration = end ? Math.round(end.diff(start, 'minute')) : null;
  return {
    id: s.id,
    date: start.format('YYYY-MM-DD'),
    start: start.format('HH:mm'),
    end: end ? end.format('HH:mm') : null,
    duration,
    // A session longer than a day can only be expressed as a duration.
    source: duration !== null && duration >= 24 * 60 ? 'duration' : 'end',
    open: !s.check_out,
    comment: s.comment ?? '',
    homeOffice: !!s.home_office,
    touched: false,
  };
}

/** The draft as check-in/check-out, computed from its start and the value the user set last. */
function draftSessionOf(d: SessionDraft) {
  if (!d.start) return null;
  return sessionFromParts(d.date, d.start, d.source === 'end' ? { kind: 'end', time: d.end } : { kind: 'duration', minutes: d.duration });
}

/** Applies a change and recomputes the value the user did not set (end from duration or the other way). */
function updateDraft(d: SessionDraft, patch: Partial<SessionDraft>): SessionDraft {
  const next = { ...d, ...patch, touched: true };
  const session = draftSessionOf(next);
  if (!session) return next;
  if (next.source === 'end') {
    next.duration = session.checkOut ? Math.round((Date.parse(session.checkOut) - Date.parse(session.checkIn)) / 60000) : null;
  } else {
    next.end = session.checkOut ? dayjs(session.checkOut).format('HH:mm') : null;
  }
  return next;
}

interface WorkTimeProps {
  orgId: string;
  userId: string;
  authHeaders: () => Promise<Record<string, string>>;
  onWorkTimeChanged?: () => void;
  /** Opens the page on this person (from the team overview). */
  initialPersonId?: string;
}

export default function WorkTime({ orgId, userId, authHeaders, onWorkTimeChanged, initialPersonId }: WorkTimeProps) {
  const { t, locale } = useI18n();
  const [tab, setTab] = useState<'sessions' | 'balances'>('sessions');
  const [range, setRange] = useState<RangeKey>('14d');
  // Whole ranges back from the current one (‹ ›); 0 = up to today / this month.
  const [rangeOffset, setRangeOffset] = useState(0);
  const [status, setStatus] = useState<Session | null>(null);
  const [balance, setBalance] = useState<Balance | null>(null);
  const [entries, setEntries] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // A session over 16 hours (usually a forgotten check-out): confirmed before it is saved.
  const [longConfirm, setLongConfirm] = useState<{ kind: 'checkout' | 'save'; message: string } | null>(null);
  // A save or delete the API answered late-reason-required (record keeping): asked for its reason, then sent again.
  const [lateAsk, setLateAsk] = useState<{ kind: 'save'; long: boolean; days: number } | { kind: 'delete'; id: string; days: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [draft, setDraft] = useState<SessionDraft | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  // A day picked in the hours by day: the sessions show only that day (as on the project time page).
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [groupDays, setGroupDays] = useState(() => { try { return localStorage.getItem(GROUP_KEY) === '1'; } catch { return false; } });
  // Free days (weekends) in the chart too: to pick an empty Saturday and add a session on it.
  const [showWeekends, setShowWeekends] = useState(() => { try { return localStorage.getItem(WEEKENDS_KEY) === '1'; } catch { return false; } });
  // The organization marks home-office sessions (work-time settings); when off, the mark is nowhere.
  const [homeOfficeEnabled, setHomeOfficeEnabled] = useState(false);
  const [checkInHomeOffice, setCheckInHomeOffice] = useState(false);
  const [dayContext, setDayContext] = useState<DayContext | null>(null);
  const [absenceLabels, setAbsenceLabels] = useState<Record<string, Record<string, string>>>({});
  const [balanceRefreshKey, setBalanceRefreshKey] = useState(0);
  // False: the schedule says the person records no working time; only a running session can still end.
  const [timeRecorded, setTimeRecorded] = useState(true);
  // Whose sessions are shown: one's own, or (manager/HR) someone whose work time one may correct.
  const [personId, setPersonId] = useState(initialPersonId ?? userId);
  // The change history of the person's sessions in the period shown (record keeping).
  const [historyOpen, setHistoryOpen] = useState(false);
  const isSelf = personId === userId;
  // Higher up the reporting line than the direct manager: the person's records are read-only here.
  const [pickedEditable, setPickedEditable] = useState<boolean | null>(null);
  const canEdit = isSelf || pickedEditable === true;
  // Back to the opened person (or oneself) when the org or user changes; also runs on mount.
  useEffect(() => setPersonId(initialPersonId ?? userId), [orgId, userId, initialPersonId]);
  // Another range or person: no day stays picked.
  useEffect(() => setSelectedDay(null), [orgId, personId, range, rangeOffset]);

  // The sessions as timed entries (an open one runs until now): hours per day, grouping, and the picked day.
  const timed = useMemo(
    () => entries.map((e) => ({ ...e, start_time: e.check_in, end_time: e.check_out ?? new Date(now).toISOString() })),
    [entries, now],
  );
  const dayRows = useMemo(() => bucket(timed, 'daily'), [timed]);
  const shownSessions = useMemo(() => (selectedDay ? timed.filter((e) => entryDay(e) === selectedDay) : timed), [timed, selectedDay]);
  const pickDay = (day: string) => setSelectedDay((current) => (current === day ? null : day));
  // Every day of the range with its target, absence and holiday (day-targets): the chart shows gaps. Loaded again
  // when the sessions change; refused (someone else's, without their schedule) the chart shows the sessions alone.
  const dayRange = useMemo(() => {
    const { from, to } = rangeBounds(range, rangeOffset);
    return { from: entryDay({ start_time: from }), to: entryDay({ start_time: new Date(new Date(to).getTime() - 1).toISOString() }) };
  }, [range, rangeOffset]);
  const workDays = useApi<{ days?: WorkDay[]; today?: string }>(
    `${API}/organizations/${orgId}/day-targets?from=${dayRange.from}&to=${dayRange.to}${isSelf ? '' : `&userId=${personId}`}`,
    authHeaders,
  );
  const reloadWorkDays = workDays.reload;
  useEffect(() => { void reloadWorkDays(); }, [entries, reloadWorkDays]);
  const bars = useMemo(
    () => (Array.isArray(workDays.data?.days) ? workDayBars(workDays.data!.days!, workDays.data?.today ?? todayDate()) : null),
    [workDays.data],
  );
  const gaps = bars ? gapDays(bars) : [];
  // Free days (weekends) stay out of the chart unless asked for; a weekend with work stays in.
  const shownBars = useMemo(() => (showWeekends ? bars : bars?.filter((b) => !b.off)) ?? null, [bars, showWeekends]);
  const mayAdd = canEdit && (!isSelf || timeRecorded);
  /** The entry dialog on a day: after its last session (one hour), else from 08:00 (eight hours). */
  const addOnDay = (day: string, sessions: Session[]) => {
    const lastOut = sessions.map((x) => x.check_out).filter((x): x is string => !!x).sort().pop();
    const start = lastOut ? dayjs(lastOut) : dayjs(`${day}T08:00`);
    setDraft(draftFromSession({ id: '', check_in: start.toISOString(), check_out: start.add(lastOut ? 1 : 8, 'hour').toISOString(), comment: null, home_office: false }));
  };

  /** API error code -> message; a locked month has to be reopened by the manager or HR. */
  function failure(key: string, code: string | undefined): string {
    if (code === 'period-locked') return t('workTime.periodLocked');
    if (code === 'invalid-range') return t('workTime.invalidRange');
    if (code === 'overlap') return t('workTime.overlapRefused');
    if (code === 'crosses-month') return t('workTime.crossesMonth');
    if (code === 'time-not-recorded') return t('workTime.notRecorded');
    return t(key, { error: code ?? 'unknown error' });
  }

  function changed() {
    if (isSelf) onWorkTimeChanged?.();
  }

  async function reloadStatus() {
    try {
      const res = await fetch(`${API}/work-time/status`, { headers: await authHeaders() });
      setStatus(await res.json());
    } catch { /* offline fallback */ }
  }

  async function reloadBalance() {
    try {
      const res = await fetch(`${API}/organizations/${orgId}/balances`, { headers: await authHeaders() });
      const data = await res.json();
      setTimeRecorded(data?.timeRecorded !== false);
      setBalance(data ? { overtimeMinutes: data.overtimeMinutes, pendingOvertimeMinutes: data.pendingOvertimeMinutes ?? 0, vacationDays: data.vacationDays ?? 0 } : null);
    } catch { /* offline fallback */ }
  }

  async function reloadEntries() {
    const { from, to } = rangeBounds(range, rangeOffset);
    try {
      const res = await fetch(
        `${API}/organizations/${orgId}/work-time?userId=${personId}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        { headers: await authHeaders() },
      );
      const data = await res.json();
      if (Array.isArray(data.entries)) setEntries([...data.entries].reverse());
    } catch { /* offline fallback */ }
  }

  async function reloadAll() {
    setLoading(true);
    await Promise.all(isSelf ? [reloadStatus(), reloadBalance(), reloadEntries()] : [reloadEntries()]);
    setBalanceRefreshKey((k) => k + 1);
    setLoading(false);
  }

  useEffect(() => {
    void reloadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, userId, personId]);

  // The organization's home-office switch and the absence type labels (for the day under the dialog).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const headers = await authHeaders();
        const [settings, types] = await Promise.all([
          fetch(`${API}/organizations/${orgId}/work-time-settings`, { headers }).then((r) => r.json()),
          fetch(`${API}/organizations/${orgId}/static-data/absences`, { headers }).then((r) => r.json()),
        ]);
        if (cancelled) return;
        setHomeOfficeEnabled(!!settings?.settings?.homeOffice);
        const row = Array.isArray(types) ? types.find((r: { enum_name?: string }) => r.enum_name === 'absence_type') : null;
        setAbsenceLabels(row?.translation && typeof row.translation === 'object' ? row.translation : {});
      } catch { /* offline: no mark, keys as labels */ }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId]);

  function absenceLabel(type: string): string {
    const fromData = absenceLabels[locale]?.[type] ?? absenceLabels.en?.[type];
    if (fromData) return fromData;
    const key = `absences.type.${type}`;
    const builtIn = t(key);
    return builtIn !== key ? builtIn : type;
  }

  useEffect(() => {
    void reloadEntries();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, rangeOffset]);

  useEffect(() => {
    if (!status?.check_in || status.check_out) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [status]);

  async function checkIn() {
    setError(null);
    try {
      const res = await fetch(`${API}/organizations/${orgId}/work-time/check-in`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify(homeOfficeEnabled ? { homeOffice: checkInHomeOffice } : {}),
      });
      const data = await res.json();
      if (!data.ok) {
        setError(failure('workTime.checkInFailed', data.error));
        return;
      }
      await reloadAll();
      changed();
    } catch {
      setError(t('workTime.checkInFailed', { error: 'offline' }));
    }
  }

  async function checkOut(acknowledgeLongSession = false) {
    setError(null);
    try {
      const res = await fetch(`${API}/work-time/check-out`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({ acknowledgeLongSession }),
      });
      const data = await res.json();
      if (data.error === 'long-session-confirm') {
        const minutes = Math.round((Date.now() - new Date(data.checkIn).getTime()) / 60000);
        setLongConfirm({
          kind: 'checkout',
          message: t('workTime.longCheckOut', { since: formatLocaleDateTime(data.checkIn, locale), duration: formatDurationMinutes(minutes) }),
        });
        return;
      }
      if (!data.ok) {
        setError(t('workTime.checkOutFailed', { error: errorText(t, data) }));
        return;
      }
      await reloadAll();
      changed();
    } catch {
      setError(t('workTime.checkOutFailed', { error: 'offline' }));
    }
  }

  async function removeEntry(id: string, lateReason?: string) {
    setError(null);
    try {
      const q = lateReason ? `?lateReason=${encodeURIComponent(lateReason)}` : '';
      const res = await fetch(`${API}/work-time/${id}${q}`, { method: 'DELETE', headers: await authHeaders() });
      const data = await res.json();
      if (data.error === 'late-reason-required') {
        setLateAsk({ kind: 'delete', id, days: data.lateAfterDays ?? 0 });
        return;
      }
      if (!data.ok) {
        setError(failure('workTime.deleteFailed', data.error));
        return;
      }
      await reloadAll();
      changed();
    } catch {
      setError(t('workTime.deleteFailed', { error: 'offline' }));
    }
  }

  async function saveDraft(acknowledgeLongSession = false, lateReason?: string) {
    if (!draft || !draftSession) return;
    setError(null);
    const body = JSON.stringify({
      checkIn: draftSession.checkIn, checkOut: draftSession.checkOut, comment: draft.comment, acknowledgeLongSession,
      ...(lateReason ? { lateReason } : {}),
      ...(homeOfficeEnabled ? { homeOffice: draft.homeOffice } : {}),
    });
    try {
      // A new entry (no id) is added by hand for the person shown; an existing one is patched.
      const res = draft.id
        ? await fetch(`${API}/work-time/${draft.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
            body,
          })
        : await fetch(`${API}/organizations/${orgId}/users/${personId}/work-time`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
            body,
          });
      const data = await res.json();
      if (data.error === 'long-session-confirm' && draftSession.checkOut) {
        const minutes = Math.round((new Date(draftSession.checkOut).getTime() - new Date(draftSession.checkIn).getTime()) / 60000);
        setLongConfirm({ kind: 'save', message: t('workTime.longSession', { duration: formatDurationMinutes(minutes) }) });
        return;
      }
      if (data.error === 'late-reason-required') {
        setLateAsk({ kind: 'save', long: acknowledgeLongSession, days: data.lateAfterDays ?? 0 });
        return;
      }
      if (!data.ok) {
        setError(failure('workTime.saveFailed', data.error));
        return;
      }
      setDraft(null);
      await reloadAll();
      changed();
    } catch {
      setError(t('workTime.saveFailed', { error: 'offline' }));
    }
  }

  // The draft as check-in/check-out; a running session may keep its end empty, a new one may not.
  const draftSession = draft ? draftSessionOf(draft) : null;
  const draftOverlaps = !!dayContext && dayContext.overlaps.length > 0;
  // Past midnight is one entry on its first day; past a month end it is refused (each month is its own timesheet).
  // A new entry counts once its times were entered; an existing one always (it is what is stored).
  const countDraft = !!draft && (!!draft.id || draft.touched);
  const draftCrossesMonth = countDraft && !!draftSession?.checkOut && dayjs(draftSession.checkIn).format('YYYY-MM') !== dayjs(draftSession.checkOut).subtract(1, 'millisecond').format('YYYY-MM');
  const draftPastMidnight = countDraft && !!draftSession?.checkOut && !draftCrossesMonth && dayjs(draftSession.checkIn).format('YYYY-MM-DD') !== dayjs(draftSession.checkOut).subtract(1, 'millisecond').format('YYYY-MM-DD');
  const draftValid = !!draftSession && (!!draftSession.checkOut || draft!.open) && !draftOverlaps && !draftCrossesMonth;

  // The day under the dialog, checked again (shortly after typing stops) whenever the draft moves.
  const dayKey = draft && draftSession && countDraft ? `${draft.id}|${draft.date}|${draftSession.checkIn}|${draftSession.checkOut ?? ''}` : draft ? `${draft.id}|${draft.date}` : '';
  useEffect(() => {
    if (!draft) {
      setDayContext(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const q = new URLSearchParams({ date: draft.date });
      if (draftSession && countDraft) {
        q.set('checkIn', draftSession.checkIn);
        if (draftSession.checkOut) q.set('checkOut', draftSession.checkOut);
      }
      if (draft.id) q.set('excludeId', draft.id);
      try {
        const res = await fetch(`${API}/organizations/${orgId}/users/${personId}/work-time/day?${q}`, { headers: await authHeaders() });
        const data = await res.json();
        if (!cancelled && data?.ok) setDayContext({ entries: data.entries ?? [], absences: data.absences ?? [], holiday: data.holiday ?? null, overlaps: data.overlaps ?? [], findings: data.findings ?? [], law: data.law ?? null });
      } catch { /* offline: nothing under the dialog */ }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayKey, orgId, personId]);

  const checkedIn = !!status && !status.check_out;
  const elapsed = checkedIn ? Math.max(0, Math.round((now - new Date(status!.check_in).getTime()) / 60000)) : 0;

  /** One session's row; in a day group with its times only (the group's heading names the day). */
  const sessionRow = (e: Session, inGroup: boolean) => (
                      <TableRow key={e.id} hover>
                        <TableCell>
                          <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
                            {inGroup ? formatClock(e.check_in, locale) : formatDateTime(e.check_in, locale)}
                            {homeOfficeEnabled && e.home_office && (
                              <Tooltip title={t('workTime.homeOffice')}>
                                <HomeIcon fontSize="small" color="action" aria-label={t('workTime.homeOffice')} />
                              </Tooltip>
                            )}
                            {e.late_reason && (
                              <Tooltip title={t('workTime.late.reasonShown', { reason: e.late_reason })}>
                                <Chip size="small" variant="outlined" color="warning" label={t('workTime.late.mark')} />
                              </Tooltip>
                            )}
                          </Box>
                        </TableCell>
                        <TableCell>{formatDateTime(e.check_out, locale)}</TableCell>
                        <TableCell>{formatDuration(e.check_in, e.check_out)}</TableCell>
                        <TableCell>{e.comment || '—'}</TableCell>
                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                          {canEdit && e.locked && (
                            // A disabled button shows no tooltip itself: the span carries it.
                            <Tooltip title={t('workTime.periodLocked')}>
                              <Box component="span" sx={{ display: 'inline-flex' }}>
                                <IconButton size="small" disabled aria-label={t('time.edit')}>
                                  <EditIcon fontSize="small" />
                                </IconButton>
                                <IconButton size="small" disabled aria-label={t('time.remove')}>
                                  <DeleteIcon fontSize="small" />
                                </IconButton>
                              </Box>
                            </Tooltip>
                          )}
                          {canEdit && !e.locked && (
                            <>
                              <Tooltip title={t('time.edit')}>
                                <IconButton size="small" aria-label={t('time.edit')} onClick={() => setDraft(draftFromSession(e))}>
                                  <EditIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                              <Tooltip title={t('time.remove')}>
                                <IconButton size="small" color="error" aria-label={t('time.remove')} onClick={() => setConfirmDeleteId(e.id)}>
                                  <DeleteIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            </>
                          )}
                        </TableCell>
                      </TableRow>
  );

  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <PageHeader
        title={t('workTime.title')}
        end={
          <>
            <PersonPicker orgId={orgId} kind="workTime" selfId={userId} value={personId} onChange={setPersonId} authHeaders={authHeaders} highlight={!!initialPersonId} onEditableChange={setPickedEditable} />
            {isSelf && balance && (
            <>
              <Tooltip
                title={t('workTime.overtimeBreakdown', {
                  booked: formatSignedMinutes(balance.overtimeMinutes),
                  pending: formatSignedMinutes(balance.pendingOvertimeMinutes),
                })}
              >
                <Chip
                  label={t('workTime.overtimeBalance', { value: formatSignedMinutes(balance.overtimeMinutes + balance.pendingOvertimeMinutes) })}
                  color={balance.overtimeMinutes + balance.pendingOvertimeMinutes < 0 ? 'error' : 'success'}
                  variant="outlined"
                  size="small"
                />
              </Tooltip>
              <Chip
                label={t('workTime.vacationBalance', { value: formatDays(balance.vacationDays, locale) })}
                color="default"
                variant="outlined"
                size="small"
              />
            </>
            )}
          </>
        }
      />

      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      {!canEdit && pickedEditable === false && <Alert severity="info">{t('people.readOnly')}</Alert>}
      {loading && <LinearProgress />}
      {isSelf && !timeRecorded && <Alert severity="info">{t('workTime.notRecorded')}</Alert>}

      {isSelf && (timeRecorded || checkedIn) && (
      <Paper sx={{ p: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 2 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
            <Button
              variant="contained"
              color={checkedIn ? 'warning' : 'success'}
              startIcon={checkedIn ? <StopIcon fontSize="small" /> : <PlayArrowIcon fontSize="small" />}
              onClick={() => void (checkedIn ? checkOut() : checkIn())}
            >
              {checkedIn ? t('workTime.checkOut') : t('workTime.checkIn')}
            </Button>
            {homeOfficeEnabled && !checkedIn && (
              <FormControlLabel
                control={<Checkbox size="small" checked={checkInHomeOffice} onChange={(e) => setCheckInHomeOffice(e.target.checked)} />}
                label={t('workTime.homeOffice')}
              />
            )}
            {homeOfficeEnabled && checkedIn && status?.home_office && (
              <Chip size="small" variant="outlined" icon={<HomeIcon fontSize="small" />} label={t('workTime.homeOffice')} />
            )}
            {checkedIn && (
              <Typography variant="body2" color="text.secondary">
                {t('workTime.checkedInSince', { time: formatDateTime(status!.check_in, locale), elapsed: formatDurationMinutes(elapsed) })}
              </Typography>
            )}
          </Box>
        </Box>
      </Paper>
      )}

      {isSelf && <BalanceOverview orgId={orgId} authHeaders={authHeaders} refreshKey={balanceRefreshKey} />}

      <Paper sx={{ p: 2 }}>
        <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ borderBottom: 1, borderColor: 'divider', mb: 2 }}>
          <Tab value="sessions" icon={<ScheduleIcon />} label={t('workTime.tab.sessions')} />
          {isSelf && <Tab value="balances" icon={<AccountBalanceWalletIcon />} label={t('workTime.tab.balances')} />}
        </Tabs>

        {tab === 'sessions' || !isSelf ? (
          <>
            {/* The range first: it decides what the chart and the list below show. */}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 1.5 }}>
              <TextField
                select
                size="small"
                label={t('workTime.rangeLabel')}
                value={range}
                onChange={(e) => { setRange(e.target.value as RangeKey); setRangeOffset(0); }}
                sx={{ minWidth: 150 }}
              >
                <MenuItem value="14d">{t('workTime.range.14d')}</MenuItem>
                <MenuItem value="month">{t('workTime.range.month')}</MenuItem>
                <MenuItem value="90d">{t('workTime.range.90d')}</MenuItem>
              </TextField>
              <IconButton size="small" aria-label={t('time.prev')} onClick={() => setRangeOffset((o) => o - 1)}><ChevronLeftIcon fontSize="small" /></IconButton>
              <Typography variant="body2" sx={{ minWidth: 170, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>
                {range === 'month'
                  ? new Date(`${dayRange.from}T12:00:00`).toLocaleDateString(regionalLocale(locale), { month: 'long', year: 'numeric' })
                  : `${formatLocaleDate(dayRange.from, locale)} – ${formatLocaleDate(dayRange.to, locale)}`}
              </Typography>
              <IconButton size="small" aria-label={t('time.next')} disabled={rangeOffset >= 0} onClick={() => setRangeOffset((o) => Math.min(0, o + 1))}><ChevronRightIcon fontSize="small" /></IconButton>
              {rangeOffset !== 0 && <Button size="small" onClick={() => setRangeOffset(0)}>{t('time.today')}</Button>}
              <Button size="small" startIcon={<HistoryIcon fontSize="small" />} onClick={() => setHistoryOpen(true)}>{t('workTime.history.show')}</Button>
            </Box>
            <SessionHistoryDialog open={historyOpen} orgId={orgId} userId={personId} from={dayRange.from} to={dayRange.to} authHeaders={authHeaders} onClose={() => setHistoryOpen(false)} />
            <Box sx={{ mb: 2 }}>
              <CollapsibleCard
                variant="outlined"
                collapseId="chart"
                storageKey={FOLD_KEY}
                end={bars ? (
                  <FormControlLabel
                    sx={{ mr: 0 }}
                    control={(
                      <Checkbox
                        size="small"
                        checked={showWeekends}
                        onChange={(e) => {
                          setShowWeekends(e.target.checked);
                          try { localStorage.setItem(WEEKENDS_KEY, e.target.checked ? '1' : '0'); } catch { /* this visit only */ }
                        }}
                      />
                    )}
                    label={<Typography variant="body2">{t('workDays.showWeekends')}</Typography>}
                  />
                ) : undefined}
                title={<>{t('time.chartTitle')}{gaps.length > 0 && <Chip size="small" color="error" variant="outlined" sx={{ ml: 1 }} label={gaps.length === 1 ? t('workDays.gap') : t('workDays.gaps', { count: String(gaps.length) })} />}</>}
              >
                {shownBars
                  ? <WorkDaysChart bars={shownBars} weekdays={shownBars.length <= 14} onPickDay={pickDay} />
                  : <HoursByDayChart rows={dayRows} weekdays={dayRows.length <= 14} onPickDay={pickDay} />}
              </CollapsibleCard>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1, mb: 1.5 }}>
              <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>{t('workTime.recentSessions')}</Typography>
              <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
              {canEdit && (!isSelf || timeRecorded) && (
              <Button
                size="small"
                startIcon={<AddIcon fontSize="small" />}
                onClick={() => {
                  // On the picked day (after its last session), else today from 08:00.
                  if (selectedDay) return addOnDay(selectedDay, entries.filter((x) => entryDay({ start_time: x.check_in }) === selectedDay));
                  const start = dayjs().hour(8).minute(0).second(0).millisecond(0);
                  setDraft(draftFromSession({ id: '', check_in: start.toISOString(), check_out: start.add(8, 'hour').toISOString(), comment: null, home_office: false }));
                }}
              >
                {t('workTime.addEntry')}
              </Button>
              )}
              {selectedDay && (
                <Chip color="primary" label={t('time.onlyDay', { date: formatWeekdayDate(selectedDay, locale) })} onDelete={() => setSelectedDay(null)} title={t('time.showAllDays')} />
              )}
              <FormControlLabel
                sx={{ mr: 0 }}
                control={(
                  <Checkbox
                    size="small"
                    checked={groupDays}
                    onChange={(e) => {
                      setGroupDays(e.target.checked);
                      try { localStorage.setItem(GROUP_KEY, e.target.checked ? '1' : '0'); } catch { /* this visit only */ }
                    }}
                  />
                )}
                label={<Typography variant="body2">{t('time.groupByDay')}</Typography>}
              />
              </Box>
            </Box>

            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>{t('workTime.checkIn')}</TableCell>
                    <TableCell>{t('workTime.checkOut')}</TableCell>
                    <TableCell>{t('workTime.duration')}</TableCell>
                    <TableCell>{t('time.comment')}</TableCell>
                    <TableCell align="right">{t('common.actions')}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {groupDays
                    ? (selectedDay && shownSessions.length === 0 ? [{ day: selectedDay, minutes: 0, entries: [] as typeof shownSessions }] : groupByDay(shownSessions)).map((g) => (
                      <Fragment key={g.day}>
                        <TableRow sx={{ bgcolor: 'action.hover' }}>
                          <TableCell colSpan={2} sx={{ fontWeight: 600 }}>{formatWeekdayDate(g.day, locale)}</TableCell>
                          <TableCell sx={{ fontWeight: 600 }}>{formatDurationMinutes(g.minutes)}</TableCell>
                          <TableCell />
                          <TableCell align="right">
                            {mayAdd && (
                              <Tooltip title={t('workTime.addOnDay')}>
                                <IconButton size="small" aria-label={t('workTime.addOnDay')} onClick={() => addOnDay(g.day, g.entries)}>
                                  <AddIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            )}
                          </TableCell>
                        </TableRow>
                        {g.entries.map((e) => sessionRow(e, true))}
                      </Fragment>
                    ))
                    : shownSessions.map((e) => sessionRow(e, false))}
                  {shownSessions.length === 0 && (
                    <TableEmptyRow colSpan={5} icon={<TimerIcon fontSize="inherit" />} title={t('time.noEntries')} />
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </>
        ) : (
          <BalancesPanel
            orgId={orgId}
            userId={userId}
            authHeaders={authHeaders}
            refreshKey={balanceRefreshKey}
            onChanged={() => {
              void reloadBalance();
            }}
          />
        )}
      </Paper>

      <Dialog open={!!draft} onClose={() => setDraft(null)} fullWidth maxWidth="sm">
        <Box
          component="form"
          onSubmit={(e) => {
            e.preventDefault();
            void saveDraft();
          }}
        >
          <DialogTitle>{draft?.id ? t('workTime.editSession') : t('workTime.addEntry')}</DialogTitle>
          {draft && (
            <DialogContent sx={{ display: 'grid', gap: 1.5, pt: 1 }}>
              <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', mt: 1 }}>
                <DatePicker
                  label={t('time.date')}
                  value={dayjs(draft.date)}
                  onChange={(d: Dayjs | null) => d && d.isValid() && setDraft(updateDraft(draft, { date: d.format('YYYY-MM-DD') }))}
                  slotProps={{ textField: { size: 'small', required: true, helperText: ' ', sx: { flex: '1 1 100%' } } }}
                />
                <ClockTimeField
                  label={t('time.start')}
                  value={draft.start}
                  onChange={(v) => setDraft(updateDraft(draft, { start: v }))}
                  required
                  sx={{ flex: '1 1 110px' }}
                />
                <ClockTimeField
                  label={t('workTime.endTime')}
                  value={draft.end}
                  onChange={(v) => setDraft(updateDraft(draft, { end: v, source: 'end' }))}
                  required={!draft.open}
                  helperText={draftSession?.nextDay ? t('workTime.nextDay') : draft.open && !draft.end ? t('workTime.leaveOpen') : undefined}
                  sx={{ flex: '1 1 110px' }}
                />
                <DurationField
                  label={t('workTime.duration')}
                  value={draft.duration}
                  onChange={(v) => setDraft(updateDraft(draft, { duration: v, source: 'duration' }))}
                  required={!draft.open}
                  sx={{ flex: '1 1 110px' }}
                />
              </Box>
              <TextField
                label={t('time.comment')}
                size="small"
                value={draft.comment}
                onChange={(e) => setDraft({ ...draft, comment: e.target.value })}
              />
              {homeOfficeEnabled && (
                <FormControlLabel
                  control={<Checkbox size="small" checked={draft.homeOffice} onChange={(e) => setDraft({ ...draft, homeOffice: e.target.checked })} />}
                  label={t('workTime.homeOffice')}
                />
              )}
              {draftCrossesMonth && <Alert severity="error">{t('workTime.crossesMonth')}</Alert>}
              {draftPastMidnight && draftSession?.checkOut && (
                <Alert severity="info">
                  {t('workTime.pastMidnight', {
                    day: dayjs(draftSession.checkIn).toDate().toLocaleDateString(regionalLocale(locale), { weekday: 'long', day: 'numeric', month: 'long' }),
                    end: formatDateTime(draftSession.checkOut, locale),
                  })}
                </Alert>
              )}
              {dayContext && (
                <DayPanel
                  context={dayContext}
                  date={draft.date}
                  homeOfficeEnabled={homeOfficeEnabled}
                  absenceLabel={absenceLabel}
                />
              )}
              {draft.date && <SessionHistoryLine orgId={orgId} userId={personId} date={draft.date} authHeaders={authHeaders} />}
            </DialogContent>
          )}
          <DialogActions>
            <Button onClick={() => setDraft(null)}>{t('usermenu.cancel')}</Button>
            <Button type="submit" variant="contained" disabled={!draftValid}>{t('usermenu.save')}</Button>
          </DialogActions>
        </Box>
      </Dialog>

      <LateReasonDialog
        open={!!lateAsk}
        lateAfterDays={lateAsk?.days ?? 0}
        onCancel={() => setLateAsk(null)}
        onConfirm={(reason) => {
          const ask = lateAsk;
          setLateAsk(null);
          if (ask?.kind === 'save') void saveDraft(ask.long, reason);
          else if (ask?.kind === 'delete') void removeEntry(ask.id, reason);
        }}
      />
      <ConfirmDialog
        open={!!longConfirm}
        title={t('workTime.longTitle')}
        message={longConfirm?.message ?? ''}
        confirmLabel={longConfirm?.kind === 'checkout' ? t('workTime.checkOutAnyway') : t('workTime.saveAnyway')}
        cancelLabel={t('common.cancel')}
        confirmColor="warning"
        onClose={() => setLongConfirm(null)}
        onConfirm={() => (longConfirm?.kind === 'checkout' ? checkOut(true) : saveDraft(true))}
      />

      <ConfirmDialog
        open={!!confirmDeleteId}
        title={t('time.removeEntry')}
        message={t('workTime.deleteConfirm')}
        confirmLabel={t('time.remove')}
        cancelLabel={t('common.cancel')}
        onClose={() => setConfirmDeleteId(null)}
        onConfirm={() => {
          if (confirmDeleteId) return removeEntry(confirmDeleteId);
        }}
      />
    </Box>
  );
}

/**
 * Under the entry dialog: the day's other sessions (an overlapping one marked, which blocks saving), the
 * person's absences that day, and the Working Hours Act hints for the day as it would be saved.
 */
function DayPanel({ context, date, homeOfficeEnabled, absenceLabel }: {
  context: DayContext;
  date: string;
  homeOfficeEnabled: boolean;
  absenceLabel: (type: string) => string;
}) {
  const { t, locale } = useI18n();
  // The Act hints take room only when asked for: one line with their number, opened on a click.
  const [hintsOpen, setHintsOpen] = useState(false);
  const clashes = context.entries.filter((e) => context.overlaps.includes(e.id));
  // An open session from an earlier day is not in the day's list but still blocks.
  const hiddenClash = context.overlaps.length > clashes.length;
  const sameDay = (iso: string) => dayjs(iso).format('YYYY-MM-DD') === date;
  const timeOf = (iso: string) => (sameDay(iso) ? formatTime(iso, locale) : formatDateTime(iso, locale));
  const hasDay = context.entries.length > 0 || context.absences.length > 0 || !!context.holiday;
  // Working on a day off is allowed (it counts as attendance), but worth a word: holiday or approved absence.
  const approvedAbsence = context.absences.find((a) => a.status === 'approved');
  const holidayLabel = context.holiday
    ? `${holidayName(context.holiday, locale)}${context.holiday.fraction < 1 ? ` (${t('workTime.holidayPart', { share: new Intl.NumberFormat(regionalLocale(locale), { style: 'percent' }).format(context.holiday.fraction) })})` : ''}`
    : null;
  if (!hasDay && context.findings.length === 0 && context.overlaps.length === 0) return null;
  return (
    <Box sx={{ display: 'grid', gap: 1 }}>
      {(clashes.length > 0 || hiddenClash) && (
        <Alert severity="error" sx={{ py: 0 }}>
          {clashes.length > 0
            ? t('workTime.overlap', {
                from: timeOf(clashes[0].check_in),
                to: clashes[0].check_out ? timeOf(clashes[0].check_out) : t('workTime.running'),
              })
            : t('workTime.overlapRefused')}
        </Alert>
      )}
      {(holidayLabel || approvedAbsence) && (
        <Alert severity="info" sx={{ py: 0 }}>
          {holidayLabel
            ? t('workTime.dayOffHoliday', { name: holidayLabel })
            : t(approvedAbsence!.half_day ? 'workTime.dayOffAbsenceHalf' : 'workTime.dayOffAbsence', { type: absenceLabel(approvedAbsence!.absence_type) })}
        </Alert>
      )}
      {hasDay && (
        <Box>
          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.4 }}>
            {t('workTime.sameDay')}
          </Typography>
          {context.entries.length > 0 && (
            // About five rows; more scroll within the list, not the dialog.
            <Box sx={{ maxHeight: 150, overflowY: 'auto', border: 1, borderColor: 'divider', borderRadius: 1, mt: 0.5 }}>
              {context.entries.map((e) => {
                const clash = context.overlaps.includes(e.id);
                return (
                  <Box
                    key={e.id}
                    sx={{
                      display: 'flex', alignItems: 'center', gap: 1.5, px: 1.25, py: 0.5,
                      '& + &': { borderTop: 1, borderColor: 'divider' },
                      ...(clash ? { bgcolor: 'error.main', color: 'error.contrastText' } : {}),
                    }}
                  >
                    <Typography variant="body2" sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                      {timeOf(e.check_in)} – {e.check_out ? timeOf(e.check_out) : t('workTime.running')}
                    </Typography>
                    <Typography variant="body2" sx={{ whiteSpace: 'nowrap', opacity: 0.8, fontVariantNumeric: 'tabular-nums' }}>
                      {formatDuration(e.check_in, e.check_out)}
                    </Typography>
                    {homeOfficeEnabled && e.home_office && <HomeIcon fontSize="small" aria-label={t('workTime.homeOffice')} />}
                    <Typography variant="body2" noWrap sx={{ minWidth: 0, opacity: 0.8 }}>{e.comment || ''}</Typography>
                  </Box>
                );
              })}
            </Box>
          )}
          {(context.absences.length > 0 || holidayLabel) && (
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 0.75 }}>
              {holidayLabel && <Chip size="small" color="secondary" variant="outlined" label={holidayLabel} />}
              {context.absences.map((a) => (
                <Chip
                  key={a.id}
                  size="small"
                  color={a.status === 'approved' ? 'info' : 'default'}
                  variant="outlined"
                  label={[
                    absenceLabel(a.absence_type),
                    a.half_day ? t('workTime.absenceHalfDay') : null,
                    a.status === 'pending' ? t('workTime.absencePending') : null,
                  ].filter(Boolean).join(' · ')}
                />
              ))}
            </Box>
          )}
        </Box>
      )}
      {context.findings.length > 0 && (
        <Alert
          severity="warning"
          sx={{ py: 0, '& .MuiAlert-message': { width: '100%' } }}
          action={
            <Button color="inherit" size="small" onClick={() => setHintsOpen((o) => !o)} aria-expanded={hintsOpen}>
              {hintsOpen ? t('workTime.actHintsHide') : t('workTime.actHintsShow')}
            </Button>
          }
        >
          <Typography variant="body2" sx={{ fontWeight: 600, lineHeight: '30px' }}>
            {t('workTime.actHintsCount', { law: context.law ? packText(context.law, locale) : t('reports.report.workingTimeAct'), count: String(context.findings.length) })}
          </Typography>
          <Collapse in={hintsOpen} unmountOnExit>
            <Box component="ul" sx={{ m: 0, mb: 0.5, pl: 2.5 }}>
              {context.findings.map((f, i) => (
                <li key={i}>
                  <Typography variant="body2">
                    {t(f.check === 'dailyRest' && f.after ? 'workTime.act.dailyRestAfter' : `workTime.act.${f.check}`, { duration: formatDurationMinutes(f.minutes) })}
                  </Typography>
                </li>
              ))}
            </Box>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>{t('workTime.actHintsNote')}</Typography>
          </Collapse>
        </Alert>
      )}
    </Box>
  );
}
