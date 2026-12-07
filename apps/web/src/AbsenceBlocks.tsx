import { useState } from 'react';
import {
  Alert,
  Box,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import dayjs, { type Dayjs } from 'dayjs';
import { Button } from './Button';
import { useI18n } from './i18n';
import { useApi } from './useApi';
import { apiRequest } from './apiRequest';
import { ApiErrorAlert } from './ApiErrorAlert';
import { ConfirmDialog, TableEmptyRow } from './components';
import { formatLocaleDate } from './localeFormat';
import { AddIcon, DeleteIcon, EditIcon } from './icons';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

type Scope = 'organization' | 'department' | 'team' | 'project';
type Mode = 'warn' | 'approval' | 'block';

interface Block {
  id: string;
  name: string;
  note: string | null;
  date_start: string;
  date_end: string;
  scope: Scope;
  department_id: string | null;
  team_id: string | null;
  project_id: string | null;
  mode: Mode;
  target_name: string | null;
  editable: boolean;
  reachesMe: boolean;
}

interface Targets {
  organization: boolean;
  departments: { id: string; name: string }[];
  teams: { id: string; name: string }[];
  projects: { id: string; name: string }[];
}

interface Draft {
  id?: string;
  name: string;
  note: string;
  dateStart: string;
  dateEnd: string;
  scope: Scope;
  targetId: string;
  mode: Mode;
}

/** What a block's scope list offers: the organization (HR), and the departments, teams and projects the caller may block. */
function scopesOf(targets: Targets | undefined): Scope[] {
  if (!targets) return [];
  return [
    ...(targets.organization ? (['organization'] as const) : []),
    ...(targets.departments.length ? (['department'] as const) : []),
    ...(targets.teams.length ? (['team'] as const) : []),
    ...(targets.projects.length ? (['project'] as const) : []),
  ];
}

/**
 * Vacation blocks (absence_blocks): the ones that reach the caller or that they may change, and for HR, department
 * leaders, team leads and project owners a form to set one. Opened from the team calendar.
 */
export function AbsenceBlocksDialog({ open, onClose, orgId, authHeaders }: { open: boolean; onClose: () => void; orgId: string; authHeaders: () => Promise<Record<string, string>> }) {
  const { t, locale } = useI18n();
  const list = useApi<{ ok: boolean; blocks: Block[]; targets: Targets }>(open ? `${API}/organizations/${orgId}/absence-blocks` : null, authHeaders, { live: ['absence_blocks'] });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<Block | null>(null);
  const blocks = list.data?.blocks ?? [];
  const targets = list.data?.targets;
  const scopes = scopesOf(targets);
  const targetList = (scope: Scope) => (scope === 'department' ? targets?.departments : scope === 'team' ? targets?.teams : scope === 'project' ? targets?.projects : []) ?? [];
  const date = (d: string) => formatLocaleDate(d, locale);

  const startNew = () => {
    const scope = scopes[0] ?? 'organization';
    setSaveError(null);
    setDraft({ name: '', note: '', dateStart: '', dateEnd: '', scope, targetId: targetList(scope)[0]?.id ?? '', mode: 'warn' });
  };
  const startEdit = (b: Block) => {
    setSaveError(null);
    setDraft({ id: b.id, name: b.name, note: b.note ?? '', dateStart: b.date_start, dateEnd: b.date_end, scope: b.scope, targetId: b.department_id ?? b.team_id ?? b.project_id ?? '', mode: b.mode });
  };

  async function save() {
    if (!draft) return;
    setBusy(true);
    setSaveError(null);
    const body = { name: draft.name, note: draft.note, dateStart: draft.dateStart, dateEnd: draft.dateEnd, scope: draft.scope, targetId: draft.targetId || undefined, mode: draft.mode };
    const url = `${API}/organizations/${orgId}/absence-blocks${draft.id ? `/${draft.id}` : ''}`;
    const answer = await apiRequest<{ ok: true }>(url, { method: draft.id ? 'PUT' : 'POST', body, headers: await authHeaders() });
    setBusy(false);
    if (!answer.ok) {
      setSaveError(answer.error);
      return;
    }
    setDraft(null);
    void list.reload();
  }

  async function remove(b: Block) {
    const answer = await apiRequest<{ ok: true }>(`${API}/organizations/${orgId}/absence-blocks/${b.id}`, { method: 'DELETE', headers: await authHeaders() });
    if (!answer.ok) setSaveError(answer.error);
    void list.reload();
  }

  const valid = !!draft && draft.name.trim() !== '' && !!draft.dateStart && !!draft.dateEnd && draft.dateEnd >= draft.dateStart && (draft.scope === 'organization' || !!draft.targetId);

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>{t('absenceBlocks.title')}</DialogTitle>
      <DialogContent sx={{ display: 'grid', gap: 2 }}>
        <Typography variant="body2" color="text.secondary">{t('absenceBlocks.intro')}</Typography>
        <ApiErrorAlert error={list.error} errorRef={list.errorRef} onRetry={() => void list.reload()} />
        {!draft && (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>{t('absenceBlocks.name')}</TableCell>
                <TableCell>{t('absenceBlocks.period')}</TableCell>
                <TableCell>{t('absenceBlocks.scope')}</TableCell>
                <TableCell>{t('absenceBlocks.mode')}</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {blocks.length === 0 && <TableEmptyRow colSpan={5} title={t('absenceBlocks.empty')} />}
              {blocks.map((b) => (
                <TableRow key={b.id}>
                  <TableCell>
                    <Typography variant="body2">{b.name}</Typography>
                    {b.note && <Typography variant="caption" color="text.secondary">{b.note}</Typography>}
                  </TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{b.date_start === b.date_end ? date(b.date_start) : `${date(b.date_start)} – ${date(b.date_end)}`}</TableCell>
                  <TableCell>{b.scope === 'organization' ? t('absenceBlocks.scope.organization') : `${t(`absenceBlocks.scope.${b.scope}`)}: ${b.target_name ?? ''}`}</TableCell>
                  <TableCell>{t(`absenceBlocks.mode.${b.mode}`)}</TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                    {b.editable && (
                      <>
                        <Tooltip title={t('common.edit')}>
                          <IconButton size="small" onClick={() => startEdit(b)}><EditIcon fontSize="small" /></IconButton>
                        </Tooltip>
                        <Tooltip title={t('common.delete')}>
                          <IconButton size="small" onClick={() => setConfirmDelete(b)}><DeleteIcon fontSize="small" /></IconButton>
                        </Tooltip>
                      </>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {draft && (
          <Box sx={{ display: 'grid', gap: 2, pt: 1 }}>
            <TextField size="small" label={t('absenceBlocks.name')} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} slotProps={{ htmlInput: { maxLength: 120 } }} required />
            <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
              <DatePicker
                label={t('absences.dateFrom')}
                value={draft.dateStart ? dayjs(draft.dateStart) : null}
                onChange={(d: Dayjs | null) => {
                  const next = d && d.isValid() ? d.format('YYYY-MM-DD') : '';
                  setDraft({ ...draft, dateStart: next, dateEnd: next && d && d.year() >= 1900 && (!draft.dateEnd || draft.dateEnd < next) ? next : draft.dateEnd });
                }}
                slotProps={{ textField: { size: 'small', sx: { minWidth: 160 } } }}
              />
              <DatePicker
                label={t('absences.dateTo')}
                value={draft.dateEnd ? dayjs(draft.dateEnd) : null}
                minDate={draft.dateStart ? dayjs(draft.dateStart) : undefined}
                onChange={(d: Dayjs | null) => setDraft({ ...draft, dateEnd: d && d.isValid() ? d.format('YYYY-MM-DD') : '' })}
                slotProps={{ textField: { size: 'small', sx: { minWidth: 160 } } }}
              />
            </Box>
            <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
              <TextField
                select
                size="small"
                label={t('absenceBlocks.scope')}
                value={draft.scope}
                onChange={(e) => {
                  const scope = e.target.value as Scope;
                  setDraft({ ...draft, scope, targetId: targetList(scope)[0]?.id ?? '' });
                }}
                sx={{ minWidth: 170 }}
              >
                {(scopes.includes(draft.scope) ? scopes : [draft.scope, ...scopes]).map((s) => (
                  <MenuItem key={s} value={s}>{t(`absenceBlocks.scope.${s}`)}</MenuItem>
                ))}
              </TextField>
              {draft.scope !== 'organization' && (
                <TextField select size="small" label={t(`absenceBlocks.scope.${draft.scope}`)} value={draft.targetId} onChange={(e) => setDraft({ ...draft, targetId: e.target.value })} sx={{ minWidth: 220 }}>
                  {targetList(draft.scope).map((x) => (
                    <MenuItem key={x.id} value={x.id}>{x.name}</MenuItem>
                  ))}
                </TextField>
              )}
              <TextField select size="small" label={t('absenceBlocks.mode')} value={draft.mode} onChange={(e) => setDraft({ ...draft, mode: e.target.value as Mode })} sx={{ minWidth: 220 }}>
                {(['warn', 'approval', 'block'] as const).map((m) => (
                  <MenuItem key={m} value={m}>{t(`absenceBlocks.mode.${m}`)}</MenuItem>
                ))}
              </TextField>
            </Box>
            <Typography variant="body2" color="text.secondary">{t(`absenceBlocks.modeHint.${draft.mode}`)}</Typography>
            <TextField size="small" label={t('absenceBlocks.note')} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} multiline minRows={2} />
            <Alert severity="info">{t('absenceBlocks.typesHint')}</Alert>
          </Box>
        )}
        <ApiErrorAlert error={saveError} onClose={() => setSaveError(null)} />
      </DialogContent>
      <DialogActions>
        {draft ? (
          <>
            <Button onClick={() => setDraft(null)}>{t('common.cancel')}</Button>
            <Button variant="contained" disabled={!valid || busy} onClick={() => void save()}>{t('common.save')}</Button>
          </>
        ) : (
          <>
            {scopes.length > 0 && (
              <Button startIcon={<AddIcon fontSize="small" />} onClick={startNew} sx={{ mr: 'auto' }}>{t('absenceBlocks.new')}</Button>
            )}
            <Button onClick={onClose}>{t('common.close')}</Button>
          </>
        )}
      </DialogActions>
      <ConfirmDialog
        open={!!confirmDelete}
        title={t('absenceBlocks.deleteTitle')}
        message={t('absenceBlocks.deleteMessage', { name: confirmDelete?.name ?? '' })}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        onClose={() => setConfirmDelete(null)}
        onConfirm={() => (confirmDelete ? remove(confirmDelete) : undefined)}
      />
    </Dialog>
  );
}
