import { useEffect, useState } from 'react';
import { Alert, Box, Chip, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, FormControlLabel, Stack, Switch, TextField, Tooltip, Typography } from '@mui/material';
import { Button } from './Button';
import { apiRequest } from './apiRequest';
import { useI18n } from './i18n';
import { regionalLocale } from './localeFormat';
import { SectionPaper } from './SettingsSection';
import { errorText } from './errorText';
import { ConfirmDialog } from './components';
import { parseKind, type OrganizationKind } from '@apensum/shared/modules';
import { setOrgKind } from './orgKind';
import { parseAddressForm, type AddressForm } from '@apensum/shared/addressForm';
import { setAddressForm } from './orgAddress';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

/** More people than a hosted instance's free test: the license `core` (no module of its own), tried and ordered like one. */
const CORE: ModuleEntry = { id: 'core', caption: 'modules.seats', defaultEnabled: true, licensed: true };

interface ModuleEntry {
  id: string;
  caption: string;
  defaultEnabled: boolean;
  /** A paid module: it needs the operator's license. */
  licensed?: boolean;
  /** A paid module's free plan: switching it on gives a license on that plan (the module sets its limits). */
  freePlan?: string;
  /** false: not made for the organization's country; shown only while it is on (to switch it off). */
  offered?: boolean;
}

/**
 * Organization settings -> Modules: optional feature areas (packages/shared/src/modules.ts).
 * Switching one off hides its pages and takes its permissions away for everyone in the organization.
 * A licensed module shows its license (open, until a day, a trial until a day, none); whoever edits the settings
 * tries one for 30 days once, or orders or renews its license, which goes to the operators as a support
 * conversation answered in the assistant (module-licenses.controller.ts).
 */
export default function ModuleSettings({
  orgId,
  authHeaders,
  onChanged,
}: {
  orgId: string;
  authHeaders: () => Promise<Record<string, string>>;
  onChanged?: () => void;
}) {
  const { t, locale } = useI18n();
  const [catalogue, setCatalogue] = useState<ModuleEntry[]>([]);
  const [modules, setModules] = useState<Record<string, boolean>>({});
  /** Valid licenses: module id -> last day, null = open-ended. */
  const [licenses, setLicenses] = useState<Record<string, string | null>>({});
  /** The valid licenses' plans: module id -> plan (null = none, no limit). */
  const [plans, setPlans] = useState<Record<string, string | null>>({});
  /** Licensed modules whose license ended: on, read only (until ordered or switched off). */
  const [readOnly, setReadOnly] = useState<string[]>([]);
  /** Trials taken: module id -> their last day (one per module, ever). */
  const [trials, setTrials] = useState<Record<string, string>>({});
  const [canManage, setCanManage] = useState(false);
  /** A hosted instance's free test (seats.ts): its limit of people and whether the `core` license lifts it; null = none. */
  const [seats, setSeats] = useState<{ limit: number; active: number; pending: number; licensed: boolean; readOnly: boolean; until: string | null; trialUntil: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ordering, setOrdering] = useState<ModuleEntry | null>(null);
  const [note, setNote] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  /** The kind whose modules are about to be set (asked first). */
  const [kind, setKind] = useState<OrganizationKind | null>(null);
  /** The organization's kind as stored. */
  const [currentKind, setCurrentKind] = useState<OrganizationKind>('company');
  /** How the app addresses the organization's people (@apensum/shared/addressForm). */
  const [addressForm, setAddressFormState] = useState<AddressForm>('formal');

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${API}/organizations/${orgId}/modules`, { headers: await authHeaders() });
        const data = await res.json();
        setCatalogue(Array.isArray(data?.catalogue) ? (data.catalogue as ModuleEntry[]).filter((m) => m.offered !== false || data?.modules?.[m.id] === true) : []);
        setModules(data?.modules ?? {});
        setLicenses(data?.licenses ?? {});
        setPlans(data?.plans ?? {});
        setTrials(data?.trials ?? {});
        setReadOnly(Array.isArray(data?.readOnly) ? data.readOnly : []);
        setCanManage(data?.canManage === true);
        setSeats(data?.seats ?? null);
        setCurrentKind(parseKind(data?.kind));
        setAddressFormState(parseAddressForm({ addressForm: data?.addressForm }));
      } catch {
        setError(t('common.cannotReachApi'));
      }
    })();
  }, [orgId, authHeaders, t, reloadKey]);

  const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(regionalLocale(locale));

  async function startTrial(m: ModuleEntry) {
    setBusy(true);
    setError(null);
    setNotice(null);
    const answer = await apiRequest<{ until: string }>(`${API}/organizations/${orgId}/modules/${m.id}/trial`, { method: 'POST', body: {}, headers: await authHeaders() });
    setBusy(false);
    if (!answer.ok) {
      setError(t('modules.error', { error: errorText(t, answer) }));
      return;
    }
    setNotice(t('modules.trial.started', { module: t(m.caption), date: day(answer.data.until) }));
    setReloadKey((k) => k + 1);
    onChanged?.();
  }

  async function sendOrder() {
    if (!ordering) return;
    setBusy(true);
    setError(null);
    const answer = await apiRequest(`${API}/organizations/${orgId}/modules/${ordering.id}/order`, { method: 'POST', body: { note }, headers: await authHeaders() });
    setBusy(false);
    if (!answer.ok) {
      setError(t('modules.error', { error: errorText(t, answer) }));
      return;
    }
    setNotice(t('modules.order.sent', { module: t(ordering.caption) }));
    setOrdering(null);
    setNote('');
  }

  /** A licensed module's state as a person reads it, and what they can do about it. */
  const licenseState = (m: ModuleEntry) => {
    const licensed = m.id in licenses;
    const until = licenses[m.id] ?? null;
    const trial = licensed && until !== null && trials[m.id] === until;
    const plan = licensed ? plans[m.id] ?? null : null;
    // On the free plan: a paid one can be ordered (a module with a free plan has no trial).
    const free = !!m.freePlan && plan === m.freePlan;
    const planName = plan ? t(`${m.caption}.plan.${plan}`) : null;
    const label = !licensed
      ? (readOnly.includes(m.id) ? t('modules.readOnly.chip') : m.id in trials ? t('modules.trial.ended', { date: day(trials[m.id]) }) : m.freePlan ? t('modules.freePlan') : t('modules.licenseNone'))
      : trial ? t('modules.trial.until', { date: day(until!) })
        : until ? `${planName ? `${planName} · ` : ''}${t('modules.licenseUntil', { date: day(until) })}` : planName ?? t('modules.licensed');
    return { licensed, until, trial, free, label, canTry: !licensed && !(m.id in trials) && !m.freePlan };
  };

  async function toggle(id: string, enabled: boolean) {
    await save({ [id]: enabled });
  }

  /**
   * The organization's kind and its modules at once (PUT kind, switchKind): a club remembers the modules it had, and
   * becoming a company again brings them back.
   */
  async function applyAddressForm(f: AddressForm) {
    setBusy(true);
    setError(null);
    const answer = await apiRequest<{ addressForm: AddressForm }>(`${API}/organizations/${orgId}/address-form`, { method: 'PUT', body: { addressForm: f }, headers: await authHeaders() });
    setBusy(false);
    if (!answer.ok) { setError(t('modules.error', { error: errorText(t, answer) })); return; }
    setAddressFormState(answer.data.addressForm);
    setAddressForm(answer.data.addressForm);
  }

  async function applyKind(k: OrganizationKind) {
    setKind(null);
    setBusy(true);
    setError(null);
    const answer = await apiRequest<{ kind: OrganizationKind; modules: Record<string, boolean>; readOnly: string[] }>(`${API}/organizations/${orgId}/kind`, { method: 'PUT', body: { kind: k }, headers: await authHeaders() });
    setBusy(false);
    if (!answer.ok) {
      setError(t('modules.error', { error: errorText(t, answer) }));
      return;
    }
    setCurrentKind(answer.data.kind);
    setModules(answer.data.modules ?? {});
    setReloadKey((k) => k + 1); // a club may have got a free plan's license
    setReadOnly(Array.isArray(answer.data.readOnly) ? answer.data.readOnly : []);
    setOrgKind(answer.data.kind);
    setNotice(t('modules.kind.done', { kind: t(`modules.kind.${k}`) }));
    onChanged?.();
  }

  async function save(changes: Record<string, boolean>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${API}/organizations/${orgId}/modules`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify(changes),
      });
      const data = await res.json();
      if (!data?.ok) {
        setError(t('modules.error', { error: errorText(t, data) }));
        return false;
      }
      setModules(data.modules ?? {});
      setReadOnly(Array.isArray(data.readOnly) ? data.readOnly : []);
      // Switching on a module with a free plan gave its license: read the licenses again.
      if (catalogue.some((m) => m.freePlan && changes[m.id] && !(m.id in licenses))) setReloadKey((k) => k + 1);
      onChanged?.();
      return true;
    } catch {
      setError(t('common.cannotReachApi'));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionPaper title={t('modules.title')} subtitle={t('modules.subtitle')}>
      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      {notice && <Alert severity="success" onClose={() => setNotice(null)}>{notice}</Alert>}
      {seats && (
        <Alert severity={seats.readOnly ? 'warning' : 'info'} sx={{ alignItems: 'center' }}
          action={canManage && (!seats.licensed || seats.until !== null) ? (
            <Stack direction="row" spacing={1}>
              {!seats.licensed && seats.trialUntil === null && (
                <Button size="small" variant="outlined" disabled={busy} onClick={() => void startTrial(CORE)}>{t('seats.trial')}</Button>
              )}
              <Button size="small" variant="contained" disabled={busy} onClick={() => setOrdering(CORE)}>{t('modules.order.request')}</Button>
            </Stack>
          ) : undefined}>
          {seats.licensed
            ? (seats.until === null ? t('seats.licensed', { count: seats.active })
              : seats.trialUntil === seats.until ? t('seats.trialUntil', { count: seats.active, date: day(seats.until) })
                : t('seats.licensedUntil', { count: seats.active, date: day(seats.until) }))
            : seats.readOnly ? t('seats.readOnly', { count: seats.active, limit: seats.limit })
              : t('seats.free', { count: seats.active, limit: seats.limit })}
        </Alert>
      )}
      {canManage && catalogue.length > 0 && (
        <Box sx={{ display: 'grid', gap: 1, mb: 1 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{t('modules.kind.title')}</Typography>
          <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }} useFlexGap>
            <Button size="small" variant={currentKind === 'company' ? 'contained' : 'outlined'} disabled={busy} onClick={() => setKind('company')}>{t('modules.kind.company')}</Button>
            <Button size="small" variant={currentKind === 'club' ? 'contained' : 'outlined'} disabled={busy} onClick={() => setKind('club')}>{t('modules.kind.club')}</Button>
          </Stack>
          <Typography variant="caption" color="text.secondary">{t('modules.kind.hint')}</Typography>
        </Box>
      )}
      {canManage && (
        <Box sx={{ display: 'grid', gap: 1, mb: 1 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{t('modules.address.title')}</Typography>
          <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }} useFlexGap>
            {(['formal', 'informal'] as const).map((f) => (
              <Button key={f} size="small" variant={addressForm === f ? 'contained' : 'outlined'} disabled={busy} onClick={() => { if (addressForm !== f) void applyAddressForm(f); }}>{t(`modules.address.${f}`)}</Button>
            ))}
          </Stack>
          <Typography variant="caption" color="text.secondary">{t('modules.address.hint')}</Typography>
        </Box>
      )}
      <ConfirmDialog open={kind !== null} title={kind ? t(`modules.kind.${kind}`) : ''} message={kind ? t(`modules.kind.confirm.${kind}`) : ''}
        confirmLabel={t('modules.kind.apply')} cancelLabel={t('common.cancel')} confirmColor="primary"
        onClose={() => setKind(null)} onConfirm={() => { if (kind) void applyKind(kind); }} />
      {catalogue.map((m) => { const state = m.licensed ? licenseState(m) : null; return (
        <FormControlLabel
          key={m.id}
          sx={{ alignItems: 'flex-start', ml: 0, gap: 1 }}
          control={
            <Switch
              checked={modules[m.id] ?? m.defaultEnabled}
              // A licensed module without a license goes on only with one; one read only after its license ended can go off.
              // (One with a free plan goes on: that gives its license.)
              disabled={busy || (m.licensed === true && !(m.id in licenses) && !readOnly.includes(m.id) && !m.freePlan)}
              onChange={(e) => void toggle(m.id, e.target.checked)}
            />
          }
          label={
            <Box sx={{ pt: 0.75 }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {t(m.caption)}
                {m.licensed && (
                  <Tooltip title={t('modules.licensedHint')}>
                    <Chip
                      size="small"
                      variant="outlined"
                      color={state?.trial ? 'info' : state?.licensed ? 'success' : readOnly.includes(m.id) ? 'warning' : 'default'}
                      label={state?.label}
                      sx={{ ml: 1, height: 20 }}
                    />
                  </Tooltip>
                )}
              </Typography>
              <Typography variant="caption" color="text.secondary">{t(`${m.caption}.description`)}</Typography>
              {readOnly.includes(m.id) && (
                <Typography variant="caption" color="warning.main" sx={{ display: 'block' }}>{t('modules.readOnly.hint')}</Typography>
              )}
              {/* Try, order or renew: only a module without an open-ended license (or on its free plan), for whoever edits the settings. */}
              {state && canManage && (!state.licensed || state.until !== null || state.free) && (
                <Stack direction="row" spacing={1} sx={{ mt: 0.75 }}>
                  {state.canTry && (
                    <Button size="small" variant="outlined" disabled={busy} onClick={(e) => { e.preventDefault(); void startTrial(m); }}>
                      {t('modules.trial.start')}
                    </Button>
                  )}
                  <Button size="small" variant={state.licensed ? 'outlined' : 'contained'} disabled={busy} onClick={(e) => { e.preventDefault(); setOrdering(m); }}>
                    {state.licensed && !state.trial && !state.free ? t('modules.order.renew') : t('modules.order.request')}
                  </Button>
                </Stack>
              )}
            </Box>
          }
        />
      ); })}
      <Dialog open={ordering !== null} onClose={busy ? undefined : () => setOrdering(null)} fullWidth maxWidth="sm">
        <DialogTitle>{ordering ? t('modules.order.title', { module: t(ordering.caption) }) : ''}</DialogTitle>
        <DialogContent sx={{ display: 'grid', gap: 2, pt: '8px !important' }}>
          <DialogContentText>{t('modules.order.intro')}</DialogContentText>
          <TextField multiline minRows={3} maxRows={10} fullWidth label={t('modules.order.note')} value={note}
            onChange={(e) => setNote(e.target.value)} inputProps={{ maxLength: 2000 }} disabled={busy} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOrdering(null)} disabled={busy}>{t('modules.order.cancel')}</Button>
          <Button variant="contained" onClick={() => void sendOrder()} disabled={busy}>{t('modules.order.send')}</Button>
        </DialogActions>
      </Dialog>
    </SectionPaper>
  );
}
