import { Fragment, isValidElement, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Alert,
  Box,
  Chip,
  LinearProgress,
  ListSubheader,
  Menu,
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
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
  alpha,
  useTheme,
} from '@mui/material';
import { Button } from './Button';
import { holidayName, type Holiday } from '@apensum/shared/worktime';
import { useI18n } from './i18n';
import { formatDurationMinutes, formatLocaleDate, formatLocaleDateTime, formatLocaleNumber, formatSignedMinutes, orgTimeZone, regionalLocale } from './localeFormat';
import { PageHeader, TableEmptyRow } from './components';
import { BlockIcon, ChevronLeftIcon, ChevronRightIcon, ExpandLessIcon, ExpandMoreIcon, PersonIcon, GroupIcon } from './icons';
import { AbsenceBlocksDialog } from './AbsenceBlocks';
import { useLive } from './liveEvents';
import { useApi } from './useApi';
import { eventHash, type CalendarItem, type EventRow } from './Events';
import {
  absenceDaysInMonth,
  absenceOn,
  awayOn,
  blocksOn,
  datedByDay,
  daysOfMonth,
  type DatedEntry,
  GROUP_KINDS,
  peopleInFilter,
  isWeekend,
  monthOf,
  shiftMonth,
  type TeamAbsence,
  type TeamBlock,
  type TeamGroups,
} from './teamOverview';
import { PLUGIN_TEAM_VIEWS } from './plugins';
import { IncapacityStatusPanel } from './IncapacityStatusPanel';
import { SortHeader, TableExport, TableSearch, useTableView, type ExportColumn, type TableColumn } from './TableView';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

/** A core page's team table, or a plugin's (PLUGIN_TEAM_VIEWS). */
export type TeamKind = 'workTime' | 'absences' | 'timesheet' | 'time' | 'projectTimesheet' | (string & {});

/** Pages whose own view can show another person (PersonPicker): a row opens that person there. */
const OPENS_PERSON: string[] = ['workTime', 'timesheet', 'time', 'projectTimesheet'];

interface Person {
  id: string;
  name: string | null;
  email: string;
}

interface AttendanceRow {
  userId: string;
  target: number;
  attended: number;
  difference: number;
  absence: number;
  workDays: number;
  checkedIn: boolean;
  status: string;
  submittedAt: string | null;
}

interface ProjectRow {
  user_id: string;
  project_id: string | null;
  project_name: string | null;
  minutes: number;
  entries: number;
  status: string;
  submitted_at: string | null;
}

interface Overview {
  people: Person[];
  rows: unknown[];
  absences?: TeamAbsence[];
  holidays?: Holiday[];
  /** People at a location whose holidays differ from the organization's (087), by user id. */
  personHolidays?: Record<string, Holiday[]>;
  /** Vacation blocks in the month, with whom of the people shown each reaches (absences only). */
  blocks?: TeamBlock[];
  /** What the calendar filters by (absences only). */
  groups?: TeamGroups;
}

/**
 * Wraps a page for managers and HR: an "Individual" tab (the page itself) and a "Team" tab
 * with one row per person they may see. Without a team, only the page is rendered.
 * `renderOwn(personId)` renders the page, opened on that person when a team row was picked.
 */
export default function TeamView({
  orgId,
  kind,
  authHeaders,
  renderOwn,
}: {
  orgId: string;
  kind: TeamKind;
  authHeaders: () => Promise<Record<string, string>>;
  renderOwn: (personId?: string, month?: string) => ReactNode;
}) {
  const { t } = useI18n();
  const [hasTeam, setHasTeam] = useState(false);
  const [month, setMonth] = useState(monthOf());
  const [tab, setTab] = useState<'own' | 'team'>('own');
  const [personId, setPersonId] = useState<string | undefined>();

  useEffect(() => {
    let cancelled = false;
    setTab('own');
    setPersonId(undefined);
    (async () => {
      try {
        const res = await fetch(`${API}/organizations/${orgId}/team-overview?kind=${kind}&peopleOnly=1`, { headers: await authHeaders() });
        const data = await res.json();
        if (!cancelled) setHasTeam(Array.isArray(data.people) && data.people.length > 0);
      } catch {
        if (!cancelled) setHasTeam(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, kind]);

  if (!hasTeam) return <>{renderOwn()}</>;
  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ borderBottom: 1, borderColor: 'divider', minHeight: 40 }}>
        <Tab value="own" icon={<PersonIcon />} label={t('team.tab.individual')} sx={{ minHeight: 40 }} />
        <Tab value="team" icon={<GroupIcon />} label={t('team.tab.team')} sx={{ minHeight: 40 }} />
      </Tabs>
      {tab === 'own' ? (
        <Fragment key={personId ?? 'self'}>{renderOwn(personId, personId ? month : undefined)}</Fragment>
      ) : (
        <TeamOverview
          orgId={orgId}
          kind={kind}
          month={month}
          onMonth={setMonth}
          authHeaders={authHeaders}
          onOpenPerson={
            OPENS_PERSON.includes(kind) || PLUGIN_TEAM_VIEWS.some((v) => v.kind === kind && v.opensPerson)
              ? (id) => {
                  setPersonId(id);
                  setTab('own');
                }
              : undefined
          }
        />
      )}
    </Box>
  );
}

/**
 * The team calendar page (`nav.calendar`): the Absences page's team calendar on its own, for HR and managers, with a
 * band of the month's dates: the Termine the caller sees and the modules' entries (e.g. a club's events), each
 * opening its page.
 */
export function TeamCalendar({ orgId, authHeaders }: { orgId: string; authHeaders: () => Promise<Record<string, string>> }) {
  const { t } = useI18n();
  const [month, setMonth] = useState(monthOf());
  const days = daysOfMonth(month);
  const dates = useApi<{ events?: EventRow[]; items?: CalendarItem[] }>(
    `${API}/organizations/${orgId}/events?from=${days[0]}&to=${days[days.length - 1]}`, authHeaders, { live: ['events'] });
  const dated: DatedEntry[] = useMemo(() => [
    ...(dates.data?.events ?? []).map((e) => ({ key: e.id, kind: 'event' as const, source: '', title: e.title, startsAt: e.startsAt, allDay: e.allDay, cancelled: e.cancelled, color: null, hash: eventHash(e) })),
    ...(dates.data?.items ?? []).map((x) => ({ key: x.id, kind: 'item' as const, source: x.source, title: x.title, startsAt: x.startsAt, allDay: x.allDay, cancelled: false, color: x.color, hash: x.hash })),
  ], [dates.data]);
  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <PageHeader title={t('nav.calendar')} subtitle={t('team.calendarPage.subtitle')} />
      <TeamOverview orgId={orgId} kind="absences" month={month} onMonth={setMonth} authHeaders={authHeaders} dated={dated} />
    </Box>
  );
}

function TeamOverview({
  orgId,
  kind,
  month,
  onMonth: setMonth,
  authHeaders,
  onOpenPerson,
  dated,
}: {
  orgId: string;
  kind: TeamKind;
  month: string;
  onMonth: (month: string) => void;
  authHeaders: () => Promise<Record<string, string>>;
  onOpenPerson?: (userId: string) => void;
  /** The team calendar page's band of dates (Termine and the modules' entries). */
  dated?: DatedEntry[];
}) {
  const { t, locale } = useI18n();
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [layout, setLayout] = useState<'table' | 'calendar'>(kind === 'absences' ? 'calendar' : 'table');
  // Absences: which people the calendar and table show ('all', 'reports', '<kind>:<id>'), the blocks dialog.
  const [filter, setFilter] = useState('all');
  const [blocksOpen, setBlocksOpen] = useState(false);
  // Absences and blocks others change load again live.
  const [stamp, setStamp] = useState(0);
  useLive(() => setStamp((n) => n + 1), kind === 'absences' ? ['absences', 'absence_blocks'] : null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const res = await fetch(`${API}/organizations/${orgId}/team-overview?kind=${kind}&month=${month}`, { headers: await authHeaders() });
        const body = await res.json();
        if (cancelled) return;
        if (body.ok === false) setError(t('team.loadFailed'));
        setData({ people: body.people ?? [], rows: body.rows ?? [], absences: body.absences ?? [], holidays: body.holidays ?? [], personHolidays: body.personHolidays ?? {}, blocks: body.blocks ?? [], groups: body.groups });
      } catch {
        if (!cancelled) setError(t('team.loadFailed'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, kind, month, stamp]);

  const monthLabel = new Date(`${month}-01T12:00:00`).toLocaleDateString(regionalLocale(locale), { month: 'long', year: 'numeric' });
  // A group the month no longer has (or no direct reports left) goes back to everyone.
  const filterGone =
    filter !== 'all' &&
    !!data?.groups &&
    (filter === 'reports' ? data.groups.directReports.length === 0 : !GROUP_KINDS.some((k) => data.groups![k].some((g) => `${k}:${g.id}` === filter)));
  const activeFilter = filterGone ? 'all' : filter;
  const kept = kind === 'absences' ? peopleInFilter(data?.groups, activeFilter) : null;
  const people = (data?.people ?? []).filter((p) => !kept || kept.has(p.id));
  const shown = data ? { ...data, people } : null;

  return (
    <Paper sx={{ p: 2, display: 'grid', gap: 2 }}>
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
        <Typography variant="subtitle1" sx={{ minWidth: 150, fontWeight: 600 }}>{monthLabel}</Typography>
        <Button size="small" startIcon={<ChevronLeftIcon fontSize="small" />} onClick={() => setMonth(shiftMonth(month, -1))}>
          {t('time.prev').replace('‹ ', '')}
        </Button>
        <TextField type="month" size="small" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        <Button size="small" endIcon={<ChevronRightIcon fontSize="small" />} onClick={() => setMonth(shiftMonth(month, 1))}>
          {t('time.next').replace(' ›', '')}
        </Button>
        {month !== monthOf() && <Button size="small" onClick={() => setMonth(monthOf())}>{t('team.thisMonth')}</Button>}
        {kind === 'absences' && (
          <ToggleButtonGroup size="small" exclusive value={layout} onChange={(_, v) => v && setLayout(v)} sx={{ ml: 'auto' }}>
            <ToggleButton value="calendar">{t('team.calendar')}</ToggleButton>
            <ToggleButton value="table">{t('team.table')}</ToggleButton>
          </ToggleButtonGroup>
        )}
      </Box>
      {kind === 'absences' && data?.groups && (
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
          <TextField select size="small" label={t('team.filter')} value={activeFilter} onChange={(e) => setFilter(e.target.value)} sx={{ minWidth: 240 }}>
            <MenuItem value="all">{t('team.filter.all')}</MenuItem>
            {data.groups.directReports.length > 0 && <MenuItem value="reports">{t('team.filter.reports')}</MenuItem>}
            {GROUP_KINDS.flatMap((k) =>
              data.groups![k].length === 0
                ? []
                : [
                    <ListSubheader key={k}>{t(`team.filter.${k}`)}</ListSubheader>,
                    ...data.groups![k].map((g) => (
                      <MenuItem key={`${k}:${g.id}`} value={`${k}:${g.id}`}>{`${g.name} (${g.userIds.length})`}</MenuItem>
                    )),
                  ],
            )}
          </TextField>
          <Button size="small" variant="outlined" startIcon={<BlockIcon fontSize="small" />} onClick={() => setBlocksOpen(true)} sx={{ ml: 'auto' }}>
            {t('absenceBlocks.title')}
          </Button>
          <AbsenceBlocksDialog open={blocksOpen} onClose={() => setBlocksOpen(false)} orgId={orgId} authHeaders={authHeaders} />
        </Box>
      )}
      <Typography variant="body2" color="text.secondary">
        {onOpenPerson ? t('team.hintOpen') : t('team.hintExpand')}
      </Typography>
      {loading && <LinearProgress />}
      {error && <Alert severity="error">{error}</Alert>}
      {data && kind === 'absences' && layout === 'calendar' && (
        <AbsenceCalendar month={month} people={people} absences={data.absences ?? []} holidays={data.holidays ?? []} personHolidays={data.personHolidays ?? {}} blocks={data.blocks ?? []} dated={dated ?? []} />
      )}
      {shown && !(kind === 'absences' && layout === 'calendar') && (
        <TeamTable
          kind={kind}
          month={month}
          data={shown}
          expanded={expanded}
          onRow={(id) => (onOpenPerson ? onOpenPerson(id) : setExpanded((e) => (e === id ? null : id)))}
          expandable={!onOpenPerson}
          name={`${t('team.tab.team')} ${monthLabel}`}
          orgId={orgId}
          authHeaders={authHeaders}
        />
      )}
    </Paper>
  );
}

/** A status as a chip: `<prefix>.<status>` as its text, colored by how far it got. */
export function StatusChip({ status, prefix }: { status: string; prefix: string }) {
  const { t } = useI18n();
  const color = status === 'approved' || status === 'finished' ? 'success' : status === 'rejected' ? 'error' : status === 'open' || status === 'not_recorded' || status === 'in_preparation' ? 'default' : 'warning';
  return <Chip size="small" color={color} variant={color === 'default' ? 'outlined' : 'filled'} label={t(`${prefix}.${status}`)} />;
}

function useAbsenceTypeLabel() {
  const { t } = useI18n();
  return (type: string | null) => {
    if (!type) return '';
    const label = t(`absences.type.${type}`);
    return label === `absences.type.${type}` ? type : label;
  };
}

function TeamTable({
  kind,
  month,
  data,
  expanded,
  onRow,
  expandable,
  name,
  orgId,
  authHeaders,
}: {
  kind: TeamKind;
  /** The table's name in an export (the tab and the month). */
  name: string;
  month: string;
  data: Overview;
  expanded: string | null;
  onRow: (userId: string) => void;
  expandable: boolean;
  orgId: string;
  authHeaders: () => Promise<Record<string, string>>;
}) {
  const { t, locale } = useI18n();
  const typeLabel = useAbsenceTypeLabel();
  const fullHolidays = useMemo(() => new Set((data.holidays ?? []).filter((h) => h.fraction >= 1).map((h) => h.date)), [data.holidays]);
  const money = (pairs: [string, number][]) => (pairs.length ? pairs.map(([c, v]) => `${c} ${formatLocaleNumber(Math.round(v * 100) / 100, locale)}`).join(' · ') : '—');
  const date = (iso: string | null) => (iso ? formatLocaleDate(iso.slice(0, 10), locale) : '—');

  // The absences' figures per person: shown in the cells and sorted by.
  const absenceList = data.absences ?? [];
  const absenceStats = (id: string) => {
    const mine = absenceList.filter((a) => a.user_id === id);
    return {
      mine,
      days: mine.filter((a) => a.status === 'approved').reduce((s, a) => s + absenceDaysInMonth(a, month, fullHolidays), 0),
      pending: mine.filter((a) => a.status === 'pending').length,
      types: [...new Set(mine.filter((a) => a.status !== 'rejected').map((a) => typeLabel(a.absence_type)))].join(', '),
    };
  };

  // Search and sort by person (most cells are rendered, not values), and by the absences' columns; the caller first otherwise.
  const columns: TableColumn<Person>[] = [
    { key: 'person', value: (p) => p.name ?? p.email },
    { key: 'email', value: (p) => p.email },
  ];
  if (kind === 'absences') {
    columns.push(
      { key: 'days', value: (p) => absenceStats(p.id).days, search: false },
      { key: 'pending', value: (p) => absenceStats(p.id).pending || null, search: false },
      { key: 'types', value: (p) => absenceStats(p.id).types || null },
    );
  }
  const view = useTableView(`core.team.${kind}`, data.people, columns);
  const byUser = <T extends { user_id?: string; userId?: string }>(rows: T[], id: string) => rows.filter((r) => (r.user_id ?? r.userId) === id);
  const rows = data.rows as never[];

  let headers: string[];
  // The column each header sorts by (useTableView's keys), where it sorts.
  let sortKeys: (string | undefined)[] = [];
  let cells: (id: string) => ReactNode[];
  let details: ((id: string) => ReactNode) | null = null;
  // The cells as text for the export (the same as `cells`, without chips and colors).
  let texts: (id: string) => (string | number | null)[] = (id) => cells(id).map(plainText);

  switch (kind) {
    case 'workTime':
    case 'timesheet': {
      const att = rows as AttendanceRow[];
      headers =
        kind === 'workTime'
          ? [t('team.col.now'), t('team.col.workDays'), t('timesheet.target'), t('team.col.attended'), t('timesheet.differenceToDate'), t('team.col.timesheet')]
          : [t('timesheet.status'), t('team.col.submittedAt'), t('timesheet.target'), t('team.col.attended'), t('timesheet.differenceToDate'), t('team.col.absence')];
      cells = (id) => {
        const r = att.find((a) => a.userId === id);
        if (!r) return headers.map(() => '—');
        const diff = <Box component="span" sx={{ color: r.difference < 0 ? 'error.main' : r.difference > 0 ? 'success.main' : undefined }}>{formatSignedMinutes(r.difference)}</Box>;
        return kind === 'workTime'
          ? [
              r.checkedIn ? <Chip size="small" color="success" label={t('team.checkedIn')} /> : <Typography variant="body2" color="text.secondary">—</Typography>,
              r.workDays,
              formatDurationMinutes(r.target),
              formatDurationMinutes(r.attended),
              diff,
              <StatusChip status={r.status} prefix="timesheet.status" />,
            ]
          : [
              <StatusChip status={r.status} prefix="timesheet.status" />,
              r.submittedAt ? formatLocaleDateTime(r.submittedAt, locale) : '—',
              formatDurationMinutes(r.target),
              formatDurationMinutes(r.attended),
              diff,
              r.absence ? formatDurationMinutes(r.absence) : '—',
            ];
      };
      texts = (id) => {
        const r = att.find((a) => a.userId === id);
        if (!r) return headers.map(() => null);
        return kind === 'workTime'
          ? [r.checkedIn ? t('team.checkedIn') : null, r.workDays, formatDurationMinutes(r.target), formatDurationMinutes(r.attended), formatSignedMinutes(r.difference), t(`timesheet.status.${r.status}`)]
          : [t(`timesheet.status.${r.status}`), r.submittedAt ? formatLocaleDateTime(r.submittedAt, locale) : null, formatDurationMinutes(r.target), formatDurationMinutes(r.attended),
              formatSignedMinutes(r.difference), r.absence ? formatDurationMinutes(r.absence) : null];
      };
      break;
    }
    case 'time':
    case 'projectTimesheet': {
      const projects = rows as ProjectRow[];
      const name = (p: ProjectRow) => p.project_name ?? t('team.noProject');
      headers = kind === 'time' ? [t('team.col.hours'), t('team.col.entries'), t('team.col.projects')] : [t('team.col.hours'), t('team.col.projectStatus')];
      cells = (id) => {
        const mine = byUser(projects, id);
        const total = formatDurationMinutes(mine.reduce((s, p) => s + Number(p.minutes), 0));
        if (kind === 'time') {
          return [
            total,
            mine.reduce((s, p) => s + Number(p.entries), 0),
            <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
              {mine.filter((p) => p.minutes > 0).map((p) => (
                <Chip key={p.project_id ?? 'none'} size="small" variant="outlined" color={p.project_id ? 'default' : 'warning'} label={`${name(p)} ${formatDurationMinutes(Number(p.minutes))}`} />
              ))}
            </Box>,
          ];
        }
        return [
          total,
          <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
            {mine.filter((p) => p.project_id).map((p) => (
              <Tooltip key={p.project_id} title={t(`timesheet.status.${p.status}`)}>
                <Chip
                  size="small"
                  color={p.status === 'approved' ? 'success' : p.status === 'rejected' ? 'error' : p.status === 'submitted' ? 'warning' : 'default'}
                  variant={p.status === 'open' ? 'outlined' : 'filled'}
                  label={`${name(p)}: ${t(`timesheet.status.${p.status}`)}`}
                />
              </Tooltip>
            ))}
          </Box>,
        ];
      };
      texts = (id) => {
        const mine = byUser(projects, id);
        const total = formatDurationMinutes(mine.reduce((s, p) => s + Number(p.minutes), 0));
        return kind === 'time'
          ? [total, mine.reduce((s, p) => s + Number(p.entries), 0), mine.filter((p) => p.minutes > 0).map((p) => `${name(p)} ${formatDurationMinutes(Number(p.minutes))}`).join(', ') || null]
          : [total, mine.filter((p) => p.project_id).map((p) => `${name(p)}: ${t(`timesheet.status.${p.status}`)}`).join(', ') || null];
      };
      break;
    }
    case 'absences': {
      headers = [t('team.col.daysApproved'), t('team.col.pending'), t('team.col.types')];
      sortKeys = ['days', 'pending', 'types'];
      cells = (id) => {
        const { days, pending, types } = absenceStats(id);
        return [
          formatLocaleNumber(days, locale),
          pending ? <Chip size="small" color="warning" label={pending} /> : '—',
          types || '—',
        ];
      };
      texts = (id) => {
        const { days, pending, types } = absenceStats(id);
        return [days, pending || null, types || null];
      };
      details = (id) => (
        <Box sx={{ display: 'grid', gap: 2 }}>
        {/* Salary continuation and protection today, by the country's law (nothing without it). */}
        <IncapacityStatusPanel orgId={orgId} userId={id} authHeaders={authHeaders} always />
        <DetailTable
          headers={[t('team.col.period'), t('team.col.type'), t('timesheet.status'), t('team.col.note')]}
          rows={absenceStats(id).mine.sort((a, b) => a.date_start.localeCompare(b.date_start)).map((a) => [
            a.date_start === a.date_end ? date(a.date_start) : `${date(a.date_start)} – ${date(a.date_end)}${a.half_day ? ` (½)` : ''}`,
            typeLabel(a.absence_type),
            <StatusChip status={a.status} prefix="absences.status" />,
            a.note ?? '',
          ])}
        />
        </Box>
      );
      break;
    }
    default: {
      // A plugin's team table (PLUGIN_TEAM_VIEWS, e.g. expenses): it builds its columns from the rows.
      const view = PLUGIN_TEAM_VIEWS.find((v) => v.kind === kind);
      const table = view?.table({ rows: data.rows, month, t, locale, byUser: <T,>(list: T[], id: string) => byUser(list as { user_id?: string }[], id) as T[], money, date });
      headers = table?.headers ?? [];
      cells = table ? table.cells : () => [];
      details = table?.details ?? null;
    }
  }

  const exportColumns: ExportColumn<Person>[] = [
    { header: t('people.person'), value: (p) => p.name ?? p.email },
    { header: t('common.email'), value: (p) => p.email },
    ...headers.map((h, i): ExportColumn<Person> => ({
      header: h,
      value: (p) => texts(p.id)[i],
      kind: kind === 'absences' && i === 0 ? 'number' : kind === 'absences' && i === 1 ? 'integer' : (kind === 'workTime' && i === 1) || (kind === 'time' && i === 1) ? 'integer' : 'text',
    })),
  ];

  return (
    <>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 1 }}>
      {data.people.length > 5 && <TableSearch view={view} />}
      <TableExport view={view} name={name} columns={exportColumns} />
    </Box>
    <TableContainer>
      <Table size="small">
        <TableHead>
          <TableRow>
            <SortHeader view={view} column="person">{t('people.person')}</SortHeader>
            {headers.map((h, i) => {
              const key = sortKeys[i];
              return key ? <SortHeader key={h} view={view} column={key}>{h}</SortHeader> : <TableCell key={h}>{h}</TableCell>;
            })}
            {expandable && <TableCell padding="checkbox" />}
          </TableRow>
        </TableHead>
        <TableBody>
          {view.rows.length === 0 && <TableEmptyRow colSpan={headers.length + 2} title={t(data.people.length ? 'table.noMatch' : 'team.empty')} />}
          {view.rows.map((p) => {
            const open = expandable && expanded === p.id;
            return (
              <Fragment key={p.id}>
                <TableRow hover selected={open} onClick={() => onRow(p.id)} sx={{ cursor: 'pointer' }}>
                  <TableCell>
                    <Typography variant="body2" sx={{ fontWeight: 500 }}>{p.name ?? p.email}</Typography>
                    <Typography variant="caption" color="text.secondary">{p.email}</Typography>
                  </TableCell>
                  {cells(p.id).map((c, i) => <TableCell key={i}>{c}</TableCell>)}
                  {expandable && <TableCell padding="checkbox">{open ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}</TableCell>}
                </TableRow>
                {open && details && (
                  <TableRow>
                    <TableCell colSpan={headers.length + 2} sx={{ bgcolor: 'action.hover', py: 1.5 }}>{details(p.id)}</TableCell>
                  </TableRow>
                )}
              </Fragment>
            );
          })}
        </TableBody>
      </Table>
    </TableContainer>
    </>
  );
}

/** A cell's text without its chips and colors: text and numbers, a chip's label, the children of anything else. */
function plainText(node: ReactNode): string | number | null {
  const parts: string[] = [];
  const walk = (n: ReactNode): void => {
    if (n === null || n === undefined || typeof n === 'boolean') return;
    if (typeof n === 'string' || typeof n === 'number') {
      parts.push(String(n));
      return;
    }
    if (Array.isArray(n)) {
      n.forEach(walk);
      return;
    }
    if (isValidElement(n)) {
      const props = n.props as { label?: ReactNode; children?: ReactNode };
      if (props.label !== undefined) {
        const before = parts.length;
        walk(props.label);
        if (parts.length > before) parts.push(', ');
        return;
      }
      walk(props.children);
    }
  };
  if (typeof node === 'number') return node;
  walk(node);
  const text = parts.join('').replace(/,\s*$/, '').trim();
  return text === '' || text === '—' ? null : text;
}

/** The table under an expanded person: one line per record. */
export function DetailTable({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) {
  const { t } = useI18n();
  return (
    <Table size="small">
      <TableHead>
        <TableRow>{headers.map((h) => <TableCell key={h}>{h}</TableCell>)}</TableRow>
      </TableHead>
      <TableBody>
        {rows.length === 0 && <TableEmptyRow colSpan={headers.length} title={t('team.noRecords')} />}
        {rows.map((r, i) => (
          <TableRow key={i}>{r.map((c, j) => <TableCell key={j}>{c}</TableCell>)}</TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/**
 * Month grid: one row per person, one column per day; weekends, holidays and absences marked (requested dashed,
 * approved filled). A band on top shows the vacation blocks, tinted on the days of the people each reaches; a row
 * below counts who is away each day.
 */
function AbsenceCalendar({ month, people, absences, holidays, personHolidays, blocks, dated }: { month: string; people: Person[]; absences: TeamAbsence[]; holidays: Holiday[]; personHolidays: Record<string, Holiday[]>; blocks: TeamBlock[]; dated: DatedEntry[] }) {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const typeLabel = useAbsenceTypeLabel();
  const days = daysOfMonth(month);
  const holidayOf = new Map(holidays.map((h) => [h.date, h]));
  // Each person's own holidays where their location's differ; the header shows the organization's.
  const personHolidayOf = new Map(Object.entries(personHolidays).map(([id, list]) => [id, new Map(list.map((h) => [h.date, h]))]));
  const holidayFor = (personId: string, d: string) => (personHolidayOf.get(personId) ?? holidayOf).get(d);
  const palette = [theme.palette.primary.main, theme.palette.secondary.main, theme.palette.info.main, theme.palette.success.main, theme.palette.warning.main];
  const types = [...new Set(absences.filter((a) => a.status !== 'rejected').map((a) => a.absence_type ?? 'other'))].sort();
  const colorOf = (type: string | null) => {
    const key = type ?? 'other';
    if (key === 'sickness') return theme.palette.error.main;
    if (key === 'accident') return theme.palette.error.dark;
    const others = types.filter((k) => k !== 'sickness' && k !== 'accident');
    return palette[Math.max(0, others.indexOf(key)) % palette.length];
  };
  const weekdayShort = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(regionalLocale(locale), { weekday: 'narrow' });
  const offBg = alpha(theme.palette.text.primary, theme.palette.mode === 'dark' ? 0.12 : 0.06);
  const holidayBg = alpha(theme.palette.warning.main, 0.22);
  const cell = { p: 0, width: 26, minWidth: 26, height: 30, textAlign: 'center' as const, borderLeft: `1px solid ${theme.palette.divider}` };
  const modeColor = (mode: string) => (mode === 'block' ? theme.palette.error.main : mode === 'approval' ? theme.palette.warning.main : theme.palette.info.main);
  const blockTitle = (list: TeamBlock[]) => list.map((b) => `${b.name} · ${t(`absenceBlocks.mode.${b.mode}`)}${b.target_name ? ` · ${b.target_name}` : ''}`).join('\n');
  const ids = people.map((p) => p.id);
  // The band of dates: each day's entries; a click on a day with some lists them to open one.
  const datedOf = useMemo(() => datedByDay(dated, (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: orgTimeZone() }).format(new Date(iso))), [dated]);
  const [datedMenu, setDatedMenu] = useState<{ anchor: HTMLElement; list: DatedEntry[] } | null>(null);
  const datedColor = (e: DatedEntry) => e.color ?? theme.palette.primary.main;
  const datedTime = (e: DatedEntry) => (e.allDay ? '' : `${new Date(e.startsAt).toLocaleTimeString(regionalLocale(locale), { timeZone: orgTimeZone(), hour: '2-digit', minute: '2-digit' })} `);
  const datedSources = [...new Map(dated.map((e) => [e.kind === 'event' ? '' : e.source, e])).values()];
  const sourceLabel = (e: DatedEntry) => {
    if (e.kind === 'event') return t('nav.events');
    const label = t(`modules.${e.source}`);
    return label === `modules.${e.source}` ? e.source : label;
  };
  const modes = [...new Set(blocks.map((b) => b.mode))].sort((a, b) => ['block', 'approval', 'warn'].indexOf(a) - ['block', 'approval', 'warn'].indexOf(b));
  // Every holiday of the month someone shown has, the organization's and the locations' (once per date and name).
  const monthHolidays = [...new Map(
    [holidayOf, ...personHolidayOf.values()].flatMap((m) => days.map((d) => m.get(d)).filter((h): h is Holiday => !!h)).map((h) => [`${h.date}|${h.key ?? ''}|${h.name ?? ''}`, h]),
  ).values()].sort((a, b) => a.date.localeCompare(b.date));

  return (
    <Box sx={{ display: 'grid', gap: 1.5 }}>
      <TableContainer sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>
        <Table size="small" sx={{ tableLayout: 'fixed', width: 'max-content' }}>
          <TableHead>
            <TableRow>
              <TableCell sx={{ position: 'sticky', left: 0, zIndex: 3, bgcolor: 'background.paper', minWidth: 170 }}>{t('people.person')}</TableCell>
              {days.map((d) => {
                const h = holidayOf.get(d);
                return (
                  <Tooltip key={d} title={h ? holidayName(h, locale) : ''}>
                    <TableCell sx={{ ...cell, bgcolor: h ? holidayBg : isWeekend(d) ? offBg : undefined, lineHeight: 1.1, py: 0.5 }}>
                      <Typography variant="caption" display="block" color="text.secondary">{weekdayShort(d)}</Typography>
                      <Typography variant="caption" display="block" sx={{ fontWeight: 600 }}>{Number(d.slice(8))}</Typography>
                    </TableCell>
                  </Tooltip>
                );
              })}
            </TableRow>
            {blocks.length > 0 && (
              <TableRow>
                <TableCell sx={{ position: 'sticky', left: 0, zIndex: 3, bgcolor: 'background.paper', py: 0.5 }}>
                  <Typography variant="caption" color="text.secondary">{t('absenceBlocks.title')}</Typography>
                </TableCell>
                {days.map((d) => {
                  const on = blocksOn(blocks, d);
                  return (
                    <Tooltip key={d} title={<span style={{ whiteSpace: 'pre-line' }}>{blockTitle(on)}</span>}>
                      <TableCell sx={{ ...cell, height: 14, py: 0.25 }}>
                        {on.length > 0 && <Box sx={{ height: 8, bgcolor: modeColor(on[0].mode), opacity: 0.85 }} />}
                      </TableCell>
                    </Tooltip>
                  );
                })}
              </TableRow>
            )}
            {dated.length > 0 && (
              <TableRow>
                <TableCell sx={{ position: 'sticky', left: 0, zIndex: 3, bgcolor: 'background.paper', py: 0.5 }}>
                  <Typography variant="caption" color="text.secondary">{t('nav.events')}</Typography>
                </TableCell>
                {days.map((d) => {
                  const list = datedOf.get(d) ?? [];
                  return (
                    <Tooltip key={d} title={list.length ? <span style={{ whiteSpace: 'pre-line' }}>{list.map((e) => `${datedTime(e)}${e.title}`).join('\n')}</span> : ''}>
                      <TableCell sx={{ ...cell, height: 22, py: 0.25, cursor: list.length ? 'pointer' : 'default' }}
                        onClick={(ev) => list.length && setDatedMenu({ anchor: ev.currentTarget, list })}>
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '2px' }}>
                          {list.slice(0, 4).map((e) => (
                            <Box key={e.key} sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: datedColor(e), opacity: e.cancelled ? 0.35 : 1 }} />
                          ))}
                        </Box>
                      </TableCell>
                    </Tooltip>
                  );
                })}
              </TableRow>
            )}
          </TableHead>
          <TableBody>
            {people.length === 0 && <TableEmptyRow colSpan={days.length + 1} title={t('team.empty')} />}
            {people.map((p) => (
              <TableRow key={p.id} hover>
                <TableCell sx={{ position: 'sticky', left: 0, zIndex: 1, bgcolor: 'background.paper', whiteSpace: 'nowrap' }}>
                  <Typography variant="body2">{p.name ?? p.email}</Typography>
                </TableCell>
                {days.map((d) => {
                  const h = holidayFor(p.id, d);
                  const a = absenceOn(absences, p.id, d);
                  const off = isWeekend(d);
                  const color = a ? colorOf(a.absence_type) : null;
                  const mine = blocksOn(blocks, d).filter((b) => b.user_ids.includes(p.id));
                  const title = [
                    a ? `${typeLabel(a.absence_type)} · ${t(`absences.status.${a.status}`)}${a.half_day ? ' · ½' : ''}${a.note ? ` · ${a.note}` : ''}` : h ? holidayName(h, locale) : '',
                    blockTitle(mine),
                  ].filter(Boolean).join('\n');
                  return (
                    <Tooltip key={d} title={title ? <span style={{ whiteSpace: 'pre-line' }}>{title}</span> : ''}>
                      <TableCell sx={{ ...cell, bgcolor: h ? holidayBg : off ? offBg : mine.length ? alpha(modeColor(mine[0].mode), 0.12) : undefined }}>
                        {a && color && !off && !(h && h.fraction >= 1) && (
                          <Box
                            sx={{
                              mx: 'auto',
                              width: a.half_day ? 11 : 20,
                              height: 18,
                              borderRadius: 0.75,
                              bgcolor: a.status === 'approved' ? color : 'transparent',
                              border: `2px ${a.status === 'approved' ? 'solid' : 'dashed'} ${color}`,
                            }}
                          />
                        )}
                      </TableCell>
                    </Tooltip>
                  );
                })}
              </TableRow>
            ))}
            {people.length > 0 && (
              <TableRow>
                <TableCell sx={{ position: 'sticky', left: 0, zIndex: 1, bgcolor: 'background.paper', whiteSpace: 'nowrap' }}>
                  <Typography variant="caption" color="text.secondary">{t('team.awayRow', { total: people.length })}</Typography>
                </TableCell>
                {days.map((d) => {
                  // Weekends and the organization's full holidays are nobody's working day: nobody counts as away.
                  const workDay = !isWeekend(d) && !((holidayOf.get(d)?.fraction ?? 0) >= 1);
                  const away = workDay ? awayOn(absences, ids, d) : { approved: 0, pending: 0 };
                  const count = away.approved + away.pending;
                  return (
                    <Tooltip key={d} title={count ? t('team.awayCount', { approved: away.approved, pending: away.pending, total: people.length }) : ''}>
                      <TableCell sx={{ ...cell, bgcolor: holidayOf.get(d) ? holidayBg : isWeekend(d) ? offBg : undefined }}>
                        {count > 0 && (
                          <Typography variant="caption" sx={{ fontWeight: 600 }}>
                            {count}
                          </Typography>
                        )}
                      </TableCell>
                    </Tooltip>
                  );
                })}
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <Menu open={!!datedMenu} anchorEl={datedMenu?.anchor} onClose={() => setDatedMenu(null)}>
        {(datedMenu?.list ?? []).map((e) => (
          <MenuItem key={e.key} onClick={() => { setDatedMenu(null); window.location.hash = e.hash; }} sx={{ gap: 1, textDecoration: e.cancelled ? 'line-through' : 'none' }}>
            <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: datedColor(e), flexShrink: 0 }} />
            <Typography variant="body2">{`${datedTime(e)}${e.title}`}</Typography>
            <Typography variant="caption" color="text.secondary">{sourceLabel(e)}</Typography>
          </MenuItem>
        ))}
      </Menu>
      <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center' }}>
        {types.map((type) => (
          <Legend key={type} swatch={{ bgcolor: colorOf(type), border: `2px solid ${colorOf(type)}` }} label={typeLabel(type)} />
        ))}
        <Legend swatch={{ border: `2px dashed ${theme.palette.text.secondary}` }} label={t('absences.status.pending')} />
        <Legend swatch={{ bgcolor: holidayBg }} label={t('team.holiday')} />
        <Legend swatch={{ bgcolor: offBg }} label={t('team.weekend')} />
        {datedSources.map((e) => (
          <Legend key={e.key} swatch={{ bgcolor: datedColor(e), borderRadius: '50%', width: 10, height: 10 }} label={sourceLabel(e)} />
        ))}
        {modes.map((m) => (
          <Legend key={m} swatch={{ bgcolor: modeColor(m), height: 8 }} label={`${t('absenceBlocks.title')}: ${t(`absenceBlocks.mode.${m}`)}`} />
        ))}
      </Box>
      {monthHolidays.length > 0 && (
        <Typography variant="body2" color="text.secondary">
          {t('team.holidays')}: {monthHolidays.map((h) => `${formatLocaleDate(h.date, locale)} ${holidayName(h, locale)}${h.fraction < 1 ? ' (½)' : ''}`).join(' · ')}
        </Typography>
      )}
    </Box>
  );
}

function Legend({ swatch, label }: { swatch: Record<string, unknown>; label: string }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
      <Box sx={{ width: 16, height: 14, borderRadius: 0.5, ...swatch }} />
      <Typography variant="caption">{label}</Typography>
    </Box>
  );
}
