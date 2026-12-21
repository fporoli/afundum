import { useMemo, useState } from 'react';
import {
  Alert, Box, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, LinearProgress, MenuItem,
  Paper, Stack, Switch, Tab, Tabs, TextField, Tooltip, Typography,
} from '@mui/material';
import type { EventAnswer } from '@apensum/shared/events';
import { Button } from './Button';
import { useApi } from './useApi';
import { apiRequest } from './apiRequest';
import { ApiErrorAlert } from './ApiErrorAlert';
import { errorText } from './errorText';
import { useI18n } from './i18n';
import { regionalLocale, orgTimeZone } from './localeFormat';
import { PageHeader } from './components';
import { AddIcon, BlockIcon, CalendarMonthIcon, DeleteIcon, EditIcon, EventIcon, GroupIcon, HistoryIcon, HowToRegIcon, PlaceIcon } from './icons';
import { EventSignupsDialog } from './EventSignupsDialog';
import { EventsCalendar, monthGrid, type CalendarFilter } from './EventsCalendar';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

export interface EventRow {
  id: string;
  seriesId: string | null;
  title: string;
  description: string;
  location: string;
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  askResponse: boolean;
  /** Sent as a calendar invitation by e-mail. */
  mailInvite: boolean;
  /** Those it is for see who else comes. */
  answersPublic: boolean;
  onWebsite?: boolean;
  cancelled: boolean;
  teams: { id: string; name: string }[];
  /** The modules' audiences it is for (a club's Gruppen). */
  audiences?: { ref: string; name: string }[];
  myAnswer: EventAnswer | null;
  myReason: string;
  invited: boolean;
  counts: { yes: number; no: number; maybe: number };
  editable: boolean;
  /** Who it is for and what they answered (only on dates the caller may edit). */
  invitees?: { userId: string; answer: EventAnswer | null }[];
  /** Sign-ups from the website (on a date the caller may edit that takes or took them). */
  signups?: { open: boolean; capacity: number | null; confirmed: number; waiting: number };
}

/** A module's entry in the calendar (e.g. a published shift): shown on its day, a click opens the module's page. */
export interface CalendarItem {
  id: string; source: string; userId: string | null; title: string; startsAt: string; endsAt: string | null; allDay: boolean; color: string | null; hash: string;
  /** The caller's own, still to come: answered yes, maybe or no as a Termin (POST events/items/answer). */
  answerable?: boolean;
  answer?: EventAnswer | null;
  reason?: string;
}

interface EventsAnswer {
  events: EventRow[];
  /** The modules' entries (e.g. one's shifts): the caller's, or (in the calendar) those of the people picked. */
  items?: CalendarItem[]; teams: { id: string; name: string }[]; canCreate: boolean; mailbox?: string | null; website?: boolean;
  /** The people whoever sets dates may filter the calendar by. */
  members?: { id: string; name: string }[];
  /** The modules' audiences the caller may set dates for (a club's Gruppen), each under its parent. */
  audiences?: Audience[];
  /** Everyone sees every date and who comes (the organization's setting), and whether the caller may change it. */
  seeAll?: boolean;
  canConfigure?: boolean;
}

/** A module's audience to pick (a club's Gruppe). */
export interface Audience { ref: string; name: string; parentRef: string | null }

/**
 * Who a date is for, as its chip says it: its teams and audiences, or everyone; audiences whose names the caller may not
 * read (the API sends them empty) as `groups`.
 */
export function forWhom(e: Pick<EventRow, 'teams' | 'audiences'>, everyone: string, groups: string): string {
  const audiences = e.audiences ?? [];
  if (e.teams.length === 0 && audiences.length === 0) return everyone;
  const names = [...e.teams.map((x) => x.name), ...audiences.map((x) => x.name)].filter(Boolean);
  return names.length ? names.join(', ') : groups;
}

/** The audiences in the picker's order: each under its parent, with its depth. */
function audienceTree(list: Audience[]): (Audience & { depth: number })[] {
  const known = new Set(list.map((a) => a.ref));
  const out: (Audience & { depth: number })[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const a of list.filter((x) => (x.parentRef && known.has(x.parentRef) ? x.parentRef : null) === parent)) {
      out.push({ ...a, depth });
      if (depth < 10) walk(a.ref, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

type View = 'upcoming' | 'past' | 'calendar';
const FILTER_KEY = 'events.calendarFilter';

/** A local day (yyyy-mm-dd) `n` days from today, in the organization's time zone. */
export function dayFromToday(n: number): string {
  const d = new Date(Date.now() + n * 86_400_000); // real time: the dates shown start today, by the calendar
  return new Intl.DateTimeFormat('en-CA', { timeZone: orgTimeZone() }).format(d);
}

/** A team calendar's link to one date: `#/events?open=<id>&month=<yyyy-mm>`, else null. */
export function eventLink(hash: string): { id: string; month: string } | null {
  const q = new URLSearchParams(hash.split('?')[1] ?? '');
  const id = q.get('open') ?? '';
  const month = q.get('month') ?? '';
  return /^[0-9a-f-]{36}$/i.test(id) && /^\d{4}-\d{2}$/.test(month) ? { id, month } : null;
}

/** The link that opens a date on the Termine page, in the calendar of its month (organization's time zone). */
export function eventHash(e: Pick<EventRow, 'id' | 'startsAt'>): string {
  return `#/events?open=${e.id}&month=${local(e.startsAt).day.slice(0, 7)}`;
}

/** The local day and time (HH:MM) of an instant in the organization's time zone. */
function local(iso: string): { day: string; time: string } {
  const d = new Date(iso);
  return {
    day: new Intl.DateTimeFormat('en-CA', { timeZone: orgTimeZone() }).format(d),
    time: new Intl.DateTimeFormat(regionalLocale('de'), { timeZone: orgTimeZone(), hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d),
  };
}

/** "Do, 3.12. · 18:30–20:00" or "Sa, 5.12. · ganztägig" in the app's language. */
export function eventWhen(e: Pick<EventRow, 'startsAt' | 'endsAt' | 'allDay'>, locale: string, allDayLabel: string): string {
  const start = local(e.startsAt);
  const day = new Date(e.startsAt).toLocaleDateString(regionalLocale(locale), { timeZone: orgTimeZone(), weekday: 'short', day: 'numeric', month: 'numeric' });
  if (e.allDay) return `${day} · ${allDayLabel}`;
  return `${day} · ${start.time}${e.endsAt ? `–${local(e.endsAt).time}` : ''}`;
}

/**
 * Termine (module "events", events.controller.ts): the dates one is invited to, from today on (or the past ones),
 * by month; yes / maybe / no with a reason where asked; whoever may set dates (for everyone, or the teams they lead)
 * creates them, once or weekly, changes, cancels or deletes one or the rest of a series, and sees who answered.
 */
export default function Events({ orgId, authHeaders }: { orgId: string; authHeaders: () => Promise<Record<string, string>> }) {
  const { t, locale } = useI18n();
  // A link to one date (`#/events?open=<id>&month=<yyyy-mm>`, e.g. from the team calendar) opens it in its month.
  const [linked] = useState(() => eventLink(window.location.hash));
  const [view, setView] = useState<View>(() => (linked ? 'calendar' : (sessionStorage.getItem('events.view') as View | null) ?? 'upcoming'));
  const past = view === 'past';
  const [month, setMonth] = useState(() => linked?.month ?? dayFromToday(0).slice(0, 7));
  const [filter, setFilterState] = useState<CalendarFilter>(() => {
    try { return { teamIds: [], userIds: [], ...JSON.parse(sessionStorage.getItem(`${FILTER_KEY}.${orgId}`) ?? '{}') }; } catch { return { teamIds: [], userIds: [] }; }
  });
  const setFilter = (f: CalendarFilter) => { setFilterState(f); sessionStorage.setItem(`${FILTER_KEY}.${orgId}`, JSON.stringify(f)); };
  const grid = monthGrid(month);
  const from = view === 'calendar' ? grid[0] : past ? dayFromToday(-92) : dayFromToday(0);
  const to = view === 'calendar' ? grid[grid.length - 1] : past ? dayFromToday(-1) : dayFromToday(122);
  const calendarQuery = view === 'calendar' && filter.userIds.length ? `&people=${filter.userIds.join(',')}` : '';
  const api = useApi<EventsAnswer>(`${API}/organizations/${orgId}/events?from=${from}&to=${to}${calendarQuery}`, authHeaders);
  const [editing, setEditing] = useState<EventRow | 'new' | null>(null);
  const [newDay, setNewDay] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(linked?.id ?? null);
  const [openItemId, setOpenItemId] = useState<string | null>(null);
  const [answering, setAnswering] = useState<{ event: EventRow; answer: EventAnswer } | null>(null);
  const [answeringItem, setAnsweringItem] = useState<{ item: CalendarItem; answer: EventAnswer } | null>(null);
  const [responsesOf, setResponsesOf] = useState<EventRow | null>(null);
  const [signupsOf, setSignupsOf] = useState<EventRow | null>(null);
  const [removing, setRemoving] = useState<{ event: EventRow; action: 'cancel' | 'delete' } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const events = api.data?.events ?? [];
  const items = useMemo(() => api.data?.items ?? [], [api.data]);
  const opened = openId ? events.find((e) => e.id === openId) ?? null : null;
  const openedItem = openItemId ? items.find((x) => x.id === openItemId) ?? null : null;
  const isPast = (e: EventRow) => e.startsAt < new Date().toISOString(); // real time: no answers to dates gone by
  // The teams the filter offers: those the caller sets dates for and those of the dates shown.
  const teamsSeen = useMemo(() => {
    const all = new Map<string, string>();
    for (const x of api.data?.teams ?? []) all.set(x.id, x.name);
    for (const e of events) for (const x of e.teams) all.set(x.id, x.name);
    // The modules' audiences (a club's Gruppen) filter as teams do.
    for (const x of api.data?.audiences ?? []) all.set(x.ref, x.name);
    for (const e of events) for (const x of e.audiences ?? []) if (x.name) all.set(x.ref, x.name);
    return [...all.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [api.data, events]);
  // The lists: dates and the modules' entries (e.g. one's shifts) together, by time.
  type Entry = { kind: 'event'; e: EventRow } | { kind: 'item'; x: CalendarItem };
  const byMonth = useMemo(() => {
    const all: Entry[] = [...events.map((e): Entry => ({ kind: 'event', e })), ...items.map((x): Entry => ({ kind: 'item', x }))];
    const at = (v: Entry) => (v.kind === 'event' ? v.e.startsAt : v.x.startsAt);
    all.sort((a, b) => at(a).localeCompare(at(b)));
    const groups = new Map<string, Entry[]>();
    for (const v of past ? all.reverse() : all) {
      const key = local(at(v)).day.slice(0, 7);
      groups.set(key, [...(groups.get(key) ?? []), v]);
    }
    return [...groups.entries()];
  }, [events, items, past]);

  async function send(path: string, init: { method: 'POST' | 'PUT' | 'DELETE'; body?: unknown }): Promise<boolean> {
    setBusy(true);
    setError(null);
    const answer = await apiRequest(`${API}/organizations/${orgId}/events${path}`, { ...init, headers: await authHeaders() });
    setBusy(false);
    if (!answer.ok) {
      setError(errorText(t, answer));
      return false;
    }
    api.reload();
    return true;
  }

  async function respond(e: EventRow, answer: EventAnswer, reason = '') {
    await send(`/${e.id}/response`, { method: 'POST', body: { answer, reason } });
  }

  async function respondItem(x: CalendarItem, answer: EventAnswer, reason = '') {
    await send('/items/answer', { method: 'POST', body: { id: x.id, answer, reason } });
  }

  /** A module's entry (e.g. a shift): when, what, its colour; one's own still to come answered yes / maybe / no. */
  const itemCard = (x: CalendarItem) => (
    <Paper key={x.id} sx={{ p: 2, display: 'grid', gap: 1, borderLeft: 4, borderColor: x.color ?? 'grey.500' }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start', flexWrap: 'wrap' }} useFlexGap>
        <Box sx={{ flex: 1, minWidth: 220 }}>
          <Typography variant="body2" color="primary" sx={{ fontWeight: 600 }}>{eventWhen(x, locale, t('events.allDay'))}</Typography>
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>{x.title}</Typography>
          {!x.answerable && x.answer && (
            <Chip size="small" variant="outlined" sx={{ mt: 0.5 }} color={x.answer === 'yes' ? 'success' : x.answer === 'maybe' ? 'warning' : 'error'}
              label={`${t(`events.answer.${x.answer}`)}${x.reason ? `: ${x.reason}` : ''}`} />
          )}
        </Box>
        <Button size="small" onClick={() => { setOpenItemId(null); window.location.hash = x.hash; }}>{t('events.open')}</Button>
      </Stack>
      {x.answerable && (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
          <Button size="small" variant={x.answer === 'yes' ? 'contained' : 'outlined'} color="success" disabled={busy} onClick={() => void respondItem(x, 'yes')}>{t('events.answer.yes')}</Button>
          <Button size="small" variant={x.answer === 'maybe' ? 'contained' : 'outlined'} color="warning" disabled={busy} onClick={() => setAnsweringItem({ item: x, answer: 'maybe' })}>{t('events.answer.maybe')}</Button>
          <Button size="small" variant={x.answer === 'no' ? 'contained' : 'outlined'} color="error" disabled={busy} onClick={() => setAnsweringItem({ item: x, answer: 'no' })}>{t('events.answer.no')}</Button>
          {x.reason && <Typography variant="caption" color="text.secondary">«{x.reason}»</Typography>}
        </Stack>
      )}
    </Paper>
  );

  const card = (e: EventRow) => (
            <Paper key={e.id} sx={{ p: 2, display: 'grid', gap: 1, opacity: e.cancelled ? 0.65 : 1 }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start', flexWrap: 'wrap' }} useFlexGap>
                <Box sx={{ flex: 1, minWidth: 220 }}>
                  <Typography variant="body2" color="primary" sx={{ fontWeight: 600 }}>{eventWhen(e, locale, t('events.allDay'))}</Typography>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700, textDecoration: e.cancelled ? 'line-through' : 'none' }}>{e.title}</Typography>
                  <Stack direction="row" spacing={1} sx={{ mt: 0.5, flexWrap: 'wrap', alignItems: 'center' }} useFlexGap>
                    {e.cancelled && <Chip size="small" color="error" label={t('events.cancelled')} />}
                    {e.location && <Chip size="small" variant="outlined" icon={<PlaceIcon fontSize="small" />} label={e.location} />}
                    <Chip size="small" variant="outlined" icon={<GroupIcon fontSize="small" />} label={forWhom(e, t('events.everyone'), t('events.someGroups'))} />
                    {e.seriesId && <Chip size="small" variant="outlined" label={t('events.weekly')} />}
                    {!e.invited && !e.editable && <Chip size="small" variant="outlined" label={t('events.notInvited')} />}
                  </Stack>
                </Box>
                {(e.editable || (e.answersPublic && e.askResponse && !!e.invitees)) && (
                  <Stack direction="row" spacing={0.5}>
                    {e.askResponse && (
                      <Button size="small" onClick={() => setResponsesOf(e)}>
                        {t('events.answers', { yes: String(e.counts.yes), maybe: String(e.counts.maybe), no: String(e.counts.no) })}
                      </Button>
                    )}
                    {e.editable && api.data?.website && e.signups && (
                      <Button size="small" startIcon={<HowToRegIcon fontSize="small" />} onClick={() => setSignupsOf(e)}>
                        {t('events.signups.button', { n: e.signups.capacity ? `${e.signups.confirmed}/${e.signups.capacity}` : String(e.signups.confirmed) }) + (e.signups.waiting ? ` (+${e.signups.waiting})` : '')}
                      </Button>
                    )}
                    {e.editable && api.data?.website && e.onWebsite && !e.signups && (
                      <Tooltip title={t('events.signups.setUp')}><IconButton size="small" aria-label={t('events.signups.setUp')} onClick={() => setSignupsOf(e)}><HowToRegIcon fontSize="small" /></IconButton></Tooltip>
                    )}
                    {e.editable && <>
                    <Tooltip title={t('common.edit')}><IconButton size="small" onClick={() => setEditing(e)}><EditIcon fontSize="small" /></IconButton></Tooltip>
                    <Tooltip title={t(e.cancelled ? 'events.uncancel' : 'events.cancel')}>
                      <IconButton size="small" onClick={() => (e.cancelled ? void send(`/${e.id}/cancel`, { method: 'POST', body: { undo: true } }) : setRemoving({ event: e, action: 'cancel' }))}>
                        <BlockIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title={t('common.delete')}><IconButton size="small" color="error" onClick={() => setRemoving({ event: e, action: 'delete' })}><DeleteIcon fontSize="small" /></IconButton></Tooltip>
                    </>}
                  </Stack>
                )}
              </Stack>
              {e.description && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{e.description}</Typography>}
              {e.invited && e.askResponse && !e.cancelled && !isPast(e) && (
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
                  <Button size="small" variant={e.myAnswer === 'yes' ? 'contained' : 'outlined'} color="success" disabled={busy} onClick={() => void respond(e, 'yes')}>{t('events.answer.yes')}</Button>
                  <Button size="small" variant={e.myAnswer === 'maybe' ? 'contained' : 'outlined'} color="warning" disabled={busy} onClick={() => setAnswering({ event: e, answer: 'maybe' })}>{t('events.answer.maybe')}</Button>
                  <Button size="small" variant={e.myAnswer === 'no' ? 'contained' : 'outlined'} color="error" disabled={busy} onClick={() => setAnswering({ event: e, answer: 'no' })}>{t('events.answer.no')}</Button>
                  {e.myReason && <Typography variant="caption" color="text.secondary">«{e.myReason}»</Typography>}
                </Stack>
              )}
            </Paper>
  );

  const monthName = (key: string) => new Date(`${key}-15T12:00:00Z`).toLocaleDateString(regionalLocale(locale), { month: 'long', year: 'numeric' });

  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <PageHeader title={t('events.title')} subtitle={t('events.subtitle')}
        end={(
          <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
            {api.data?.canConfigure && (
              <Tooltip title={t('events.seeAllHint')}>
                <FormControlLabel control={<Switch checked={!!api.data.seeAll} disabled={busy}
                  onChange={(e) => void send('/settings/visibility', { method: 'PUT', body: { seeAll: e.target.checked } })} />} label={t('events.seeAll')} />
              </Tooltip>
            )}
            {api.data?.canCreate && <Button variant="contained" startIcon={<AddIcon fontSize="small" />} onClick={() => setEditing('new')}>{t('events.new')}</Button>}
          </Stack>
        )} />
      <Tabs value={view} onChange={(_, v: View) => { setView(v); sessionStorage.setItem('events.view', v); }}>
        <Tab value="upcoming" icon={<EventIcon fontSize="small" />} iconPosition="start" label={t('events.upcoming')} />
        <Tab value="calendar" icon={<CalendarMonthIcon fontSize="small" />} iconPosition="start" label={t('events.calendar')} />
        <Tab value="past" icon={<HistoryIcon fontSize="small" />} iconPosition="start" label={t('events.past')} />
      </Tabs>
      {api.error && <ApiErrorAlert error={api.error} errorRef={api.errorRef} message={t('events.error.load')} onRetry={api.reload} onClose={api.clearError} />}
      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      {api.loading && <LinearProgress />}
      {view === 'calendar' && (
        <EventsCalendar month={month} onMonth={setMonth} events={events} items={api.data?.items ?? []} filter={filter} onFilter={setFilter}
          teams={teamsSeen} members={api.data?.members ?? []} canCreate={!!api.data?.canCreate}
          onOpen={(e) => setOpenId(e.id)} onOpenItem={(x) => setOpenItemId(x.id)} onNew={(day) => { setNewDay(day); setEditing('new'); }} />
      )}
      {view !== 'calendar' && !api.loading && events.length === 0 && items.length === 0 && <Typography color="text.secondary">{t(past ? 'events.nonePast' : 'events.none')}</Typography>}

      {view !== 'calendar' && byMonth.map(([key, list]) => (
        <Box key={key} sx={{ display: 'grid', gap: 1.25 }}>
          <Typography variant="overline" color="text.secondary">{monthName(key)}</Typography>
          {list.map((v) => (v.kind === 'event' ? card(v.e) : itemCard(v.x)))}
        </Box>
      ))}
      {opened && (
        <Dialog open onClose={() => setOpenId(null)} maxWidth="sm" fullWidth>
          <DialogContent sx={{ p: 1 }}>{card(opened)}</DialogContent>
          <DialogActions><Button onClick={() => setOpenId(null)}>{t('common.close')}</Button></DialogActions>
        </Dialog>
      )}

      {openedItem && (
        <Dialog open onClose={() => setOpenItemId(null)} maxWidth="sm" fullWidth>
          <DialogContent sx={{ p: 1 }}>{itemCard(openedItem)}</DialogContent>
          <DialogActions><Button onClick={() => setOpenItemId(null)}>{t('common.close')}</Button></DialogActions>
        </Dialog>
      )}
      {answeringItem && (
        <ReasonDialog answer={answeringItem.answer} initial={answeringItem.item.answer === answeringItem.answer ? answeringItem.item.reason ?? '' : ''} busy={busy}
          onClose={() => setAnsweringItem(null)} onSave={(reason) => { const a = answeringItem; setAnsweringItem(null); void respondItem(a.item, a.answer, reason); }} />
      )}

      {editing && (
        <EventDialog orgId={orgId} authHeaders={authHeaders} event={editing === 'new' ? null : editing} initialDay={editing === 'new' ? newDay : null} teams={api.data?.teams ?? []} audiences={api.data?.audiences ?? []} mailbox={api.data?.mailbox ?? null} seeAll={!!api.data?.seeAll} websiteOn={!!api.data?.website}
          onClose={() => { setEditing(null); setNewDay(null); }} onSaved={() => { setEditing(null); setNewDay(null); api.reload(); }} />
      )}
      {answering && (
        <ReasonDialog answer={answering.answer} initial={answering.event.myAnswer === answering.answer ? answering.event.myReason : ''} busy={busy}
          onClose={() => setAnswering(null)} onSave={(reason) => { const a = answering; setAnswering(null); void respond(a.event, a.answer, reason); }} />
      )}
      {signupsOf && <EventSignupsDialog orgId={orgId} authHeaders={authHeaders} event={signupsOf} onClose={() => setSignupsOf(null)} onChanged={api.reload} />}
      {responsesOf && <ResponsesDialog orgId={orgId} authHeaders={authHeaders} event={responsesOf} onClose={() => setResponsesOf(null)} />}
      {removing && (
        <Dialog open onClose={() => setRemoving(null)} maxWidth="xs" fullWidth>
          <DialogTitle>{t(removing.action === 'cancel' ? 'events.cancelTitle' : 'events.deleteTitle', { title: removing.event.title })}</DialogTitle>
          <DialogContent><Typography variant="body2">{t(removing.action === 'cancel' ? 'events.cancelHint' : 'events.deleteHint')}</Typography></DialogContent>
          <DialogActions>
            <Button onClick={() => setRemoving(null)}>{t('common.cancel')}</Button>
            {removing.event.seriesId && (
              <Button color="error" disabled={busy} onClick={() => { const r = removing; setRemoving(null); void (r.action === 'cancel'
                ? send(`/${r.event.id}/cancel`, { method: 'POST', body: { series: true } }) : send(`/${r.event.id}?series=1`, { method: 'DELETE' })); }}>
                {t('events.thisAndLater')}
              </Button>
            )}
            <Button variant="contained" color="error" disabled={busy} onClick={() => { const r = removing; setRemoving(null); void (r.action === 'cancel'
              ? send(`/${r.event.id}/cancel`, { method: 'POST', body: {} }) : send(`/${r.event.id}`, { method: 'DELETE' })); }}>
              {t(removing.event.seriesId ? 'events.onlyThis' : removing.action === 'cancel' ? 'events.cancel' : 'common.delete')}
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </Box>
  );
}

/** A reason for "no" or "maybe" (optional). */
function ReasonDialog({ answer, initial, busy, onClose, onSave }: { answer: EventAnswer; initial: string; busy: boolean; onClose: () => void; onSave: (reason: string) => void }) {
  const { t } = useI18n();
  const [reason, setReason] = useState(initial);
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{t(`events.answer.${answer}`)}</DialogTitle>
      <DialogContent>
        <TextField autoFocus fullWidth multiline minRows={2} label={t('events.reason')} value={reason} onChange={(e) => setReason(e.target.value)} inputProps={{ maxLength: 500 }} sx={{ mt: 1 }} />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="contained" disabled={busy} onClick={() => onSave(reason.trim())}>{t('events.send')}</Button>
      </DialogActions>
    </Dialog>
  );
}

/** Who a date is for and what they answered. */
function ResponsesDialog({ orgId, authHeaders, event, onClose }: { orgId: string; authHeaders: () => Promise<Record<string, string>>; event: EventRow; onClose: () => void }) {
  const { t } = useI18n();
  const api = useApi<{ people: { userId: string | null; key?: string; name: string; answer: EventAnswer | null; reason: string; guest?: boolean }[] }>(`${API}/organizations/${orgId}/events/${event.id}/responses`, authHeaders);
  const groups: (EventAnswer | null)[] = ['yes', 'maybe', 'no', null];
  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{event.title}</DialogTitle>
      <DialogContent sx={{ display: 'grid', gap: 2 }}>
        {api.loading && <LinearProgress />}
        {groups.map((g) => {
          const people = (api.data?.people ?? []).filter((p) => p.answer === g);
          return (
            <Box key={g ?? 'open'}>
              <Typography variant="subtitle2">{t(g ? `events.answer.${g}` : 'events.noAnswer')} ({people.length})</Typography>
              {people.map((p) => (
                <Typography key={p.key ?? p.userId} variant="body2">
                  {p.name}{p.guest && <Typography component="span" variant="caption" color="text.secondary"> · {t('events.guest')}</Typography>}{p.reason ? ` — «${p.reason}»` : ''}
                </Typography>
              ))}
            </Box>
          );
        })}
      </DialogContent>
      <DialogActions><Button onClick={onClose}>{t('common.close')}</Button></DialogActions>
    </Dialog>
  );
}

/** A new date (once or weekly) or a change to one occurrence. */
function EventDialog({ orgId, authHeaders, event, initialDay, teams, audiences, mailbox, seeAll, websiteOn, onClose, onSaved }: {
  orgId: string; authHeaders: () => Promise<Record<string, string>>; event: EventRow | null; teams: { id: string; name: string }[];
  /** The modules' audiences to pick (a club's Gruppen). */
  audiences: Audience[];
  /** A new date on this day (picked in the calendar). */
  initialDay?: string | null;
  /** Where invitations come from and answers go (null: no mails on this instance). */
  mailbox: string | null;
  /** The website module is on: the date may be shown there. */
  websiteOn: boolean;
  /** The organization lets everyone see every date: a new one shows who comes by default. */
  seeAll: boolean;
  onClose: () => void; onSaved: () => void;
}) {
  const { t } = useI18n();
  const start = event ? local(event.startsAt) : { day: initialDay ?? dayFromToday(1), time: '18:00' };
  const [form, setForm] = useState({
    title: event?.title ?? '', description: event?.description ?? '', location: event?.location ?? '',
    date: start.day, start: event?.allDay ? '18:00' : start.time, end: event?.endsAt && !event.allDay ? local(event.endsAt).time : '',
    allDay: event?.allDay ?? false, teamIds: event?.teams.map((x) => x.id) ?? [], audienceRefs: event?.audiences?.map((x) => x.ref) ?? [], askResponse: event?.askResponse ?? true,
    weekly: false, repeatUntil: '', mailInvite: event ? event.mailInvite : !!mailbox,
    answersPublic: event ? event.answersPublic : seeAll,
    onWebsite: event?.onWebsite ?? false,
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  async function save() {
    setBusy(true);
    setError(null);
    const body = { ...form, repeatUntil: !event && form.weekly ? form.repeatUntil : '' };
    const answer = await apiRequest(`${API}/organizations/${orgId}/events${event ? `/${event.id}` : ''}`, { method: event ? 'PUT' : 'POST', body, headers: await authHeaders() });
    setBusy(false);
    if (!answer.ok) {
      const key = `events.error.${answer.error}`;
      setError(t(key) === key ? errorText(t, answer) : t(key));
      return;
    }
    onSaved();
  }

  return (
    <Dialog open onClose={() => !busy && onClose()} maxWidth="sm" fullWidth>
      <DialogTitle>{t(event ? 'events.editTitle' : 'events.new')}</DialogTitle>
      <DialogContent sx={{ display: 'grid', gap: 2, pt: '8px !important' }}>
        {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
        <TextField autoFocus required label={t('events.field.title')} value={form.title} onChange={(e) => set({ title: e.target.value })} inputProps={{ maxLength: 200 }} />
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
          <TextField type="date" required label={t('events.field.date')} value={form.date} onChange={(e) => set({ date: e.target.value })} InputLabelProps={{ shrink: true }} />
          {!form.allDay && <TextField type="time" label={t('events.field.start')} value={form.start} onChange={(e) => set({ start: e.target.value })} InputLabelProps={{ shrink: true }} />}
          {!form.allDay && <TextField type="time" label={t('events.field.end')} value={form.end} onChange={(e) => set({ end: e.target.value })} InputLabelProps={{ shrink: true }} />}
          <FormControlLabel control={<Switch checked={form.allDay} onChange={(e) => set({ allDay: e.target.checked })} />} label={t('events.allDay')} />
        </Stack>
        <TextField label={t('events.field.location')} value={form.location} onChange={(e) => set({ location: e.target.value })} inputProps={{ maxLength: 300 }} />
        {(teams.length > 0 || audiences.length === 0 || form.teamIds.length > 0) && (
          <TextField select SelectProps={{ multiple: true, renderValue: (v) => ((v as string[]).length ? (v as string[]).map((id) => teams.find((x) => x.id === id)?.name ?? id).join(', ') : t('events.everyone')), displayEmpty: true }}
            label={t('events.field.teams')} value={form.teamIds} onChange={(e) => set({ teamIds: e.target.value as unknown as string[] })} InputLabelProps={{ shrink: true }}
            helperText={t('events.field.teamsHint')}>
            {teams.map((x) => <MenuItem key={x.id} value={x.id}><Checkbox size="small" checked={form.teamIds.includes(x.id)} />{x.name}</MenuItem>)}
          </TextField>
        )}
        {(audiences.length > 0 || form.audienceRefs.length > 0) && (
          <TextField select SelectProps={{
            multiple: true, displayEmpty: true,
            renderValue: (v) => ((v as string[]).length
              ? (v as string[]).map((ref) => audiences.find((x) => x.ref === ref)?.name ?? event?.audiences?.find((x) => x.ref === ref)?.name ?? ref).join(', ')
              : t('events.everyone')),
          }}
            label={t('events.field.audiences')} value={form.audienceRefs} onChange={(e) => set({ audienceRefs: e.target.value as unknown as string[] })} InputLabelProps={{ shrink: true }}
            helperText={t('events.field.audiencesHint')}>
            {audienceTree(audiences).map((x) => (
              <MenuItem key={x.ref} value={x.ref} sx={{ pl: 1 + x.depth * 2.5 }}><Checkbox size="small" checked={form.audienceRefs.includes(x.ref)} />{x.name}</MenuItem>
            ))}
          </TextField>
        )}
        <TextField multiline minRows={3} label={t('events.field.description')} value={form.description} onChange={(e) => set({ description: e.target.value })} inputProps={{ maxLength: 4000 }} />
        <FormControlLabel control={<Switch checked={form.askResponse} onChange={(e) => set({ askResponse: e.target.checked })} />} label={t('events.field.askResponse')} />
        {form.askResponse && (
          <Box>
            <FormControlLabel control={<Switch checked={form.answersPublic} onChange={(e) => set({ answersPublic: e.target.checked })} />} label={t('events.field.answersPublic')} />
            <Typography variant="body2" color="text.secondary" sx={{ ml: 6 }}>{t(form.answersPublic ? 'events.field.answersPublicHint' : 'events.field.answersPrivateHint')}</Typography>
          </Box>
        )}
        {websiteOn && (
          <Box>
            <FormControlLabel control={<Switch checked={form.onWebsite} onChange={(e) => set({ onWebsite: e.target.checked })} />} label={t('events.field.onWebsite')} />
            <Typography variant="body2" color="text.secondary" sx={{ ml: 6 }}>{t('events.field.onWebsiteHint')}</Typography>
          </Box>
        )}
        {mailbox && (
          <Box>
            <FormControlLabel control={<Switch checked={form.mailInvite} onChange={(e) => set({ mailInvite: e.target.checked })} />} label={t('events.field.mailInvite')} />
            {form.mailInvite && <Typography variant="body2" color="text.secondary" sx={{ ml: 6 }}>{t('events.field.mailInviteHint', { mailbox })}</Typography>}
          </Box>
        )}
        {!event && (
          <Stack direction="row" spacing={2} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
            <FormControlLabel control={<Switch checked={form.weekly} onChange={(e) => set({ weekly: e.target.checked })} />} label={t('events.field.weekly')} />
            {form.weekly && <TextField type="date" label={t('events.field.until')} value={form.repeatUntil} onChange={(e) => set({ repeatUntil: e.target.value })} InputLabelProps={{ shrink: true }} />}
          </Stack>
        )}
        {event?.seriesId && <Typography variant="caption" color="text.secondary">{t('events.editOneHint')}</Typography>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
        <Button variant="contained" onClick={() => void save()} disabled={busy || !form.title.trim() || !form.date || (form.weekly && !form.repeatUntil)}>{t('common.save')}</Button>
      </DialogActions>
    </Dialog>
  );
}
