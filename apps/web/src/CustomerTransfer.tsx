import { useMemo, useRef, useState } from 'react';
import { Alert, Box, Dialog, DialogActions, DialogContent, DialogTitle, Menu, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { CUSTOMER_CATEGORIES, CUSTOMER_FILE_COLUMNS, CUSTOMER_LANGUAGES, MAX_CUSTOMER_IMPORT, guessCustomerColumns, readCustomerRecords } from '@apensum/shared/customers';
import { buildCsv, buildXlsx, parseCsv, type Cell, type SheetColumn } from '@apensum/shared/xlsx';
import { Button } from './Button';
import { apiRequest } from './apiRequest';
import { customerErrorText, type Customer } from './CustomerDialog';
import { useTermT } from './customerTerm';
import { DownloadIcon, UploadIcon } from './icons';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

/** Saves a file the page made. */
function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/**
 * Export and import of customers (docs/dev/FEATURES.md "Customers"): the list as shown (its category) as Excel or CSV,
 * headers and choices in the user's language; the import of a CSV file, its columns mapped (suggested from the
 * headers), checked on the server first, then taken all or none.
 */
export function CustomerTransfer({ orgId, authHeaders, customers, editable, onImported }: {
  orgId: string; authHeaders: () => Promise<Record<string, string>>; customers: Customer[]; editable: boolean; onImported: (created: number, updated: number) => void;
}) {
  const t = useTermT();
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);

  function exportAs(format: 'csv' | 'xlsx') {
    setMenu(null);
    const value = (c: Customer, key: string): Cell => {
      const v = (c as unknown as Record<string, unknown>)[key];
      if (v === undefined || v === null || v === '') return null;
      if (key === 'active') return t(v ? 'customers.transfer.yes' : 'customers.transfer.no');
      if (key === 'category') return t(`customers.category.${v}`);
      if (key === 'language') return t(`customers.language.${v}`);
      return typeof v === 'number' ? v : String(v);
    };
    const header = CUSTOMER_FILE_COLUMNS.map((c) => t(`customers.${c.key}`));
    const rows = customers.map((c) => CUSTOMER_FILE_COLUMNS.map((col) => value(c, col.key)));
    const name = `${t('customers.title')}-${new Date().toISOString().slice(0, 10)}`; // real time: the file's name, not business data
    if (format === 'csv') download(new Blob([buildCsv(header, rows)], { type: 'text/csv;charset=utf-8' }), `${name}.csv`);
    else {
      const sheet: SheetColumn[] = CUSTOMER_FILE_COLUMNS.map((c, i) => ({ header: header[i], kind: c.type === 'number' ? 'number' : 'text', width: Math.max(10, header[i].length + 2) }));
      download(new Blob([buildXlsx(t('customers.title').slice(0, 31), sheet, rows)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${name}.xlsx`);
    }
  }

  return (
    <>
      <Button startIcon={<DownloadIcon />} onClick={(e) => setMenu(e.currentTarget)}>{t('customers.transfer.export')}</Button>
      <Menu open={!!menu} anchorEl={menu} onClose={() => setMenu(null)}>
        <MenuItem onClick={() => exportAs('xlsx')}>Excel</MenuItem>
        <MenuItem onClick={() => exportAs('csv')}>CSV</MenuItem>
      </Menu>
      {editable && <Button startIcon={<UploadIcon />} onClick={() => setOpen(true)}>{t('customers.transfer.import')}</Button>}
      {open && <ImportDialog orgId={orgId} authHeaders={authHeaders} onClose={() => setOpen(false)}
        onImported={(created, updated) => { setOpen(false); onImported(created, updated); }} />}
    </>
  );
}

interface RowError { row: number; error: string; column?: string }
/** What a check found: what would be new and changed, and the rows refused (none: it may be imported); or an error. */
type Check = { ok: true; created: number; updated: number; refused: number; rows: RowError[] } | { ok: false; error: string };

function ImportDialog({ orgId, authHeaders, onClose, onImported }: {
  orgId: string; authHeaders: () => Promise<Record<string, string>>; onClose: () => void; onImported: (created: number, updated: number) => void;
}) {
  const t = useTermT();
  const file = useRef<HTMLInputElement>(null);
  const [table, setTable] = useState<{ name: string; headers: string[]; rows: string[][] } | null>(null);
  const [targets, setTargets] = useState<string[]>([]);
  const [check, setCheck] = useState<Check | null>(null);
  const [busy, setBusy] = useState(false);
  const label = (key: string) => t(`customers.${key}`);
  // Categories and languages by key and by their names in the user's language.
  const choices = useMemo(() => ({
    category: Object.fromEntries(CUSTOMER_CATEGORIES.flatMap((c) => [[c, c], [t(`customers.category.${c}`), c]])),
    language: Object.fromEntries(CUSTOMER_LANGUAGES.flatMap((l) => [[l, l], [t(`customers.language.${l}`), l]])),
  }), [t]);

  async function read(f: File) {
    setCheck(null);
    const [headers = [], ...rows] = parseCsv(await f.text());
    setTable({ name: f.name, headers, rows });
    setTargets(guessCustomerColumns(headers, label));
  }

  const missing = table && !targets.includes('name');
  const tooMany = (table?.rows.length ?? 0) > MAX_CUSTOMER_IMPORT;

  async function send(dryRun: boolean) {
    if (!table) return;
    setBusy(true);
    const records = readCustomerRecords(table.rows, targets, choices);
    const r = await apiRequest<{ created: number; updated: number; refused?: number; rows?: RowError[] }>(`${API}/organizations/${orgId}/customers/import`,
      { method: 'POST', headers: await authHeaders(), body: { records, dryRun } });
    setBusy(false);
    if (!r.ok) { setCheck({ ok: false, error: r.error }); return; }
    if (dryRun) setCheck({ ok: true, created: r.data.created, updated: r.data.updated, refused: r.data.refused ?? 0, rows: r.data.rows ?? [] });
    else onImported(r.data.created, r.data.updated);
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle>{t('customers.transfer.title')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="body2" color="text.secondary">{t('customers.transfer.hint')}</Typography>
          <Box>
            <input ref={file} type="file" accept=".csv,.txt,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ''; }} />
            <Button startIcon={<UploadIcon />} onClick={() => file.current?.click()}>{table ? t('customers.transfer.otherFile') : t('customers.transfer.pickFile')}</Button>
            {table && <Typography component="span" variant="body2" sx={{ ml: 1 }}>{t('customers.transfer.fileRows', { name: table.name, count: String(table.rows.length) })}</Typography>}
          </Box>
          {tooMany && <Alert severity="error">{t('customers.transfer.tooMany', { max: String(MAX_CUSTOMER_IMPORT) })}</Alert>}
          {table && (
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>{t('customers.transfer.fileColumn')}</TableCell>
                  <TableCell>{t('customers.transfer.goesTo')}</TableCell>
                  <TableCell>{t('customers.transfer.example')}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {table.headers.map((h, i) => (
                  <TableRow key={i}>
                    <TableCell>{h || '—'}</TableCell>
                    <TableCell sx={{ minWidth: 220 }}>
                      <TextField select size="small" fullWidth value={targets[i] ?? ''}
                        onChange={(e) => { setCheck(null); setTargets(targets.map((x, j) => (j === i ? e.target.value : x === e.target.value ? '' : x))); }}>
                        <MenuItem value=""><em>{t('customers.transfer.ignore')}</em></MenuItem>
                        {CUSTOMER_FILE_COLUMNS.map((c) => <MenuItem key={c.key} value={c.key}>{label(c.key)}{c.required ? ' *' : ''}</MenuItem>)}
                      </TextField>
                    </TableCell>
                    <TableCell sx={{ color: 'text.secondary', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{table.rows[0]?.[i] ?? ''}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {missing && <Alert severity="warning">{t('customers.transfer.missing', { columns: label('name') })}</Alert>}
          {check?.ok && !check.refused && <Alert severity="success">{t('customers.transfer.checked', { created: String(check.created), updated: String(check.updated) })}</Alert>}
          {check?.ok && check.refused > 0 && (
            <Alert severity="error">
              {t('customers.transfer.refused', { count: String(check.refused) })}
              <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                {check.rows.map((e, i) => (
                  <li key={i}>{t('customers.transfer.rowError', { row: String(e.row + 1), column: e.column ? label(e.column) : '—', error: customerErrorText(t, e.error) })}</li>
                ))}
              </Box>
            </Alert>
          )}
          {check && !check.ok && <Alert severity="error">{customerErrorText(t, check.error)}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button onClick={() => void send(true)} disabled={busy || !table || !!missing || tooMany}>{t('customers.transfer.check')}</Button>
        <Button variant="contained" onClick={() => void send(false)} disabled={busy || !check?.ok || check.refused > 0}>{t('customers.transfer.doImport')}</Button>
      </DialogActions>
    </Dialog>
  );
}
