import { Suspense, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Autocomplete,
  Box,
  Checkbox,
  Chip,
  FormControlLabel,
  LinearProgress,
  MenuItem,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  TextField,
} from '@mui/material';
import { Button } from './Button';
import { useI18n } from './i18n';
import { currencyOptions, type CurrencyOption } from './currencyOptions';
import { PageHeader, TableEmptyRow } from './components';
import { setSetupDismissed, useSetupStatus } from './SetupChecklist';
import { AutoAwesomeIcon, BusinessIcon, ExtensionIcon, LockIcon, SettingsIcon, VerifiedUserIcon } from './icons';
import BrandingSettings from './BrandingSettings';
import NavLayoutSettings from './NavLayoutSettings';
import WorkTimeSettings from './WorkTimeSettings';
import ModuleSettings from './ModuleSettings';
import { ORG_SECTION_MODULES, PLUGIN_ORG_SETTINGS } from './plugins';
import { sectionShown } from './orgSettingsModules';
import { AiSettingsPanel } from './AiSettingsPanel';
import { McpSettingsPanel } from './McpSettings';
import { VaultSettingsPanel } from './VaultSettingsPanel';
import { EncryptionOverview } from './EncryptionOverview';
import ExchangeRateSettings from './ExchangeRateSettings';
import { TwoFactorPolicyPanel } from './TwoFactor';
import MailSettings from './MailSettings';
import { LinkedLoginsPolicyPanel } from './LinkedLogins';
import { ScimSettingsPanel } from './ScimSettingsPanel';
import { EsignSettingsPanel } from './EsignSettingsPanel';
import { SettingsSection } from './SettingsSection';
import { MoveSettings } from './MoveSettings';
import { BackupCopySettings } from './BackupCopySettings';
import { BackupRestoreSettings } from './BackupRestoreSettings';
import { COUNTRY_CODES, countryTimeZone } from '@apensum/shared/country';
import { ORG_PLACE_EVENT, countryName, regionalLocale, type OrgPlaceDetail } from './localeFormat';
import { errorText } from './errorText';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface OrgDetails {
  id: string;
  slug: string;
  name: string;
  type: string;
  default_currency: string;
  /** ISO 3166-1 alpha-2: picks the country pack (holidays and their regions). */
  country: string;
  /** IANA zone: the organization's days (today, due dates, events) are counted in it. */
  time_zone: string;
}

interface DomainItem {
  id: string;
  domain: string;
  verified_at: string | null;
  auto_join_enabled: boolean;
}

interface SsoConfig {
  protocol: 'saml2' | 'oidc';
  idp_entity_id: string;
  idp_sso_url: string;
  is_active: boolean;
}

/**
 * The page's tabs, each a group of sections: the organization itself, its modules and what they use, AI, signing in,
 * and its data (encryption, backups, the move). `#/org-settings?tab=<id>` opens one; a plugin's own sections go to
 * Modules (or into a core section, `within`).
 */
const TABS = [
  { id: 'general', icon: <BusinessIcon fontSize="small" /> },
  { id: 'modules', icon: <ExtensionIcon fontSize="small" /> },
  { id: 'ai', icon: <AutoAwesomeIcon fontSize="small" /> },
  { id: 'access', icon: <VerifiedUserIcon fontSize="small" /> },
  { id: 'data', icon: <LockIcon fontSize="small" /> },
] as const;
type OrgSettingsTab = (typeof TABS)[number]['id'];

function tabFromHash(): OrgSettingsTab {
  const wanted = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.hash.split('?')[1] ?? '').get('tab');
  return TABS.find((x) => x.id === wanted)?.id ?? 'general';
}

interface OrganizationSettingsProps {
  orgId: string;
  authHeaders: () => Promise<Record<string, string>>;
  /** A module was switched on or off: the caller's permissions (and navbar) need reloading. */
  onModulesChanged?: () => void;
  /** The modules that are on (null: not known, every section shows); a section serving others hides (orgSettingsModules.ts). */
  modules?: ReadonlySet<string> | null;
}

export default function OrganizationSettings({ orgId, authHeaders, onModulesChanged, modules = null }: OrganizationSettingsProps) {
  const shown = (id: string) => sectionShown(id, ORG_SECTION_MODULES, modules);
  const { t, locale } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<OrgSettingsTab>(tabFromHash);
  // A link to another tab while the page is open (e.g. from Home's checklist).
  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  function openTab(next: OrgSettingsTab) {
    setTab(next);
    // The tab in the address, so a reload or a shared link opens it again.
    const [path] = window.location.hash.split('?');
    window.history.replaceState(null, '', next === 'general' ? path : `${path}?tab=${next}`);
  }

  const [org, setOrg] = useState<OrgDetails | null>(null);
  // The setup checklist on Home, once hidden, can be brought back from here.
  const [setup, setSetup] = useSetupStatus(orgId, authHeaders);
  const [orgName, setOrgName] = useState('');
  const [defaultCurrency, setDefaultCurrency] = useState('');
  const [country, setCountry] = useState('');
  const [savedCountry, setSavedCountry] = useState('');
  const [timeZone, setTimeZone] = useState('');
  // Every zone the browser knows, the current one included even if it does not.
  const timeZones = useMemo(() => {
    const known = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
    return timeZone && !known.includes(timeZone) ? [timeZone, ...known] : known;
  }, [timeZone]);
  const countries = useMemo(
    () => COUNTRY_CODES.map((code) => ({ code, name: countryName(code, locale) })).sort((a, b) => a.name.localeCompare(b.name, regionalLocale(locale))),
    [locale],
  );
  // The org's currency list (static_data expenses/currency), edited in Admin settings.
  const [currencyRow, setCurrencyRow] = useState<{ values: Record<string, string>; translation: Record<string, Record<string, string>> } | null>(null);
  const [savedCurrency, setSavedCurrency] = useState('');
  const [domains, setDomains] = useState<DomainItem[]>([]);
  const [newDomain, setNewDomain] = useState('');
  const [newDomainAutoJoin, setNewDomainAutoJoin] = useState(false);
  const [sso, setSso] = useState<SsoConfig | null>(null);
  const [ssoProtocol, setSsoProtocol] = useState<'saml2' | 'oidc'>('saml2');
  const [ssoEntityId, setSsoEntityId] = useState('');
  const [ssoUrl, setSsoUrl] = useState('');

  async function reloadOrg() {
    try {
      const res = await fetch(`${API}/organizations/${orgId}`, { headers: await authHeaders() });
      const data = await res.json();
      if (data) {
        setOrg(data);
        setOrgName(data.name ?? '');
        setDefaultCurrency(data.default_currency ?? '');
        setCountry(data.country ?? '');
        setSavedCountry(data.country ?? '');
        setTimeZone(data.time_zone ?? '');
        setSavedCurrency(data.default_currency ?? '');
      }
    } catch { /* offline fallback */ }
  }

  async function reloadCurrencies() {
    try {
      const res = await fetch(`${API}/organizations/${orgId}/static-data/expenses`, { headers: await authHeaders() });
      const data = await res.json();
      const row = Array.isArray(data) ? data.find((r: { enum_name?: string }) => r.enum_name === 'currency') : null;
      setCurrencyRow(row ? { values: row.values ?? {}, translation: row.translation ?? {} } : null);
    } catch { /* offline fallback */ }
  }

  async function reloadDomains() {
    try {
      const res = await fetch(`${API}/organizations/${orgId}/domains`, { headers: await authHeaders() });
      const data = await res.json();
      if (Array.isArray(data)) setDomains(data);
    } catch { /* offline fallback */ }
  }

  async function reloadSso() {
    try {
      const res = await fetch(`${API}/organizations/${orgId}/sso`, { headers: await authHeaders() });
      const data = await res.json();
      if (data) {
        setSso(data);
        setSsoProtocol(data.protocol ?? 'saml2');
        setSsoEntityId(data.idp_entity_id ?? '');
        setSsoUrl(data.idp_sso_url ?? '');
      }
    } catch { /* offline fallback */ }
  }

  useEffect(() => {
    setLoading(true);
    Promise.all([reloadOrg(), reloadDomains(), reloadSso(), reloadCurrencies()]).finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId]);


  async function handleSaveOrg() {
    if (!orgName.trim() || !/^[A-Za-z]{3}$/.test(defaultCurrency)) return;
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`${API}/organizations/${orgId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({ name: orgName.trim(), defaultCurrency: defaultCurrency.toUpperCase(), ...(country ? { country } : {}), ...(timeZone ? { timeZone } : {}) }),
      });
      const data = await res.json();
      if (!data.ok) {
        setError(data.error === 'forbidden' ? t('orgSettings.forbiddenProfile') : data.error === 'invalid-time-zone' ? errorText(t, data) : t('orgSettings.saveFailed'));
        return;
      }
      setSuccess(t('orgSettings.saved'));
      // Numbers, dates and days follow the organization's country and time zone at once.
      if (country && timeZone) {
        window.dispatchEvent(new CustomEvent<OrgPlaceDetail>(ORG_PLACE_EVENT, { detail: { orgId, country, timeZone } }));
      }
      await reloadOrg();
    } catch {
      setError(t('orgSettings.saveFailed'));
    }
  }

  async function handleAddDomain() {
    const domain = newDomain.trim().toLowerCase();
    if (!domain) return;
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`${API}/organizations/${orgId}/domains`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({ domain, autoJoin: newDomainAutoJoin }),
      });
      const data = await res.json();
      if (!data.ok) {
        setError(data.error === 'forbidden' ? t('orgSettings.forbiddenDomains') : data.error === 'domain-taken' ? t('orgSettings.domainTaken', { domain }) : t('orgSettings.addDomainFailed'));
        return;
      }
      setNewDomain('');
      setNewDomainAutoJoin(false);
      setSuccess(t('orgSettings.domainSaved', { domain }));
      await reloadDomains();
    } catch {
      setError(t('orgSettings.addDomainFailed'));
    }
  }

  async function handleSaveSso() {
    if (!ssoEntityId.trim() || !ssoUrl.trim()) return;
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`${API}/organizations/${orgId}/sso`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({ protocol: ssoProtocol, idpEntityId: ssoEntityId.trim(), idpSsoUrl: ssoUrl.trim() }),
      });
      const data = await res.json();
      if (!data.ok) {
        setError(data.error === 'forbidden' ? t('orgSettings.forbiddenSso') : t('orgSettings.ssoSaveFailed'));
        return;
      }
      setSuccess(t('orgSettings.ssoSaved'));
      await reloadSso();
    } catch {
      setError(t('orgSettings.ssoSaveFailed'));
    }
  }

  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <PageHeader
        title={t('orgSettings.title')}
        subtitle={t('orgSettings.subtitle')}
        end={
          <>
            {setup?.dismissed && !setup.complete && (
              <Button
                size="small"
                onClick={async () => {
                  if (await setSetupDismissed(orgId, authHeaders, false)) {
                    setSetup((s) => (s ? { ...s, dismissed: false } : s));
                    setSuccess(t('setup.shownAgain'));
                  } else setError(t('setup.hideFailed'));
                }}
              >
                {t('setup.showAgain')}
              </Button>
            )}
            <Chip label={t('staticdata.adminAccess')} color="secondary" size="small" variant="outlined" />
          </>
        }
      />

      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      {success && <Alert severity="success" onClose={() => setSuccess(null)}>{success}</Alert>}
      {loading && <LinearProgress />}

      <Tabs value={tab} onChange={(_, v) => openTab(v)} variant="scrollable" allowScrollButtonsMobile sx={{ borderBottom: 1, borderColor: 'divider' }}>
        {TABS.map((x) => <Tab key={x.id} value={x.id} icon={x.icon} iconPosition="start" label={t(`orgSettings.tab.${x.id}`)} sx={{ minHeight: 48 }} />)}
      </Tabs>

      {tab === 'general' && (
        <>
        <SettingsSection id="org.profile" title={t('orgSettings.profile')} defaultExpanded
          end={org && <Chip label={t('orgSettings.slugLabel', { slug: org.slug })} size="small" variant="outlined" />}>
        <Box
          component="form"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSaveOrg();
          }}
        >
          <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'flex-start', pt: 1 }}>
            <TextField label={t('orgSettings.name')} value={orgName} onChange={(e) => setOrgName(e.target.value)} size="small" sx={{ minWidth: 220 }} />
            <TextField
              select
              label={t('orgSettings.defaultCurrency')}
              value={defaultCurrency}
              onChange={(e) => setDefaultCurrency(e.target.value)}
              size="small"
              sx={{ minWidth: 220 }}
              helperText={t('orgSettings.defaultCurrencyHelper')}
            >
              {currencyOptions(currencyRow?.values ?? {}, currencyRow?.translation ?? {}, locale, savedCurrency).map((o: CurrencyOption) => (
                <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>
              ))}
            </TextField>
            <TextField
              select
              label={t('orgSettings.country')}
              value={country}
              onChange={(e) => {
                setCountry(e.target.value);
                // Another country starts from its own time zone (its pack's); it can still be changed.
                if (e.target.value !== savedCountry) setTimeZone(countryTimeZone(e.target.value));
              }}
              size="small"
              sx={{ minWidth: 220 }}
              helperText={t('orgSettings.countryHelper')}
            >
              {countries.map((c) => <MenuItem key={c.code} value={c.code}>{c.name}</MenuItem>)}
            </TextField>
            <Autocomplete
              options={timeZones}
              value={timeZone || null}
              onChange={(_, v) => v && setTimeZone(v)}
              disableClearable={!!timeZone}
              size="small"
              sx={{ minWidth: 240 }}
              renderInput={(params) => <TextField {...params} label={t('orgSettings.timeZone')} helperText={t('orgSettings.timeZoneHelper')} />}
            />
            <Button type="submit" variant="contained" sx={{ height: 40 }} disabled={!orgName.trim() || !/^[A-Za-z]{3}$/.test(defaultCurrency)}>
              {t('common.save')}
            </Button>
          </Box>
        </Box>
        </SettingsSection>

        <SettingsSection id="org.branding" title={t('branding.title')} subtitle={t('branding.subtitle')}>
          <BrandingSettings orgId={orgId} authHeaders={authHeaders} />
        </SettingsSection>

        <SettingsSection id="org.navLayout" title={t('navLayout.title')} subtitle={t('navLayout.subtitle')}>
          <NavLayoutSettings orgId={orgId} authHeaders={authHeaders} />
        </SettingsSection>

        <SettingsSection id="org.mail" title={t('mailSettings.title')} subtitle={t('mailSettings.subtitle')}>
          <MailSettings orgId={orgId} authHeaders={authHeaders} />
        </SettingsSection>

        <SettingsSection id="org.esign" title={t('esign.title')} subtitle={t('esign.subtitle')}>
          <EsignSettingsPanel orgId={orgId} authHeaders={authHeaders} />
        </SettingsSection>
        </>
      )}

      {tab === 'modules' && (
        <>
        <SettingsSection id="org.modules" defaultExpanded title={t('modules.title')} subtitle={t('modules.subtitle')}>
          <ModuleSettings orgId={orgId} authHeaders={authHeaders} onChanged={onModulesChanged} />
        </SettingsSection>

        {shown('org.workTime') && (
          <SettingsSection id="org.workTime" title={t('workTimeSettings.title')} subtitle={t('workTimeSettings.subtitle')}>
            {/* Another country: its regions and holidays (the key loads the section again). */}
            <WorkTimeSettings key={savedCountry} orgId={orgId} authHeaders={authHeaders} />
          </SettingsSection>
        )}

        {shown('org.exchangeRates') && (
          <SettingsSection id="org.exchangeRates" title={t('exchangeRates.title')} subtitle={t('exchangeRates.subtitle', { currency: savedCurrency })}>
            <ExchangeRateSettings orgId={orgId} authHeaders={authHeaders} />
          </SettingsSection>
        )}

        {PLUGIN_ORG_SETTINGS.filter((section) => !section.within && shown(section.id)).map((section) => (
          <SettingsSection key={section.id} id={section.id} title={section.title(t)} subtitle={section.subtitle?.(t, { defaultCurrency: savedCurrency })}>
            <Suspense fallback={<LinearProgress />}>{section.render({ orgId, authHeaders })}</Suspense>
          </SettingsSection>
        ))}
        </>
      )}

      {tab === 'ai' && (
        <>
        <SettingsSection id="org.ai" defaultExpanded title={t('ai.settings.title')} subtitle={t('ai.settings.intro')}>
          <AiSettingsPanel orgId={orgId} authHeaders={authHeaders} />
          <McpSettingsPanel orgId={orgId} authHeaders={authHeaders} />
          {PLUGIN_ORG_SETTINGS.filter((section) => section.within === 'org.ai' && shown(section.id)).map((section) => (
            <Suspense key={section.id} fallback={<LinearProgress />}>{section.render({ orgId, authHeaders })}</Suspense>
          ))}
        </SettingsSection>
        </>
      )}

      {tab === 'access' && (
        <>
        <SettingsSection id="org.security" defaultExpanded title={t('twoFactor.policy.title')} subtitle={t('twoFactor.policy.subtitle')}>
          <TwoFactorPolicyPanel orgId={orgId} authHeaders={authHeaders} />
          <LinkedLoginsPolicyPanel orgId={orgId} authHeaders={authHeaders} />
        </SettingsSection>

        <SettingsSection id="org.domains" title={t('orgSettings.domains')}>
        <Box>
          <TableContainer sx={{ mb: 1.5 }}>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>{t('orgSettings.domain')}</TableCell>
                  <TableCell>{t('orgSettings.verified')}</TableCell>
                  <TableCell>{t('orgSettings.autoJoin')}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {domains.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell>{d.domain}</TableCell>
                    <TableCell>{d.verified_at ? t('orgSettings.yes') : t('orgSettings.pending')}</TableCell>
                    <TableCell>{d.auto_join_enabled ? t('orgSettings.enabled') : t('orgSettings.disabled')}</TableCell>
                  </TableRow>
                ))}
                {domains.length === 0 && (
                  <TableEmptyRow colSpan={3} icon={<SettingsIcon fontSize="inherit" />} title={t('orgSettings.noDomains')} />
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <Box
            component="form"
            onSubmit={(e) => {
              e.preventDefault();
              void handleAddDomain();
            }}
            sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}
          >
            <TextField label={t('orgSettings.addDomain')} value={newDomain} onChange={(e) => setNewDomain(e.target.value)} size="small" placeholder="example.com" />
            <FormControlLabel
              control={<Checkbox checked={newDomainAutoJoin} onChange={(e) => setNewDomainAutoJoin(e.target.checked)} size="small" />}
              label={t('orgSettings.autoJoin')}
            />
            <Button type="submit" variant="outlined" size="small" disabled={!newDomain.trim()}>{t('common.add')}</Button>
          </Box>
        </Box>
        </SettingsSection>

        <SettingsSection id="org.sso" title={t('orgSettings.sso')}
          end={sso && <Chip label={sso.is_active ? t('orgSettings.active') : t('orgSettings.inactive')} size="small" color={sso.is_active ? 'success' : 'default'} />}>
        <Box
          component="form"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSaveSso();
          }}
        >
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', pt: 1 }}>
            <TextField select label={t('orgSettings.protocol')} value={ssoProtocol} onChange={(e) => setSsoProtocol(e.target.value as 'saml2' | 'oidc')} size="small" sx={{ minWidth: 120 }}>
              <MenuItem value="saml2">SAML 2.0</MenuItem>
              <MenuItem value="oidc">OIDC</MenuItem>
            </TextField>
            <TextField label={t('orgSettings.idpEntityId')} value={ssoEntityId} onChange={(e) => setSsoEntityId(e.target.value)} size="small" sx={{ minWidth: 220 }} />
            <TextField label={t('orgSettings.idpSsoUrl')} value={ssoUrl} onChange={(e) => setSsoUrl(e.target.value)} size="small" sx={{ minWidth: 260 }} />
            <Button type="submit" variant="outlined" size="small" disabled={!ssoEntityId.trim() || !ssoUrl.trim()}>{t('common.save')}</Button>
          </Box>
        </Box>
        </SettingsSection>

        <SettingsSection id="org.scim" title={t('scim.title')} subtitle={t('scim.subtitle')}>
          <ScimSettingsPanel orgId={orgId} authHeaders={authHeaders} />
        </SettingsSection>
        </>
      )}

      {tab === 'data' && (
        <>
        <SettingsSection id="org.vault" defaultExpanded title={t('vault.settings.title')} subtitle={t('vault.settings.idleHint')}>
          <VaultSettingsPanel orgId={orgId} authHeaders={authHeaders} />
          {PLUGIN_ORG_SETTINGS.filter((section) => section.within === 'org.vault' && shown(section.id)).map((section) => (
            <Suspense key={section.id} fallback={<LinearProgress />}>{section.render({ orgId, authHeaders })}</Suspense>
          ))}
        </SettingsSection>

        <SettingsSection id="org.encryption" title={t('encryption.title')} subtitle={t('encryption.subtitle')}>
          <EncryptionOverview orgId={orgId} authHeaders={authHeaders} />
        </SettingsSection>

        <SettingsSection id="org.backupCopy" title={t('backupCopy.title')} subtitle={t('backupCopy.subtitle')}>
          <BackupCopySettings orgId={orgId} authHeaders={authHeaders} />
        </SettingsSection>

        <SettingsSection id="org.backupRestore" title={t('backupRestore.title')} subtitle={t('backupRestore.subtitle')}>
          <BackupRestoreSettings orgId={orgId} authHeaders={authHeaders} />
        </SettingsSection>

        <SettingsSection id="org.move" title={t('move.title')} subtitle={t('move.subtitle')}>
          <MoveSettings orgId={orgId} authHeaders={authHeaders} />
        </SettingsSection>
        </>
      )}
    </Box>
  );
}
