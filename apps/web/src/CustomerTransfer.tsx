import { useMemo, useState } from 'react';
import { Menu, MenuItem } from '@mui/material';
import { CUSTOMER_CATEGORIES, CUSTOMER_FILE_COLUMNS, CUSTOMER_LANGUAGES, MAX_CUSTOMER_IMPORT, readCustomerRecords } from '@apensum/shared/customers';
import { buildCsv, buildXlsx, type Cell, type SheetColumn } from '@apensum/shared/xlsx';
import { Button } from './Button';
import { apiRequest } from './apiRequest';
import { customerErrorText, type Customer } from './CustomerDialog';
import { useTermT } from './customerTerm';
import { DownloadIcon, UploadIcon } from './icons';
import { ImportDialog, type ImportAnswer, type ImportColumn, type ImportFile, type ImportRowError } from './ImportDialog';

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
 * headers and choices in the user's language; the import of a CSV or Excel file (ImportDialog), its columns mapped (suggested from the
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
      {open && <CustomerImport orgId={orgId} authHeaders={authHeaders} onClose={() => setOpen(false)}
        onImported={(created, updated) => { setOpen(false); onImported(created, updated); }} />}
    </>
  );
}

/** The customer import on the core's ImportDialog: the columns of `CUSTOMER_FILE_COLUMNS`, checked on the server first. */
function CustomerImport({ orgId, authHeaders, onClose, onImported }: {
  orgId: string; authHeaders: () => Promise<Record<string, string>>; onClose: () => void; onImported: (created: number, updated: number) => void;
}) {
  const t = useTermT();
  // Categories and languages by key and by their names in the user's language.
  const choices = useMemo(() => ({
    category: Object.fromEntries(CUSTOMER_CATEGORIES.flatMap((c) => [[c, c], [t(`customers.category.${c}`), c]])),
    language: Object.fromEntries(CUSTOMER_LANGUAGES.flatMap((l) => [[l, l], [t(`customers.language.${l}`), l]])),
  }), [t]);
  const columns: ImportColumn[] = CUSTOMER_FILE_COLUMNS.map((c) => ({ key: c.key, label: t(`customers.${c.key}`), required: c.required, words: c.words }));

  async function send(file: ImportFile, targets: readonly string[], dryRun: boolean): Promise<ImportAnswer> {
    const records = readCustomerRecords(file.rows, targets, choices);
    const r = await apiRequest<{ created: number; updated: number; refused?: number; rows?: ImportRowError[] }>(`${API}/organizations/${orgId}/customers/import`,
      { method: 'POST', headers: await authHeaders(), body: { records, dryRun } });
    return r.ok ? { ok: true, ...r.data } : { ok: false, error: r.error };
  }

  return (
    <ImportDialog title={t('customers.transfer.title')} hint={t('customers.transfer.hint')} columns={columns} maxRows={MAX_CUSTOMER_IMPORT}
      send={send} errorText={(code) => customerErrorText(t, code)} onClose={onClose} onImported={onImported} />
  );
}
