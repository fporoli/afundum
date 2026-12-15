import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  LinearProgress,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  ListSubheader,
  MenuItem,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { LIBRARY_LEVELS, type LibraryLevel } from '@apensum/shared/library';
import { Button } from './Button';
import { useI18n } from './i18n';
import { EmptyState, PageHeader } from './components';
import { ContentCopyIcon, DeleteIcon, DownloadIcon, EditIcon, FolderCopyIcon, FolderSharedIcon, LockIcon, PublicIcon, UploadIcon, VisibilityIcon } from './icons';
import { formatFileSize, formatLocaleDateTime } from './localeFormat';
import { SortHeader, TableExport, TableSearch, useTableView, type ExportColumn } from './TableView';
import { useApi } from './useApi';
import { apiRequest } from './apiRequest';
import { ApiErrorAlert } from './ApiErrorAlert';
import { errorText } from './errorText';
import { DocumentPreviewDialog } from './DocumentPreviewDialog';
import { libraryPublicUrl } from './libraryHash';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface LibraryFile { id: string; name: string; mimeType: string; sizeBytes: number; addedAt: string; addedBy: string | null }
interface LibraryFolder { id: string; level: LibraryLevel; name: string; files: LibraryFile[] }
interface LibraryData { ok: true; levels: LibraryLevel[]; canEdit: boolean; slug: string | null; folders: LibraryFolder[] }

const LEVEL_ICON: Record<LibraryLevel, JSX.Element> = {
  public: <PublicIcon fontSize="small" />,
  members: <FolderSharedIcon fontSize="small" />,
  board: <LockIcon fontSize="small" />,
};

/** A dialog's state: a new folder at a level, a folder or a file renamed (or moved). */
type Editing =
  | { kind: 'newFolder'; level: LibraryLevel; name: string }
  | { kind: 'folder'; id: string; level: LibraryLevel; name: string }
  | { kind: 'file'; id: string; folderId: string; name: string };

/**
 * The library (module "library", docs/dev/FEATURES.md "Library"): the organization's folders at three levels (public
 * with its link, the members, the board) and their files. Everyone with the module reads the folders of their levels;
 * who may edit makes folders and adds, renames, moves and removes files.
 */
export default function Library({ orgId, authHeaders }: { orgId: string; authHeaders: () => Promise<Record<string, string>> }) {
  const { t, locale } = useI18n();
  const base = `${API}/organizations/${orgId}/library`;
  const { data, error, errorRef, loading, reload, clearError } = useApi<LibraryData>(`${base}?lang=${encodeURIComponent(locale)}`, authHeaders, {
    live: ['library_files', 'library_folders'],
  });
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [previewing, setPreviewing] = useState<LibraryFile | null>(null);
  const [copied, setCopied] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const folders = useMemo(() => data?.folders ?? [], [data]);
  const folder = folders.find((f) => f.id === selected) ?? folders[0] ?? null;
  // The folder shown stays the one chosen; when it is gone (removed, or moved out of sight), the first one.
  useEffect(() => {
    if (selected && !folders.some((f) => f.id === selected)) setSelected(null);
  }, [folders, selected]);

  const view = useTableView('library', folder?.files ?? [], [
    { key: 'name', value: (f: LibraryFile) => f.name },
    { key: 'size', value: (f: LibraryFile) => f.sizeBytes },
    { key: 'added', value: (f: LibraryFile) => f.addedAt },
    { key: 'by', value: (f: LibraryFile) => f.addedBy ?? '' },
  ]);

  const exportColumns: ExportColumn<LibraryFile>[] = [
    { header: t('library.file.name'), value: (f) => f.name },
    { header: t('library.file.size'), value: (f) => formatFileSize(f.sizeBytes, locale) },
    { header: t('library.file.added'), value: (f) => formatLocaleDateTime(f.addedAt, locale) },
    { header: t('library.file.addedBy'), value: (f) => f.addedBy },
  ];

  const canEdit = data?.canEdit === true;
  const publicUrl = data?.slug ? libraryPublicUrl(window.location, data.slug) : null;

  async function send(url: string, method: 'POST' | 'PUT' | 'DELETE', body?: unknown): Promise<boolean> {
    setBusy(true);
    setFailure(null);
    try {
      const res = await apiRequest<{ ok: true }>(url, { method, headers: await authHeaders(), body });
      if (!res.ok) {
        setFailure(errorText(t, res));
        return false;
      }
      await reload();
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function upload(files: FileList | null) {
    if (!files?.length || !folder) return;
    setBusy(true);
    setFailure(null);
    try {
      for (const file of Array.from(files)) {
        const form = new FormData();
        form.append('folderId', folder.id);
        form.append('file', file);
        let answer: { ok?: boolean; error?: string } = {};
        try {
          const res = await fetch(`${base}/files`, { method: 'POST', headers: await authHeaders(), body: form });
          answer = await res.json().catch(() => ({ ok: false, error: res.status === 413 ? 'file-too-large' : `http-${res.status}` }));
        } catch {
          answer = { ok: false, error: 'cannot-reach-api' };
        }
        if (!answer.ok) {
          setFailure(`${file.name}: ${errorText(t, { error: answer.error ?? 'unknown' })}`);
          break;
        }
      }
      await reload();
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function fileBlob(f: LibraryFile): Promise<Blob> {
    const res = await fetch(`${base}/files/${f.id}/download`, { headers: await authHeaders() });
    if (!res.ok) throw new Error(`http-${res.status}`);
    return res.blob();
  }

  async function download(f: LibraryFile) {
    try {
      const href = URL.createObjectURL(await fileBlob(f));
      const a = document.createElement('a');
      a.href = href;
      a.download = f.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(href), 10_000);
    } catch {
      setFailure(t('library.openFailed'));
    }
  }

  async function save() {
    if (!editing) return;
    const ok =
      editing.kind === 'newFolder'
        ? await send(`${base}/folders`, 'POST', { level: editing.level, name: editing.name })
        : editing.kind === 'folder'
          ? await send(`${base}/folders/${editing.id}`, 'PUT', { level: editing.level, name: editing.name })
          : await send(`${base}/files/${editing.id}`, 'PUT', { name: editing.name, folderId: editing.folderId });
    if (ok) setEditing(null);
  }

  async function removeFolder(f: LibraryFolder) {
    if (!window.confirm(t('library.folder.confirmDelete', { name: f.name }))) return;
    await send(`${base}/folders/${f.id}`, 'DELETE');
  }

  async function removeFile(f: LibraryFile) {
    if (!window.confirm(t('library.file.confirmDelete', { name: f.name }))) return;
    await send(`${base}/files/${f.id}`, 'DELETE');
  }

  async function copyLink() {
    if (!publicUrl) return;
    await navigator.clipboard?.writeText(publicUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const levels = data?.levels ?? [];

  return (
    <Stack spacing={2}>
      <PageHeader title={t('library.title')} subtitle={t('library.subtitle')} />
      <ApiErrorAlert error={error} errorRef={errorRef} onRetry={() => void reload()} onClose={clearError} />
      {failure && <Alert severity="error" onClose={() => setFailure(null)}>{failure}</Alert>}
      {loading && !data && <LinearProgress />}

      {data && (
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems="flex-start">
          <Paper sx={{ width: { xs: '100%', md: 280 }, flexShrink: 0 }}>
            <List dense disablePadding>
              {LIBRARY_LEVELS.filter((l) => levels.includes(l)).map((level) => (
                <Box key={level}>
                  <ListSubheader sx={{ display: 'flex', alignItems: 'center', gap: 1, lineHeight: '40px' }}>
                    {LEVEL_ICON[level]}
                    <Box sx={{ flex: 1 }}>{t(`library.level.${level}`)}</Box>
                    {canEdit && (
                      <Tooltip title={t('library.folder.new')}>
                        <IconButton size="small" aria-label={t('library.folder.new')} onClick={() => setEditing({ kind: 'newFolder', level, name: '' })}>
                          <FolderCopyIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    )}
                  </ListSubheader>
                  {folders.filter((f) => f.level === level).map((f) => (
                    <ListItemButton key={f.id} selected={folder?.id === f.id} onClick={() => setSelected(f.id)} sx={{ pl: 4 }}>
                      <ListItemIcon sx={{ minWidth: 32 }}><FolderSharedIcon fontSize="small" color={folder?.id === f.id ? 'primary' : 'inherit'} /></ListItemIcon>
                      <ListItemText primary={f.name} secondary={f.files.length ? t('library.folder.count', { count: f.files.length }) : t('library.folder.empty')} />
                    </ListItemButton>
                  ))}
                  {!folders.some((f) => f.level === level) && (
                    <Typography variant="body2" color="text.secondary" sx={{ pl: 4, py: 1 }}>{t('library.level.none')}</Typography>
                  )}
                </Box>
              ))}
            </List>
          </Paper>

          <Paper sx={{ flex: 1, p: 2, width: '100%', minWidth: 0 }}>
            {!folder ? (
              <EmptyState icon={<FolderSharedIcon />} title={t('library.emptyTitle')} description={canEdit ? t('library.emptyEdit') : t('library.empty')} />
            ) : (
              <Stack spacing={2}>
                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                  {LEVEL_ICON[folder.level]}
                  <Typography variant="h6" sx={{ flex: 1 }}>{folder.name}</Typography>
                  {canEdit && (
                    <>
                      <input ref={fileInput} type="file" multiple hidden onChange={(e) => void upload(e.target.files)} />
                      <Button variant="contained" startIcon={<UploadIcon />} disabled={busy} onClick={() => fileInput.current?.click()}>
                        {t('library.upload')}
                      </Button>
                      <Button startIcon={<EditIcon />} disabled={busy} onClick={() => setEditing({ kind: 'folder', id: folder.id, level: folder.level, name: folder.name })}>
                        {t('library.folder.rename')}
                      </Button>
                      <Button startIcon={<DeleteIcon />} color="error" disabled={busy || folder.files.length > 0} onClick={() => void removeFolder(folder)}>
                        {t('library.folder.delete')}
                      </Button>
                    </>
                  )}
                </Stack>

                {folder.level === 'public' && publicUrl && (
                  <Alert severity="info" icon={<PublicIcon />} action={
                    <Button size="small" startIcon={<ContentCopyIcon />} onClick={() => void copyLink()}>{copied ? t('library.public.copied') : t('library.public.copy')}</Button>
                  }>
                    {t('library.public.info')} <Box component="span" sx={{ wordBreak: 'break-all' }}>{publicUrl}</Box>
                  </Alert>
                )}
                {busy && <LinearProgress />}

                {folder.files.length === 0 ? (
                  <Typography color="text.secondary">{canEdit ? t('library.folder.emptyEdit') : t('library.folder.empty')}</Typography>
                ) : (
                  <>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                      <TableSearch view={view} placeholder={t('library.search')} sx={{ maxWidth: 320 }} />
                      <TableExport view={view} name={folder.name} columns={exportColumns} />
                    </Box>
                    <TableContainer>
                      <Table size="small">
                        <TableHead>
                          <TableRow>
                            <SortHeader view={view} column="name">{t('library.file.name')}</SortHeader>
                            <SortHeader view={view} column="size" align="right">{t('library.file.size')}</SortHeader>
                            <SortHeader view={view} column="added" sx={{ display: { xs: 'none', sm: 'table-cell' } }}>{t('library.file.added')}</SortHeader>
                            <SortHeader view={view} column="by" sx={{ display: { xs: 'none', md: 'table-cell' } }}>{t('library.file.addedBy')}</SortHeader>
                            <TableCell />
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {view.rows.map((f) => (
                            <TableRow key={f.id} hover>
                              <TableCell sx={{ wordBreak: 'break-word' }}>{f.name}</TableCell>
                              <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{formatFileSize(f.sizeBytes, locale)}</TableCell>
                              <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' }, whiteSpace: 'nowrap' }}>{formatLocaleDateTime(f.addedAt, locale)}</TableCell>
                              <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>{f.addedBy ?? ''}</TableCell>
                              <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                                <Tooltip title={t('library.file.preview')}>
                                  <IconButton size="small" aria-label={t('library.file.preview')} onClick={() => setPreviewing(f)}><VisibilityIcon fontSize="small" /></IconButton>
                                </Tooltip>
                                <Tooltip title={t('library.file.download')}>
                                  <IconButton size="small" aria-label={t('library.file.download')} onClick={() => void download(f)}><DownloadIcon fontSize="small" /></IconButton>
                                </Tooltip>
                                {canEdit && (
                                  <>
                                    <Tooltip title={t('library.file.rename')}>
                                      <IconButton size="small" aria-label={t('library.file.rename')} disabled={busy}
                                        onClick={() => setEditing({ kind: 'file', id: f.id, folderId: folder.id, name: f.name })}><EditIcon fontSize="small" /></IconButton>
                                    </Tooltip>
                                    <Tooltip title={t('library.file.delete')}>
                                      <IconButton size="small" aria-label={t('library.file.delete')} disabled={busy} onClick={() => void removeFile(f)}><DeleteIcon fontSize="small" /></IconButton>
                                    </Tooltip>
                                  </>
                                )}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </>
                )}
              </Stack>
            )}
          </Paper>
        </Stack>
      )}

      <Dialog open={!!editing} onClose={() => setEditing(null)} fullWidth maxWidth="xs">
        <DialogTitle>
          {editing?.kind === 'newFolder' ? t('library.folder.new') : editing?.kind === 'folder' ? t('library.folder.rename') : t('library.file.rename')}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <TextField
              autoFocus
              label={t('library.name')}
              value={editing?.name ?? ''}
              onChange={(e) => setEditing((x) => (x ? { ...x, name: e.target.value } : x))}
              onKeyDown={(e) => { if (e.key === 'Enter') void save(); }}
              slotProps={{ htmlInput: { maxLength: editing?.kind === 'file' ? 200 : 80 } }}
            />
            {editing && editing.kind !== 'file' && (
              <TextField select label={t('library.level')} value={editing.level}
                onChange={(e) => setEditing((x) => (x && x.kind !== 'file' ? { ...x, level: e.target.value as LibraryLevel } : x))}
                slotProps={{ input: { startAdornment: <InputAdornment position="start">{LEVEL_ICON[editing.level]}</InputAdornment> } }}>
                {LIBRARY_LEVELS.filter((l) => levels.includes(l)).map((l) => <MenuItem key={l} value={l}>{t(`library.level.${l}`)}</MenuItem>)}
              </TextField>
            )}
            {editing?.kind === 'file' && (
              <TextField select label={t('library.file.folder')} value={editing.folderId}
                onChange={(e) => setEditing((x) => (x && x.kind === 'file' ? { ...x, folderId: e.target.value } : x))}>
                {folders.map((f) => <MenuItem key={f.id} value={f.id}>{`${t(`library.level.${f.level}`)} / ${f.name}`}</MenuItem>)}
              </TextField>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditing(null)}>{t('common.cancel')}</Button>
          <Button variant="contained" disabled={busy || !editing?.name.trim()} onClick={() => void save()}>{t('common.save')}</Button>
        </DialogActions>
      </Dialog>

      <DocumentPreviewDialog
        open={!!previewing}
        title={previewing?.name ?? ''}
        fileName={previewing?.name}
        mime={previewing?.mimeType}
        load={() => fileBlob(previewing!)}
        onClose={() => setPreviewing(null)}
        onDownload={previewing ? () => void download(previewing) : undefined}
      />
    </Stack>
  );
}
