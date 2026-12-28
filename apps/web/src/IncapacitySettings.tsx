import { useEffect, useState } from 'react';
import { Alert, Box, FormControlLabel, MenuItem, Stack, Switch, TextField, Typography } from '@mui/material';
import type { IncapacitySettings as Settings, SicknessInsurance } from '@apensum/shared/country';
import { Button } from './Button';
import { useI18n } from './i18n';
import { useApi } from './useApi';
import { apiRequest } from './apiRequest';
import { ApiErrorAlert } from './ApiErrorAlert';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

/** `GET incapacity-settings`: the country's rules in the caller's language (null: none) and the organization's choice. */
interface Answer {
  law: {
    scales: { key: string; label: string }[];
    insurance: { defaults: SicknessInsurance; minPercent: number; maxWaitingDays: number; windowDays: number; compulsory?: boolean; label: string; hint: string } | null;
    summary: string;
  } | null;
  settings: Settings | null;
  canEdit: boolean;
}

/**
 * Employees -> Salary continuation: the scale of salary continuation in sickness or, instead, a daily sickness
 * allowance insurance, by the country's rules (docs/dev/COUNTRIES.md "Incapacity"). Without rules it says so.
 */
export default function IncapacitySettings({ orgId, authHeaders }: { orgId: string; authHeaders: () => Promise<Record<string, string>> }) {
  const { t, locale } = useI18n();
  const answer = useApi<Answer>(`${API}/organizations/${orgId}/incapacity-settings?lang=${locale}`, authHeaders);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const law = answer.data?.law ?? null;
  const stored = answer.data?.settings ?? null;
  const canEdit = !!answer.data?.canEdit;

  useEffect(() => setDraft(stored), [stored]);

  if (answer.error) return <ApiErrorAlert error={answer.error} errorRef={answer.errorRef} onRetry={() => void answer.reload()} />;
  if (!answer.data) return null;
  if (!law || !draft) return <Typography variant="body2" color="text.secondary">{t('incapacity.noRules')}</Typography>;

  async function save() {
    if (!draft) return;
    setBusy(true);
    setSaveError(null);
    setSaved(false);
    const res = await apiRequest<{ settings: Settings }>(`${API}/organizations/${orgId}/incapacity-settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
      body: JSON.stringify(draft),
    });
    setBusy(false);
    if (!res.ok) {
      setSaveError(res.error);
      return;
    }
    setSaved(true);
    await answer.reload();
  }

  const insurance = law.insurance;
  const field = (key: keyof SicknessInsurance, label: string, min: number, max: number) => (
    <TextField
      type="number"
      size="small"
      label={label}
      value={draft.insurance?.[key] ?? ''}
      disabled={!canEdit}
      slotProps={{ htmlInput: { min, max, step: 1 } }}
      onChange={(e) => draft.insurance && setDraft({ ...draft, insurance: { ...draft.insurance, [key]: Math.round(Number(e.target.value)) } })}
    />
  );
  const changed = JSON.stringify(draft) !== JSON.stringify(stored);

  return (
    <Stack spacing={2} sx={{ maxWidth: 560 }}>
      <Typography variant="body2" color="text.secondary">{law.summary}</Typography>
      <ApiErrorAlert error={saveError} onClose={() => setSaveError(null)} />
      {saved && <Alert severity="success" onClose={() => setSaved(false)}>{t('incapacity.saved')}</Alert>}
      {insurance?.compulsory && (
        <Box>
          <Typography variant="body2">{insurance.label}</Typography>
          <Typography variant="caption" color="text.secondary">{insurance.hint}</Typography>
        </Box>
      )}
      {insurance && !insurance.compulsory && (
        <FormControlLabel
          control={<Switch checked={draft.insurance !== null} disabled={!canEdit} onChange={(e) => setDraft({ ...draft, insurance: e.target.checked ? (stored?.insurance ?? insurance.defaults) : null })} />}
          label={
            <Box>
              <Typography variant="body2">{insurance.label}</Typography>
              <Typography variant="caption" color="text.secondary">{insurance.hint}</Typography>
            </Box>
          }
        />
      )}
      {insurance && draft.insurance ? (
        <Stack spacing={2}>
          {field('waitingDays', t('incapacity.waitingDays'), 0, insurance.maxWaitingDays)}
          {field('percent', t('incapacity.percent'), insurance.minPercent, 100)}
          {field('maxDays', t('incapacity.maxDays', { days: insurance.windowDays }), 1, insurance.windowDays)}
        </Stack>
      ) : law.scales.length > 1 && (
        <TextField select size="small" label={t('incapacity.scale')} value={draft.scale} disabled={!canEdit} onChange={(e) => setDraft({ ...draft, scale: e.target.value })}>
          {law.scales.map((s) => <MenuItem key={s.key} value={s.key}>{s.label}</MenuItem>)}
        </TextField>
      )}
      {/* Nothing to choose where the law leaves nothing open (Austria). */}
      {canEdit && (insurance || law.scales.length > 1) && (
        <Box>
          <Button variant="contained" size="small" disabled={!changed || busy} onClick={() => void save()}>{t('common.save')}</Button>
        </Box>
      )}
    </Stack>
  );
}
