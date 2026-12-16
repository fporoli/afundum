import { Box, FormControlLabel, IconButton, MenuItem, Paper, Stack, Switch, TextField, Tooltip } from '@mui/material';
import { CONTACT_FIELD_TYPES, MAX_CONTACT_FIELDS, MAX_CONTACT_LABEL, MAX_CONTACT_OPTIONS, type ContactField, type ContactFieldType } from '@apensum/shared/website';
import { Button } from './Button';
import { useI18n } from './i18n';
import { AddIcon, DeleteIcon } from './icons';

const withOptions = (type: ContactFieldType) => type === 'choice' || type === 'multi';

/** The answers of each question as typed, one per line (kept apart so an empty line while typing is not dropped). */
export function typedAnswers(fields: readonly ContactField[]): string[] {
  return fields.map((f) => f.options.join('\n'));
}

/** The questions with their typed answers put in. */
export function questionsOf(fields: readonly ContactField[], answers: readonly string[]): ContactField[] {
  return fields.map((f, i) => ({ ...f, options: withOptions(f.type) ? (answers[i] ?? '').split('\n').map((o) => o.trim()).filter(Boolean).slice(0, MAX_CONTACT_OPTIONS) : [] }));
}

/** A question without its text, or a choice without answers. */
export function questionsIncomplete(fields: readonly ContactField[], answers: readonly string[]): boolean {
  return fields.some((f, i) => !f.label.trim() || (withOptions(f.type) && !(answers[i] ?? '').trim()));
}

/**
 * A form's questions (the website's contact form, a date's sign-up): each with its kind (a line, one of several
 * answers, several of them, a tick), whether it is required and its answers.
 */
export function ContactQuestions({ fields, answers, onChange }: {
  fields: ContactField[]; answers: string[]; onChange: (fields: ContactField[], answers: string[]) => void;
}) {
  const { t } = useI18n();
  const setField = (i: number, f: Partial<ContactField>) => onChange(fields.map((x, j) => (j === i ? { ...x, ...f } : x)), answers);
  return (
    <>
      {fields.map((f, i) => (
        <Paper key={i} variant="outlined" sx={{ p: 1.5 }}>
          <Stack spacing={1.5}>
            <Stack direction="row" spacing={1} alignItems="center">
              <TextField select size="small" label={t('website.contact.type')} value={f.type} sx={{ minWidth: 170 }}
                onChange={(e) => setField(i, { type: e.target.value as ContactFieldType })}>
                {CONTACT_FIELD_TYPES.map((type) => <MenuItem key={type} value={type}>{t(`website.contact.type.${type}`)}</MenuItem>)}
              </TextField>
              <FormControlLabel control={<Switch size="small" checked={f.required} onChange={(e) => setField(i, { required: e.target.checked })} />} label={t('website.contact.required')} />
              <Box sx={{ flex: 1 }} />
              <Tooltip title={t('website.contact.remove')}>
                <IconButton size="small" aria-label={t('website.contact.remove')} onClick={() => onChange(fields.filter((_, j) => j !== i), answers.filter((_, j) => j !== i))}><DeleteIcon fontSize="small" /></IconButton>
              </Tooltip>
            </Stack>
            <TextField size="small" label={f.type === 'check' ? t('website.contact.statement') : t('website.contact.question')} value={f.label}
              onChange={(e) => setField(i, { label: e.target.value })} slotProps={{ htmlInput: { maxLength: MAX_CONTACT_LABEL } }} />
            {withOptions(f.type) && (
              <TextField size="small" multiline minRows={3} label={t('website.contact.answers')} value={answers[i] ?? ''} helperText={t('website.contact.answersHint')}
                onChange={(e) => { const next = [...answers]; next[i] = e.target.value; onChange(fields, next); }} />
            )}
          </Stack>
        </Paper>
      ))}
      <Box>
        <Button startIcon={<AddIcon />} disabled={fields.length >= MAX_CONTACT_FIELDS}
          onClick={() => onChange([...fields, { type: 'text', label: '', required: false, options: [] }], [...answers, ''])}>
          {t('website.contact.add')}
        </Button>
      </Box>
    </>
  );
}
