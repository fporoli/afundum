import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  InputAdornment,
  LinearProgress,
  MenuItem,
  Paper,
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
} from '@mui/material';
import { Button } from './Button';
import { BasicDataPanel } from './BasicDataPanel';
import WorkSchedulePanel from './WorkSchedulePanel';
import EmploymentPanel from './EmploymentPanel';
import PersonnelDocumentsPanel from './PersonnelDocumentsPanel';
import { BalancesPanel } from './BalancesPanel';
import DepartmentSettings from './DepartmentSettings';
import VacationSettings from './VacationSettings';
import IncapacitySettings from './IncapacitySettings';
import { SettingsSection } from './SettingsSection';
import { useI18n } from './i18n';
import { assignableRoles, roleLabel, type OrgRole } from './roleLabel';
import { ConfirmDialog, PageHeader, TableEmptyRow } from './components';
import { AccountBalanceWalletIcon, BusinessIcon, CloseIcon, DescriptionIcon, EditIcon, KeyIcon, MailIcon, PeopleIcon, PersonIcon, ScheduleIcon, VisibilityIcon } from './icons';
import { SortHeader, TableExport, TableSearch, useTableView, type ExportColumn, type TableColumn } from './TableView';
import { errorText } from './errorText';
import { kindKeyOf, useOrgKind } from './orgKind';
import { formatLocaleDate } from './localeFormat';
import { exitedCount, withoutExited } from './exited';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

type RoleOption = OrgRole;

interface Member {
  id: string;
  user_id: string;
  status: string;
  email: string;
  display_name: string;
  manager_user_id: string | null;
  manager_display_name: string | null;
  department_name: string | null;
  job_function: string | null;
  /** The last day of employment, if one is set; `exited` once it has passed. */
  exit_date: string | null;
  exited: boolean;
  role_ids: string[];
  role_names: string[];
}

interface UsersProps {
  orgId: string;
  isAdmin: boolean;
  isHr: boolean;
  /** May open other members' personal details (section permissions beyond `own`). */
  canAccessBasicData: boolean;
  /** The caller may see other people's work schedules (section.workTime.schedule beyond own). */
  canSeeWorkSchedules?: boolean;
  /** The caller may see other people's employment (section.people.employment beyond own). */
  canSeeEmployment?: boolean;
  /** May open other members' personnel file (section.people.documents, HR by default). */
  canSeePersonnelDocs?: boolean;
  /** Others' balances (nav.balances beyond own). */
  canViewBalances: boolean;
  canInvite: boolean;
  /** Departments and reporting lines are HR's (section.people.employment edit on everyone). */
  canEditDepartments: boolean;
  /** Vacation, probation and sick pay belong to absences: without that module (e.g. a club) they are not asked. */
  usesAbsences?: boolean;
  /** May change other people's e-mail address (nav.users edit on everyone: admin and HR; confirmed by the new address). */
  canChangeEmail?: boolean;
  authHeaders: () => Promise<Record<string, string>>;
}

const STATUS_COLOR: Record<string, 'default' | 'success' | 'warning' | 'error'> = {
  active: 'success',
  invited: 'warning',
  suspended: 'error',
};

export default function Users({ orgId, isAdmin, canAccessBasicData, canSeeWorkSchedules = false, canSeeEmployment = false, canSeePersonnelDocs = false, canViewBalances, canInvite, canEditDepartments, usesAbsences = true, canChangeEmail = false, authHeaders }: UsersProps) {
  const { t, locale } = useI18n();
  const orgKind = useOrgKind();
  // Departments, functions and managers belong to employment: a club's people are no employees (its functions are the
  // register's), so a club sees none of them here.
  const employs = orgKind !== 'club';
  const withEmployment = employs && canSeeEmployment;
  const [members, setMembers] = useState<Member[]>([]);
  const [showExited, setShowExited] = useState(false);
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [addRoleFor, setAddRoleFor] = useState<Record<string, string>>({});
  const [ownerRoleId, setOwnerRoleId] = useState<string | null>(null);
  const [callerIsOwner, setCallerIsOwner] = useState(false);
  const [makeOwnerFor, setMakeOwnerFor] = useState<Member | null>(null);
  // The person whose roles the roles' dialog shows (adding one, making them an owner).
  const [rolesForId, setRolesForId] = useState<string | null>(null);
  const rolesFor = members.find((m) => m.id === rolesForId) ?? null;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [basicDataFor, setBasicDataFor] = useState<Member | null>(null);
  const [balancesFor, setBalancesFor] = useState<Member | null>(null);
  const [scheduleFor, setScheduleFor] = useState<Member | null>(null);
  const [employmentFor, setEmploymentFor] = useState<Member | null>(null);
  const [personnelFor, setPersonnelFor] = useState<Member | null>(null);

  const canAskScreen = canInvite || canEditDepartments;
  const [notice, setNotice] = useState<string | null>(null);
  // The person whose address is being changed, the new address, and the dialog's error.
  const [emailFor, setEmailFor] = useState<Member | null>(null);
  const [newEmail, setNewEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailBusy, setEmailBusy] = useState(false);

  function openEmailChange(m: Member) {
    setEmailFor(m);
    setNewEmail(m.email);
    setEmailError(null);
  }

  async function sendEmailChange() {
    if (!emailFor) return;
    setEmailBusy(true);
    setEmailError(null);
    try {
      const res = await fetch(`${API}/organizations/${orgId}/users/${emailFor.user_id}/email`, {
        method: 'PUT',
        headers: { ...(await authHeaders()), 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: newEmail }),
      });
      const data = await res.json();
      if (data.ok) {
        setEmailFor(null);
        setNotice(t('users.changeEmailSent', { email: data.email ?? newEmail.trim() }));
      } else setEmailError(errorText(t, data.error ? data : `http-${res.status}`));
    } catch {
      setEmailError(errorText(t, 'offline'));
    } finally {
      setEmailBusy(false);
    }
  }

  async function reloadMembers() {
    setLoading(true);
    try {
      const res = await fetch(`${API}/organizations/${orgId}/members?all=1`, { headers: await authHeaders() });
      const data = await res.json();
      if (Array.isArray(data)) setMembers(data);
    } catch { /* offline demo */ } finally {
      setLoading(false);
    }
  }

  async function reloadRoles() {
    if (!isAdmin) {
      setRoles([]);
      setCallerIsOwner(false);
      return;
    }
    try {
      const res = await fetch(`${API}/organizations/${orgId}/roles`, { headers: await authHeaders() });
      const data = await res.json();
      if (Array.isArray(data?.roles)) {
        setRoles(assignableRoles(data.roles as OrgRole[]));
        setOwnerRoleId((data.roles as OrgRole[]).find((r) => r.name === 'owner')?.id ?? null);
        setCallerIsOwner(data.callerIsOwner === true);
      }
    } catch { /* offline demo */ }
  }

  useEffect(() => {
    void reloadMembers();
    void reloadRoles();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, isAdmin]);

  // A link to one person's personal data (`#/users?basicdata=<user id>`, e.g. a residence permit ending; `?user=` from a
  // flow a trigger opened about them) opens it.
  useEffect(() => {
    const onHash = () => {
      const query = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
      const id = query.get('basicdata') ?? query.get('user');
      const member = id ? members.find((m) => m.user_id === id) : undefined;
      if (!member) return;
      setBasicDataFor(member);
      window.history.replaceState(null, '', '#/users');
    };
    onHash();
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [members]);

  async function grantRole(membershipId: string, roleId = addRoleFor[membershipId]) {
    if (!roleId) return;
    setError(null);
    try {
      const res = await fetch(`${API}/organizations/${orgId}/members/${membershipId}/roles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({ roleId }),
      });
      const data = await res.json();
      if (!data.ok) {
        setError(data.error === 'owner-required' ? t('users.ownerRequired') : t('users.addRoleFailed', { error: errorText(t, data) }));
        return;
      }
      setAddRoleFor((p) => ({ ...p, [membershipId]: '' }));
      await reloadMembers();
    } catch {
      setError(t('common.cannotReachApi'));
    }
  }

  async function askScreen(m: Member) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${API}/organizations/${orgId}/screen-share-asks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({ userId: m.user_id }),
      });
      const data = await res.json();
      if (data.ok) setNotice(t('screenShare.asked', { name: m.display_name }));
      else setError(data.error === 'asked-already' ? t('screenShare.askedAlready') : t('screenShare.failed', { error: errorText(t, data) }));
    } catch {
      setError(t('common.cannotReachApi'));
    }
  }

  /** Closing the employment dialog refreshes the table: department and manager may have changed. */
  function closeEmployment() {
    setEmploymentFor(null);
    void reloadMembers();
  }

  async function revokeRole(membershipId: string, roleId: string) {
    setError(null);
    try {
      const res = await fetch(`${API}/organizations/${orgId}/members/${membershipId}/roles/${roleId}`, {
        method: 'DELETE',
        headers: await authHeaders(),
      });
      const data = await res.json();
      if (!data.ok) {
        const known: Record<string, string> = { 'last-role': 'users.lastRole', 'last-owner': 'users.lastOwner', 'owner-required': 'users.ownerRequired' };
        setError(known[data.error] ? t(known[data.error]) : t('users.removeRoleFailed', { error: errorText(t, data) }));
        return;
      }
      await reloadMembers();
      // Someone may have handed ownership over and left it.
      if (roleId === ownerRoleId) await reloadRoles();
    } catch {
      setError(t('common.cannotReachApi'));
    }
  }

  function statusLabel(status: string): string {
    const key = `users.status.${status}`;
    const translated = t(key);
    return translated === key ? status : translated;
  }
  const columns: TableColumn<Member>[] = [
    { key: 'name', value: (m) => m.display_name },
    { key: 'email', value: (m) => m.email },
    { key: 'status', value: (m) => (m.exited ? t('users.exited', { date: m.exit_date ?? '' }) : statusLabel(m.status)) },
    ...(employs ? [
      { key: 'department', value: (m: Member) => m.department_name },
      { key: 'manager', value: (m: Member) => m.manager_display_name },
    ] : []),
    { key: 'roles', value: (m) => m.role_names.join(', ') },
  ];
  const exited = exitedCount(members);
  const shown = useMemo(() => withoutExited(members, showExited), [members, showExited]);
  const view = useTableView('core.users', shown, columns);
  const filteredMembers = view.rows;
  const exportColumns: ExportColumn<Member>[] = [
    { header: t('common.name'), value: (m) => m.display_name },
    { header: t('common.email'), value: (m) => m.email },
    { header: t('common.status'), value: (m) => (m.exited ? t('users.exited', { date: formatLocaleDate(m.exit_date ?? '', locale) }) : statusLabel(m.status)) },
    ...(employs ? [
      { header: t('users.col.department'), value: (m: Member) => m.department_name },
      { header: t('users.col.manager'), value: (m: Member) => m.manager_display_name },
    ] : []),
    { header: t('users.col.roles'), value: (m) => m.role_names.join(', ') },
  ];

  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <PageHeader
        title={t(kindKeyOf('users.title'))}
        subtitle={t(kindKeyOf('users.subtitle'))}
        end={
          canInvite ? (
            <Button
              variant="outlined"
              size="small"
              startIcon={<MailIcon fontSize="small" />}
              onClick={() => {
                window.location.hash = '#/invitations';
              }}
            >
              {t('nav.invitations')}
            </Button>
          ) : undefined
        }
      />

      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      {notice && <Alert severity="success" onClose={() => setNotice(null)}>{notice}</Alert>}

      {canEditDepartments && employs && (
        <SettingsSection id="users.departments" title={t('departments.title')} subtitle={t('departments.subtitle')}>
          <DepartmentSettings orgId={orgId} authHeaders={authHeaders} />
        </SettingsSection>
      )}
      {canEditDepartments && usesAbsences && (
        <SettingsSection id="users.vacation" title={t('vacation.title')} subtitle={t('vacation.subtitle')}>
          <VacationSettings orgId={orgId} authHeaders={authHeaders} />
        </SettingsSection>
      )}
      {canEditDepartments && usesAbsences && (
        <SettingsSection id="users.incapacity" title={t('incapacity.title')} subtitle={t('incapacity.subtitle')}>
          <IncapacitySettings orgId={orgId} authHeaders={authHeaders} />
        </SettingsSection>
      )}

      <Paper sx={{ p: 2 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1.5, mb: 2 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', flex: { xs: '1 1 100%', sm: '0 1 auto' } }}>
            <TableSearch view={view} placeholder={t('users.searchPlaceholder')} sx={{ minWidth: { xs: '100%', sm: 300 } }} />
            <TableExport view={view} name={t(kindKeyOf('users.title'))} columns={exportColumns} />
          </Box>
          {exited > 0 && (
            <FormControlLabel
              control={<Switch size="small" checked={showExited} onChange={(e) => setShowExited(e.target.checked)} />}
              label={t('users.showExited', { count: exited })}
            />
          )}
        </Box>

        {loading && <LinearProgress sx={{ mb: 2 }} />}

        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <SortHeader view={view} column="name">{t('common.name')}</SortHeader>
                <SortHeader view={view} column="email">{t('common.email')}</SortHeader>
                <SortHeader view={view} column="status">{t('common.status')}</SortHeader>
                {employs && <SortHeader view={view} column="department">{t('users.col.department')}</SortHeader>}
                {employs && <SortHeader view={view} column="manager">{t('users.col.manager')}</SortHeader>}
                <SortHeader view={view} column="roles">{t('users.col.roles')}</SortHeader>
                {(isAdmin || canAskScreen || canAccessBasicData || canViewBalances || canSeeWorkSchedules || withEmployment || canSeePersonnelDocs) && <TableCell align="right">{t('common.actions')}</TableCell>}
              </TableRow>
            </TableHead>
            <TableBody>
              {filteredMembers.map((m) => {
                return (
                  <TableRow key={m.id} hover>
                    <TableCell sx={{ fontWeight: 600 }}>{m.display_name}</TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>
                      {m.email}
                      {canChangeEmail && (
                        <Tooltip title={t('users.changeEmail')}>
                          <IconButton size="small" aria-label={t('users.changeEmail')} onClick={() => openEmailChange(m)} sx={{ ml: 0.5 }}>
                            <EditIcon sx={{ fontSize: 16 }} />
                          </IconButton>
                        </Tooltip>
                      )}
                    </TableCell>
                    <TableCell>
                      {m.exited ? (
                        <Chip label={t('users.exited', { date: formatLocaleDate(m.exit_date ?? '', locale) })} size="small" variant="outlined" />
                      ) : (
                        <Chip label={statusLabel(m.status)} size="small" color={STATUS_COLOR[m.status] ?? 'default'} />
                      )}
                      {!m.exited && m.exit_date && (
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{t('users.exitOn', { date: formatLocaleDate(m.exit_date, locale) })}</Typography>
                      )}
                    </TableCell>
                    {employs && (
                      <TableCell>
                        <Typography variant="body2">{m.department_name ?? '—'}</Typography>
                        {m.job_function && <Typography variant="caption" color="text.secondary">{m.job_function}</Typography>}
                      </TableCell>
                    )}
                    {employs && <TableCell>{m.manager_display_name ?? '—'}</TableCell>}
                    <TableCell>
                      <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                        {m.role_ids.map((rid, i) => (
                          <Chip
                            key={rid}
                            label={m.role_names[i] ?? rid}
                            size="small"
                            onDelete={isAdmin && m.role_ids.length > 1 && (callerIsOwner || roles.some((r) => r.id === rid && !r.ownerOnly)) ? () => void revokeRole(m.id, rid) : undefined}
                          />
                        ))}
                      </Box>
                    </TableCell>
                    {(isAdmin || canAskScreen || canAccessBasicData || canViewBalances || canSeeWorkSchedules || withEmployment || canSeePersonnelDocs) && (
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                        {isAdmin && (
                          <Tooltip title={t('users.roles')}>
                            <IconButton size="small" aria-label={t('users.roles')} onClick={() => setRolesForId(m.id)}>
                              <KeyIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        )}
                        {withEmployment && (
                          <Tooltip title={t('employment.title')}>
                            <IconButton size="small" aria-label={t('employment.title')} onClick={() => setEmploymentFor(m)}>
                              <BusinessIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        )}
                        {canSeePersonnelDocs && (
                          <Tooltip title={t('personnelDocs.title')}>
                            <IconButton size="small" aria-label={t('personnelDocs.title')} onClick={() => setPersonnelFor(m)}>
                              <DescriptionIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        )}
                        {canSeeWorkSchedules && (
                          <Tooltip title={t('workSchedule.title')}>
                            <IconButton size="small" aria-label={t('workSchedule.title')} onClick={() => setScheduleFor(m)}>
                              <ScheduleIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        )}
                        {canViewBalances && (
                          <Tooltip title={t('users.balances')}>
                            <IconButton size="small" aria-label={t('users.balances')} onClick={() => setBalancesFor(m)}>
                              <AccountBalanceWalletIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        )}
                        {canAccessBasicData && (
                          <Button size="small" startIcon={<PersonIcon fontSize="small" />} onClick={() => setBasicDataFor(m)}>
                            {t('users.basicData')}
                          </Button>
                        )}
                        {canAskScreen && m.status === 'active' && (
                          <Tooltip title={t('screenShare.ask')}>
                            <IconButton size="small" aria-label={t('screenShare.ask')} onClick={() => void askScreen(m)}>
                              <VisibilityIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
              {filteredMembers.length === 0 && !loading && (
                <TableEmptyRow colSpan={employs ? 8 : 6} icon={<PeopleIcon fontSize="inherit" />} title={t(members.length ? 'table.noMatch' : 'users.empty')} />
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Paper>

      <Dialog open={!!basicDataFor} onClose={() => setBasicDataFor(null)} fullWidth maxWidth="md">
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="h6" component="span">{basicDataFor?.display_name}</Typography>
          <IconButton size="small" aria-label={t('common.close')} onClick={() => setBasicDataFor(null)}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers sx={{ pb: 3 }}>
          {basicDataFor && (
            <BasicDataPanel orgId={orgId} userId={basicDataFor.user_id} isSelf={false} embedded authHeaders={authHeaders} />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!employmentFor} onClose={closeEmployment} fullWidth maxWidth="md">
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="h6" component="span">{employmentFor?.display_name}</Typography>
          <IconButton size="small" aria-label={t('common.close')} onClick={closeEmployment}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers>
          {employmentFor && (
<EmploymentPanel orgId={orgId} userId={employmentFor.user_id} authHeaders={authHeaders} />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!personnelFor} onClose={() => setPersonnelFor(null)} fullWidth maxWidth="md">
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="h6" component="span">{personnelFor?.display_name}</Typography>
          <IconButton size="small" aria-label={t('common.close')} onClick={() => setPersonnelFor(null)}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers>
          {personnelFor && <PersonnelDocumentsPanel orgId={orgId} userId={personnelFor.user_id} authHeaders={authHeaders} />}
        </DialogContent>
      </Dialog>

      <Dialog open={!!scheduleFor} onClose={() => setScheduleFor(null)} fullWidth maxWidth="md">
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="h6" component="span">{scheduleFor?.display_name}</Typography>
          <IconButton size="small" aria-label={t('common.close')} onClick={() => setScheduleFor(null)}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers>
          {scheduleFor && <WorkSchedulePanel orgId={orgId} userId={scheduleFor.user_id} authHeaders={authHeaders} />}
        </DialogContent>
      </Dialog>

      <Dialog open={!!balancesFor} onClose={() => setBalancesFor(null)} fullWidth maxWidth="lg">
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="h6" component="span">
            {balancesFor ? t('balances.forUser', { name: balancesFor.display_name }) : t('balances.title')}
          </Typography>
          <IconButton size="small" aria-label={t('common.close')} onClick={() => setBalancesFor(null)}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers>
          {balancesFor && (
            <BalancesPanel orgId={orgId} userId={balancesFor.user_id} authHeaders={authHeaders} />
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setBalancesFor(null)}>{t('common.close')}</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={!!rolesFor} onClose={() => setRolesForId(null)} fullWidth maxWidth="xs">
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          {t('users.rolesOf', { name: rolesFor?.display_name ?? '' })}
          <IconButton size="small" aria-label={t('common.close')} onClick={() => setRolesForId(null)}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers sx={{ display: 'grid', gap: 2 }}>
          {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
          {rolesFor && (() => {
            const m = rolesFor;
            const availableRoles = roles.filter((r) => !m.role_ids.includes(r.id));
            return (
              <>
                <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                  {m.role_ids.map((rid, i) => (
                    <Chip
                      key={rid}
                      label={m.role_names[i] ?? rid}
                      size="small"
                      onDelete={m.role_ids.length > 1 && (callerIsOwner || roles.some((r) => r.id === rid && !r.ownerOnly)) ? () => void revokeRole(m.id, rid) : undefined}
                    />
                  ))}
                </Box>
                <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                  <TextField
                    select
                    size="small"
                    fullWidth
                    label={t('users.col.addRole')}
                    value={addRoleFor[m.id] ?? ''}
                    onChange={(e) => setAddRoleFor((p) => ({ ...p, [m.id]: e.target.value }))}
                    disabled={availableRoles.length === 0}
                  >
                    <MenuItem value=""><em>{t('common.select')}</em></MenuItem>
                    {availableRoles.map((r) => {
                      const blocked = r.ownerOnly === true && !callerIsOwner;
                      return (
                        <MenuItem key={r.id} value={r.id} disabled={blocked}>
                          {blocked ? t('roles.byOwners', { role: roleLabel(r, locale, orgKind) }) : roleLabel(r, locale, orgKind)}
                        </MenuItem>
                      );
                    })}
                  </TextField>
                  <Button size="small" onClick={() => void grantRole(m.id)} disabled={!addRoleFor[m.id]}>{t('common.add')}</Button>
                </Box>
                {callerIsOwner && ownerRoleId && m.status === 'active' && !m.role_ids.includes(ownerRoleId) && (
                  <Box>
                    <Button size="small" onClick={() => setMakeOwnerFor(m)}>{t('users.makeOwner')}</Button>
                  </Box>
                )}
              </>
            );
          })()}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRolesForId(null)}>{t('common.close')}</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={!!emailFor} onClose={() => setEmailFor(null)} fullWidth maxWidth="xs">
        <DialogTitle>{t('users.changeEmail')}</DialogTitle>
        <Box component="form" onSubmit={(e) => { e.preventDefault(); void sendEmailChange(); }}>
          <DialogContent dividers sx={{ display: 'grid', gap: 2 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>{emailFor?.display_name}</Typography>
            <TextField
              label={t('users.newEmail')}
              type="email"
              size="small"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              helperText={t('users.changeEmailHint')}
              autoFocus
              fullWidth
            />
            {emailError && <Alert severity="error">{emailError}</Alert>}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setEmailFor(null)} disabled={emailBusy}>{t('common.cancel')}</Button>
            <Button type="submit" variant="contained" disabled={emailBusy || !newEmail.trim() || newEmail.trim().toLowerCase() === emailFor?.email.toLowerCase()}>
              {t('users.changeEmail.send')}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>

      <ConfirmDialog
        open={!!makeOwnerFor}
        title={t('users.makeOwner')}
        message={t('users.makeOwnerConfirm', { name: makeOwnerFor?.display_name ?? '' })}
        confirmLabel={t('users.makeOwner')}
        cancelLabel={t('common.cancel')}
        confirmColor="primary"
        onClose={() => setMakeOwnerFor(null)}
        onConfirm={async () => {
          const member = makeOwnerFor;
          setMakeOwnerFor(null);
          if (member && ownerRoleId) await grantRole(member.id, ownerRoleId);
        }}
      />
    </Box>
  );
}
