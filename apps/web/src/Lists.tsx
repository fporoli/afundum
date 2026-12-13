import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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
  FormControlLabel,
  IconButton,
  LinearProgress,
  Link,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  ListSubheader,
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
  MAX_LIST_DESCRIPTION, MAX_LIST_FIELDS, MAX_LIST_NAME, MAX_LIST_STATUSES, newFieldKey,
  type ListEntriesBy, type ListField, type ListFieldType, type ListFunctions, type ListIcon, type ListTemplate, type ListValue,
} from '@apensum/shared/lists';
import { buildCsv } from '@apensum/shared/xlsx';
import { Button } from './Button';
import { useI18n } from './i18n';
import { EmptyState, PageHeader } from './components';
import {
  AddIcon, ArrowDownwardIcon, ArrowUpwardIcon, AssignmentIcon, ChecklistIcon, DeleteIcon, DownloadIcon, EditIcon, ImageIcon, InventoryIcon, KeyIcon,
  LockIcon, MenuBookIcon, PhotoCameraIcon, PlaceIcon, RefreshIcon, SendIcon, SettingsIcon, ShoppingCartIcon, StarIcon, StorefrontIcon, ThumbUpIcon,
} from './icons';
import { formatLocaleDate, formatLocaleDateTime, formatLocaleNumber, parseLocaleNumber } from './localeFormat';
import { SortHeader, TableSearch, useTableView } from './TableView';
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
}
interface Interest { name: string; email: string; message: string; at: string }
interface ListData { ok: true; list: ListDetail; canChange: boolean; canAdd: boolean; entries: Entry[] }
interface Department { id: string; name: string }

/** A list's settings as the dialog edits them. */
interface Draft {
  id: string | null; private: boolean; template: string | null; name: string; description: string; icon: ListIcon; departmentIds: string[];
  entriesBy: ListEntriesBy; fields: ListField[]; categories: string[]; functions: ListFunctions;
}

const ICONS: Record<ListIcon, (props: { fontSize?: 'small' | 'medium' }) => ReactNode> = {
  checklist: (p) => <ChecklistIcon {...p} />,
  book: (p) => <MenuBookIcon {...p} />,
  cart: (p) => <ShoppingCartIcon {...p} />,
  store: (p) => <StorefrontIcon {...p} />,
  inventory: (p) => <InventoryIcon {...p} />,
  key: (p) => <KeyIcon {...p} />,
  star: (p) => <StarIcon {...p} />,
  place: (p) => <PlaceIcon {...p} />,
  image: (p) => <ImageIcon {...p} />,
  assignment: (p) => <AssignmentIcon {...p} />,
};

function ListIconOf({ icon, fontSize = 'small' }: { icon: ListIcon; fontSize?: 'small' | 'medium' }) {
  return <>{(ICONS[icon] ?? ICONS.checklist)({ fontSize })}</>;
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
  const linkedOpened = useCallback(() => {
    setLinkedEntry(null);
    if (window.location.hash.includes('?')) window.history.replaceState(null, '', '#/lists');
  }, []);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [choosing, setChoosing] = useState(false);
  const lists = index.data?.lists ?? [];
  const current = lists.find((l) => l.id === selected) ?? lists[0] ?? null;

  useEffect(() => {
    if (current) localStorage.setItem(storeKey, current.id);
  }, [current, storeKey]);

  const canCreate = index.data?.canManage || index.data?.canPrivate;
  const shared = lists.filter((l) => !l.private);
  const mine = lists.filter((l) => l.private);

  function fromTemplate(tpl: ListTemplate, priv: boolean) {
    setChoosing(false);
    setDraft({
      id: null, private: priv, template: tpl.id, name: tpl.id === 'empty' ? '' : t(tpl.name), description: '', icon: tpl.icon, departmentIds: [],
      entriesBy: tpl.entriesBy, functions: { ...tpl.functions }, categories: tpl.categories.map((c) => t(c)),
      fields: tpl.fields.map((f) => ({ key: f.key, label: t(f.label), type: f.type, ...(f.options ? { options: f.options.map((o) => t(o)) } : {}), ...(f.required ? { required: true } : {}) })),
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
  const [hideDone, setHideDone] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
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

  const rows = useMemo(() => (data?.entries ?? []).filter((e) => (!category || e.category === category) && (!status || e.status === status) && (!hideDone || !e.done)),
    [data, category, status, hideDone]);
  const view = useTableView(`list.${id}`, rows, [
    { key: 'title', value: (e: Entry) => e.title },
    { key: 'body', value: (e: Entry) => e.body },
    { key: 'category', value: (e: Entry) => e.category ?? '' },
    { key: 'status', value: (e: Entry) => (e.status ? statuses.indexOf(e.status) : null) },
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
    const cells = data.entries.map((e) => {
      const row: (string | number | null)[] = [e.title, e.category ?? '', ...fields.map((f) => (f.type === 'number' && typeof e.values[f.key] === 'number' ? (e.values[f.key] as number) : valueText(f, e.values[f.key], locale, yes))),
        e.body, e.addedBy ?? '', formatLocaleDateTime(e.addedAt, locale)];
      if (list.functions?.check) row.unshift(e.done ? yes : '');
      if (statuses.length) row.push(e.status ?? '');
      if (list.functions?.expiryDays) row.push(e.expiresAt ? formatLocaleDate(e.expiresAt.slice(0, 10), locale) : '');
      return row;
    });
    const blob = new Blob([buildCsv(header, cells)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${list.name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'list'}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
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
          <Typography variant="h6">{list.name} {list.private && <Tooltip title={t('lists.privateHint')}><LockIcon fontSize="small" sx={{ verticalAlign: 'middle', color: 'text.secondary' }} /></Tooltip>}</Typography>
          {list.description && <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-wrap' }}>{list.description}</Typography>}
        </Box>
        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', justifyContent: 'flex-end' }} useFlexGap>
          {data.canChange && <Button startIcon={<SettingsIcon />} onClick={() => onSettings(list)}>{t('lists.settings')}</Button>}
          <Button startIcon={<DownloadIcon />} onClick={exportCsv} disabled={!data.entries.length}>{t('lists.export')}</Button>
          {data.canAdd && <Button variant="contained" startIcon={<AddIcon />} onClick={() => setOpenId('new')}>{t('lists.entry.add')}</Button>}
        </Stack>
      </Stack>
      {failure && <Alert severity="error" onClose={() => setFailure(null)} sx={{ mb: 1 }}>{failure}</Alert>}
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
                <SortHeader view={view} column="title">{t('lists.entry.title')}</SortHeader>
                {list.categories.length > 0 && <SortHeader view={view} column="category">{t('lists.entry.category')}</SortHeader>}
                {statuses.length > 0 && <SortHeader view={view} column="status">{t('lists.entry.status')}</SortHeader>}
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
      const body = { ...d, fields: d.fields.map((f) => ({ ...f, options: f.type === 'choice' ? f.options ?? [] : undefined })) };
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
        method: id ? 'PUT' : 'POST', headers: await authHeaders(), body: { title, body, category: category || null, values, status: status || null },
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
        {editing && <Button variant="contained" disabled={busy || !title.trim() || missing} onClick={() => void save().then((saved) => { if (saved) onClose(); })}>{t('common.save')}</Button>}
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
