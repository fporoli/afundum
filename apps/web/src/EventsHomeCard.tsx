import { Box, Chip, Paper, Stack, Typography } from '@mui/material';
import type { EventAnswer } from '@worktime3/shared/events';
import { Button } from './Button';
import { useApi } from './useApi';
import { useI18n } from './i18n';
import { EventIcon } from './icons';
import { dayFromToday, eventWhen, type EventRow } from './Events';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';
const ANSWER_COLOR: Record<EventAnswer, 'success' | 'warning' | 'error'> = { yes: 'success', maybe: 'warning', no: 'error' };

/** Home: the next dates the person is invited to (Termine), at most four, with their answer and the way to the page. */
export default function EventsHomeCard({ orgId, authHeaders, onNavigate }: { orgId: string; authHeaders: () => Promise<Record<string, string>>; onNavigate: (section: string) => void }) {
  const { t, locale } = useI18n();
  const api = useApi<{ events: EventRow[] }>(`${API}/organizations/${orgId}/events?from=${dayFromToday(0)}&to=${dayFromToday(30)}`, authHeaders);
  if (!api.data) return null;
  const next = api.data.events.filter((e) => e.invited && !e.cancelled).slice(0, 4);
  return (
    <Paper sx={{ p: 2 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1 }}>
        <EventIcon fontSize="small" color="primary" />
        <Typography variant="subtitle1" sx={{ fontWeight: 600, flex: 1 }}>{t('events.home.title')}</Typography>
        <Button size="small" onClick={() => onNavigate('events')}>{t('events.home.open')}</Button>
      </Stack>
      {next.length === 0 && <Typography variant="body2" color="text.secondary">{t('events.home.none')}</Typography>}
      <Box sx={{ display: 'grid', gap: 0.75 }}>
        {next.map((e) => (
          <Stack key={e.id} direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
            <Typography variant="body2" sx={{ minWidth: 150 }}>{eventWhen(e, locale, t('events.allDay'))}</Typography>
            <Typography variant="body2" sx={{ fontWeight: 600, flex: 1 }}>{e.title}</Typography>
            {e.askResponse && (e.myAnswer
              ? <Chip size="small" color={ANSWER_COLOR[e.myAnswer]} label={t(`events.answer.${e.myAnswer}`)} />
              : <Chip size="small" variant="outlined" label={t('events.noAnswer')} onClick={() => onNavigate('events')} />)}
          </Stack>
        ))}
      </Box>
    </Paper>
  );
}
