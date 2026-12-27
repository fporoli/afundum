// The import dialog every page that imports rows uses (in the plugin contract): a CSV or Excel file read in the browser,
// its columns assigned to the page's (guessed from the headers, importFile.ts), a check by the page's server (nothing
// stored: what would be new and changed, the rows refused), then the import of all rows at once. What the rows mean and
// what is allowed is the page's and its server's: `send` gets the file and the assignment and answers as the server does.
import { useRef, useState, type ReactNode } from 'react';
import { Alert, Box, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { buildXlsx, parseCsv } from '@apensum/shared/xlsx';
import { Button } from './Button';
import { useI18n } from './i18n';
import { DownloadIcon, UploadIcon } from './icons';
import { assignTarget, decodeText, guessTargets, missingColumns, splitTable, type ImportColumn } from './importFile';
import { excelDayIso, readXlsx } from './readXlsx';
import { saveFile } from './tableExport';
import { PlaceMismatches } from './PlaceMismatches';

export type { ImportColumn } from './importFile';

/** A file as read: its name, its header (one per column) and its data rows (each as wide as the header). */
export interface ImportFile { name: string; headers: string[]; rows: string[][] }

/** A row the server refuses: `row` counts the data rows from 1, `column` is a column's key, `error` a code. */
export interface ImportRowError { row: number; error: string; column?: string }

/** The server's answer to a check or an import. */
export type ImportAnswer =
  | { ok: true; created: number; updated: number; refused?: number; rows?: readonly ImportRowError[] }
  | { ok: false; error: string };

export interface ImportDialogProps {
  title: string;
  /** What the file should hold, shown above the file button. */
  hint?: ReactNode;
  columns: readonly ImportColumn[];
  /** At most this many rows at once. */
  maxRows?: number;
  /** Columns whose cells are dates: an Excel day number becomes an ISO date before `send` sees it. */
  dateColumns?: readonly string[];
  /** Checks (`dryRun`, nothing stored) or imports the rows; `targets[i]` is the column key of the file's column i ('' = ignored). */
  send: (file: ImportFile, targets: readonly string[], dryRun: boolean) => Promise<ImportAnswer>;
  /** An error code as people read it (the page's own texts, else the core's `errorText`). */
  errorText: (code: string) => string;
  /** More above the check: a choice the import needs (a category for all rows), a notice about the file. */
  extra?: (file: ImportFile, targets: readonly string[]) => ReactNode;
  /** A reason the rows cannot be checked yet (besides a required column missing), or null. */
  blocked?: (file: ImportFile, targets: readonly string[]) => string | null;
  onClose: () => void;
  /** After the import: how many rows were new and changed. */
  onImported: (created: number, updated: number) => void;
}

type Check = { ok: true; created: number; updated: number; refused: number; rows: readonly ImportRowError[] } | { ok: false; error: string };

export function ImportDialog({ title, hint, columns, maxRows, dateColumns, send, errorText, extra, blocked, onClose, onImported }: ImportDialogProps) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<ImportFile | null>(null);
  const [targets, setTargets] = useState<string[]>([]);
  const [check, setCheck] = useState<Check | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const labelOf = (key: string) => columns.find((c) => c.key === key)?.label ?? key;

  async function read(f: File) {
    setCheck(null);
    setReadError(null);
    try {
      const xlsx = /\.xlsx$/i.test(f.name);
      const { headers, rows } = splitTable(xlsx ? await readXlsx(await f.arrayBuffer()) : parseCsv(decodeText(await f.arrayBuffer())));
      if (!headers.length || !rows.length) { setFile(null); setReadError(t('import.empty')); return; }
      const guessed = guessTargets(headers, columns);
      const dates = new Set(dateColumns ?? []);
      const cells = xlsx && dates.size ? rows.map((r) => r.map((c, i) => (dates.has(guessed[i]) ? excelDayIso(c) : c))) : rows;
      setFile({ name: f.name, headers, rows: cells });
      setTargets(guessed);
    } catch {
      setFile(null);
      setReadError(t('import.notReadable'));
    }
  }

  async function run(dryRun: boolean) {
    if (!file) return;
    setBusy(true);
    try {
      const r = await send(file, targets, dryRun);
      if (!r.ok) { setCheck({ ok: false, error: r.error }); return; }
      if (dryRun) setCheck({ ok: true, created: r.created, updated: r.updated, refused: r.refused ?? 0, rows: r.rows ?? [] });
      else onImported(r.created, r.updated);
    } catch {
      setCheck({ ok: false, error: 'server-error' });
    } finally {
      setBusy(false);
    }
  }

  function template() {
    saveFile(buildXlsx(title, columns.map((c) => ({ header: c.label, kind: 'text' as const })), []),
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'import'} – ${t('import.templateFile')}.xlsx`);
  }

  const missing = file ? missingColumns(columns, targets) : [];
  const tooMany = !!file && !!maxRows && file.rows.length > maxRows;
  const reason = file && blocked ? blocked(file, targets) : null;
  const canCheck = !!file && !missing.length && !tooMany && !reason;

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="md">
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {hint && <Typography variant="body2" color="text.secondary" component="div">{hint}</Typography>}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <input ref={input} type="file" hidden accept=".csv,.txt,.xlsx,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ''; }} />
            <Button startIcon={<UploadIcon />} variant={file ? 'outlined' : 'contained'} disabled={busy} onClick={() => input.current?.click()}>
              {file ? t('import.chooseOther') : t('import.choose')}
            </Button>
            {file && <Typography variant="body2">{t('import.fileRows', { name: file.name, count: String(file.rows.length) })}</Typography>}
            <Box sx={{ flex: 1 }} />
            <Button startIcon={<DownloadIcon />} size="small" onClick={template}>{t('import.template.download')}</Button>
          </Box>
          {readError && <Alert severity="error">{readError}</Alert>}
          {tooMany && <Alert severity="error">{t('import.tooMany', { max: String(maxRows) })}</Alert>}
          {file && (
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>{t('import.fileColumn')}</TableCell>
                  <TableCell>{t('import.goesTo')}</TableCell>
                  <TableCell>{t('import.example')}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {file.headers.map((h, i) => (
                  <TableRow key={i}>
                    <TableCell>{h || '—'}</TableCell>
                    <TableCell sx={{ minWidth: 220 }}>
                      <TextField select size="small" fullWidth value={targets[i] ?? ''} slotProps={{ htmlInput: { 'aria-label': t('import.goesToColumn', { column: h || String(i + 1) }) } }}
                        onChange={(e) => { setCheck(null); setTargets(assignTarget(targets, i, e.target.value, !!columns.find((c) => c.key === e.target.value)?.several)); }}>
                        <MenuItem value=""><em>{t('import.ignore')}</em></MenuItem>
                        {columns.map((c) => <MenuItem key={c.key} value={c.key}>{c.label}{c.required ? ' *' : ''}</MenuItem>)}
                      </TextField>
                    </TableCell>
                    <TableCell sx={{ color: targets[i] ? 'text.primary' : 'text.disabled', maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {file.rows[0]?.[i] ?? ''}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {file && missing.length > 0 && <Alert severity="warning">{t('import.missing', { columns: missing.map((c) => c.label).join(', ') })}</Alert>}
          {file && extra?.(file, targets)}
          {file && !missing.length && !tooMany && <PlaceMismatches rows={file.rows} targets={targets} />}
          {reason && <Alert severity="warning">{reason}</Alert>}
          {check?.ok && !check.refused && <Alert severity="success">{t('import.checked', { created: String(check.created), updated: String(check.updated) })}</Alert>}
          {check?.ok && check.refused > 0 && (
            <Alert severity="error">
              {t('import.refused', { count: String(check.refused) })}
              <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                {check.rows.slice(0, 50).map((e, i) => (
                  <li key={i}>{t('import.rowError', { row: String(e.row + 1), column: e.column ? labelOf(e.column) : '—', error: errorText(e.error) })}</li>
                ))}
                {check.rows.length > 50 && <li>…</li>}
              </Box>
            </Alert>
          )}
          {check && !check.ok && <Alert severity="error">{errorText(check.error)}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
        <Button onClick={() => void run(true)} disabled={busy || !canCheck}>{t('import.review')}</Button>
        <Button variant="contained" onClick={() => void run(false)} disabled={busy || !canCheck || !check?.ok || check.refused > 0}>{t('import.importNow')}</Button>
      </DialogActions>
    </Dialog>
  );
}
