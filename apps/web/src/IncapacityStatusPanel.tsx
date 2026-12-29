import { Alert, Box, LinearProgress, Paper, Typography } from '@mui/material';
import type { IncapacitySettings, IncapacityStatus } from '@apensum/shared/country';
import { useI18n } from './i18n';
import { useApi } from './useApi';
import { formatLocaleDate, formatLocaleNumber } from './localeFormat';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface Answer {
  ok: boolean;
  law?: boolean;
  /** The day the status is for (the organization's today). */
  date?: string;
  settings?: IncapacitySettings;
  status: IncapacityStatus | null;
}

/**
 * A person's salary continuation in sickness and protection against dismissal today, as the country's law works them
 * out (docs/dev/COUNTRIES.md "Incapacity", `GET organizations/:orgId/people/:userId/incapacity`). `always`: shown even
 * when nothing is running (a team row); else only once there is sickness, an accident or a protection period.
 * Nothing without the country's rules or for someone the caller may not see. `paper`: on a card of its own (a page).
 */
export function IncapacityStatusPanel({ orgId, userId, authHeaders, always = false, paper = false }: { orgId: string; userId: string; authHeaders: () => Promise<Record<string, string>>; always?: boolean; paper?: boolean }) {
  const { t, locale } = useI18n();
  const answer = useApi<Answer>(`${API}/organizations/${orgId}/people/${userId}/incapacity`, authHeaders, { live: ['absences'] });
  const s = answer.data?.ok ? answer.data.status : null;
  if (!s) return null;
  if (!always && !s.sicknessDays && !s.accidentDays && !s.protectedUntil && !s.insurance?.insuredDays) return null;
  const date = (d: string) => formatLocaleDate(d, locale);
  const num = (n: number) => formatLocaleNumber(n, locale);
  const insurance = answer.data?.settings?.insurance ?? null;
  // With an insurance its days count (s.entitledDays is 0); else the scale's days of the service year, or of the case (Germany).
  const used = s.insurance ? s.insurance.insuredDays : s.perCase ? s.perCase.usedDays : s.sicknessDays;
  const total = s.insurance ? (insurance?.maxDays ?? used + s.insurance.remainingDays) : s.entitledDays;
  const remaining = s.insurance ? s.insurance.remainingDays : s.remainingDays;
  const exhaustedOn = s.insurance ? s.insurance.exhaustedOn : s.exhaustedOn;
  const share = total > 0 ? Math.min(100, (Math.min(used, total) / total) * 100) : 0;
  // Not yet entitled (probation, the first months): from when it applies.
  const notYet = !s.insurance && !!answer.data?.date && s.continuationFrom > answer.data.date;

  const body = (
    <Box sx={{ display: 'grid', gap: 0.75, maxWidth: 560 }}>
      <Typography variant="subtitle2">{t(s.insurance ? 'incapacity.status.insured' : 'incapacity.status.continuation')}</Typography>
      <Typography variant="body2" color="text.secondary">
        {!s.perCase ? t('incapacity.status.serviceYear', { year: num(s.serviceYear), from: date(s.serviceYearFrom), to: date(s.serviceYearTo) })
          : s.perCase.from ? t('incapacity.status.case', { date: date(s.perCase.from) }) : t('incapacity.status.newCase')}
      </Typography>
      {total > 0 && (
        <>
          <LinearProgress variant="determinate" value={share} color={exhaustedOn ? 'error' : share >= 75 ? 'warning' : 'primary'} sx={{ height: 6, borderRadius: 3 }} />
          <Typography variant="body2">{t('incapacity.status.used', { used: num(used), total: num(total), remaining: num(remaining) })}</Typography>
        </>
      )}
      {s.insurance?.latestCase?.insurerFrom && !exhaustedOn && (
        <Typography variant="body2" color="text.secondary">{t('incapacity.status.insurerFrom', { date: date(s.insurance.latestCase.insurerFrom) })}</Typography>
      )}
      {notYet && (
        <Typography variant="body2" color="text.secondary">{t('incapacity.status.from', { date: date(s.continuationFrom) })}</Typography>
      )}
      {s.halfPay && <Typography variant="body2" color="text.secondary">{t('incapacity.status.halfPay', { total: num(s.halfPay.entitledDays), remaining: num(s.halfPay.remainingDays) })}</Typography>}
      {s.perCase?.sameIllness && (
        <Typography variant="body2" color="text.secondary">
          {s.perCase.sameIllness.exhaustedOn
            ? t('incapacity.status.sameIllnessExhausted', { from: date(s.perCase.sameIllness.from), date: date(s.perCase.sameIllness.exhaustedOn) })
            : t('incapacity.status.sameIllness', { from: date(s.perCase.sameIllness.from), remaining: num(s.perCase.sameIllness.remainingDays) })}
        </Typography>
      )}
      {s.accidentDays > 0 && (
        <Typography variant="body2" color="text.secondary">
          {s.accidentEntitledDays ? t('incapacity.status.accidentPaid', { used: num(s.accidentDays), total: num(s.accidentEntitledDays) }) : t(s.perCase ? 'incapacity.status.accidentCounted' : 'incapacity.status.accident', { days: num(s.accidentDays) })}
        </Typography>
      )}
      {exhaustedOn && s.halfPay && !s.halfPay.exhaustedOn && <Alert severity="warning" sx={{ py: 0 }}>{t('incapacity.status.fullExhausted', { date: date(exhaustedOn) })}</Alert>}
      {exhaustedOn && !(s.halfPay && !s.halfPay.exhaustedOn) && <Alert severity="error" sx={{ py: 0 }}>{t('incapacity.status.exhausted', { date: date(s.halfPay?.exhaustedOn ?? exhaustedOn) })}</Alert>}
      {s.protectedUntil && <Alert severity="info" sx={{ py: 0 }}>{t('incapacity.status.protected', { date: date(s.protectedUntil) })}</Alert>}
    </Box>
  );
  return paper ? <Paper sx={{ p: 2 }}>{body}</Paper> : body;
}
