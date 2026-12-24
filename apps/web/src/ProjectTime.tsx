import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  LinearProgress,
  MenuItem,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import { Button } from './Button';
import { HoursByDayChart } from './HoursByDayChart';
import { bucket, entryDay, groupByDay, minutes, periodLabel, periodRange, shiftPeriod, todayDate, type Entry, type PeriodType } from './aggregate';
import { useI18n } from './i18n';
import { formatDurationMinutes, formatLocaleDate, formatWeekdayDate, regionalLocale } from './localeFormat';
import { CollapsibleCard, ConfirmDialog, PageHeader, PersonPicker, TableEmptyRow } from './components';
import BalanceOverview from './BalanceOverview';
import { AddIcon, ChevronLeftIcon, ChevronRightIcon, ContentCopyIcon, DeleteIcon, EditIcon, ScheduleIcon } from './icons';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import dayjs, { type Dayjs } from 'dayjs';
import { ClockTimeField, DurationField } from './TimeFields';
import WeekReport from './WeekReport';
import { errorText } from './errorText';
import { RecordHistoryLine } from './RecordHistory';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';
const DEFAULT_PROJECT_TIME_START = '08:00';
const PROJECT_TIME_ERRORS = new Set(['description-required', 'period-locked', 'forbidden', 'not-found', 'unknown-user', 'project-not-allowed', 'unknown-project', 'subproject-closed']);
const DURATION_PRESETS = [15, 30, 60, 120, 240, 480];
/** Which of the page's blocks are folded (CollapsibleCard), per browser. */
const FOLD_KEY = 'projectTime.collapsed';
const GROUP_KEY = 'projectTime.groupByDay';


interface Option {
  id: string;
  name: string;
  /** Subprojects only: closed for booking (e.g. its case archived), offered only for an entry already on it. */
  closed_at?: string | null;
  /** Projects only: whether the person shown may book on it (its teams, `team_ids`). */
  bookable?: boolean;
  /** Projects only: the customer it bills; its time then needs an item text (the customer sees it). */
  customer_id?: string | null;
}

interface Draft {
  id: string;
  date: string;
  startTime: string | null;
  durationMinutes: number | null;
  projectId: string;
  subprojectId: string;
  comment: string;
  description: string;
}

interface OverlapEntry {
  id: string;
  start_time: string;
  end_time: string;
  comment: string | null;
}

interface OverlapConfirm {
  overlaps: OverlapEntry[];
}

/** A submitted or approved project month: that project's time in that month can't change. */
interface ProjectLock {
  project_id: string;
  period_start: string;
  status: 'submitted' | 'approved';
}

function splitLocal(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

function timeOf(iso: string, locale: string): string {
  return new Date(iso).toLocaleTimeString(regionalLocale(locale), { hour: '2-digit', minute: '2-digit' });
}

function minutesBetween(startIso: string, endIso: string): number {
  return Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 60000);
}

function toIso(date: string, time: string): string {
  return new Date(`${date}T${time}`).toISOString();
}

/** "HH:mm" plus minutes, as "HH:mm" (wrapping past midnight). */
function endClock(start: string, mins: number): string {
  const [h, m] = start.split(':').map(Number);
  const total = (h * 60 + m + mins) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function addMinutesIso(startIso: string, mins: number): string {
  return new Date(new Date(startIso).getTime() + mins * 60000).toISOString();
}

export interface ProjectTimeProps {
  orgId: string;
  userId: string;
  useProjectTimeRanges: boolean;
  authHeaders: () => Promise<Record<string, string>>;
  projectsVersion?: number;
  /** Opens the page on this person (from the team overview). */
  initialPersonId?: string;
  /** The organization records working time (module `workTime`); without it no attendance, target or balances show. */
  workTime?: boolean;
}

export default function ProjectTime({ orgId, userId, useProjectTimeRanges, authHeaders, projectsVersion = 0, initialPersonId, workTime = true }: ProjectTimeProps) {
  const { t, locale } = useI18n();
  const [periodType, setPeriodType] = useState<PeriodType>('week');
  const [periodAnchor, setPeriodAnchor] = useState(() => todayDate());
  const [entries, setEntries] = useState<Entry[]>([]);
  // Bumped on every reload, so the week report and balances follow changes.
  const [entriesVersion, setEntriesVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [projects, setProjects] = useState<Option[]>([]);
  const [subprojectsByProject, setSubprojectsByProject] = useState<Record<string, Option[]>>({});
  // The project used last: a new entry starts with it.
  const [projectId, setProjectId] = useState('');
  const [subprojectId, setSubprojectId] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [overlapConfirm, setOverlapConfirm] = useState<OverlapConfirm | null>(null);
  // "More project time than working time" warning; confirming resends with both acknowledgements.
  const [attendanceConfirm, setAttendanceConfirm] = useState<{ message: string; overlapAck: boolean } | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  // A day picked in the overview (week report, chart, period table): the entries below show only that day.
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [groupDays, setGroupDays] = useState(() => { try { return localStorage.getItem(GROUP_KEY) === '1'; } catch { return false; } });
  const [locks, setLocks] = useState<ProjectLock[]>([]);
  // Whose project time is shown: one's own, or (manager/HR) someone whose hours one may correct.
  const [personId, setPersonId] = useState(initialPersonId ?? userId);
  const isSelf = personId === userId;
  // Higher up the reporting line than the direct manager: the person's records are read-only here.
  const [pickedEditable, setPickedEditable] = useState<boolean | null>(null);
  const canEdit = isSelf || pickedEditable === true;
  // Back to the opened person (or oneself) when the org or user changes; also runs on mount.
  useEffect(() => setPersonId(initialPersonId ?? userId), [orgId, userId, initialPersonId]);
  // Another period or person: no day stays picked.
  useEffect(() => setSelectedDay(null), [orgId, personId, periodType, periodAnchor]);

  const rows = useMemo(() => bucket(entries, 'daily'), [entries]);
  const total = rows.reduce((s, r) => s + r.minutes, 0);
  const bookableProjects = projects.filter((p) => p.bookable !== false);
  const draftSubprojects = draft ? (subprojectsByProject[draft.projectId] ?? []).filter((s) => !s.closed_at || s.id === draft.subprojectId) : [];

  const lockOf = (pid: string | null | undefined, date: string) =>
    pid ? locks.find((l) => l.project_id === pid && l.period_start === `${date.slice(0, 7)}-01`) ?? null : null;
  // The new or changed entry's project month already handed in (its project timesheet submitted or approved).
  const draftLock = draft ? lockOf(draft.projectId, draft.date) : null;

  async function loadSubprojects(pid: string) {
    if (!pid) return;
    try {
      const res = await fetch(`${API}/projects/${pid}/subprojects`, { headers: await authHeaders() });
      const data = await res.json();
      setSubprojectsByProject((prev) => ({ ...prev, [pid]: Array.isArray(data) ? data : [] }));
    } catch { /* offline fallback */ }
  }

  async function reloadEntries() {
    setLoading(true);
    const { from, to } = periodRange(periodType, periodAnchor);
    try {
      const res = await fetch(
        `${API}/organizations/${orgId}/project-time?userId=${personId}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        { headers: await authHeaders() },
      );
      const data = await res.json();
      if (Array.isArray(data.entries)) setEntries(data.entries);
      setEntriesVersion((v) => v + 1);
    } catch {
      /* offline fallback */
    } finally {
      setLoading(false);
    }
  }

  async function reloadProjects() {
    try {
      // `bookable` is worked out for the person whose time is shown, not for the caller.
      const res = await fetch(`${API}/organizations/${orgId}/projects?bookableFor=${personId}`, { headers: await authHeaders() });
      const data: Option[] = await res.json();
      if (Array.isArray(data)) {
        setProjects(data);
        // A project chosen for someone else may not be open to the person now shown.
        setProjectId((current) => (current && !data.some((p) => p.id === current && p.bookable !== false) ? '' : current));
      }
    } catch { /* offline fallback */ }
  }

  async function reloadPeriods() {
    try {
      const res = await fetch(`${API}/organizations/${orgId}/project-timesheets/locks?userId=${personId}`, { headers: await authHeaders() });
      const data = await res.json();
      if (Array.isArray(data)) setLocks(data);
    } catch { /* offline fallback */ }
  }

  useEffect(() => {
    setSubprojectsByProject({});
    void reloadProjects();
    void reloadPeriods();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, personId, projectsVersion]);

  useEffect(() => {
    void reloadEntries();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, personId, periodType, periodAnchor]);

  useEffect(() => {
    void loadSubprojects(projectId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  useEffect(() => {
    if (draft) void loadSubprojects(draft.projectId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft?.projectId]);

  // Opened for a project (`#/time?project=<id>&subproject=<id>`, e.g. a case's "Zeit erfassen"): once the projects are
  // in, the entry dialog opens with them (when the person may book on it), once per page; the address keeps its query
  // until the dialog is closed or saved (the page may be built twice on the way, the second one opens it again).
  const prefilled = useRef(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
    const pid = params.get('project');
    if (!pid || !projects.length || !canEdit || prefilled.current) return;
    prefilled.current = true;
    if (!projects.some((p) => p.id === pid && p.bookable !== false)) { dropPrefill(); return; }
    newDraft(undefined, { projectId: pid, subprojectId: params.get('subproject') ?? '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects, canEdit]);

  /** The message for a refused save; the attendance check names the day and both totals. */
  function saveError(data: { error?: string; date?: string; projectMinutes?: number; attendanceMinutes?: number }, fallbackKey: string): string {
    if (data.error === 'project-exceeds-attendance-confirm') {
      return t('time.error.project-exceeds-attendance', {
        date: data.date ? formatLocaleDate(data.date, locale) : '',
        project: formatDurationMinutes(data.projectMinutes ?? 0),
        attendance: formatDurationMinutes(data.attendanceMinutes ?? 0),
      });
    }
    return PROJECT_TIME_ERRORS.has(data.error ?? '') ? t(`time.error.${data.error}`) : t(fallbackKey, { error: errorText(t, data) });
  }

  async function saveDraft(acknowledgeOverlap = false, acknowledgeAttendance = false) {
    if (!draft) return;
    setError(null);
    setSuccess(null);
    if (draftDurationInvalid || draft.durationMinutes === null) return;
    const draftStartTime = toIso(draft.date, useProjectTimeRanges ? draft.startTime! : DEFAULT_PROJECT_TIME_START);
    const patch = {
      startTime: draftStartTime,
      endTime: addMinutesIso(draftStartTime, draft.durationMinutes),
      projectId: draft.projectId || null,
      subprojectId: draft.subprojectId || null,
      comment: draft.comment,
      description: draft.description,
    };
    try {
      // A new entry ("Eintrag hinzufügen", no id) is created, a changed one patched.
      const acks = { acknowledgeOverlap: acknowledgeOverlap || undefined, acknowledgeAttendance: acknowledgeAttendance || undefined };
      const res = draft.id
        ? await fetch(`${API}/project-time/${draft.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
          body: JSON.stringify({ ...patch, ...acks }),
        })
        : await fetch(`${API}/organizations/${orgId}/project-time`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
          body: JSON.stringify({
            ...patch, projectId: patch.projectId ?? undefined, subprojectId: patch.subprojectId ?? undefined, ...acks,
            userId: isSelf ? undefined : personId,
          }),
        });
      const data = await res.json();
      if (data.ok === false) {
        if (data.error === 'overlapping-entry-confirm') {
          setOverlapConfirm({ overlaps: data.overlaps ?? [] });
          return;
        }
        if (data.error === 'project-exceeds-attendance-confirm') {
          setOverlapConfirm(null);
          setAttendanceConfirm({ message: saveError(data, draft.id ? 'time.saveFailed' : 'time.addFailed'), overlapAck: acknowledgeOverlap });
          return;
        }
        setError(saveError(data, draft.id ? 'time.saveFailed' : 'time.addFailed'));
        return;
      }
      setOverlapConfirm(null);
      setAttendanceConfirm(null);
      // The next new entry starts with the project just used.
      if (!draft.id) { setProjectId(draft.projectId); setSubprojectId(draft.subprojectId); }
      setDraft(null);
      dropPrefill();
      setSuccess(t(draft.id ? 'time.saved' : 'time.added'));
      await reloadEntries();
    } catch {
      setError(t('common.cannotReachApi'));
    }
  }

  /**
   * A new entry, the only way to add one ("Eintrag hinzufügen", "+" on a day, a cell of the weekly report,
   * "Duplizieren"): the dialog, on the day given (else the picked day, else today), starting where that day's last entry
   * ends, with the project used last unless `preset` gives what to fill in.
   */
  function newDraft(day?: string, preset?: Partial<Pick<Draft, 'projectId' | 'subprojectId' | 'durationMinutes' | 'startTime' | 'comment' | 'description'>>) {
    const date = day ?? selectedDay ?? todayDate();
    const ends = entries.filter((e) => splitLocal(e.start_time).date === date).map((e) => splitLocal(e.end_time).time).sort();
    setOverlapConfirm(null);
    const pid = preset?.projectId ?? projectId;
    if (pid) void loadSubprojects(pid);
    setDraft({
      id: '', date, startTime: ends.length ? ends[ends.length - 1] : DEFAULT_PROJECT_TIME_START, durationMinutes: 60,
      projectId, subprojectId, comment: '', description: '', ...preset,
    });
  }

  /** The address without a project to open (`?project=`), once its dialog is done. */
  function dropPrefill() {
    const [base, query] = window.location.hash.split('?');
    if (query && new URLSearchParams(query).has('project')) window.history.replaceState(null, '', base);
  }

  function closeDraft() {
    dropPrefill();
    setDraft(null);
    setOverlapConfirm(null);
  }

  async function removeEntry(id: string) {
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`${API}/project-time/${id}`, { method: 'DELETE', headers: await authHeaders() });
      const data = await res.json();
      if (data.ok === false) {
        setError(PROJECT_TIME_ERRORS.has(data.error) ? t(`time.error.${data.error}`) : t('time.removeFailed', { error: errorText(t, data) }));
        return;
      }
      setSuccess(t('time.removed'));
      await reloadEntries();
    } catch {
      setError(t('common.cannotReachApi'));
    }
  }

  /** "Duplizieren": a new entry like this one (project, length, texts), on the picked day or today, after its last entry. */
  function duplicateEntry(e: Entry) {
    newDraft(undefined, {
      projectId: e.project_id ?? '', subprojectId: e.subproject_id ?? '', durationMinutes: Math.max(5, minutesBetween(e.start_time, e.end_time)),
      comment: e.comment ?? '', description: e.description ?? '',
    });
  }

  const isCustomer = (id: string) => !!projects.find((p) => p.id === id)?.customer_id;
  const draftTextMissing = !!draft && isCustomer(draft.projectId) && !draft.description.trim();
  const draftDurationInvalid = !!draft && (!(draft.durationMinutes && draft.durationMinutes > 0) || (useProjectTimeRanges && !draft.startTime));
  const sortedEntries = useMemo(
    () => [...entries].sort((a, b) => (a.start_time < b.start_time ? 1 : -1)),
    [entries],
  );
  // The day the entries are narrowed to (none in the day view, which is one day anyway).
  const dayFilter = periodType === 'day' ? null : selectedDay;
  const shownEntries = useMemo(
    () => (dayFilter ? sortedEntries.filter((e) => entryDay(e) === dayFilter) : sortedEntries),
    [sortedEntries, dayFilter],
  );
  // Picking a day narrows the entries to it; a new entry then starts on it.
  const pickDay = (day: string) => setSelectedDay(selectedDay === day ? null : day);

  /** One entry's row; in a day group without its date (the group's heading says it). */
  const entryRow = (e: Entry, showDate: boolean) => {
                const entryLocked = lockOf(e.project_id, splitLocal(e.start_time).date) !== null;
                return (
                  <TableRow key={e.id} hover>
                    <TableCell>{showDate ? new Date(e.start_time).toLocaleDateString(regionalLocale(locale)) : ''}</TableCell>
                    <TableCell>{timeOf(e.start_time, locale)} – {timeOf(e.end_time, locale)}</TableCell>
                    <TableCell align="right">{formatDurationMinutes(minutes(e))}</TableCell>
                    <TableCell>{e.project_name ?? '—'}</TableCell>
                    <TableCell>{e.subproject_name ?? '—'}</TableCell>
                    <TableCell>{e.description || '—'}</TableCell>
                    <TableCell>{e.comment || '—'}</TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                      {canEdit && (
                      <>
                      <Tooltip title={t('time.duplicate')}>
                        <IconButton size="small" aria-label={t('time.duplicate')} onClick={() => duplicateEntry(e)}>
                          <ContentCopyIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title={t('time.edit')}>
                        <span>
                          <IconButton
                            size="small"
                            disabled={entryLocked}
                            aria-label={t('time.edit')}
                            onClick={() => {
                              const { date, time } = splitLocal(e.start_time);
                              setOverlapConfirm(null);
                              setDraft({
                                id: e.id,
                                date,
                                startTime: time,
                                durationMinutes: minutesBetween(e.start_time, e.end_time),
                                projectId: e.project_id ?? '',
                                subprojectId: e.subproject_id ?? '',
                                comment: e.comment ?? '',
                                description: e.description ?? '',
                              });
                            }}
                          >
                            <EditIcon fontSize="small" />
                          </IconButton>
                        </span>
                      </Tooltip>
                      <Tooltip title={t('time.remove')}>
                        <span>
                          <IconButton
                            size="small"
                            color="error"
                            disabled={entryLocked}
                            aria-label={t('time.remove')}
                            onClick={() => setConfirmRemoveId(e.id)}
                          >
                            <DeleteIcon fontSize="small" />
                          </IconButton>
                        </span>
                      </Tooltip>
                      </>
                      )}
                    </TableCell>
                  </TableRow>
                );
  };

  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <PageHeader
        title={t('nav.timeTracking')}
        end={<PersonPicker orgId={orgId} kind="time" selfId={userId} value={personId} onChange={setPersonId} authHeaders={authHeaders} highlight={!!initialPersonId} onEditableChange={setPickedEditable} />}
      />

      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      {success && <Alert severity="success" onClose={() => setSuccess(null)}>{success}</Alert>}
      {!canEdit && pickedEditable === false && <Alert severity="info">{t('people.readOnly')}</Alert>}
      <Paper sx={{ p: 2 }}>
        <Box sx={{ display: 'flex', gap: 2, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap' }}>
            <Typography variant="h6">
              {t('time.overview')} — {periodLabel(periodType, periodAnchor, regionalLocale(locale))}
            </Typography>
            <Chip
              color="primary"
              variant="outlined"
              size="small"
              label={t('time.hoursFormat', { formatted: formatDurationMinutes(total), minutes: Math.round(total) })}
            />
          </Box>
          <ToggleButtonGroup value={periodType} exclusive onChange={(_, v) => v && setPeriodType(v)} size="small">
            <ToggleButton value="day">{t('time.day')}</ToggleButton>
            <ToggleButton value="week">{t('time.week')}</ToggleButton>
            <ToggleButton value="month">{t('time.month')}</ToggleButton>
          </ToggleButtonGroup>
        </Box>

        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', mt: 1.5, flexWrap: 'wrap' }}>
          <Button size="small" startIcon={<ChevronLeftIcon fontSize="small" />} onClick={() => setPeriodAnchor((a) => shiftPeriod(periodType, a, -1))}>
            {t('time.prev').replace('‹ ', '')}
          </Button>
          <TextField
            type={periodType === 'month' ? 'month' : 'date'}
            size="small"
            value={periodType === 'month' ? periodAnchor.slice(0, 7) : periodAnchor}
            onChange={(e) => {
              if (!e.target.value) return;
              setPeriodAnchor(periodType === 'month' ? `${e.target.value}-01` : e.target.value);
            }}
          />
          <Button size="small" endIcon={<ChevronRightIcon fontSize="small" />} onClick={() => setPeriodAnchor((a) => shiftPeriod(periodType, a, 1))}>
            {t('time.next').replace(' ›', '')}
          </Button>
          {periodAnchor !== todayDate() && (
            <Button size="small" onClick={() => setPeriodAnchor(todayDate())}>{t('time.today')}</Button>
          )}
          {canEdit && (
            <Button size="small" variant="contained" startIcon={<AddIcon fontSize="small" />} sx={{ ml: 'auto' }} onClick={() => newDraft()}>
              {t('workTime.addEntry')}
            </Button>
          )}
        </Box>

        {loading && periodType !== 'week' && <LinearProgress sx={{ mt: 1.5 }} />}

        {periodType === 'week' && (
          <WeekReport
            orgId={orgId}
            personId={personId}
            isSelf={isSelf}
            canEdit={canEdit}
            anchor={periodAnchor}
            refreshKey={entriesVersion}
            authHeaders={authHeaders}
            collapseKey={FOLD_KEY}
            onSelectDay={pickDay}
            workTime={workTime}
            onPick={(date, pid, sid) => {
              // A cell: a new entry on its day for its project (one the person may still book on).
              if (!canEdit) return;
              const bookable = !pid || bookableProjects.some((p) => p.id === pid);
              newDraft(date, { projectId: bookable ? pid ?? '' : '', subprojectId: bookable ? sid ?? '' : '' });
            }}
          />
        )}

        <Box sx={{ display: 'grid', gap: 2, mt: 2, alignItems: 'start', gridTemplateColumns: periodType === 'month' ? { xs: '1fr', lg: 'minmax(0, 1fr) 300px' } : '1fr' }}>
          {periodType !== 'day' && (
            <Box sx={{ display: 'grid', gap: 2, minWidth: 0 }}>
              <CollapsibleCard variant="outlined" collapseId="chart" storageKey={FOLD_KEY} title={t('time.chartTitle')}>
                <HoursByDayChart rows={rows} weekdays={periodType === 'week'} onPickDay={pickDay} />
              </CollapsibleCard>
              <CollapsibleCard variant="outlined" collapseId="period" storageKey={FOLD_KEY} defaultCollapsed title={t('time.period')}>
                <TableContainer>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>{t('time.date')}</TableCell>
                        <TableCell align="right">{t('approvals.duration')}</TableCell>
                        <TableCell align="right">{t('time.minutes')}</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {rows.map((r) => (
                        <TableRow
                          key={r.label}
                          hover
                          selected={r.label === dayFilter}
                          sx={{ cursor: 'pointer' }}
                          title={t('weekReport.selectDayHint')}
                          onClick={() => pickDay(r.label)}
                        >
                          <TableCell>{formatWeekdayDate(r.label, locale)}</TableCell>
                          <TableCell align="right">{formatDurationMinutes(r.minutes)}</TableCell>
                          <TableCell align="right">{Math.round(r.minutes)}</TableCell>
                        </TableRow>
                      ))}
                      {rows.length === 0 && (
                        <TableEmptyRow colSpan={3} icon={<ScheduleIcon fontSize="inherit" />} title={t('time.noEntries')} />
                      )}
                    </TableBody>
                  </Table>
                </TableContainer>
              </CollapsibleCard>
            </Box>
          )}
          {/* Balance and vacation: in the week report's side column in the week view, here otherwise. */}
          {periodType !== 'week' && workTime && (
            <BalanceOverview orgId={orgId} authHeaders={authHeaders} userId={isSelf ? undefined : personId} showToday={false} layout={periodType === 'day' ? 'row' : 'column'} collapseKey={FOLD_KEY} foldedByDefault refreshKey={entriesVersion} />
          )}
        </Box>
      </Paper>

      <CollapsibleCard
        collapseId="entries"
        storageKey={FOLD_KEY}
        title={<>{t('time.entries')} <Typography component="span" variant="body2" color="text.secondary">({shownEntries.length})</Typography></>}
        end={(
          <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap' }}>
            {dayFilter && (
              <Chip color="primary" label={t('time.onlyDay', { date: formatWeekdayDate(dayFilter, locale) })} onDelete={() => setSelectedDay(null)} title={t('time.showAllDays')} />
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
        )}
      >
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>{t('time.date')}</TableCell>
                <TableCell>{t('time.time')}</TableCell>
                <TableCell align="right">{t('approvals.duration')}</TableCell>
                <TableCell>{t('time.project')}</TableCell>
                <TableCell>{t('time.subproject')}</TableCell>
                <TableCell>{t('time.description')}</TableCell>
                <TableCell>{t('time.comment')}</TableCell>
                <TableCell align="right">{t('common.actions')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {groupDays
                ? groupByDay(shownEntries).map((g) => (
                  <Fragment key={g.day}>
                    <TableRow sx={{ bgcolor: 'action.hover' }}>
                      <TableCell colSpan={2} sx={{ fontWeight: 600 }}>{formatWeekdayDate(g.day, locale)}</TableCell>
                      <TableCell align="right" sx={{ fontWeight: 600 }}>{formatDurationMinutes(g.minutes)}</TableCell>
                      <TableCell colSpan={4} />
                      <TableCell align="right" sx={{ py: 0 }}>
                        {canEdit && (
                          <Tooltip title={t('workTime.addEntry')}>
                            <IconButton size="small" aria-label={t('workTime.addEntry')} onClick={() => newDraft(g.day)}><AddIcon fontSize="small" /></IconButton>
                          </Tooltip>
                        )}
                      </TableCell>
                    </TableRow>
                    {g.entries.map((e) => entryRow(e, false))}
                  </Fragment>
                ))
                : shownEntries.map((e) => entryRow(e, true))}
              {shownEntries.length === 0 && (
                <TableEmptyRow colSpan={8} icon={<ScheduleIcon fontSize="inherit" />} title={t('time.noEntries')} />
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </CollapsibleCard>

      <Dialog open={!!draft} onClose={closeDraft} fullWidth maxWidth="sm">
        <Box
          component="form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!draftDurationInvalid && !draftTextMissing && !draftLock) void saveDraft();
          }}
        >
          <DialogTitle>{draft?.id ? t('time.editEntry') : t('workTime.addEntry')}</DialogTitle>
          {draft && (
            <DialogContent sx={{ display: 'grid', gap: 2, pt: 1 }}>
              {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
              {draftLock && (
                <Alert severity="warning">
                  {t('time.projectLockedBanner', {
                    project: projects.find((p) => p.id === draft.projectId)?.name ?? '',
                    status: t(`timesheet.status.${draftLock.status ?? 'submitted'}`),
                  })}
                </Alert>
              )}
              <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', mt: 1 }}>
                <DatePicker
                  label={t('time.date')}
                  value={dayjs(draft.date)}
                  onChange={(d: Dayjs | null) => d && d.isValid() && setDraft({ ...draft, date: d.format('YYYY-MM-DD') })}
                  slotProps={{ textField: { size: 'small', helperText: ' ', sx: { flex: '1 1 170px' } } }}
                />
                {useProjectTimeRanges && (
                  <ClockTimeField label={t('time.start')} value={draft.startTime} onChange={(v) => setDraft({ ...draft, startTime: v })} required sx={{ flex: '1 1 110px' }} />
                )}
                <DurationField
                  label={t('workTime.duration')}
                  value={draft.durationMinutes}
                  onChange={(v) => setDraft({ ...draft, durationMinutes: v })}
                  required
                  helperText={useProjectTimeRanges && draft.startTime && draft.durationMinutes ? t('workTime.endsAt', { time: endClock(draft.startTime, draft.durationMinutes) }) : undefined}
                  sx={{ flex: '1 1 130px' }}
                />
              </Box>
              <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', alignItems: 'center', mt: -1 }}>
                <Typography variant="caption" color="text.secondary">{t('time.presets')}:</Typography>
                {DURATION_PRESETS.map((mins) => (
                  <Chip
                    key={mins}
                    size="small"
                    label={mins < 60 ? `${mins}m` : `${mins / 60}h`}
                    variant={draft.durationMinutes === mins ? 'filled' : 'outlined'}
                    color={draft.durationMinutes === mins ? 'primary' : 'default'}
                    onClick={() => setDraft({ ...draft, durationMinutes: mins })}
                  />
                ))}
              </Box>
              <TextField
                select
                label={t('time.project')}
                value={draft.projectId}
                onChange={(e) => setDraft({ ...draft, projectId: e.target.value, subprojectId: '' })}
                size="small"
              >
                <MenuItem value=""><em>{t('time.none')}</em></MenuItem>
                {/* An entry keeps its project even when the person is no longer in its teams. */}
                {projects
                  .filter((p) => p.bookable !== false || p.id === entries.find((e) => e.id === draft.id)?.project_id)
                  .map((p) => (<MenuItem key={p.id} value={p.id}>{p.name}</MenuItem>))}
              </TextField>
              <TextField
                select
                label={t('time.subproject')}
                value={draft.subprojectId}
                onChange={(e) => setDraft({ ...draft, subprojectId: e.target.value })}
                size="small"
                disabled={!draft.projectId || draftSubprojects.length === 0}
              >
                <MenuItem value=""><em>{t('time.none')}</em></MenuItem>
                {draftSubprojects.map((s) => (<MenuItem key={s.id} value={s.id}>{s.name}</MenuItem>))}
              </TextField>
              <Tooltip title={t('time.description.hint')}>
                <TextField
                  label={t('time.description')}
                  placeholder={t('time.description.placeholder')}
                  required={isCustomer(draft.projectId)}
                  error={draftTextMissing}
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  size="small"
                  inputProps={{ maxLength: 500 }}
                />
              </Tooltip>
              <TextField
                label={t('time.comment')}
                value={draft.comment}
                onChange={(e) => setDraft({ ...draft, comment: e.target.value })}
                size="small"
                multiline
                minRows={2}
                sx={{ '& textarea': { resize: 'vertical' } }}
              />
              {draft.id && (
                <RecordHistoryLine orgId={orgId} authHeaders={authHeaders} table="project_times" id={draft.id}
                  labels={{ project_id: t('time.project'), subproject_id: t('time.subproject'), start_time: t('time.start'), end_time: t('time.end'), comment: t('time.comment'), description: t('time.description') }} />
              )}
            </DialogContent>
          )}
          <DialogActions>
            <Button onClick={closeDraft}>{t('time.cancel')}</Button>
            <Button type="submit" variant="contained" disabled={draftDurationInvalid || draftTextMissing || !!draftLock}>{t('time.save')}</Button>
          </DialogActions>
        </Box>
      </Dialog>

      <Dialog open={!!attendanceConfirm} onClose={() => setAttendanceConfirm(null)} fullWidth maxWidth="xs">
        <DialogTitle>{t('time.attendanceTitle')}</DialogTitle>
        <DialogContent sx={{ display: 'grid', gap: 1, pt: 1 }}>
          <Typography variant="body2">{attendanceConfirm?.message}</Typography>
          <Typography variant="body2">{t('time.attendanceConfirm')}</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAttendanceConfirm(null)}>{t('time.cancel')}</Button>
          <Button
            variant="contained"
            onClick={() => {
              if (attendanceConfirm) void saveDraft(attendanceConfirm.overlapAck, true);
            }}
          >
            {t('time.bookAnyway')}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={!!overlapConfirm} onClose={() => setOverlapConfirm(null)} fullWidth maxWidth="xs">
        <DialogTitle>{t('time.overlapTitle')}</DialogTitle>
        <DialogContent sx={{ display: 'grid', gap: 1, pt: 1 }}>
          <Typography variant="body2">
            {overlapConfirm && overlapConfirm.overlaps.length > 1 ? t('time.overlapIntroMany') : t('time.overlapIntroOne')}
          </Typography>
          {overlapConfirm?.overlaps.map((o) => (
            <Typography key={o.id} variant="body2" color="text.secondary">
              {timeOf(o.start_time, locale)} – {timeOf(o.end_time, locale)}{o.comment ? ` (${o.comment})` : ''}
            </Typography>
          ))}
          <Typography variant="body2">{t('time.overlapConfirm')}</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOverlapConfirm(null)}>{t('time.cancel')}</Button>
          <Button
            variant="contained"
            onClick={() => {
              void saveDraft(true);
            }}
          >
            {t('time.addAnyway')}
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={!!confirmRemoveId}
        title={t('time.removeEntry')}
        message={t('time.removeEntryConfirm')}
        confirmLabel={t('time.remove')}
        cancelLabel={t('common.cancel')}
        onClose={() => setConfirmRemoveId(null)}
        onConfirm={() => {
          if (confirmRemoveId) return removeEntry(confirmRemoveId);
        }}
      />
    </Box>
  );
}
