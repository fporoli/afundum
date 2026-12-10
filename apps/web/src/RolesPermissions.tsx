import { Fragment, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  LinearProgress,
  Paper,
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
import { Button } from './Button';
import {
  ACTIONS,
  ADMIN_LOCKED_PERMISSIONS,
  NAV_OBJECTS,
  PLUGIN_SECTION_OBJECTS,
  SCOPES,
  SECTION_OBJECTS,
  WORK_SECTION_OBJECTS,
  allPermissionIds,
  parsePermissionId,
  permissionId,
  permissionObject,
  type PermissionObject,
} from '@apensum/shared/permissions';
import { LOCALES, useI18n } from './i18n';
import { ConfirmDialog, TableEmptyRow } from './components';
import { AddIcon, DeleteIcon, EditIcon, RestartAltIcon } from './icons';
import { roleDescription, roleLabel, type OrgRole } from './roleLabel';
import { useOrgKind } from './orgKind';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface AdminRole extends OrgRole {
  permissions: string[];
  defaultPermissions: string[] | null;
  /** What the default role gained since this copy was made or last answered (to take or leave). */
  newDefaults?: string[];
  memberCount: number;
}

/** API error codes with their own message (`roles.error.<code>`). */
const KNOWN_ERRORS = new Set([
  'forbidden',
  'name-required',
  'name-too-long',
  'name-taken',
  'admin-role-locked',
  'system-role-name-locked',
  'owner-role-locked',
  'role-in-use',
  'unknown-permission',
  'not-an-override',
]);

/** Ids this page manages (plugins.ts has registered the plugins' objects by now); older ids still in the database (`data:read`, ...) are left out. */
const CATALOGUE = new Set(allPermissionIds());

const OBJECT_GROUPS: { key: string; objects: readonly PermissionObject[] }[] = [
  { key: 'roles.group.nav', objects: NAV_OBJECTS },
  { key: 'roles.group.basicdata', objects: SECTION_OBJECTS },
  { key: 'roles.group.work', objects: WORK_SECTION_OBJECTS },
  // Sections of plugins (their navbar entries are in NAV_OBJECTS).
  { key: 'roles.group.plugins', objects: PLUGIN_SECTION_OBJECTS },
].filter((g) => g.objects.length > 0);

interface Draft {
  id: string | null;
  name: string;
  description: string;
  translations: Record<string, string>;
  permissions: Set<string>;
  /** System role: name fixed, cannot be deleted. */
  isSystem: boolean;
}

export default function RolesPermissions({
  orgId,
  authHeaders,
}: {
  orgId: string;
  authHeaders: () => Promise<Record<string, string>>;
}) {
  const { t, locale } = useI18n();
  const orgKind = useOrgKind();
  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [canAdminister, setCanAdminister] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<{ kind: 'reset' | 'delete'; role: AdminRole } | null>(null);
  // Permission objects of modules switched off here: not shown (a role keeps what it holds on them).
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [answering, setAnswering] = useState<string | null>(null);

  function errorText(code: string | undefined, fallbackKey: string): string {
    if (code && KNOWN_ERRORS.has(code)) return t(`roles.error.${code}`);
    return t(fallbackKey, { error: code ?? t('common.unknownError') });
  }

  async function reload() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API}/organizations/${orgId}/roles`, { headers: await authHeaders() });
      const data = await res.json();
      if (data?.ok === false) {
        setError(errorText(data.error, 'roles.loadFailed'));
        return;
      }
      setCanAdminister(data?.canAdminister !== false);
      setRoles(Array.isArray(data?.roles) ? data.roles : []);
      setHidden(new Set(Array.isArray(data?.hiddenObjects) ? data.hiddenObjects : []));
    } catch {
      setError(t('common.cannotReachApi'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId]);

  function openEdit(role: AdminRole) {
    setDialogError(null);
    setDraft({
      id: role.id,
      name: role.name,
      description: role.description ?? '',
      translations: { ...(role.translations ?? {}) },
      permissions: new Set(role.permissions.filter((id) => CATALOGUE.has(id))),
      isSystem: role.scope !== 'custom',
    });
  }

  function openCreate() {
    setDialogError(null);
    setDraft({ id: null, name: '', description: '', translations: {}, permissions: new Set(), isSystem: false });
  }

  function togglePermission(id: string) {
    setDraft((d) => {
      if (!d) return d;
      const next = new Set(d.permissions);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { ...d, permissions: next };
    });
  }

  async function save() {
    if (!draft) return;
    setSaving(true);
    setDialogError(null);
    try {
      const body = {
        name: draft.name,
        description: draft.description,
        translations: draft.translations,
        permissions: [...draft.permissions],
      };
      const res = await fetch(`${API}/organizations/${orgId}/roles${draft.id ? `/${draft.id}` : ''}`, {
        method: draft.id ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!data?.ok) {
        setDialogError(errorText(data?.error, 'roles.saveFailed'));
        return;
      }
      setDraft(null);
      setSuccess(t('roles.saved'));
      await reload();
    } catch {
      setDialogError(t('common.cannotReachApi'));
    } finally {
      setSaving(false);
    }
  }

  /** Take or leave what a copy's default gained; either way it is not offered again. */
  async function answerNewDefaults(role: AdminRole, take: boolean) {
    setAnswering(role.id);
    setError(null);
    try {
      const res = await fetch(`${API}/organizations/${orgId}/roles/${role.id}/new-defaults`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({ take, ids: role.newDefaults ?? [] }),
      });
      const data = await res.json();
      if (!data?.ok) {
        setError(errorText(data?.error, 'roles.saveFailed'));
        return;
      }
      setSuccess(t(take ? 'roles.newDefaults.taken' : 'roles.newDefaults.left', { name: roleLabel(role, locale, orgKind) }));
      await reload();
    } catch {
      setError(t('common.cannotReachApi'));
    } finally {
      setAnswering(null);
    }
  }

  /** A permission as people read it: the page or section, the action and for whom. */
  function permissionText(id: string): string {
    const p = parsePermissionId(id);
    const o = p ? permissionObject(p.object) : undefined;
    if (!p || !o) return id;
    return `${t(o.caption)} (${t(`roles.perm.${p.action}`)}, ${t(`roles.scopeName.${p.scope}`)})`;
  }

  async function runConfirm() {
    if (!confirm) return;
    const { kind, role } = confirm;
    setConfirm(null);
    setError(null);
    try {
      const res = await fetch(`${API}/organizations/${orgId}/roles/${role.id}${kind === 'reset' ? '/reset' : ''}`, {
        method: kind === 'reset' ? 'POST' : 'DELETE',
        headers: await authHeaders(),
      });
      const data = await res.json();
      if (!data?.ok) {
        setError(errorText(data?.error, kind === 'reset' ? 'roles.resetFailed' : 'roles.deleteFailed'));
        return;
      }
      setSuccess(t(kind === 'reset' ? 'roles.resetDone' : 'roles.deleted'));
      await reload();
    } catch {
      setError(t('common.cannotReachApi'));
    }
  }

  if (!canAdminister) return <Alert severity="info">{t('roles.noAccess')}</Alert>;

  const isOwner = (role: Pick<AdminRole, 'name'>) => role.name === 'owner';
  const lockedForDraft = draft?.name === 'admin' ? new Set(ADMIN_LOCKED_PERMISSIONS) : new Set<string>();

  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
        <Typography variant="body2" color="text.secondary" sx={{ flex: '1 1 260px' }}>
          {t('roles.subtitle')}
        </Typography>
        <Button variant="contained" size="small" startIcon={<AddIcon fontSize="small" />} onClick={openCreate}>
          {t('roles.newRole')}
        </Button>
      </Box>

      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      {success && <Alert severity="success" onClose={() => setSuccess(null)}>{success}</Alert>}
      {loading && <LinearProgress />}
      {roles.filter((r) => r.newDefaults?.length).map((role) => (
        <Alert
          key={`new-${role.id}`}
          severity="info"
          action={
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
              <Button size="small" disabled={answering === role.id} onClick={() => void answerNewDefaults(role, false)}>{t('roles.newDefaults.reject')}</Button>
              <Button size="small" variant="contained" disabled={answering === role.id} onClick={() => void answerNewDefaults(role, true)}>{t('roles.newDefaults.approve')}</Button>
            </Box>
          }
        >
          {t('roles.newDefaults.text', { name: roleLabel(role, locale, orgKind) })}
          <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5 }}>
            {role.newDefaults!.map((id) => <li key={id}>{permissionText(id)}</li>)}
          </Box>
        </Alert>
      ))}

      <Paper sx={{ p: 2 }}>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>{t('common.role')}</TableCell>
                <TableCell>{t('roles.col.type')}</TableCell>
                <TableCell align="right">{t('roles.col.members')}</TableCell>
                <TableCell align="right">{t('roles.col.permissions')}</TableCell>
                <TableCell align="right">{t('common.actions')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {roles.length === 0 && !loading && <TableEmptyRow colSpan={5} title={t('roles.empty')} />}
              {roles.map((role) => (
                <TableRow key={role.id} hover>
                  <TableCell>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{roleLabel(role, locale, orgKind)}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      {role.name}
                      {role.description ? ` · ${roleDescription(role, locale, orgKind)}` : ''}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Chip
                      size="small"
                      label={t(`roles.type.${role.scope}`)}
                      color={role.scope === 'global' ? 'default' : role.scope === 'override' ? 'warning' : 'primary'}
                      variant="outlined"
                    />
                  </TableCell>
                  <TableCell align="right">{role.memberCount}</TableCell>
                  <TableCell align="right">{role.permissions.filter((id) => CATALOGUE.has(id)).length}</TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                    {!isOwner(role) && (
                      <Tooltip title={t('common.edit')}>
                        <IconButton size="small" onClick={() => openEdit(role)}><EditIcon fontSize="small" /></IconButton>
                      </Tooltip>
                    )}
                    {role.scope === 'override' && (
                      <Tooltip title={t('roles.reset')}>
                        <IconButton size="small" onClick={() => setConfirm({ kind: 'reset', role })}><RestartAltIcon fontSize="small" /></IconButton>
                      </Tooltip>
                    )}
                    {role.scope === 'custom' && (
                      <Tooltip title={role.memberCount > 0 ? t('roles.error.role-in-use') : t('common.delete')}>
                        <span>
                          <IconButton size="small" disabled={role.memberCount > 0} onClick={() => setConfirm({ kind: 'delete', role })}>
                            <DeleteIcon fontSize="small" />
                          </IconButton>
                        </span>
                      </Tooltip>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>{t('roles.ownerNote')}</Typography>
      </Paper>

      <Dialog open={!!draft} onClose={() => setDraft(null)} maxWidth="md" fullWidth>
        <DialogTitle>{draft?.id ? t('roles.dialog.edit', { name: draft ? roleLabel(draft, locale, orgKind) : '' }) : t('roles.dialog.create')}</DialogTitle>
        {draft && (
          <DialogContent sx={{ display: 'grid', gap: 2, pt: '8px !important' }}>
            {dialogError && <Alert severity="error">{dialogError}</Alert>}
            {draft.isSystem && roles.find((r) => r.id === draft.id)?.scope === 'global' && (
              <Alert severity="info">{t('roles.overrideHint')}</Alert>
            )}
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 2fr' } }}>
              <TextField
                size="small"
                label={t('common.name')}
                value={draft.name}
                disabled={draft.isSystem}
                helperText={draft.isSystem ? t('roles.nameLocked') : undefined}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
              <TextField
                size="small"
                label={t('roles.field.description')}
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              />
            </Box>
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>{t('roles.field.translations')}</Typography>
              <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(4, 1fr)' } }}>
                {LOCALES.map((l) => (
                  <TextField
                    key={l.code}
                    size="small"
                    label={l.label}
                    value={draft.translations[l.code] ?? ''}
                    onChange={(e) => setDraft({ ...draft, translations: { ...draft.translations, [l.code]: e.target.value } })}
                  />
                ))}
              </Box>
            </Box>
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>{t('roles.col.permissions')}</Typography>
              <TableContainer sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>
                <Table size="small" sx={{ '& td, & th': { px: 0.5 } }}>
                  <TableHead>
                    <TableRow>
                      <TableCell rowSpan={2} sx={{ pl: '12px !important' }}>{t('roles.perm.object')}</TableCell>
                      {ACTIONS.map((a) => (
                        <TableCell key={a} colSpan={SCOPES.length} align="center" sx={{ borderLeft: 1, borderColor: 'divider' }}>
                          {t(`roles.perm.${a}`)}
                        </TableCell>
                      ))}
                    </TableRow>
                    <TableRow>
                      {ACTIONS.map((a) =>
                        SCOPES.map((s, i) => (
                          <TableCell key={`${a}-${s}`} align="center" sx={i === 0 ? { borderLeft: 1, borderColor: 'divider' } : undefined}>
                            <Typography variant="caption">{t(`roles.scopeName.${s}`)}</Typography>
                          </TableCell>
                        )),
                      )}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {OBJECT_GROUPS.map((g) => ({ ...g, objects: g.objects.filter((o) => !hidden.has(o.id)) })).filter((g) => g.objects.length > 0).map((group) => (
                      <Fragment key={group.key}>
                        <TableRow>
                          <TableCell colSpan={1 + ACTIONS.length * SCOPES.length} sx={{ bgcolor: 'action.hover', pl: '12px !important' }}>
                            <Typography variant="caption" sx={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                              {t(group.key)}
                            </Typography>
                          </TableCell>
                        </TableRow>
                        {group.objects.map((o) => (
                          <TableRow key={o.id} hover>
                            <TableCell sx={{ pl: '12px !important' }}>
                              <Typography variant="body2">{t(o.caption)}</Typography>
                            </TableCell>
                            {ACTIONS.map((a) =>
                              SCOPES.map((s, i) => {
                                const id = permissionId(o.id, a, s);
                                const available = o.scopes.includes(s);
                                const locked = lockedForDraft.has(id);
                                return (
                                  <TableCell key={id} align="center" sx={i === 0 ? { borderLeft: 1, borderColor: 'divider' } : undefined}>
                                    {available && (
                                      <Checkbox
                                        size="small"
                                        sx={{ p: 0.25 }}
                                        checked={draft.permissions.has(id)}
                                        disabled={locked}
                                        onChange={() => togglePermission(id)}
                                        slotProps={{ input: { 'aria-label': `${t(o.caption)} ${t(`roles.perm.${a}`)} ${t(`roles.scopeName.${s}`)}` } }}
                                      />
                                    )}
                                  </TableCell>
                                );
                              }),
                            )}
                          </TableRow>
                        ))}
                      </Fragment>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>{t('roles.perm.hint')}</Typography>
            </Box>
          </DialogContent>
        )}
        <DialogActions>
          <Button onClick={() => setDraft(null)}>{t('common.cancel')}</Button>
          <Button variant="contained" disabled={saving || !draft?.name.trim()} onClick={() => void save()}>{t('common.save')}</Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.kind === 'reset' ? t('roles.reset') : t('common.delete')}
        message={
          confirm
            ? t(confirm.kind === 'reset' ? 'roles.resetConfirm' : 'roles.deleteConfirm', { name: roleLabel(confirm.role, locale, orgKind) })
            : ''
        }
        confirmLabel={confirm?.kind === 'reset' ? t('roles.reset') : t('common.delete')}
        cancelLabel={t('common.cancel')}
        confirmColor={confirm?.kind === 'reset' ? 'warning' : 'error'}
        onClose={() => setConfirm(null)}
        onConfirm={runConfirm}
      />
    </Box>
  );
}
