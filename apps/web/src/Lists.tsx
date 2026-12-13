import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Autocomplete,
  Box,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel, FormGroup,
  IconButton,
  LinearProgress,
  Link,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  ListSubheader,
  Menu,
  MenuItem,
  Paper,
  Radio,
  RadioGroup,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import {
  LIST_FIELD_TYPES, LIST_ICONS, MAX_ENTRY_BODY, MAX_ENTRY_PHOTOS, MAX_ENTRY_TITLE, MAX_EXPIRY_DAYS, MAX_FIELD_LABEL, MAX_INTEREST_MESSAGE,
  MAX_IMPORT_ROWS, MAX_KEEPER_NAME, MAX_LIST_DESCRIPTION, MAX_LIST_FIELDS, MAX_LIST_NAME, MAX_LIST_PLACES, MAX_LIST_STATUSES, MAX_NUMBER_PREFIX,
  guessImportTarget, importEntries, listTotals, newFieldKey, type ImportTarget,
  type ListEntriesBy, type ListField, type ListFieldType, type ListFunctions, type ListIcon, type ListTemplate, type ListValue,
} from '@apensum/shared/lists';
import { buildCsv, buildXlsx, parseCsv } from '@apensum/shared/xlsx';
import { Button } from './Button';
import { useI18n } from './i18n';
import { EmptyState, PageHeader } from './components';
import {
  AddIcon, ArrowDownwardIcon, ArrowUpwardIcon, ChecklistIcon, DeleteIcon, DownloadIcon, EditIcon,
  FactCheckIcon, LockIcon, MoreVertIcon, QrCodeIcon, UploadIcon, BarChartIcon, PhotoCameraIcon, RefreshIcon, SendIcon, SettingsIcon, ThumbUpIcon,
  PictureAsPdfIcon, PublicIcon,
} from './icons';
import { formatLocaleDate, formatLocaleDateTime, formatLocaleNumber, parseLocaleNumber } from './localeFormat';
import { SortHeader, TableSearch, useTableView } from './TableView';
import { setNavHash } from './navHash';
import { ListIconOf } from './listIcons';
import { useApi } from './useApi';
import { apiRequest } from './apiRequest';
import { ApiErrorAlert } from './ApiErrorAlert';
import { errorText } from './errorText';
import { MarkdownView } from './MarkdownView';
import { DateInput } from './ConfigField';

/** A field's number as the locale writes it; whole numbers up to four digits without a thousands mark, so a year reads 1973. */
function listNumber(v: number, locale: string): string {
  return Number.isInteger(v) && Math.abs(v) < 10000 ? String(v) : formatLocaleNumber(v, locale);
}

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

type Headers = () => Promise<Record<string, string>>;

interface ListSummary {
  id: string; name: string; description: string; icon: ListIcon; private: boolean; departmentIds: string[]; entriesBy: ListEntriesBy;
  functions: ListFunctions; template: string | null; entries: number; open: number; canChange: boolean;
}
interface ListsData { ok: true; lists: ListSummary[]; canManage: boolean; canPrivate: boolean; templates: ListTemplate[] }
interface ListDetail {
  id: string; name: string; description: string; icon: ListIcon; private: boolean; departmentIds: string[]; entriesBy: ListEntriesBy;
  fields: ListField[]; categories: string[]; functions: ListFunctions; template: string | null;
}
interface Entry {
  id: string; title: string; body: string; category: string | null; values: Record<string, ListValue>; done: boolean;
  addedBy: string | null; addedAt: string; photos: string[]; canChange: boolean;
  status: string | null; expiresAt: string | null; expired: boolean;
  interests: number; myInterest: boolean; canInterest: boolean; mine: boolean;
  number: number | null; numberText: string; quantity: number | null; place: string | null; keeperUserId: string | null; keeperRef?: string | null; keeper: string | null;
  countedOn: string | null; countedBy: string | null;
}
interface OpenCount { id: string; startedAt: string; startedBy: string | null; counted: number }
/** Who keeps a thing: a person of the organization, or someone a module knows (`ref`, e.g. a club's register), shown under `group`. */
interface Person { id: string; name: string; ref?: string; group?: string; hint?: string }
interface Interest { name: string; email: string; message: string; at: string }
interface ListData { ok: true; list: ListDetail; canChange: boolean; canAdd: boolean; entries: Entry[]; openCount: OpenCount | null }
interface Department { id: string; name: string }

/** A list's settings as the dialog edits them. */
interface Draft {
  id: string | null; private: boolean; template: string | null; name: string; description: string; icon: ListIcon; departmentIds: string[];
  entriesBy: ListEntriesBy; fields: ListField[]; categories: string[]; functions: ListFunctions;
}

/** A photo loaded with the caller's credentials. */
function AuthImage({ url, authHeaders, alt, sx }: { url: string; authHeaders: Headers; alt: string; sx?: object }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    let made: string | null = null;
    void (async () => {
      try {
        const res = await fetch(url, { headers: await authHeaders() });
        if (!res.ok || cancelled) return;
        made = URL.createObjectURL(await res.blob());
        setSrc(made);
      } catch {
        /* nothing shown */
      }
    })();
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [url, authHeaders]);
  return src ? <Box component="img" src={src} alt={alt} sx={sx} /> : <Box sx={{ ...sx, bgcolor: 'action.hover' }} />;
}

/** Saves a file the page made. */
function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** A list's name as a file name. */
function fileName(name: string): string {
  return name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'list';
}

/** The query of a link to the page (`#/lists?list=...&entry=...`). */
function linkParams(): URLSearchParams {
  return new URLSearchParams(window.location.hash.split('?')[1] ?? '');
}

/** A status's colour by its place: the first (e.g. available) green, the last of three or more (e.g. gone) grey, any between orange. */
function statusColor(statuses: readonly string[], s: string): 'success' | 'warning' | 'default' {
  const i = statuses.indexOf(s);
  if (i <= 0) return 'success';
  return i === statuses.length - 1 && statuses.length > 2 ? 'default' : 'warning';
}

/** A value as the list shows it, in the organization's format. */
function valueText(field: ListField, v: ListValue | undefined, locale: string, yes: string): string {
  if (v === undefined || v === null || v === '') return '';
  if (field.type === 'number' && typeof v === 'number') return listNumber(v, locale);
  if (field.type === 'date' && typeof v === 'string') return formatLocaleDate(v, locale);
  if (field.type === 'checkbox') return v === true ? yes : '';
  return String(v);
}

/**
 * Lists (module "lists", docs/dev/FEATURES.md "Lists"): the shared lists meant for the caller and their private ones;
 * a list's entries with search, sort, categories, photos and its own fields; who manages lists makes the shared ones.
 */
export default function Lists({ orgId, authHeaders }: { orgId: string; authHeaders: Headers }) {
  const { t } = useI18n();
  const base = `${API}/organizations/${orgId}/lists`;
  const index = useApi<ListsData>(base, authHeaders, { live: ['lists', 'list_entries'] });
  const storeKey = `lists.selected.${orgId}`;
  const [selected, setSelected] = useState<string | null>(() => linkParams().get('list') || localStorage.getItem(storeKey));
  // A link to an entry (`#/lists?list=...&entry=...`, from a notification) opens its list and the entry.
  const [linkedEntry, setLinkedEntry] = useState<string | null>(() => linkParams().get('entry'));
  useEffect(() => {
    const onHash = () => {
      const q = linkParams();
      if (q.get('list')) setSelected(q.get('list'));
      if (q.get('entry')) setLinkedEntry(q.get('entry'));
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const linkedOpened = useCallback(() => setLinkedEntry(null), []);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [choosing, setChoosing] = useState(false);
  const lists = index.data?.lists ?? [];
  const current = lists.find((l) => l.id === selected) ?? lists[0] ?? null;

  // The list shown is in the address, so the navbar marks its link (PageNav.links); an entry's link stays until it opened.
  useEffect(() => {
    if (!current) return;
    localStorage.setItem(storeKey, current.id);
    if (!linkedEntry) setNavHash(`#/lists?list=${current.id}`);
  }, [current, storeKey, linkedEntry]);

  const canCreate = index.data?.canManage || index.data?.canPrivate;
  const shared = lists.filter((l) => !l.private);
  const mine = lists.filter((l) => l.private);

  function fromTemplate(tpl: ListTemplate, priv: boolean) {
    setChoosing(false);
    setDraft({
      id: null, private: priv, template: tpl.id, name: tpl.id === 'empty' ? '' : t(tpl.name), description: '', icon: tpl.icon, departmentIds: [],
      entriesBy: tpl.entriesBy, categories: tpl.categories.map((c) => t(c)),
      functions: { ...tpl.functions, ...(tpl.functions.places ? { places: tpl.functions.places.map((c) => t(c)) } : {}), ...(tpl.functions.statuses ? { statuses: tpl.functions.statuses.map((c) => t(c)) } : {}) },
      fields: tpl.fields.map((f) => ({
        key: f.key, label: t(f.label), type: f.type, ...(f.options ? { options: f.options.map((o) => t(o)) } : {}), ...(f.required ? { required: true } : {}), ...(f.perPiece ? { perPiece: true } : {}),
      })),
    });
  }

  const item = (l: ListSummary) => (
    <ListItemButton key={l.id} selected={current?.id === l.id} onClick={() => setSelected(l.id)}>
      <ListItemIcon sx={{ minWidth: 36 }}><ListIconOf icon={l.icon} /></ListItemIcon>
      <ListItemText primary={l.name} secondary={l.functions?.check ? t('lists.openCount', { n: String(l.open) }) : t('lists.entryCount', { n: String(l.entries) })} />
    </ListItemButton>
  );

  return (
    <Box>
      <PageHeader title={t('lists.title')} subtitle={t('lists.subtitle')}
        end={canCreate ? <Button variant="contained" startIcon={<AddIcon />} onClick={() => setChoosing(true)}>{t('lists.new')}</Button> : undefined} />
      <ApiErrorAlert error={index.error} errorRef={index.errorRef} onRetry={() => void index.reload()} sx={{ mt: 2 }} />
      {index.loading && !index.data && <LinearProgress sx={{ mt: 2 }} />}
      {index.data && lists.length === 0 && (
        <Paper variant="outlined" sx={{ mt: 2 }}>
          <EmptyState icon={<ChecklistIcon />} title={t('lists.emptyTitle')} description={canCreate ? t('lists.emptyCreate') : t('lists.empty')}
            action={canCreate ? <Button variant="contained" startIcon={<AddIcon />} onClick={() => setChoosing(true)}>{t('lists.new')}</Button> : undefined} />
        </Paper>
      )}
      {lists.length > 0 && current && (
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ mt: 2, alignItems: 'flex-start' }}>
          <Paper variant="outlined" sx={{ width: { xs: '100%', md: 260 }, flexShrink: 0 }}>
            <List dense disablePadding>
              {shared.length > 0 && <ListSubheader>{t('lists.shared')}</ListSubheader>}
              {shared.map(item)}
              {mine.length > 0 && <ListSubheader>{t('lists.mine')}</ListSubheader>}
              {mine.map(item)}
            </List>
          </Paper>
          <Box sx={{ flex: 1, minWidth: 0, width: '100%' }}>
            <ListView key={current.id} base={base} orgId={orgId} id={current.id} authHeaders={authHeaders} linkedEntry={linkedEntry} onLinkedOpened={linkedOpened}
              onSettings={(l) => setDraft({ id: l.id, private: l.private, template: l.template, name: l.name, description: l.description, icon: l.icon, departmentIds: l.departmentIds, entriesBy: l.entriesBy, fields: l.fields, categories: l.categories, functions: l.functions })} />
          </Box>
        </Stack>
      )}
      {choosing && index.data && (
        <TemplateDialog templates={index.data.templates} canManage={index.data.canManage} canPrivate={index.data.canPrivate}
          onPick={fromTemplate} onClose={() => setChoosing(false)} />
      )}
      {draft && (
        <SettingsDialog draft={draft} base={base} orgId={orgId} authHeaders={authHeaders}
          onClose={(saved) => { setDraft(null); if (saved) { setSelected(saved === 'deleted' ? null : saved); void index.reload(); } }} />
      )}
    </Box>
  );
}

/** One list: its entries in a table with search, sort, a category filter, done ones hidden; export, settings. */
function ListView({ base, orgId, id, authHeaders, onSettings, linkedEntry, onLinkedOpened }: {
  base: string; orgId: string; id: string; authHeaders: Headers; onSettings: (l: ListDetail) => void; linkedEntry: string | null; onLinkedOpened: () => void;
}) {
  const { t, locale } = useI18n();
  const detail = useApi<ListData>(`${base}/${id}`, authHeaders, { live: ['lists', 'list_entries'] });
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [place, setPlace] = useState('');
  const [hideDone, setHideDone] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [dialog, setDialog] = useState<'totals' | 'import' | 'count' | null>(null);
  // The entry open in the dialog, as the list last loaded it (an interest or an extension shows at once).
  const open: Entry | 'new' | null = openId === 'new' ? 'new' : (detail.data?.entries.find((e) => e.id === openId) ?? null);

  useEffect(() => {
    if (!linkedEntry || !detail.data) return;
    if (detail.data.entries.some((e) => e.id === linkedEntry)) setOpenId(linkedEntry);
    onLinkedOpened();
  }, [linkedEntry, detail.data, onLinkedOpened]);
  const [failure, setFailure] = useState<string | null>(null);
  const data = detail.data;
  const list = data?.list ?? null;
  const fields = list?.fields ?? [];
  const yes = t('lists.yes');
  const statuses = list?.functions?.statuses ?? [];
  const stock = list?.functions?.stock === true;
  const places = list?.functions?.places ?? [];
  const numbering = list?.functions?.numbering === true;

  const rows = useMemo(() => (data?.entries ?? []).filter((e) => (!category || e.category === category) && (!status || e.status === status)
    && (!place || e.place === place) && (!hideDone || !e.done)), [data, category, status, place, hideDone]);
  const view = useTableView(`list.${id}`, rows, [
    { key: 'title', value: (e: Entry) => e.title },
    { key: 'body', value: (e: Entry) => e.body },
    { key: 'category', value: (e: Entry) => e.category ?? '' },
    { key: 'status', value: (e: Entry) => (e.status ? statuses.indexOf(e.status) : null) },
    { key: 'number', value: (e: Entry) => e.number, search: false },
    { key: 'numberText', value: (e: Entry) => e.numberText },
    { key: 'quantity', value: (e: Entry) => e.quantity, search: false },
    { key: 'place', value: (e: Entry) => e.place ?? '' },
    { key: 'keeper', value: (e: Entry) => e.keeper ?? '' },
    ...fields.map((f) => ({ key: `f.${f.key}`, value: (e: Entry) => (f.type === 'number' ? ((e.values[f.key] as number) ?? null) : valueText(f, e.values[f.key], locale, yes)) })),
    { key: 'added', value: (e: Entry) => e.addedAt },
  ]);

  async function toggleDone(e: Entry) {
    setFailure(null);
    const res = await apiRequest(`${base}/${id}/entries/${e.id}/done`, { method: 'PUT', headers: await authHeaders(), body: { done: !e.done } });
    if (!res.ok) setFailure(errorText(t, res));
    void detail.reload();
  }

  function exportCsv() {
    if (!list || !data) return;
    const header = [t('lists.entry.title'), t('lists.entry.category'), ...fields.map((f) => f.label), t('lists.entry.text'), t('lists.entry.addedBy'), t('lists.entry.added')];
    if (list.functions?.check) header.unshift(t('lists.entry.done'));
    if (statuses.length) header.push(t('lists.entry.status'));
    if (list.functions?.expiryDays) header.push(t('lists.expiry.until'));
    if (numbering) header.unshift(t('lists.entry.number'));
    if (stock) header.push(t('lists.stock.quantity'), t('lists.stock.place'), t('lists.stock.keeper'), t('lists.stock.countedOn'));
    const cells = data.entries.map((e) => {
      const row: (string | number | null)[] = [e.title, e.category ?? '', ...fields.map((f) => (f.type === 'number' && typeof e.values[f.key] === 'number' ? (e.values[f.key] as number) : valueText(f, e.values[f.key], locale, yes))),
        e.body, e.addedBy ?? '', formatLocaleDateTime(e.addedAt, locale)];
      if (list.functions?.check) row.unshift(e.done ? yes : '');
      if (statuses.length) row.push(e.status ?? '');
      if (list.functions?.expiryDays) row.push(e.expiresAt ? formatLocaleDate(e.expiresAt.slice(0, 10), locale) : '');
      if (numbering) row.unshift(e.numberText);
      if (stock) row.push(e.quantity, e.place ?? '', e.keeper ?? '', e.countedOn ? formatLocaleDate(e.countedOn, locale) : '');
      return row;
    });
    download(new Blob([buildCsv(header, cells)], { type: 'text/csv;charset=utf-8' }), `${fileName(list.name)}.csv`);
  }

  /** Labels with QR codes for the entries shown (search and filters apply), as a PDF in a new tab. */
  async function labels() {
    setFailure(null);
    const ids = view.rows.map((e) => e.id);
    const all = data && ids.length === data.entries.length;
    try {
      const res = await fetch(`${base}/${id}/labels${all ? '' : `?entries=${ids.join(',')}`}`, { headers: await authHeaders() });
      if (!res.ok) { setFailure(t('common.cannotReachApi')); return; }
      const url = URL.createObjectURL(await res.blob());
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setFailure(t('common.cannotReachApi'));
    }
  }

  /** The inventory as PDF (totals by category, every entry), downloaded. */
  async function inventoryPdf() {
    setFailure(null);
    try {
      const res = await fetch(`${base}/${id}/inventory.pdf`, { headers: await authHeaders() });
      if (!res.ok) { setFailure(t('common.cannotReachApi')); return; }
      download(await res.blob(), `${fileName(t('lists.inventoryPdf.file'))} ${fileName(list?.name ?? '')}.pdf`);
    } catch {
      setFailure(t('common.cannotReachApi'));
    }
  }

  if (!data || !list) {
    return (
      <Paper variant="outlined" sx={{ p: 2 }}>
        <ApiErrorAlert error={detail.error} errorRef={detail.errorRef} onRetry={() => void detail.reload()} />
        {detail.loading && <LinearProgress />}
      </Paper>
    );
  }
  const check = list.functions?.check === true;

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start', mb: 1 }}>
        <Box sx={{ pt: 0.5 }}><ListIconOf icon={list.icon} fontSize="medium" /></Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="h6">{list.name} {list.private && <Tooltip title={t('lists.privateHint')}><LockIcon fontSize="small" sx={{ verticalAlign: 'middle', color: 'text.secondary' }} /></Tooltip>}
            {!list.private && list.functions?.website && <Tooltip title={t('lists.website.onHint')}><PublicIcon fontSize="small" sx={{ verticalAlign: 'middle', color: 'text.secondary' }} /></Tooltip>}</Typography>
          {list.description && <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-wrap' }}>{list.description}</Typography>}
        </Box>
        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', justifyContent: 'flex-end' }} useFlexGap>
          {data.canChange && <Button startIcon={<SettingsIcon />} onClick={() => onSettings(list)}>{t('lists.settings')}</Button>}
          {stock && (data.canChange || data.openCount) && (
            <Button startIcon={<FactCheckIcon />} color={data.openCount ? 'warning' : undefined} onClick={() => setDialog('count')}>
              {data.openCount ? t('lists.count.continue') : t('lists.count.title')}
            </Button>
          )}
          {data.canAdd && <Button variant="contained" startIcon={<AddIcon />} onClick={() => setOpenId('new')}>{t('lists.entry.add')}</Button>}
          <IconButton aria-label={t('lists.more')} onClick={(e) => setMenu(e.currentTarget)}><MoreVertIcon /></IconButton>
          <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)}>
            <MenuItem disabled={!data.entries.length} onClick={() => { setMenu(null); exportCsv(); }}>
              <ListItemIcon><DownloadIcon fontSize="small" /></ListItemIcon><ListItemText>{t('lists.export')}</ListItemText>
            </MenuItem>
            {data.canAdd && (
              <MenuItem onClick={() => { setMenu(null); setDialog('import'); }}>
                <ListItemIcon><UploadIcon fontSize="small" /></ListItemIcon><ListItemText>{t('lists.import.title')}</ListItemText>
              </MenuItem>
            )}
            <MenuItem disabled={!data.entries.length} onClick={() => { setMenu(null); setDialog('totals'); }}>
              <ListItemIcon><BarChartIcon fontSize="small" /></ListItemIcon><ListItemText>{t('lists.totals.title')}</ListItemText>
            </MenuItem>
            <MenuItem disabled={!view.rows.length} onClick={() => { setMenu(null); void labels(); }}>
              <ListItemIcon><QrCodeIcon fontSize="small" /></ListItemIcon><ListItemText>{t('lists.labels', { n: String(view.rows.length) })}</ListItemText>
            </MenuItem>
            {stock && (
              <MenuItem disabled={!data.entries.length} onClick={() => { setMenu(null); void inventoryPdf(); }}>
                <ListItemIcon><PictureAsPdfIcon fontSize="small" /></ListItemIcon><ListItemText>{t('lists.inventoryPdf.menu')}</ListItemText>
              </MenuItem>
            )}
          </Menu>
        </Stack>
      </Stack>
      {failure && <Alert severity="error" onClose={() => setFailure(null)} sx={{ mb: 1 }}>{failure}</Alert>}
      {data.openCount && (
        <Alert severity="info" sx={{ mb: 1 }} action={<Button size="small" onClick={() => setDialog('count')}>{t('lists.count.continue')}</Button>}>
          {t('lists.count.openLine', { who: data.openCount.startedBy ?? '—', when: formatLocaleDateTime(data.openCount.startedAt, locale), n: String(data.openCount.counted) })}
        </Alert>
      )}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' }, mb: 1 }}>
        <TableSearch view={view} placeholder={t('lists.search')} sx={{ flex: 1 }} />
        {list.categories.length > 0 && (
          <TextField select size="small" label={t('lists.entry.category')} value={category} onChange={(e) => setCategory(e.target.value)} sx={{ minWidth: 180 }}>
            <MenuItem value="">{t('lists.allCategories')}</MenuItem>
            {list.categories.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
          </TextField>
        )}
        {statuses.length > 0 && (
          <TextField select size="small" label={t('lists.entry.status')} value={status} onChange={(e) => setStatus(e.target.value)} sx={{ minWidth: 160 }}>
            <MenuItem value="">{t('lists.allStatuses')}</MenuItem>
            {statuses.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
          </TextField>
        )}
        {stock && places.length > 0 && (
          <TextField select size="small" label={t('lists.stock.place')} value={place} onChange={(e) => setPlace(e.target.value)} sx={{ minWidth: 160 }}>
            <MenuItem value="">{t('lists.allPlaces')}</MenuItem>
            {places.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
          </TextField>
        )}
        {check && <FormControlLabel control={<Switch checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} />} label={t('lists.hideDone')} />}
      </Stack>
      {data.entries.length === 0 ? (
        <EmptyState icon={<ListIconOf icon={list.icon} />} title={t('lists.noEntries')} description={data.canAdd ? t('lists.noEntriesAdd') : undefined} />
      ) : (
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                {check && <TableCell padding="checkbox" />}
                {numbering && <SortHeader view={view} column="number">{t('lists.entry.number')}</SortHeader>}
                <SortHeader view={view} column="title">{t('lists.entry.title')}</SortHeader>
                {list.categories.length > 0 && <SortHeader view={view} column="category">{t('lists.entry.category')}</SortHeader>}
                {statuses.length > 0 && <SortHeader view={view} column="status">{t('lists.entry.status')}</SortHeader>}
                {stock && <SortHeader view={view} column="quantity" align="right">{t('lists.stock.quantity')}</SortHeader>}
                {stock && <SortHeader view={view} column="place">{t('lists.stock.place')}</SortHeader>}
                {stock && <SortHeader view={view} column="keeper">{t('lists.stock.keeper')}</SortHeader>}
                {fields.filter((f) => f.type !== 'longText').map((f) => (
                  <SortHeader key={f.key} view={view} column={`f.${f.key}`} align={f.type === 'number' ? 'right' : undefined}>{f.label}</SortHeader>
                ))}
                <SortHeader view={view} column="added">{t('lists.entry.added')}</SortHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {view.rows.map((e) => (
                <TableRow key={e.id} hover sx={{ cursor: 'pointer', opacity: e.done || e.expired ? 0.55 : 1 }} onClick={() => setOpenId(e.id)}>
                  {check && (
                    <TableCell padding="checkbox" onClick={(ev) => ev.stopPropagation()}>
                      <Checkbox checked={e.done} disabled={!data.canAdd} onChange={() => void toggleDone(e)} inputProps={{ 'aria-label': t('lists.entry.done') }} />
                    </TableCell>
                  )}
                  {numbering && <TableCell sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{e.numberText}</TableCell>}
                  <TableCell>
                    <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                      {e.photos[0] && <AuthImage url={`${base}/${id}/entries/${e.id}/photos/${e.photos[0]}`} authHeaders={authHeaders} alt=""
                        sx={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 1, flexShrink: 0 }} />}
                      <Typography variant="body2" sx={{ fontWeight: 500, textDecoration: e.done ? 'line-through' : undefined }}>{e.title}</Typography>
                      {e.expired && <Chip size="small" color="warning" variant="outlined" label={t('lists.expiry.expired')} />}
                      {e.mine && e.interests > 0 && <Chip size="small" color="primary" variant="outlined" label={t('lists.contact.count', { n: String(e.interests) })} />}
                      {e.myInterest && <Chip size="small" variant="outlined" label={t('lists.contact.mine')} />}
                    </Stack>
                  </TableCell>
                  {list.categories.length > 0 && <TableCell>{e.category && <Chip size="small" label={e.category} />}</TableCell>}
                  {statuses.length > 0 && <TableCell>{e.status && <Chip size="small" variant="outlined" color={statusColor(statuses, e.status)} label={e.status} />}</TableCell>}
                  {stock && <TableCell align="right">{e.quantity !== null ? listNumber(e.quantity, locale) : ''}</TableCell>}
                  {stock && <TableCell>{e.place ?? ''}</TableCell>}
                  {stock && <TableCell>{e.keeper ?? ''}</TableCell>}
                  {fields.filter((f) => f.type !== 'longText').map((f) => (
                    <TableCell key={f.key} align={f.type === 'number' ? 'right' : undefined}>
                      {f.type === 'link' && typeof e.values[f.key] === 'string'
                        ? <Link href={e.values[f.key] as string} target="_blank" rel="noopener noreferrer" onClick={(ev) => ev.stopPropagation()}>{t('lists.openLink')}</Link>
                        : valueText(f, e.values[f.key], locale, yes)}
                    </TableCell>
                  ))}
                  <TableCell sx={{ whiteSpace: 'nowrap', color: 'text.secondary' }}>{formatLocaleDate(e.addedAt.slice(0, 10), locale)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {view.rows.length === 0 && <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>{t('lists.noMatch')}</Typography>}
        </TableContainer>
      )}
      {dialog === 'totals' && <TotalsDialog list={list} entries={view.rows} onClose={() => setDialog(null)} />}
      {dialog === 'import' && (
        <ImportDialog base={`${base}/${id}`} list={list} canChange={data.canChange} authHeaders={authHeaders} onClose={(done) => { setDialog(null); if (done) void detail.reload(); }} />
      )}
      {dialog === 'count' && (
        <CountDialog base={`${base}/${id}`} list={list} entries={data.entries} openCount={data.openCount} canChange={data.canChange} authHeaders={authHeaders}
          onChanged={() => void detail.reload()} onClose={() => { setDialog(null); void detail.reload(); }} />
      )}
      {open && (
        <EntryDialog key={openId ?? 'new'} base={`${base}/${id}`} list={list} entry={open === 'new' ? null : open} canChange={open === 'new' ? data.canAdd : open.canChange}
          authHeaders={authHeaders} orgId={orgId} onChanged={() => void detail.reload()} onClose={() => { setOpenId(null); void detail.reload(); }} />
      )}
    </Paper>
  );
}

/** Picks a template, and whether the list is shared (who manages lists) or private. */
function TemplateDialog({ templates, canManage, canPrivate, onPick, onClose }: {
  templates: ListTemplate[]; canManage: boolean; canPrivate: boolean; onPick: (t: ListTemplate, priv: boolean) => void; onClose: () => void;
}) {
  const { t } = useI18n();
  const [priv, setPriv] = useState(!canManage);
  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{t('lists.new')}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {canManage && canPrivate && (
          <RadioGroup row value={priv ? 'private' : 'shared'} onChange={(e) => setPriv(e.target.value === 'private')}>
            <FormControlLabel value="shared" control={<Radio />} label={t('lists.kind.shared')} />
            <FormControlLabel value="private" control={<Radio />} label={t('lists.kind.private')} />
          </RadioGroup>
        )}
        <Typography variant="body2" color="text.secondary">{priv ? t('lists.kind.privateHint') : t('lists.kind.sharedHint')}</Typography>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.5 }}>
          {templates.map((tpl) => (
            <Paper key={tpl.id} variant="outlined" onClick={() => onPick(tpl, priv)}
              sx={{ p: 1.5, cursor: 'pointer', display: 'flex', gap: 1.5, '&:hover': { borderColor: 'primary.main', bgcolor: 'action.hover' } }}>
              <Box sx={{ color: 'primary.main', pt: 0.25 }}><ListIconOf icon={tpl.icon} fontSize="medium" /></Box>
              <Box>
                <Typography variant="subtitle2">{t(tpl.name)}</Typography>
                <Typography variant="caption" color="text.secondary">{t(tpl.hint)}</Typography>
              </Box>
            </Paper>
          ))}
        </Box>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>{t('common.cancel')}</Button></DialogActions>
    </Dialog>
  );
}

/** A list's settings: name, text, icon, who sees it and adds entries, categories, functions and its own fields. */
function SettingsDialog({ draft: start, base, orgId, authHeaders, onClose }: {
  draft: Draft; base: string; orgId: string; authHeaders: Headers; onClose: (saved?: string) => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const narrow = useMediaQuery(theme.breakpoints.down('sm'));
  const [d, setD] = useState(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);

  useEffect(() => {
    if (d.private) return;
    let cancelled = false;
    void (async () => {
      const res = await apiRequest<{ departments?: Department[] }>(`${API}/organizations/${orgId}/departments`, { headers: await authHeaders() });
      if (!cancelled && res.ok) setDepartments(Array.isArray(res.data.departments) ? res.data.departments : []);
    })();
    return () => { cancelled = true; };
  }, [d.private, orgId, authHeaders]);

  const setFn = (f: Partial<ListFunctions>) => setD((x) => {
    const functions: ListFunctions = { ...x.functions, ...f };
    for (const k of Object.keys(functions) as (keyof ListFunctions)[]) if (functions[k] === undefined) delete functions[k];
    return { ...x, functions };
  });
  const setField = (i: number, f: Partial<ListField>) => setD((x) => ({ ...x, fields: x.fields.map((y, k) => (k === i ? { ...y, ...f } : y)) }));
  const move = (i: number, by: number) => setD((x) => {
    const fields = [...x.fields];
    const [f] = fields.splice(i, 1);
    fields.splice(i + by, 0, f);
    return { ...x, fields };
  });

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const body = { ...d, fields: d.fields.map((f) => ({ ...f, options: f.type === 'choice' ? f.options ?? [] : undefined, perPiece: f.type === 'number' && d.functions.stock ? f.perPiece : undefined })) };
      const res = await apiRequest<{ id?: string }>(d.id ? `${base}/${d.id}` : base, { method: d.id ? 'PUT' : 'POST', headers: await authHeaders(), body });
      if (!res.ok) { setError(errorText(t, res)); return; }
      onClose(d.id ?? res.data.id ?? undefined);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!d.id || !window.confirm(t('lists.confirmDelete', { name: d.name }))) return;
    setBusy(true);
    try {
      const res = await apiRequest(`${base}/${d.id}`, { method: 'DELETE', headers: await authHeaders() });
      if (!res.ok) setError(errorText(t, res));
      else onClose('deleted');
    } finally {
      setBusy(false);
    }
  }

  const fieldsOk = d.fields.every((f) => f.label.trim() && (f.type !== 'choice' || (f.options ?? []).length > 0));
  const expiryOk = d.functions.expiryDays === undefined || (Number.isInteger(d.functions.expiryDays) && d.functions.expiryDays >= 1 && d.functions.expiryDays <= MAX_EXPIRY_DAYS);
  const statusesOk = d.functions.statuses === undefined || d.functions.statuses.length > 0;

  return (
    <Dialog open onClose={busy ? undefined : () => onClose()} maxWidth="md" fullWidth fullScreen={narrow}>
      <DialogTitle>{d.id ? t('lists.settings') : d.private ? t('lists.newPrivate') : t('lists.newShared')}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
        {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField select label={t('lists.icon')} value={d.icon} onChange={(e) => setD({ ...d, icon: e.target.value as ListIcon })} sx={{ width: { sm: 110 } }}>
            {LIST_ICONS.map((i) => <MenuItem key={i} value={i}><ListIconOf icon={i} /></MenuItem>)}
          </TextField>
          <TextField autoFocus required label={t('lists.name')} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })}
            slotProps={{ htmlInput: { maxLength: MAX_LIST_NAME } }} sx={{ flex: 1 }} />
        </Stack>
        <TextField label={t('lists.description')} value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} multiline minRows={2}
          slotProps={{ htmlInput: { maxLength: MAX_LIST_DESCRIPTION } }} />
        {!d.private && (
          <>
            <Autocomplete multiple options={departments.map((x) => x.id)} value={d.departmentIds}
              getOptionLabel={(id) => departments.find((x) => x.id === id)?.name ?? '…'}
              onChange={(_, v) => setD({ ...d, departmentIds: v })}
              renderInput={(p) => <TextField {...p} label={t('lists.audience')} helperText={d.departmentIds.length ? t('lists.audienceSome') : t('lists.audienceAll')} />} />
            <RadioGroup value={d.entriesBy} onChange={(e) => setD({ ...d, entriesBy: e.target.value as ListEntriesBy })}>
              <Typography variant="subtitle2">{t('lists.entriesBy')}</Typography>
              <FormControlLabel value="viewers" control={<Radio size="small" />} label={t('lists.entriesBy.viewers')} />
              <FormControlLabel value="managers" control={<Radio size="small" />} label={t('lists.entriesBy.managers')} />
            </RadioGroup>
          </>
        )}
        <Autocomplete multiple freeSolo options={[]} value={d.categories}
          onChange={(_, v) => setD({ ...d, categories: [...new Set(v.map((x) => String(x).trim().slice(0, MAX_FIELD_LABEL)).filter(Boolean))] })}
          renderInput={(p) => <TextField {...p} label={t('lists.categories')} helperText={t('lists.categoriesHint')} />} />
        <Typography variant="subtitle2">{t('lists.functions')}</Typography>
        <FunctionSwitch on={d.functions.check === true} onChange={(on) => setFn({ check: on || undefined })} label={t('lists.function.check')} hint={t('lists.function.checkHint')} />
        {!d.private && (
          <FunctionSwitch on={d.functions.contact === true} onChange={(on) => setFn({ contact: on || undefined })} label={t('lists.function.contact')} hint={t('lists.function.contactHint')} />
        )}
        <FunctionSwitch on={d.functions.statuses !== undefined} label={t('lists.function.statuses')} hint={t('lists.function.statusesHint')}
          onChange={(on) => setFn({ statuses: on ? [t('lists.status.available'), t('lists.status.reserved'), t('lists.status.gone')] : undefined })} />
        {d.functions.statuses !== undefined && (
          <Autocomplete multiple freeSolo options={[]} value={d.functions.statuses} sx={{ ml: { sm: 6 } }}
            onChange={(_, v) => setFn({ statuses: [...new Set(v.map((x) => String(x).trim().slice(0, MAX_FIELD_LABEL)).filter(Boolean))].slice(0, MAX_LIST_STATUSES) })}
            renderInput={(p) => <TextField {...p} size="small" label={t('lists.function.statusList')} helperText={t('lists.function.statusListHint')} error={!statusesOk} />} />
        )}
        <FunctionSwitch on={d.functions.stock === true} label={t('lists.function.stock')} hint={t('lists.function.stockHint')}
          onChange={(on) => setFn({ stock: on || undefined, places: on ? d.functions.places : undefined })} />
        {d.functions.stock && (
          <Autocomplete multiple freeSolo options={[]} value={d.functions.places ?? []} sx={{ ml: { sm: 6 } }}
            onChange={(_, v) => setFn({ places: [...new Set(v.map((x) => String(x).trim().slice(0, MAX_FIELD_LABEL)).filter(Boolean))].slice(0, MAX_LIST_PLACES) })}
            renderInput={(p) => <TextField {...p} size="small" label={t('lists.function.places')} helperText={t('lists.categoriesHint')} />} />
        )}
        <FunctionSwitch on={d.functions.numbering === true} label={t('lists.function.numbering')} hint={t('lists.function.numberingHint')}
          onChange={(on) => setFn({ numbering: on || undefined, numberPrefix: on ? d.functions.numberPrefix : undefined })} />
        {d.functions.numbering && (
          <TextField size="small" label={t('lists.function.numberPrefix')} value={d.functions.numberPrefix ?? ''} sx={{ ml: { sm: 6 }, width: 200 }}
            helperText={t('lists.function.numberPrefixHint')} slotProps={{ htmlInput: { maxLength: MAX_NUMBER_PREFIX } }}
            onChange={(e) => setFn({ numberPrefix: e.target.value || undefined })} />
        )}
        <FunctionSwitch on={d.functions.expiryDays !== undefined} label={t('lists.function.expiry')} hint={t('lists.function.expiryHint')}
          onChange={(on) => setFn({ expiryDays: on ? 30 : undefined })} />
        {d.functions.expiryDays !== undefined && (
          <TextField size="small" type="number" label={t('lists.function.expiryDays')} value={d.functions.expiryDays || ''} sx={{ ml: { sm: 6 }, width: 200 }}
            error={!expiryOk} slotProps={{ htmlInput: { min: 1, max: MAX_EXPIRY_DAYS, step: 1 } }}
            onChange={(e) => setFn({ expiryDays: e.target.value === '' ? 0 : Math.round(Number(e.target.value)) })} />
        )}
        <Box>
          <Typography variant="subtitle2">{t('lists.fields')}</Typography>
          <Typography variant="caption" color="text.secondary">{t('lists.fieldsHint')}</Typography>
        </Box>
        {d.fields.map((f, i) => (
          <Paper key={f.key} variant="outlined" sx={{ p: 1.5 }}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'center' } }} useFlexGap>
              <TextField size="small" required label={t('lists.field.label')} value={f.label} onChange={(e) => setField(i, { label: e.target.value })}
                slotProps={{ htmlInput: { maxLength: MAX_FIELD_LABEL } }} sx={{ flex: 1 }} />
              <TextField select size="small" label={t('lists.field.type')} value={f.type} onChange={(e) => setField(i, { type: e.target.value as ListFieldType })} sx={{ minWidth: 160 }}>
                {LIST_FIELD_TYPES.map((ty) => <MenuItem key={ty} value={ty}>{t(`lists.fieldType.${ty}`)}</MenuItem>)}
              </TextField>
              <FormControlLabel control={<Checkbox size="small" checked={f.required === true} onChange={(e) => setField(i, { required: e.target.checked || undefined })} />} label={t('lists.field.required')} />
              {f.type === 'number' && d.functions.stock && (
                <Tooltip title={t('lists.field.perPieceHint')}>
                  <FormControlLabel control={<Checkbox size="small" checked={f.perPiece === true} onChange={(e) => setField(i, { perPiece: e.target.checked || undefined })} />} label={t('lists.field.perPiece')} />
                </Tooltip>
              )}
              <Stack direction="row">
                <IconButton size="small" aria-label={t('lists.field.up')} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUpwardIcon fontSize="small" /></IconButton>
                <IconButton size="small" aria-label={t('lists.field.down')} disabled={i === d.fields.length - 1} onClick={() => move(i, 1)}><ArrowDownwardIcon fontSize="small" /></IconButton>
                <IconButton size="small" aria-label={t('lists.field.remove')} onClick={() => setD({ ...d, fields: d.fields.filter((_, k) => k !== i) })}><DeleteIcon fontSize="small" /></IconButton>
              </Stack>
            </Stack>
            {f.type === 'choice' && (
              <Autocomplete multiple freeSolo options={[]} value={f.options ?? []} size="small" sx={{ mt: 1.5 }}
                onChange={(_, v) => setField(i, { options: [...new Set(v.map((x) => String(x).trim().slice(0, MAX_FIELD_LABEL)).filter(Boolean))] })}
                renderInput={(p) => <TextField {...p} label={t('lists.field.options')} helperText={t('lists.categoriesHint')} />} />
            )}
          </Paper>
        ))}
        <Box>
          <Button startIcon={<AddIcon />} disabled={d.fields.length >= MAX_LIST_FIELDS}
            onClick={() => setD({ ...d, fields: [...d.fields, { key: newFieldKey(d.fields), label: '', type: 'text' }] })}>{t('lists.field.add')}</Button>
        </Box>
        {!d.private && <WebsiteSettings d={d} setFn={setFn} />}
        {busy && <LinearProgress />}
      </DialogContent>
      <DialogActions>
        {d.id && <Button color="error" startIcon={<DeleteIcon />} disabled={busy} onClick={() => void remove()} sx={{ mr: 'auto' }}>{t('lists.delete')}</Button>}
        <Button onClick={() => onClose()} disabled={busy}>{t('common.cancel')}</Button>
        <Button variant="contained" disabled={busy || !d.name.trim() || !fieldsOk || !expiryOk || !statusesOk} onClick={() => void save()}>{t('common.save')}</Button>
      </DialogActions>
    </Dialog>
  );
}

/** Whether a shared list is on the organization's website (the block `[[lists]]`) and what it shows there besides title and category. */
function WebsiteSettings({ d, setFn }: { d: Draft; setFn: (f: Partial<ListFunctions>) => void }) {
  const { t } = useI18n();
  const f = d.functions;
  const parts: { id: string; label: string }[] = [
    ...(f.numbering ? [{ id: 'number', label: t('lists.entry.number') }] : []),
    { id: 'text', label: t('lists.entry.text') },
    { id: 'photo', label: t('lists.website.photo') },
    ...(f.statuses?.length ? [{ id: 'status', label: t('lists.entry.status') }] : []),
    ...(f.stock ? [{ id: 'quantity', label: t('lists.stock.quantity') }, { id: 'place', label: t('lists.stock.place') }] : []),
    ...d.fields.filter((x) => x.label.trim()).map((x) => ({ id: `field:${x.key}`, label: x.label })),
  ];
  const shows = new Set(f.websiteShows ?? []);
  const toggle = (id: string, on: boolean) => {
    const next = parts.map((p) => p.id).filter((p) => (p === id ? on : shows.has(p)));
    setFn({ websiteShows: next.length ? next : undefined });
  };
  return (
    <>
      <Typography variant="subtitle2">{t('lists.website.title')}</Typography>
      <FunctionSwitch on={f.website === true} label={t('lists.website.on')} hint={t('lists.website.onHint')}
        onChange={(on) => setFn({ website: on || undefined, websiteShows: on ? f.websiteShows : undefined })} />
      {f.website && (
        <Box sx={{ ml: { sm: 6 } }}>
          <Typography variant="caption" color="text.secondary">{t('lists.website.shows')}</Typography>
          <FormGroup row>
            {parts.map((p) => (
              <FormControlLabel key={p.id} label={p.label} control={<Checkbox size="small" checked={shows.has(p.id)} onChange={(e) => toggle(p.id, e.target.checked)} />} />
            ))}
          </FormGroup>
        </Box>
      )}
    </>
  );
}

/** A function of a list, switched on or off, with what it does. */
function FunctionSwitch({ on, onChange, label, hint }: { on: boolean; onChange: (on: boolean) => void; label: string; hint: string }) {
  return (
    <FormControlLabel control={<Switch checked={on} onChange={(e) => onChange(e.target.checked)} />}
      label={<Box><Typography variant="body2">{label}</Typography><Typography variant="caption" color="text.secondary">{hint}</Typography></Box>} />
  );
}

/** An input for one of the list's fields. */
function FieldInput({ field, value, onChange }: { field: ListField; value: ListValue | undefined; onChange: (v: ListValue | undefined) => void }) {
  const { t, locale } = useI18n();
  const [numberText, setNumberText] = useState(typeof value === 'number' ? listNumber(value, locale) : '');
  const label = field.label;
  switch (field.type) {
    case 'checkbox':
      return <FormControlLabel control={<Checkbox checked={value === true} onChange={(e) => onChange(e.target.checked || undefined)} />} label={label} />;
    case 'date':
      return <DateInput label={label} value={typeof value === 'string' ? value : ''} onChange={(v) => onChange(v || undefined)} required={field.required} />;
    case 'choice':
      return (
        <TextField select label={label} required={field.required} value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value || undefined)}>
          <MenuItem value="">—</MenuItem>
          {(field.options ?? []).map((o) => <MenuItem key={o} value={o}>{o}</MenuItem>)}
        </TextField>
      );
    case 'number':
      return (
        <TextField label={label} required={field.required} value={numberText} inputMode="decimal"
          error={numberText.trim() !== '' && parseLocaleNumber(numberText, locale) == null}
          onChange={(e) => { setNumberText(e.target.value); const n = parseLocaleNumber(e.target.value, locale); onChange(n == null ? undefined : n); }} />
      );
    case 'link':
      return <TextField label={label} required={field.required} value={typeof value === 'string' ? value : ''} placeholder="https://…" helperText={t('lists.field.linkHint')}
        onChange={(e) => onChange(e.target.value || undefined)} />;
    default:
      return <TextField label={label} required={field.required} value={typeof value === 'string' ? value : ''} multiline={field.type === 'longText'} minRows={field.type === 'longText' ? 3 : undefined}
        onChange={(e) => onChange(e.target.value || undefined)} />;
  }
}

/** An entry: shown to whoever sees the list, changed by whoever may (its photos after it is saved). */
function EntryDialog({ base, list, entry, canChange, authHeaders, onChanged, onClose }: {
  base: string; list: ListDetail; entry: Entry | null; canChange: boolean; authHeaders: Headers; orgId: string; onChanged: () => void; onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const narrow = useMediaQuery(theme.breakpoints.down('sm'));
  const [id, setId] = useState(entry?.id ?? null);
  const [editing, setEditing] = useState(entry === null);
  const [title, setTitle] = useState(entry?.title ?? '');
  const [body, setBody] = useState(entry?.body ?? '');
  const [category, setCategory] = useState(entry?.category ?? '');
  const [values, setValues] = useState<Record<string, ListValue>>(entry?.values ?? {});
  const statuses = list.functions?.statuses ?? [];
  const [status, setStatus] = useState(entry?.status ?? statuses[0] ?? '');
  const stock = list.functions?.stock === true;
  const places = list.functions?.places ?? [];
  const [quantityText, setQuantityText] = useState(entry?.quantity != null ? listNumber(entry.quantity, locale) : '');
  const [place, setPlace] = useState(entry?.place ?? '');
  const [keeper, setKeeper] = useState<Person | string | null>(
    entry?.keeperUserId ? { id: entry.keeperUserId, name: entry.keeper ?? '' }
      : entry?.keeperRef ? { id: entry.keeperRef, ref: entry.keeperRef, name: entry.keeper ?? '' }
        : (entry?.keeper ?? null));
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    if (!stock || !editing) return;
    let cancelled = false;
    void (async () => {
      const res = await apiRequest<{ people?: Person[]; groups?: { group: string; people: { ref: string; name: string; hint?: string }[] }[] }>(`${base}/people`, { headers: await authHeaders() });
      if (cancelled || !res.ok) return;
      // A module's people (a club's register) under their heading, after the organization's people.
      const groups = res.data.groups ?? [];
      const own = (res.data.people ?? []).map((p) => (groups.length ? { ...p, group: t('lists.stock.keeperPeople') } : p));
      setPeople([...own, ...groups.flatMap((g) => g.people.map((p) => ({ id: p.ref, ref: p.ref, name: p.name, hint: p.hint, group: g.group })))]);
    })();
    return () => { cancelled = true; };
  }, [stock, editing, base, authHeaders]);
  const quantity = quantityText.trim() ? parseLocaleNumber(quantityText, locale) : null;
  const quantityBad = quantityText.trim() !== '' && (quantity == null || quantity < 0);
  const [photos, setPhotos] = useState<string[]>(entry?.photos ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [big, setBig] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const yes = t('lists.yes');

  function fail(res: { error?: string; field?: string }) {
    const field = res.field ? list.fields.find((f) => f.key === res.field) : null;
    setError(field ? `${field.label}: ${errorText(t, res)}` : errorText(t, res));
  }

  /** Saves; returns the entry's id (a new one has one only after). */
  async function save(): Promise<string | null> {
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ id?: string }>(id ? `${base}/entries/${id}` : `${base}/entries`, {
        method: id ? 'PUT' : 'POST', headers: await authHeaders(),
        body: {
          title, body, category: category || null, values, status: status || null,
          ...(stock ? { quantity, place: place || null, keeperUserId: keeper && typeof keeper === 'object' && !keeper.ref ? keeper.id : null,
            keeperRef: keeper && typeof keeper === 'object' && keeper.ref ? keeper.ref : null, keeperName: typeof keeper === 'string' ? keeper : null } : {}),
        },
      });
      if (!res.ok) { fail(res as { error: string; field?: string }); return null; }
      const saved = id ?? res.data.id ?? null;
      setId(saved);
      return saved;
    } finally {
      setBusy(false);
    }
  }

  async function addPhotos(files: File[]) {
    const entryId = id ?? (await save());
    if (!entryId) return;
    setBusy(true);
    try {
      for (const file of files) {
        const form = new FormData();
        form.append('file', file, file.name);
        const res = await fetch(`${base}/entries/${entryId}/photos`, { method: 'POST', headers: await authHeaders(), body: form });
        const answer = await res.json().catch(() => ({ ok: false, error: `http-${res.status}` }));
        if (!answer?.ok) { fail(answer ?? {}); break; }
        setPhotos((p) => [...p, answer.documentId]);
      }
    } catch {
      setError(t('common.cannotReachApi'));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function removePhoto(documentId: string) {
    setBusy(true);
    try {
      const res = await apiRequest(`${base}/entries/${id}/photos/${documentId}`, { method: 'DELETE', headers: await authHeaders() });
      if (!res.ok) fail(res);
      else setPhotos((p) => p.filter((x) => x !== documentId));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!id || !window.confirm(t('lists.entry.confirmDelete', { title }))) return;
    setBusy(true);
    try {
      const res = await apiRequest(`${base}/entries/${id}`, { method: 'DELETE', headers: await authHeaders() });
      if (!res.ok) fail(res);
      else onClose();
    } finally {
      setBusy(false);
    }
  }

  const photoUrl = (p: string) => `${base}/entries/${id}/photos/${p}`;
  const missing = list.fields.some((f) => f.required && (values[f.key] === undefined || values[f.key] === ''));

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="md" fullWidth fullScreen={narrow}>
      <DialogTitle>{editing ? (entry ? t('lists.entry.edit') : t('lists.entry.add')) : title}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
        {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
        {editing ? (
          <>
            <TextField autoFocus required label={t('lists.entry.title')} value={title} onChange={(e) => setTitle(e.target.value)} slotProps={{ htmlInput: { maxLength: MAX_ENTRY_TITLE } }} />
            {list.categories.length > 0 && (
              <TextField select label={t('lists.entry.category')} value={category} onChange={(e) => setCategory(e.target.value)}>
                <MenuItem value="">—</MenuItem>
                {list.categories.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
              </TextField>
            )}
            {statuses.length > 0 && (
              <TextField select label={t('lists.entry.status')} value={status} onChange={(e) => setStatus(e.target.value)}>
                {statuses.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
              </TextField>
            )}
            {stock && (
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField label={t('lists.stock.quantity')} value={quantityText} inputMode="decimal" error={quantityBad} sx={{ width: { sm: 140 } }}
                  onChange={(e) => setQuantityText(e.target.value)} />
                <TextField select label={t('lists.stock.place')} value={place} onChange={(e) => setPlace(e.target.value)} sx={{ flex: 1 }}>
                  <MenuItem value="">—</MenuItem>
                  {[...places, ...(place && !places.includes(place) ? [place] : [])].map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
                </TextField>
                <Autocomplete freeSolo options={people} value={keeper} sx={{ flex: 1 }}
                  groupBy={people.some((p) => p.group) ? (o) => o.group ?? '' : undefined}
                  renderOption={(props, o) => (
                    <li {...props} key={o.id}>
                      <Box><Typography variant="body2">{o.name}</Typography>{o.hint && <Typography variant="caption" color="text.secondary">{o.hint}</Typography>}</Box>
                    </li>
                  )}
                  getOptionLabel={(o) => (typeof o === 'string' ? o : o.name)} isOptionEqualToValue={(a, b) => typeof a !== 'string' && typeof b !== 'string' && a.id === b.id}
                  onChange={(_, v) => setKeeper(v ?? null)} onInputChange={(_, v, reason) => { if (reason === 'input') setKeeper(v ? v.slice(0, MAX_KEEPER_NAME) : null); }}
                  renderInput={(p) => <TextField {...p} label={t('lists.stock.keeper')} helperText={t('lists.stock.keeperHint')} />} />
              </Stack>
            )}
            {list.fields.map((f) => (
              <FieldInput key={f.key} field={f} value={values[f.key]}
                onChange={(v) => setValues((x) => { const next = { ...x }; if (v === undefined) delete next[f.key]; else next[f.key] = v; return next; })} />
            ))}
            <TextField label={t('lists.entry.text')} value={body} onChange={(e) => setBody(e.target.value)} multiline minRows={3}
              helperText={t('lists.entry.textHint')} slotProps={{ htmlInput: { maxLength: MAX_ENTRY_BODY } }} />
          </>
        ) : (
          <>
            {(entry?.category || entry?.status) && (
              <Stack direction="row" spacing={1}>
                {entry.status && <Chip size="small" variant="outlined" color={statusColor(statuses, entry.status)} label={entry.status} />}
                {entry.category && <Chip size="small" label={entry.category} />}
              </Stack>
            )}
            {entry && (entry.numberText || (stock && (entry.quantity !== null || entry.place || entry.keeper))) && (
              <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(120px, max-content) 1fr', columnGap: 2, rowGap: 0.5 }}>
                {entry.numberText && <><Typography variant="body2" color="text.secondary">{t('lists.entry.number')}</Typography><Typography variant="body2">{entry.numberText}</Typography></>}
                {stock && entry.quantity !== null && <><Typography variant="body2" color="text.secondary">{t('lists.stock.quantity')}</Typography><Typography variant="body2">{listNumber(entry.quantity, locale)}</Typography></>}
                {stock && entry.place && <><Typography variant="body2" color="text.secondary">{t('lists.stock.place')}</Typography><Typography variant="body2">{entry.place}</Typography></>}
                {stock && entry.keeper && <><Typography variant="body2" color="text.secondary">{t('lists.stock.keeper')}</Typography><Typography variant="body2">{entry.keeper}</Typography></>}
              </Box>
            )}
            {list.fields.some((f) => values[f.key] !== undefined) && (
              <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(120px, max-content) 1fr', columnGap: 2, rowGap: 0.5 }}>
                {list.fields.filter((f) => values[f.key] !== undefined).map((f) => (
                  <Box key={f.key} sx={{ display: 'contents' }}>
                    <Typography variant="body2" color="text.secondary">{f.label}</Typography>
                    <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                      {f.type === 'link' ? <Link href={String(values[f.key])} target="_blank" rel="noopener noreferrer">{String(values[f.key])}</Link> : valueText(f, values[f.key], locale, yes)}
                    </Typography>
                  </Box>
                ))}
              </Box>
            )}
            {body && <MarkdownView text={body} />}
            {entry && stock && entry.countedOn && (
              <Typography variant="caption" color="text.secondary">{t('lists.stock.countedLine', { day: formatLocaleDate(entry.countedOn, locale), name: entry.countedBy ?? '—' })}</Typography>
            )}
            {entry && <Typography variant="caption" color="text.secondary">{t('lists.entry.addedLine', { name: entry.addedBy ?? '—', when: formatLocaleDateTime(entry.addedAt, locale) })}</Typography>}
            {entry && <EntryExtras base={base} list={list} entry={entry} authHeaders={authHeaders} onChanged={onChanged} />}
          </>
        )}
        {(photos.length > 0 || (editing && canChange)) && (
          <Stack direction="row" sx={{ alignItems: 'center' }} spacing={1}>
            <Typography variant="subtitle2" sx={{ flex: 1 }}>{t('lists.entry.photos', { n: String(photos.length) })}</Typography>
            {editing && canChange && (
              <>
                <input ref={fileRef} type="file" multiple accept="image/png,image/jpeg,image/gif,image/webp" hidden
                  onChange={(e) => { const files = Array.from(e.target.files ?? []); if (files.length) void addPhotos(files); }} />
                <Button startIcon={<PhotoCameraIcon />} disabled={busy || !title.trim() || missing || photos.length >= MAX_ENTRY_PHOTOS} onClick={() => fileRef.current?.click()}>
                  {t('lists.entry.addPhotos')}
                </Button>
              </>
            )}
          </Stack>
        )}
        {busy && <LinearProgress />}
        {id && photos.length > 0 && (
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 1 }}>
            {photos.map((p) => (
              <Box key={p} sx={{ position: 'relative' }}>
                <Box onClick={() => setBig(p)} sx={{ cursor: 'zoom-in' }}>
                  <AuthImage url={photoUrl(p)} authHeaders={authHeaders} alt="" sx={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', borderRadius: 1, display: 'block' }} />
                </Box>
                {editing && canChange && (
                  <Tooltip title={t('lists.entry.removePhoto')}>
                    <IconButton size="small" aria-label={t('lists.entry.removePhoto')} disabled={busy} onClick={() => void removePhoto(p)}
                      sx={{ position: 'absolute', top: 4, right: 4, bgcolor: 'background.paper', '&:hover': { bgcolor: 'background.paper' } }}>
                      <DeleteIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                )}
              </Box>
            ))}
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        {editing && id && canChange && <Button color="error" startIcon={<DeleteIcon />} disabled={busy} onClick={() => void remove()} sx={{ mr: 'auto' }}>{t('lists.entry.delete')}</Button>}
        <Button onClick={onClose} disabled={busy}>{t('common.close')}</Button>
        {!editing && canChange && <Button variant="contained" startIcon={<EditIcon />} onClick={() => setEditing(true)}>{t('lists.entry.edit')}</Button>}
        {editing && <Button variant="contained" disabled={busy || !title.trim() || missing || quantityBad} onClick={() => void save().then((saved) => { if (saved) onClose(); })}>{t('common.save')}</Button>}
      </DialogActions>
      {big && id && (
        <Dialog open onClose={() => setBig(null)} maxWidth="lg">
          <AuthImage url={photoUrl(big)} authHeaders={authHeaders} alt="" sx={{ display: 'block', maxWidth: '100%', maxHeight: '85vh' }} />
        </Dialog>
      )}
    </Dialog>
  );
}

/**
 * What an entry offers beyond its fields: when it ends and its extension (expiry), "I am interested" with a message,
 * and for the one who added it, who is interested (contact).
 */
function EntryExtras({ base, list, entry, authHeaders, onChanged }: { base: string; list: ListDetail; entry: Entry; authHeaders: Headers; onChanged: () => void }) {
  const { t, locale } = useI18n();
  const [writing, setWriting] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [interests, setInterests] = useState<Interest[] | null>(null);
  const contact = list.functions?.contact === true && !list.private;
  const days = list.functions?.expiryDays;

  useEffect(() => {
    if (!contact || !entry.mine || entry.interests === 0) { setInterests(null); return; }
    let cancelled = false;
    void (async () => {
      const res = await apiRequest<{ interests?: Interest[] }>(`${base}/entries/${entry.id}/interests`, { headers: await authHeaders() });
      if (!cancelled && res.ok) setInterests(res.data.interests ?? []);
    })();
    return () => { cancelled = true; };
  }, [contact, entry.mine, entry.interests, entry.id, base, authHeaders]);

  async function send(method: 'POST' | 'DELETE' | 'PUT', path: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest(`${base}/entries/${entry.id}/${path}`, { method, headers: await authHeaders(), body });
      if (!res.ok) { setError(errorText(t, res)); return false; }
      onChanged();
      return true;
    } finally {
      setBusy(false);
    }
  }

  const showExpiry = !!days && !!entry.expiresAt && entry.canChange;
  if (!showExpiry && !contact) return null;
  return (
    <Stack spacing={1.5}>
      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      {showExpiry && entry.expiresAt && (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
          <Typography variant="body2" color={entry.expired ? 'warning.main' : 'text.secondary'} sx={{ flex: 1 }}>
            {entry.expired ? t('lists.expiry.expiredOn', { day: formatLocaleDate(entry.expiresAt.slice(0, 10), locale) }) : t('lists.expiry.endsOn', { day: formatLocaleDate(entry.expiresAt.slice(0, 10), locale) })}
          </Typography>
          <Button size="small" startIcon={<RefreshIcon />} disabled={busy} onClick={() => void send('PUT', 'extend')}>{t('lists.expiry.extend', { n: String(days) })}</Button>
        </Stack>
      )}
      {contact && entry.canInterest && !entry.myInterest && !writing && (
        <Box><Button variant="outlined" startIcon={<ThumbUpIcon />} onClick={() => setWriting(true)}>{t('lists.contact.interested')}</Button></Box>
      )}
      {contact && writing && (
        <Paper variant="outlined" sx={{ p: 1.5 }}>
          <Typography variant="body2" sx={{ mb: 1 }}>{t('lists.contact.writeHint', { name: entry.addedBy ?? '—' })}</Typography>
          <TextField fullWidth multiline minRows={2} size="small" autoFocus label={t('lists.contact.message')} value={message} onChange={(e) => setMessage(e.target.value)}
            slotProps={{ htmlInput: { maxLength: MAX_INTEREST_MESSAGE } }} />
          <Stack direction="row" spacing={1} sx={{ mt: 1, justifyContent: 'flex-end' }}>
            <Button onClick={() => setWriting(false)} disabled={busy}>{t('common.cancel')}</Button>
            <Button variant="contained" startIcon={<SendIcon />} disabled={busy}
              onClick={() => void send('POST', 'interest', { message }).then((ok) => { if (ok) { setWriting(false); setMessage(''); } })}>{t('lists.contact.send')}</Button>
          </Stack>
        </Paper>
      )}
      {contact && entry.myInterest && (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Typography variant="body2" color="success.main" sx={{ flex: 1 }}>{t('lists.contact.sent', { name: entry.addedBy ?? '—' })}</Typography>
          <Button size="small" disabled={busy} onClick={() => void send('DELETE', 'interest')}>{t('lists.contact.withdraw')}</Button>
        </Stack>
      )}
      {contact && entry.mine && interests && interests.length > 0 && (
        <Box>
          <Typography variant="subtitle2">{t('lists.contact.who', { n: String(interests.length) })}</Typography>
          {interests.map((i) => (
            <Box key={`${i.email}-${i.at}`} sx={{ mt: 1 }}>
              <Typography variant="body2">
                <Link href={`mailto:${i.email}`}>{i.name}</Link>
                <Typography component="span" variant="caption" color="text.secondary"> · {formatLocaleDateTime(i.at, locale)}</Typography>
              </Typography>
              {i.message && <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-wrap' }}>{i.message}</Typography>}
            </Box>
          ))}
        </Box>
      )}
    </Stack>
  );
}

/** The totals of the entries shown by category (entries, pieces, number fields; per piece times the quantity), as a table and an Excel file. */
function TotalsDialog({ list, entries, onClose }: { list: ListDetail; entries: readonly Entry[]; onClose: () => void }) {
  const { t, locale } = useI18n();
  const stock = list.functions?.stock === true;
  const numberFields = list.fields.filter((f) => f.type === 'number');
  const rows = listTotals(list, entries);
  const label = (r: { category: string | null; total?: boolean }) => (r.total ? t('lists.totals.all') : r.category ?? t('lists.totals.none'));

  function exportXlsx() {
    const columns = [
      { header: t('lists.entry.category'), kind: 'text' as const, width: 28 },
      { header: t('lists.totals.entries'), kind: 'number' as const, width: 12 },
      ...(stock ? [{ header: t('lists.stock.quantity'), kind: 'number' as const, width: 12 }] : []),
      ...numberFields.map((f) => ({ header: f.label, kind: 'number' as const, width: 16 })),
    ];
    const line = (r: (typeof rows)[number]) => [label(r), r.entries, ...(stock ? [r.quantity] : []), ...numberFields.map((f) => r.sums[f.key])];
    const body = rows.filter((r) => !r.total).map(line);
    const totals = line(rows[rows.length - 1]);
    download(new Blob([buildXlsx(t('lists.totals.title').slice(0, 31), columns, body, totals)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      `${fileName(list.name)} – ${fileName(t('lists.totals.title'))}.xlsx`);
  }

  return (
    <Dialog open onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>{t('lists.totals.title')}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>{t('lists.totals.hint')}</Typography>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>{t('lists.entry.category')}</TableCell>
                <TableCell align="right">{t('lists.totals.entries')}</TableCell>
                {stock && <TableCell align="right">{t('lists.stock.quantity')}</TableCell>}
                {numberFields.map((f) => <TableCell key={f.key} align="right">{f.label}{f.perPiece && stock ? ` (${t('lists.totals.timesQuantity')})` : ''}</TableCell>)}
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.total ? '*' : r.category ?? ''} sx={r.total ? { '& td': { fontWeight: 600, borderTop: 2, borderColor: 'divider' } } : undefined}>
                  <TableCell>{label(r)}</TableCell>
                  <TableCell align="right">{r.entries}</TableCell>
                  {stock && <TableCell align="right">{listNumber(r.quantity, locale)}</TableCell>}
                  {numberFields.map((f) => <TableCell key={f.key} align="right">{formatLocaleNumber(r.sums[f.key], locale)}</TableCell>)}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </DialogContent>
      <DialogActions>
        <Button startIcon={<DownloadIcon />} onClick={exportXlsx} sx={{ mr: 'auto' }}>{t('lists.totals.export')}</Button>
        <Button onClick={onClose}>{t('common.close')}</Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * Imports a CSV file (as Excel saves it): each column goes to the title, the text, the category, the stock's parts or a
 * field (suggested by its header), a preview, then all rows or none; failures are named by row.
 */
function ImportDialog({ base, list, canChange, authHeaders, onClose }: {
  base: string; list: ListDetail; canChange: boolean; authHeaders: Headers; onClose: (done?: boolean) => void;
}) {
  const { t } = useI18n();
  const [rows, setRows] = useState<string[][] | null>(null);
  const [targets, setTargets] = useState<ImportTarget[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<{ row: number; error: string; field?: string }[]>([]);
  const [done, setDone] = useState<number | null>(null);
  const stock = list.functions?.stock === true;
  const header = rows?.[0] ?? [];
  const data = rows ? rows.slice(1) : [];

  const words: Partial<Record<ImportTarget, string[]>> = {
    title: [t('lists.entry.title'), 'Titel', 'Title', 'Titre', 'Titolo', 'Bezeichnung', 'Name'],
    body: [t('lists.entry.text'), 'Beschreibung', 'Description', 'Descrizione', 'Text'],
    category: [t('lists.entry.category'), 'Kategorie', 'Category', 'Catégorie', 'Categoria'],
    status: [t('lists.entry.status'), 'Status', 'Statut', 'Stato'],
    quantity: [t('lists.stock.quantity'), 'Anzahl', 'Menge', 'Stück', 'Quantity', 'Quantité', 'Quantità'],
    place: [t('lists.stock.place'), 'Standort', 'Ort', 'Place', 'Location', 'Lieu', 'Luogo'],
    keeper: [t('lists.stock.keeper'), 'Aufbewahrt bei', 'Verantwortlich', 'Keeper'],
  };

  async function read(file: File) {
    setError(null);
    setRowErrors([]);
    const text = await file.text();
    const parsed = parseCsv(text);
    if (parsed.length < 2) { setError(t('lists.import.emptyFile')); return; }
    if (parsed.length - 1 > MAX_IMPORT_ROWS) { setError(t('errors.list-import-too-many')); return; }
    setRows(parsed);
    const guessed = parsed[0].map((h) => guessImportTarget(h, list, words));
    if (!guessed.includes('title') && guessed.length) guessed[guessed.findIndex((g) => g === '') >= 0 ? guessed.findIndex((g) => g === '') : 0] = 'title';
    setTargets(guessed);
  }

  const mapped = rows ? importEntries(list, data, targets) : null;
  const needsNames = !!mapped && (mapped.newCategories.length > 0 || (stock && mapped.newPlaces.length > 0));

  async function run() {
    if (!mapped) return;
    setBusy(true);
    setError(null);
    setRowErrors([]);
    try {
      const res = await apiRequest<{ imported?: number }>(`${base}/entries/import`, {
        method: 'POST', headers: await authHeaders(), body: { entries: mapped.entries, newCategories: mapped.newCategories, newPlaces: stock ? mapped.newPlaces : [] },
      });
      if (!res.ok) {
        const answer = res as { error?: string; rows?: { row: number; error: string; field?: string }[] };
        setError(errorText(t, res));
        setRowErrors(answer.rows ?? []);
        return;
      }
      setDone(res.data.imported ?? mapped.entries.length);
    } finally {
      setBusy(false);
    }
  }

  const options: { value: ImportTarget; label: string }[] = [
    { value: '', label: t('lists.import.skip') },
    { value: 'title', label: t('lists.entry.title') },
    { value: 'body', label: t('lists.entry.text') },
    ...(list.categories.length || canChange ? [{ value: 'category' as const, label: t('lists.entry.category') }] : []),
    ...(list.functions?.statuses?.length ? [{ value: 'status' as const, label: t('lists.entry.status') }] : []),
    ...(stock ? [{ value: 'quantity' as const, label: t('lists.stock.quantity') }, { value: 'place' as const, label: t('lists.stock.place') }, { value: 'keeper' as const, label: t('lists.stock.keeper') }] : []),
    ...list.fields.map((f) => ({ value: `f.${f.key}` as ImportTarget, label: f.label })),
  ];
  const fieldLabel = (key?: string) => list.fields.find((f) => f.key === key)?.label;

  return (
    <Dialog open onClose={busy ? undefined : () => onClose(done !== null)} maxWidth="md" fullWidth>
      <DialogTitle>{t('lists.import.title')}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {done !== null ? (
          <Alert severity="success">{t('lists.import.done', { n: String(done) })}</Alert>
        ) : (
          <>
            <Typography variant="body2" color="text.secondary">{t('lists.import.hint')}</Typography>
            <Box>
              <Button component="label" variant="outlined" startIcon={<UploadIcon />} disabled={busy}>
                {t('lists.import.choose')}
                <input type="file" hidden accept=".csv,text/csv,text/plain" onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ''; }} />
              </Button>
            </Box>
            {error && <Alert severity="error">{error}{rowErrors.length > 0 && (
              <Box component="ul" sx={{ m: 0, pl: 2 }}>
                {rowErrors.map((r) => <li key={`${r.row}-${r.error}`}>{t('lists.import.rowError', { row: String(r.row), error: `${fieldLabel(r.field) ? `${fieldLabel(r.field)}: ` : ''}${errorText(t, { error: r.error })}` })}</li>)}
              </Box>
            )}</Alert>}
            {rows && (
              <>
                <Typography variant="subtitle2">{t('lists.import.columns', { n: String(data.length) })}</Typography>
                <TableContainer sx={{ maxHeight: 360 }}>
                  <Table size="small" stickyHeader>
                    <TableHead>
                      <TableRow>
                        {header.map((h, i) => (
                          <TableCell key={i} sx={{ minWidth: 150, verticalAlign: 'top' }}>
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>{h || '—'}</Typography>
                            <TextField select size="small" fullWidth value={targets[i] ?? ''} onChange={(e) => setTargets((x) => x.map((v, k) => (k === i ? (e.target.value as ImportTarget) : v)))}>
                              {options.map((o) => <MenuItem key={o.value || 'skip'} value={o.value}>{o.label}</MenuItem>)}
                            </TextField>
                          </TableCell>
                        ))}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {data.slice(0, 5).map((r, k) => (
                        <TableRow key={k}>{header.map((_, i) => <TableCell key={i} sx={{ color: targets[i] ? 'text.primary' : 'text.disabled' }}>{r[i] ?? ''}</TableCell>)}</TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
                {needsNames && mapped && (
                  <Alert severity={canChange ? 'info' : 'warning'}>
                    {canChange
                      ? t('lists.import.newNames', { names: [...mapped.newCategories, ...(stock ? mapped.newPlaces : [])].join(', ') })
                      : t('errors.list-import-new-names')}
                  </Alert>
                )}
              </>
            )}
          </>
        )}
        {busy && <LinearProgress />}
      </DialogContent>
      <DialogActions>
        <Button onClick={() => onClose(done !== null)} disabled={busy}>{done !== null ? t('common.close') : t('common.cancel')}</Button>
        {done === null && (
          <Button variant="contained" startIcon={<UploadIcon />} disabled={busy || !mapped || !mapped.entries.length || !targets.includes('title') || (needsNames && !canChange)}
            onClick={() => void run()}>{t('lists.import.run', { n: String(mapped?.entries.length ?? 0) })}</Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

interface CountLineView { entryId: string; quantity: number | null; found: boolean; before: number | null; countedBy: string | null; countedAt: string }
interface CountSummary { id: string; startedAt: string; closedAt: string | null; startedBy: string | null; counted: number; missing: number; changed: number }

/**
 * A stocktaking: place by place, each entry confirmed ("right"), counted anew or not found; closing it writes the counts
 * to the entries (one not found: 0). Without an open one: start one (who may change the list) and the past ones.
 */
function CountDialog({ base, list, entries, openCount, canChange, authHeaders, onChanged, onClose }: {
  base: string; list: ListDetail; entries: readonly Entry[]; openCount: OpenCount | null; canChange: boolean; authHeaders: Headers; onChanged: () => void; onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const narrow = useMediaQuery(theme.breakpoints.down('sm'));
  const [lines, setLines] = useState<Record<string, CountLineView>>({});
  const [past, setPast] = useState<CountSummary[] | null>(null);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [placeFilter, setPlaceFilter] = useState('');
  const [onlyOpen, setOnlyOpen] = useState(false);

  const loadLines = useCallback(async () => {
    if (!openCount) return;
    const res = await apiRequest<{ lines?: CountLineView[] }>(`${base}/counts/${openCount.id}`, { headers: await authHeaders() });
    if (res.ok) setLines(Object.fromEntries((res.data.lines ?? []).map((l) => [l.entryId, l])));
  }, [openCount, base, authHeaders]);
  useEffect(() => { void loadLines(); }, [loadLines]);
  useEffect(() => {
    if (openCount) return;
    let cancelled = false;
    void (async () => {
      const res = await apiRequest<{ counts?: CountSummary[] }>(`${base}/counts`, { headers: await authHeaders() });
      if (!cancelled && res.ok) setPast(res.data.counts ?? []);
    })();
    return () => { cancelled = true; };
  }, [openCount, base, authHeaders]);

  async function call(method: 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest(`${base}/${path}`, { method, headers: await authHeaders(), body });
      if (!res.ok) { setError(errorText(t, res)); return false; }
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function count(e: Entry, quantity: number | null, found = true) {
    if (!openCount) return;
    if (await call('PUT', `counts/${openCount.id}/lines/${e.id}`, found ? { quantity, found } : { found: false })) {
      setLines((x) => ({ ...x, [e.id]: { entryId: e.id, quantity, found, before: x[e.id]?.before ?? e.quantity, countedBy: null, countedAt: '' } }));
      setTyped((x) => { const n = { ...x }; delete n[e.id]; return n; });
    }
  }

  const places = list.functions?.places ?? [];
  const groups = [...places, ''].map((p) => ({
    place: p,
    entries: entries.filter((e) => (p ? e.place === p : !e.place || !places.includes(e.place)))
      .filter((e) => !onlyOpen || !lines[e.id])
      .sort((a, b) => (a.number ?? 1e9) - (b.number ?? 1e9) || a.title.localeCompare(b.title)),
  })).filter((g) => g.entries.length && (!placeFilter || g.place === placeFilter || (placeFilter === '-' && !g.place)));
  const countedN = Object.keys(lines).length;

  if (!openCount) {
    return (
      <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
        <DialogTitle>{t('lists.count.title')}</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {error && <Alert severity="error">{error}</Alert>}
          <Typography variant="body2" color="text.secondary">{t('lists.count.hint')}</Typography>
          {past && past.length > 0 && (
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 0.5 }}>{t('lists.count.past')}</Typography>
              {past.map((c) => (
                <Typography key={c.id} variant="body2">
                  {formatLocaleDate(c.startedAt.slice(0, 10), locale)} · {c.startedBy ?? '—'} · {t('lists.count.summary', { n: String(c.counted), changed: String(c.changed), missing: String(c.missing) })}
                  {!c.closedAt && ` · ${t('lists.count.isOpen')}`}
                </Typography>
              ))}
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t('common.close')}</Button>
          {canChange && (
            <Button variant="contained" startIcon={<FactCheckIcon />} disabled={busy || !entries.length}
              onClick={() => void call('POST', 'counts').then((ok) => { if (ok) onChanged(); })}>{t('lists.count.start')}</Button>
          )}
        </DialogActions>
      </Dialog>
    );
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="md" fullWidth fullScreen={narrow}>
      <DialogTitle>{t('lists.count.title')} · {formatLocaleDate(openCount.startedAt.slice(0, 10), locale)}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' } }}>
          <Typography variant="body2" sx={{ flex: 1 }}>{t('lists.count.progress', { n: String(countedN), of: String(entries.length) })}</Typography>
          {places.length > 0 && (
            <TextField select size="small" label={t('lists.stock.place')} value={placeFilter} onChange={(e) => setPlaceFilter(e.target.value)} sx={{ minWidth: 160 }}>
              <MenuItem value="">{t('lists.allPlaces')}</MenuItem>
              {places.map((p) => <MenuItem key={p} value={p}>{p}</MenuItem>)}
              <MenuItem value="-">{t('lists.count.noPlace')}</MenuItem>
            </TextField>
          )}
          <FormControlLabel control={<Switch checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />} label={t('lists.count.onlyOpen')} />
        </Stack>
        <LinearProgress variant="determinate" value={entries.length ? (countedN / entries.length) * 100 : 0} />
        {groups.map((g) => (
          <Box key={g.place || '-'}>
            <Typography variant="subtitle2" sx={{ mt: 1, mb: 0.5 }}>{g.place || t('lists.count.noPlace')}</Typography>
            {g.entries.map((e) => {
              const line = lines[e.id];
              const text = typed[e.id] ?? '';
              const n = text.trim() ? parseLocaleNumber(text, locale) : null;
              return (
                <Stack key={e.id} direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' }, py: 0.75, borderBottom: 1, borderColor: 'divider' }}>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 500 }}>{e.numberText ? `${e.numberText} · ` : ''}{e.title}</Typography>
                    <Typography variant="caption" color={line ? (line.found ? 'success.main' : 'error.main') : 'text.secondary'}>
                      {line
                        ? (line.found ? t('lists.count.countedAs', { n: listNumber(line.quantity ?? 0, locale) }) : t('lists.count.notFound'))
                        : t('lists.count.expected', { n: e.quantity !== null ? listNumber(e.quantity, locale) : '—' })}
                    </Typography>
                  </Box>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                    <Button size="small" variant={line?.found && line.quantity === e.quantity ? 'contained' : 'outlined'} disabled={busy || e.quantity === null}
                      onClick={() => void count(e, e.quantity)}>{t('lists.count.right')}</Button>
                    <TextField size="small" placeholder={t('lists.stock.quantity')} value={text} inputMode="decimal" sx={{ width: 110 }}
                      error={text.trim() !== '' && (n == null || n < 0)} onChange={(ev) => setTyped((x) => ({ ...x, [e.id]: ev.target.value }))}
                      onKeyDown={(ev) => { if (ev.key === 'Enter' && n != null && n >= 0) void count(e, n); }} />
                    <Button size="small" disabled={busy || n == null || n < 0} onClick={() => n != null && void count(e, n)}>{t('lists.count.save')}</Button>
                    <Button size="small" color="error" variant={line && !line.found ? 'contained' : 'text'} disabled={busy} onClick={() => void count(e, null, false)}>{t('lists.count.missing')}</Button>
                  </Stack>
                </Stack>
              );
            })}
          </Box>
        ))}
        {!groups.length && <Typography variant="body2" color="text.secondary">{t('lists.count.allDone')}</Typography>}
      </DialogContent>
      <DialogActions>
        {canChange && (
          <Button color="error" startIcon={<DeleteIcon />} disabled={busy} sx={{ mr: 'auto' }}
            onClick={() => { if (window.confirm(t('lists.count.confirmCancel'))) void call('DELETE', `counts/${openCount.id}`).then((ok) => { if (ok) onClose(); }); }}>{t('lists.count.cancel')}</Button>
        )}
        <Button onClick={onClose} disabled={busy}>{t('lists.count.later')}</Button>
        {canChange && (
          <Button variant="contained" startIcon={<FactCheckIcon />} disabled={busy || !countedN}
            onClick={() => { if (window.confirm(t('lists.count.confirmClose', { n: String(countedN), of: String(entries.length) }))) void call('PUT', `counts/${openCount.id}/close`).then((ok) => { if (ok) onClose(); }); }}>
            {t('lists.count.close')}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
