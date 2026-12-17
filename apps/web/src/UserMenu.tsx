import { useEffect, useState } from 'react';
import {
  Alert,
  Avatar,
  Box,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  Menu,
  ListItemIcon,
  MenuItem,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { Button } from './Button';
import type { Session } from './Login';
import { demoRoles, type DemoPerson } from './demoAccounts';
import { LOCALES, useI18n, useT, type Locale } from './i18n';
import { infoUrl } from './infoUrl';
import AboutDialog from './AboutDialog';
import AvatarEditor from './AvatarEditor';
import { canShareScreen } from './ScreenShare';
import {
  ArrowDropDownIcon,
  CheckIcon,
  DarkModeIcon,
  DesignServicesIcon,
  InfoOutlinedIcon,
  LightModeIcon,
  LogoutIcon,
  MailIcon,
  ContentCopyIcon,
  PublicIcon,
  SettingsIcon,
  SwapHorizIcon,
  VerifiedUserIcon,
  VisibilityIcon,
} from './icons';
import { useThemeMode } from './theme';
import { SecurityDialog } from './SecurityDialog';
import { useFinishSsoLink } from './LinkedLogins';
import DemoMailbox from './DemoMailbox';
import TestMailbox, { useTestMailboxSummary } from './TestMailbox';
import { demoLink } from './demoCompanies';
import { loadKeyring } from './vaultKeyring';
import { VaultUnlockPrompt } from './VaultControl';
import './confidentialDocuments';
import { errorText } from './errorText';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface UserMenuProps {
  session: Session;
  authHeaders: () => Promise<Record<string, string>>;
  currentOrgId: string | null;
  /** The user may switch on design mode for configurable forms in the current org. */
  canDesign: boolean;
  designMode: boolean;
  onDesignModeChange: (on: boolean) => void;
  /** Opens "Show my screen"; unset without an organization. */
  onShareScreen?: () => void;
  onLogout: () => void;
  /** Demo instance only: the people to switch between (roles, department), and switching (returns an error code). */
  demo?: {
    people: DemoPerson[];
    onSwitch: (person: DemoPerson) => Promise<string | null>;
    /** The demo company of one's own (BlueBird9): its mailbox and link. */
    company?: string | null;
  };
  /** Called once the language change is saved, so the caller can update the session. */
  onLocaleChange: (locale: Locale) => void;
  /** Called once other settings (e.g. project time ranges) are saved, so the caller can update the session. */
  onSettingsChange: (settings: NonNullable<Session['settings']>) => void;
}

export default function UserMenu({ session, authHeaders, currentOrgId, canDesign, designMode, onDesignModeChange, onShareScreen, onLogout, demo, onLocaleChange, onSettingsChange }: UserMenuProps) {
  const [securityOpen, setSecurityOpen] = useState(false);
  // Back from Google or Microsoft with a login to link: Security opens with the answer.
  const [linkResult, clearLinkResult] = useFinishSsoLink(authHeaders);
  useEffect(() => { if (linkResult) setSecurityOpen(true); }, [linkResult]);
  const [mailboxOpen, setMailboxOpen] = useState(false);
  const [testMailboxOpen, setTestMailboxOpen] = useState(false);
  // The test mailbox: shown in test mode, to who may switch it, or while it holds mails one may read.
  const testMailbox = useTestMailboxSummary(currentOrgId, authHeaders).data;
  const showTestMailbox = !!testMailbox && (testMailbox.testMode || testMailbox.canSwitch || testMailbox.count > 0);
  useEffect(() => {
    if (currentOrgId) loadKeyring(currentOrgId, authHeaders).catch(() => {});
  }, [currentOrgId, authHeaders]);
  const t = useT();
  const { locale } = useI18n();
  const { mode, toggleMode } = useThemeMode();
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selectedLocale, setSelectedLocale] = useState<Locale>((session.locale as Locale) ?? 'en');
  const [useProjectTimeRanges, setUseProjectTimeRanges] = useState(session.settings?.useProjectTimeMinutesRanges === true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);
  // On the demo: the role of the demo account and the department, so visitors know whose view they see.
  const me = demo?.people.find((p) => p.user.toLowerCase() === session.email.toLowerCase());
  // Roles, department and manager only when hovering (the header and the menu stay short).
  // Line 1 the roles, line 2 the department, line 3 the manager ("-" when none).
  const whoIs = (p: DemoPerson) => (
    <>
      <div>{demoRoles(p, t) || '-'}</div>
      <div>{p.department || '-'}</div>
      <div>{t('demo.manager', { name: p.manager || '-' })}</div>
    </>
  );
  async function switchTo(account: DemoPerson) {
    if (!demo) return;
    setAnchorEl(null);
    setSwitching(true);
    const err = await demo.onSwitch(account);
    setSwitching(false);
    if (err) setSwitchError(err);
  }

  function openSettings() {
    setSelectedLocale((session.locale as Locale) ?? 'en');
    setUseProjectTimeRanges(session.settings?.useProjectTimeMinutesRanges === true);
    setError(null);
    setSettingsOpen(true);
    setAnchorEl(null);
  }

  async function saveSettings() {
    setSaving(true);
    setError(null);
    const settings = { ...session.settings, useProjectTimeMinutesRanges: useProjectTimeRanges };
    try {
      const res = await fetch(`${API}/users/${session.userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({ locale: selectedLocale, settings }),
      });
      const data = await res.json();
      if (!data.ok) {
        setError(t('usermenu.saveFailed', { error: errorText(t, data) }));
        return;
      }
      onLocaleChange(selectedLocale);
      onSettingsChange(settings);
      setSettingsOpen(false);
    } catch {
      setError(t('common.cannotReachApi'));
    } finally {
      setSaving(false);
    }
  }

  const initial = (session.displayName || session.email || '?').trim().charAt(0).toUpperCase();
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  // The caller's profile picture (avatars.controller.ts), again for whoever this session is.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`${API}/users/me/avatar`, { headers: await authHeaders() });
        const data = await res.json();
        if (!cancelled && data?.ok) setAvatarUrl(data.avatarUrl ?? null);
      } catch { /* initials */ }
    })();
    return () => { cancelled = true; };
  }, [authHeaders, session.userId]);

  return (
    <>
      <Tooltip title={me ? whoIs(me) : ''} disableHoverListener={!me}>
      <Button
        color="inherit"
        size="small"
        onClick={(e) => setAnchorEl(e.currentTarget)}
        sx={{ textTransform: 'none', gap: 1 }}
        aria-haspopup="menu"
        aria-expanded={!!anchorEl}
      >
        <Avatar src={avatarUrl ?? undefined} sx={{ width: 24, height: 24, fontSize: 13, bgcolor: 'primary.dark' }}>{initial}</Avatar>
        <Box sx={{ display: { xs: 'none', sm: 'flex' }, flexDirection: 'column', alignItems: 'flex-start', lineHeight: 1.15 }}>
          <Typography variant="body2" sx={{ lineHeight: 1.2 }}>{session.displayName}</Typography>
        </Box>
        <ArrowDropDownIcon fontSize="small" sx={{ opacity: 0.85, ml: -0.5 }} />
      </Button>
      </Tooltip>

      <Menu anchorEl={anchorEl} open={!!anchorEl} onClose={() => setAnchorEl(null)}>
        <Box sx={{ px: 2, py: 1, minWidth: 200 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{session.displayName}</Typography>
          <Tooltip title={me ? whoIs(me) : ''} placement="left" disableHoverListener={!me}>
            <Typography variant="caption" color="text.secondary">{session.email}</Typography>
          </Tooltip>
        </Box>
        <Divider />
        <MenuItem onClick={openSettings}>
          <ListItemIcon sx={{ minWidth: 32 }}><SettingsIcon fontSize="small" /></ListItemIcon>
          {t('usermenu.settings')}
        </MenuItem>
        {/* Security: the password (sign in, two-step login) and the encryption passphrase (docs/VAULT.md), side by side. */}
        <MenuItem onClick={() => { setAnchorEl(null); setSecurityOpen(true); }}>
          <ListItemIcon sx={{ minWidth: 32 }}><VerifiedUserIcon fontSize="small" /></ListItemIcon>
          {t('security.title')}
        </MenuItem>
        <MenuItem onClick={() => { setAnchorEl(null); setAboutOpen(true); }}>
          <ListItemIcon sx={{ minWidth: 32 }}><InfoOutlinedIcon fontSize="small" /></ListItemIcon>
          {t('usermenu.information')}
        </MenuItem>
        <MenuItem component="a" href={infoUrl(locale)} target="_blank" rel="noopener" onClick={() => setAnchorEl(null)}>
          <ListItemIcon sx={{ minWidth: 32 }}><PublicIcon fontSize="small" /></ListItemIcon>
          {t('usermenu.website')}
        </MenuItem>
        <MenuItem onClick={() => { setAnchorEl(null); toggleMode(); }}>
          <ListItemIcon sx={{ minWidth: 32 }}>
            {mode === 'dark' ? <LightModeIcon fontSize="small" /> : <DarkModeIcon fontSize="small" />}
          </ListItemIcon>
          {mode === 'dark' ? t('usermenu.themeLight') : t('usermenu.themeDark')}
        </MenuItem>
        {canDesign && (
          <MenuItem onClick={() => { setAnchorEl(null); onDesignModeChange(!designMode); }}>
            <ListItemIcon sx={{ minWidth: 32 }}>
              {designMode ? <CheckIcon fontSize="small" color="primary" /> : <DesignServicesIcon fontSize="small" />}
            </ListItemIcon>
            {t('design.menu')}
          </MenuItem>
        )}
        {onShareScreen && canShareScreen() && (
          <MenuItem onClick={() => { setAnchorEl(null); onShareScreen(); }}>
            <ListItemIcon sx={{ minWidth: 32 }}><VisibilityIcon fontSize="small" /></ListItemIcon>
            {t('screenShare.title')}
          </MenuItem>
        )}
        {showTestMailbox && (
          <MenuItem onClick={() => { setAnchorEl(null); setTestMailboxOpen(true); }}>
            <ListItemIcon sx={{ minWidth: 32 }}><MailIcon fontSize="small" /></ListItemIcon>
            {t('testMailbox.menu')}{testMailbox!.count > 0 ? ` (${testMailbox!.count})` : ''}
          </MenuItem>
        )}
        <MenuItem onClick={() => { setAnchorEl(null); onLogout(); }}>
          <ListItemIcon sx={{ minWidth: 32 }}><LogoutIcon fontSize="small" /></ListItemIcon>
          {t('usermenu.logout')}
        </MenuItem>
        {/* The demo only: switch to another person, at the very end; roles, department and manager when hovering. */}
        {demo?.company && [
          <Divider key="demo-company" />,
          <MenuItem key="demo-mailbox" onClick={() => { setAnchorEl(null); setMailboxOpen(true); }}>
            <ListItemIcon sx={{ minWidth: 32 }}><MailIcon fontSize="small" /></ListItemIcon>
            {t('demo.mailbox.menu')}
          </MenuItem>,
          <MenuItem key="demo-link" onClick={() => { setAnchorEl(null); void navigator.clipboard?.writeText(demoLink(demo.company!)); }}>
            <ListItemIcon sx={{ minWidth: 32 }}><ContentCopyIcon fontSize="small" /></ListItemIcon>
            {t('demo.copyLink', { name: demo.company })}
          </MenuItem>,
        ]}
        {demo && demo.people.length > 1 && [
          <Divider key="demo-start" />,
          <Typography key="demo-title" variant="caption" color="text.secondary" sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, pt: 0.5, pb: 0.5 }}>
            <SwapHorizIcon fontSize="small" />{t('demo.switchUser')}
          </Typography>,
          ...demo.people
            .filter((p) => p.user.toLowerCase() !== session.email.toLowerCase())
            .map((p) => (
              <Tooltip key={p.user} title={whoIs(p)} placement="left">
                <MenuItem disabled={switching} onClick={() => void switchTo(p)} sx={{ py: 0.5, gap: 1.25 }}>
                  <Avatar src={p.avatarUrl ?? undefined} alt="" sx={{ width: 24, height: 24, fontSize: 12 }}>{p.name.charAt(0).toUpperCase()}</Avatar>
                  <Typography variant="body2">{p.name}</Typography>
                </MenuItem>
              </Tooltip>
            )),
        ]}
      </Menu>
      {testMailboxOpen && currentOrgId && <TestMailbox orgId={currentOrgId} authHeaders={authHeaders} onClose={() => setTestMailboxOpen(false)} />}
      {mailboxOpen && currentOrgId && <DemoMailbox orgId={currentOrgId} authHeaders={authHeaders} onClose={() => setMailboxOpen(false)} />}
      {currentOrgId && <VaultUnlockPrompt orgId={currentOrgId} authHeaders={authHeaders} />}
      <SecurityDialog open={securityOpen} onClose={() => { setSecurityOpen(false); clearLinkResult(); }} email={session.email} orgId={currentOrgId ?? null} authHeaders={authHeaders} linkResult={linkResult} />

      <Dialog open={!!switchError} onClose={() => setSwitchError(null)}>
        <DialogContent>
          <Alert severity="error">{t('demo.switchFailed', { error: switchError ?? '' })}</Alert>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSwitchError(null)}>{t('common.close')}</Button>
        </DialogActions>
      </Dialog>

      <AboutDialog
        open={aboutOpen}
        onClose={() => setAboutOpen(false)}
        session={session}
        authHeaders={authHeaders}
        currentOrgId={currentOrgId}
      />

      <Dialog open={settingsOpen} onClose={() => setSettingsOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>{t('usermenu.settings')}</DialogTitle>
        <DialogContent sx={{ display: 'grid', gap: 2, pt: 1 }}>
          {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
          <AvatarEditor avatarUrl={avatarUrl} initial={initial} orgId={currentOrgId} authHeaders={authHeaders} onChange={setAvatarUrl} />
          <TextField
            select
            label={t('usermenu.language')}
            value={selectedLocale}
            onChange={(e) => setSelectedLocale(e.target.value as Locale)}
            size="small"
            sx={{ mt: 1 }}
          >
            {LOCALES.map((l) => (<MenuItem key={l.code} value={l.code}>{l.label}</MenuItem>))}
          </TextField>
          <FormControlLabel
            control={<Checkbox checked={useProjectTimeRanges} onChange={(e) => setUseProjectTimeRanges(e.target.checked)} />}
            label={t('usermenu.useProjectTimeRanges')}
          />
          <Typography variant="caption" color="text.secondary" sx={{ mt: -1.5 }}>
            {t('usermenu.useProjectTimeRangesHint')}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSettingsOpen(false)}>{t('usermenu.cancel')}</Button>
          <Button variant="contained" onClick={saveSettings} disabled={saving}>{t('usermenu.save')}</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
