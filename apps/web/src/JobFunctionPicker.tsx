import { useState } from 'react';
import { Alert, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import { JOB_FUNCTIONS_LIST, functionParts, orderedKeys, staticValueLabel, withFunctions } from '@apensum/shared/staticData';
import { Button } from './Button';
import { useI18n } from './i18n';
import { apiRequest } from './apiRequest';
import { errorText } from './errorText';
import { ChecklistIcon } from './icons';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface ListRow {
  entity: string;
  enum_name: string;
  values: Record<string, unknown>;
  translation?: Record<string, Record<string, string>> | null;
}

/**
 * «…» next to an assignment's «Funktion» (EmploymentPanel): the organization's functions (static data
 * `users`/`job_functions`; a club starts with its board's and coaches', `CLUB_JOB_FUNCTIONS`) as checkboxes, those in
 * the text ticked; what is ticked is written into the text, separated by commas, and the text's other parts stay.
 */
export function JobFunctionPicker({ orgId, authHeaders, value, maxLength, onChange }: {
  orgId: string;
  authHeaders: () => Promise<Record<string, string>>;
  value: string;
  maxLength: number;
  onChange: (next: string) => void;
}) {
  const { t, locale } = useI18n();
  const [labels, setLabels] = useState<string[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  async function open() {
    setError(null);
    const r = await apiRequest<ListRow[]>(`${API}/organizations/${orgId}/static-data/${JOB_FUNCTIONS_LIST.entity}`, { headers: await authHeaders() });
    if (!r.ok) { setError(errorText(t, r)); setLabels([]); return; }
    const row = r.data.find((x) => x.enum_name === JOB_FUNCTIONS_LIST.enumName);
    const list = orderedKeys(row, locale).map((k) => staticValueLabel(row, locale, k));
    const parts = new Set(functionParts(value).map((p) => p.toLowerCase()));
    setChosen(new Set(list.filter((l) => parts.has(l.toLowerCase()))));
    setLabels(list);
  }

  const next = labels ? withFunctions(value, labels, chosen) : value;
  const tooLong = next.length > maxLength;

  return (
    <>
      <Tooltip title={t('employment.pickFunctions')}>
        <IconButton size="small" aria-label={t('employment.pickFunctions')} onClick={() => void open()}>
          <ChecklistIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      {labels && (
        <Dialog open onClose={() => setLabels(null)} maxWidth="xs" fullWidth>
          <DialogTitle>{t('employment.pickFunctions')}</DialogTitle>
          <DialogContent>
            {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
            {!error && labels.length === 0 && <Typography variant="body2" color="text.secondary">{t('employment.noFunctionList')}</Typography>}
            <Stack>
              {labels.map((l) => (
                <FormControlLabel key={l} label={l} control={(
                  <Checkbox size="small" checked={chosen.has(l)}
                    onChange={(e) => { const s = new Set(chosen); if (e.target.checked) s.add(l); else s.delete(l); setChosen(s); }} />
                )} />
              ))}
            </Stack>
            {tooLong && <Alert severity="warning" sx={{ mt: 1 }}>{t('employment.functionTooLong', { max: String(maxLength) })}</Alert>}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setLabels(null)}>{t('common.cancel')}</Button>
            <Button variant="contained" disabled={tooLong || !labels.length} onClick={() => { onChange(next); setLabels(null); }}>{t('employment.applyFunctions')}</Button>
          </DialogActions>
        </Dialog>
      )}
    </>
  );
}
