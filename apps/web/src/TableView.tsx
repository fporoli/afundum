// Searching and sorting any table (tableRows.ts does the work): a table hands its rows and how to read its columns to
// useTableView, puts SortHeader in its head row and TableSearch above it, and renders `view.rows`. The sort and the
// search are kept per table while the tab is open (sessionStorage); TableExport beside the search saves the rows as
// shown as Excel or CSV (tableExport.ts). Also in the plugin contract (plugin.ts).
import { useMemo, useState, type ReactNode } from 'react';
import { InputAdornment, ListItemText, Menu, MenuItem, TableCell, TableSortLabel, TextField, type TableCellProps } from '@mui/material';
import { Button } from './Button';
import { useI18n } from './i18n';
import { DownloadIcon, SearchIcon } from './icons';
import { formatLocaleDate, orgTimeZone, regionalLocale, todayInZone } from './localeFormat';
import { filterRows, nextSort, sortRows, type TableColumn, type TableSort } from './tableRows';
import { exportFileName, tableCsv, tableXlsx, type ExportColumn } from './tableExport';

export type { TableColumn, TableSort } from './tableRows';
export type { ExportColumn } from './tableExport';

export interface TableViewState<R> {
  /** The rows to render: searched and sorted. */
  rows: R[];
  /** How many rows there are before the search. */
  total: number;
  search: string;
  setSearch: (search: string) => void;
  sort: TableSort | null;
  toggleSort: (key: string) => void;
}

const stored = (id: string): { search: string; sort: TableSort | null } => {
  try {
    const v = JSON.parse(sessionStorage.getItem(`table:${id}`) ?? 'null');
    return { search: typeof v?.search === 'string' ? v.search : '', sort: v?.sort?.key ? v.sort : null };
  } catch {
    return { search: '', sort: null };
  }
};

/**
 * A table's rows searched and sorted. `id` names the table (unique in the app, e.g. `hr.people`); `columns` say how to
 * read each sortable or searchable column; `initial` is the sort before anybody clicks (none = the rows' own order).
 */
export function useTableView<R>(id: string, rows: readonly R[] | null | undefined, columns: readonly TableColumn<R>[], initial: TableSort | null = null): TableViewState<R> {
  const { locale } = useI18n();
  const [state, setState] = useState(() => {
    const s = stored(id);
    return { search: s.search, sort: s.sort ?? initial };
  });
  const save = (next: { search: string; sort: TableSort | null }) => {
    setState(next);
    try {
      sessionStorage.setItem(`table:${id}`, JSON.stringify(next));
    } catch {
      /* private window: kept until the page changes */
    }
  };
  const all = rows ?? [];
  const shown = useMemo(
    () => sortRows(filterRows(all, state.search, columns), state.sort, columns, regionalLocale(locale)),
    // columns are read through their keys; a new array each render must not resort for nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, state.search, state.sort, locale, columns.map((c) => c.key).join('|')],
  );
  return {
    rows: shown,
    total: all.length,
    search: state.search,
    setSearch: (search) => save({ ...state, search }),
    sort: state.sort,
    toggleSort: (key) => save({ ...state, sort: nextSort(state.sort, key) }),
  };
}

/** A head cell that sorts by its column on a click (ascending, descending, the table's own order). */
export function SortHeader<R>({ view, column, children, ...cell }: { view: TableViewState<R>; column: string; children: ReactNode } & TableCellProps) {
  const active = view.sort?.key === column;
  return (
    <TableCell {...cell} sortDirection={active ? view.sort!.dir : false}>
      <TableSortLabel active={active} direction={active ? view.sort!.dir : 'asc'} onClick={() => view.toggleSort(column)}>
        {children}
      </TableSortLabel>
    </TableCell>
  );
}

/** The search field above a table, with "3 of 12" while it filters. */
export function TableSearch<R>({ view, placeholder, sx }: { view: TableViewState<R>; placeholder?: string; sx?: object }) {
  const { t } = useI18n();
  const filtering = view.search.trim() !== '';
  return (
    <TextField
      size="small"
      value={view.search}
      onChange={(e) => view.setSearch(e.target.value)}
      placeholder={placeholder ?? t('table.search')}
      sx={{ minWidth: { xs: '100%', sm: 260 }, ...sx }}
      slotProps={{
        input: {
          startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" color="action" /></InputAdornment>,
          endAdornment: filtering ? <InputAdornment position="end">{t('table.count', { shown: String(view.rows.length), total: String(view.total) })}</InputAdornment> : undefined,
        },
        htmlInput: { 'aria-label': placeholder ?? t('table.search') },
      }}
    />
  );
}

/** Saves a file the page made. */
function saveFile(data: BlobPart, type: string, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/**
 * The export button beside a table's search: the rows as shown (searched and sorted, all of them, not only a page of
 * them) as Excel or CSV, built in the browser from what the caller already sees. `name` is the table's name as people
 * read it (the sheet and the file are named after it); `columns` are the columns as the table shows them; `rows`
 * replaces `view.rows` when the table shows other rows than the view's.
 */
export function TableExport<R>({ view, name, columns, rows, sx }: { view: TableViewState<R>; name: string; columns: readonly ExportColumn<R>[]; rows?: readonly R[]; sx?: object }) {
  const { t, locale } = useI18n();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const shown = rows ?? view.rows;
  const save = (format: 'xlsx' | 'csv') => {
    setAnchor(null);
    const options = { yes: t('common.yes'), formatDate: (iso: string) => formatLocaleDate(iso, locale), locale: regionalLocale(locale) };
    const file = exportFileName(name, todayInZone(orgTimeZone()), format);
    if (format === 'xlsx') saveFile(tableXlsx(name, shown, columns, options), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', file);
    else saveFile(tableCsv(shown, columns, options), 'text/csv;charset=utf-8', file);
  };
  return (
    <>
      <Button startIcon={<DownloadIcon />} disabled={!shown.length} onClick={(e) => setAnchor(e.currentTarget)}
        aria-haspopup="menu" aria-expanded={anchor ? 'true' : undefined} sx={{ flexShrink: 0, ...sx }}>
        {t('table.export')}
      </Button>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        <MenuItem onClick={() => save('xlsx')}><ListItemText primary={t('table.export.xlsx')} secondary={t('table.export.rows', { count: String(shown.length) })} /></MenuItem>
        <MenuItem onClick={() => save('csv')}><ListItemText primary={t('table.export.csv')} secondary={t('table.export.rows', { count: String(shown.length) })} /></MenuItem>
      </Menu>
    </>
  );
}
