import { useMemo } from 'react';
import { Autocomplete, Box, Chip, IconButton, Paper, Stack, TextField, Tooltip, Typography } from '@mui/material';
import type { EventAnswer } from '@apensum/shared/events';
import { Button } from './Button';
import { useI18n } from './i18n';
import { regionalLocale, orgTimeZone } from './localeFormat';
import { ChevronLeftIcon, ChevronRightIcon, ScheduleIcon } from './icons';
import { kindKeyOf, useOrgKind } from './orgKind';
import type { CalendarItem, EventRow } from './Events';
import { matchesFilter, monthGrid, addMonths, type CalendarFilter } from './eventsCalendarGrid';

export { monthGrid, type CalendarFilter };

interface Option { kind: 'team' | 'person'; id: string; name: string }

/** The local day (yyyy-mm-dd) of an instant in the organization's time zone. */
const dayOf = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: orgTimeZone() }).format(new Date(iso));

const COLOR: Record<EventAnswer, string> = { yes: 'success.main', maybe: 'warning.main', no: 'error.main' };

/**
 * Termine as a month (Events.tsx, tab Kalender): Monday to Sunday, each day's dates in it (time and title, the
 * answer's colour), today marked. Shown for teams or people picked in the filter (people only for whoever sets
 * dates, with each one's answer as a dot). A date opens its card; whoever may set dates starts one on an empty day.
 */
export function EventsCalendar({ month, onMonth, events, items = [], teams, members, filter, onFilter, canCreate, onOpen, onOpenItem, onNew }: {
  month: string; onMonth: (m: string) => void; events: EventRow[]; items?: CalendarItem[];
  teams: { id: string; name: string }[]; members: { id: string; name: string }[];
  filter: CalendarFilter; onFilter: (f: CalendarFilter) => void;
  canCreate: boolean; onOpen: (e: EventRow) => void; onOpenItem: (x: CalendarItem) => void; onNew: (day: string) => void;
}) {
  const { t, locale } = useI18n();
  const orgKind = useOrgKind();
  const loc = regionalLocale(locale);
  const days = useMemo(() => monthGrid(month), [month]);
  const today = dayOf(new Date().toISOString()); // real time: today's box in the calendar
  const options: Option[] = useMemo(() => [
    ...teams.map((x) => ({ kind: 'team' as const, id: x.id, name: x.name })),
    ...members.map((x) => ({ kind: 'person' as const, id: x.id, name: x.name })),
  ], [teams, members]);
  const picked = options.filter((o) => (o.kind === 'team' ? filter.teamIds : filter.userIds).includes(o.id));
  const people = picked.filter((o) => o.kind === 'person');

  const byDay = useMemo(() => {
    const out = new Map<string, EventRow[]>();
    for (const e of events.filter((x) => matchesFilter(x, filter))) out.set(dayOf(e.startsAt), [...(out.get(dayOf(e.startsAt)) ?? []), e]);
    return out;
  }, [events, filter]);
  // The modules' entries (e.g. published shifts), by day; the server gave those of the people picked (else the caller's).
  const itemsByDay = useMemo(() => {
    const out = new Map<string, CalendarItem[]>();
    for (const x of items) out.set(dayOf(x.startsAt), [...(out.get(dayOf(x.startsAt)) ?? []), x]);
    return out;
  }, [items]);
  const nameOf = useMemo(() => new Map(members.map((m) => [m.id, m.name])), [members]);

  const weekdays = days.slice(0, 7).map((d) => new Date(`${d}T12:00:00Z`).toLocaleDateString(loc, { weekday: 'short', timeZone: 'UTC' }));
  const time = (iso: string) => new Date(iso).toLocaleTimeString(loc, { timeZone: orgTimeZone(), hour: '2-digit', minute: '2-digit' });
  const title = new Date(`${month}-15T12:00:00Z`).toLocaleDateString(loc, { month: 'long', year: 'numeric' });

  return (
    <Box sx={{ display: 'grid', gap: 1.5 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
        <Tooltip title={t('events.prevMonth')}><IconButton size="small" onClick={() => onMonth(addMonths(month, -1))}><ChevronLeftIcon /></IconButton></Tooltip>
        <Typography variant="h6" sx={{ minWidth: 180, textAlign: 'center', textTransform: 'capitalize' }}>{title}</Typography>
        <Tooltip title={t('events.nextMonth')}><IconButton size="small" onClick={() => onMonth(addMonths(month, 1))}><ChevronRightIcon /></IconButton></Tooltip>
        <Button size="small" onClick={() => onMonth(today.slice(0, 7))}>{t('events.today')}</Button>
        <Box sx={{ flex: 1 }} />
        <Autocomplete multiple size="small" sx={{ minWidth: 280, maxWidth: 520, flex: 1 }} options={options} value={picked}
          groupBy={(o) => t(o.kind === 'team' ? 'events.filterTeams' : kindKeyOf('events.filterPeople', orgKind))}
          getOptionLabel={(o) => o.name} isOptionEqualToValue={(a, b) => a.kind === b.kind && a.id === b.id}
          onChange={(_, v) => onFilter({ teamIds: v.filter((o) => o.kind === 'team').map((o) => o.id), userIds: v.filter((o) => o.kind === 'person').map((o) => o.id) })}
          renderInput={(p) => <TextField {...p} label={t('events.filter')} placeholder={picked.length ? '' : t('events.filterAll')} />} />
      </Stack>

      <Paper variant="outlined" sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', overflow: 'hidden' }}>
        {weekdays.map((w) => (
          <Typography key={w} variant="caption" color="text.secondary" sx={{ px: 1, py: 0.5, fontWeight: 600, borderBottom: 1, borderColor: 'divider', textTransform: 'capitalize' }}>{w}</Typography>
        ))}
        {days.map((d, i) => {
          const list = byDay.get(d) ?? [];
          const inMonth = d.startsWith(month);
          return (
            <Box key={d} onClick={() => canCreate && onNew(d)}
              sx={{
                minHeight: 104, p: 0.5, display: 'grid', alignContent: 'start', gap: 0.25,
                borderRight: (i + 1) % 7 ? 1 : 0, borderBottom: i < days.length - 7 ? 1 : 0, borderColor: 'divider',
                bgcolor: inMonth ? (i % 7 >= 5 ? 'action.hover' : 'transparent') : 'action.selected',
                cursor: canCreate ? 'copy' : 'default',
              }}>
              <Box sx={{ justifySelf: 'start', px: 0.75, borderRadius: 4, fontSize: 12, fontWeight: d === today ? 700 : 400,
                color: d === today ? 'primary.contrastText' : inMonth ? 'text.primary' : 'text.disabled', bgcolor: d === today ? 'primary.main' : 'transparent' }}>
                {Number(d.slice(8))}
              </Box>
              {(itemsByDay.get(d) ?? []).map((x) => {
                const who = people.length > 1 && x.userId ? nameOf.get(x.userId) : undefined;
                const label = `${x.allDay ? '' : `${time(x.startsAt)}${x.endsAt ? `–${time(x.endsAt)}` : ''} `}${x.title}${who ? ` · ${who}` : ''}`;
                return (
                  <Box key={x.id} role="button" tabIndex={0} title={label}
                    onClick={(ev) => { ev.stopPropagation(); onOpenItem(x); }}
                    onKeyDown={(ev) => { if (ev.key === 'Enter') { ev.stopPropagation(); onOpenItem(x); } }}
                    sx={{
                      display: 'flex', alignItems: 'center', gap: 0.5, px: 0.5, py: 0.125, borderRadius: 1, cursor: 'pointer', fontSize: 12, lineHeight: 1.4,
                      bgcolor: x.color ? `${x.color}40` : 'action.selected', borderLeft: 3, borderColor: x.color ?? 'grey.500', color: 'text.primary',
                      overflow: 'hidden', whiteSpace: 'nowrap', '&:hover': { filter: 'brightness(0.95)' },
                    }}>
                    <ScheduleIcon sx={{ fontSize: 12, color: 'text.secondary', flexShrink: 0 }} />
                    {!x.allDay && <Box component="span" sx={{ color: 'text.secondary', flexShrink: 0 }}>{time(x.startsAt)}</Box>}
                    <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', flex: 1 }}>{x.title}{who ? ` · ${who}` : ''}</Box>
                    {x.answer && <Box component="span" title={t(`events.answer.${x.answer}`)} sx={{ width: 7, height: 7, borderRadius: '50%', flexShrink: 0, bgcolor: COLOR[x.answer] }} />}
                  </Box>
                );
              })}
              {list.map((e) => {
                const answer = people.length === 1 ? e.invitees?.find((p) => p.userId === people[0].id)?.answer ?? null : e.invited ? e.myAnswer : null;
                return (
                  <Box key={e.id} role="button" tabIndex={0} title={e.title}
                    onClick={(ev) => { ev.stopPropagation(); onOpen(e); }}
                    onKeyDown={(ev) => { if (ev.key === 'Enter') { ev.stopPropagation(); onOpen(e); } }}
                    sx={{
                      display: 'flex', alignItems: 'center', gap: 0.5, px: 0.5, py: 0.125, borderRadius: 1, cursor: 'pointer', fontSize: 12, lineHeight: 1.4,
                      borderLeft: 3, borderColor: answer ? COLOR[answer] : e.invited || e.editable ? 'primary.main' : 'grey.400', bgcolor: 'background.paper', boxShadow: e.invited || e.editable ? 1 : 0,
                      color: e.invited || e.editable ? 'text.primary' : 'text.secondary',
                      opacity: e.cancelled ? 0.55 : 1, textDecoration: e.cancelled ? 'line-through' : 'none', overflow: 'hidden', whiteSpace: 'nowrap',
                      '&:hover': { bgcolor: 'action.selected' },
                    }}>
                    {!e.allDay && <Box component="span" sx={{ color: 'text.secondary', flexShrink: 0 }}>{time(e.startsAt)}</Box>}
                    <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', flex: 1 }}>{e.title}</Box>
                    {people.length > 1 && (
                      <Box component="span" sx={{ display: 'flex', gap: '2px', flexShrink: 0 }}>
                        {people.map((p) => {
                          const inv = e.invitees?.find((x) => x.userId === p.id);
                          return inv ? <Box key={p.id} component="span" title={p.name} sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: inv.answer ? COLOR[inv.answer] : 'grey.400' }} /> : null;
                        })}
                      </Box>
                    )}
                  </Box>
                );
              })}
            </Box>
          );
        })}
      </Paper>
      {people.length > 0 && (
        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', alignItems: 'center' }} useFlexGap>
          {(['yes', 'maybe', 'no'] as EventAnswer[]).map((a) => (
            <Chip key={a} size="small" variant="outlined" label={t(`events.answer.${a}`)} icon={<Box component="span" sx={{ width: 8, height: 8, ml: 1, borderRadius: '50%', bgcolor: COLOR[a] }} />} />
          ))}
          <Chip size="small" variant="outlined" label={t('events.noAnswer')} icon={<Box component="span" sx={{ width: 8, height: 8, ml: 1, borderRadius: '50%', bgcolor: 'grey.400' }} />} />
        </Stack>
      )}
    </Box>
  );
}
