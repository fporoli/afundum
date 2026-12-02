import { useEffect, useState } from 'react';
import { Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from '@mui/material';
import { Button } from './Button';
import { useI18n } from './i18n';

/**
 * Asks why a session is added, changed or deleted late (record keeping, docs/dev/COUNTRIES.md): the API answered
 * `late-reason-required` because its day is more than the country's `lateAfterDays` ago. The reason goes back with
 * the same request; it is kept with the session and in its history. Never a refusal: Cancel only leaves it unsaved.
 */
export function LateReasonDialog({ open, lateAfterDays, onCancel, onConfirm }: {
  open: boolean;
  lateAfterDays: number;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const { t } = useI18n();
  const [reason, setReason] = useState('');
  useEffect(() => {
    if (open) setReason('');
  }, [open]);
  const text = reason.trim();
  return (
    <Dialog open={open} onClose={onCancel} fullWidth maxWidth="sm">
      <DialogTitle>{t('workTime.late.title')}</DialogTitle>
      <DialogContent sx={{ display: 'grid', gap: 2 }}>
        <Typography variant="body2">{t('workTime.late.text', { days: String(lateAfterDays) })}</Typography>
        <TextField
          autoFocus
          multiline
          minRows={2}
          label={t('workTime.late.reason')}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          error={text.length > 500}
          helperText={`${text.length}/500`}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>{t('common.cancel')}</Button>
        <Button variant="contained" disabled={!text || text.length > 500} onClick={() => onConfirm(text)}>{t('workTime.late.save')}</Button>
      </DialogActions>
    </Dialog>
  );
}
