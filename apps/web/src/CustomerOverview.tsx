import { Fragment, lazy, Suspense, useCallback, useState } from 'react';
import { grantedScopes } from '@apensum/shared/permissions';
import { Box, Chip, CircularProgress, IconButton, Link, Stack, Tab, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tabs, Tooltip, Typography } from '@mui/material';
import { Button } from './Button';
import { PageHeader } from './components';
import { CustomerCards, getCustomerTabs } from './CustomerCards';
import { ContactDialog, CustomerDialog, customerErrorText, type Customer, type CustomerPerson } from './CustomerDialog';
import CustomerHistory from './CustomerHistory';
import { AccountTreeIcon, AttachFileIcon, BusinessIcon, EditIcon, HistoryIcon, PersonAddIcon, ScheduleIcon } from './icons';
import { useTermT } from './customerTerm';
import { formatDurationMinutes } from './localeFormat';
import { SectionPaper } from './SettingsSection';
import { useApi } from './useApi';
import { ApiErrorAlert } from './ApiErrorAlert';

const CustomerTimes = lazy(() => import('./CustomerTimes'));
const CustomerFiles = lazy(() => import('./CustomerFiles'));

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface Minutes { month: number; year: number; total: number }
interface OverviewSub { id: string; name: string; reference: string | null; contactName: string | null; minutes: Minutes }
interface OverviewProject {
  id: string; name: string; type: string; reference: string | null; contactName: string | null; ownerName: string | null;
  minutes: Minutes; subprojects: OverviewSub[];
}
interface Overview { customer: Customer; editable: boolean; projects: OverviewProject[]; minutes: Minutes; people?: CustomerPerson[] }

// The core's tabs, and a plugin's as `plugin:<id>` (customerTabs).
type TabKey = string;

/**
 * One customer's overview (the Customers page with `?id=`), in tabs: its details (number, category, address, website,
 * VAT and register number, whom it deals with, remarks), contact people and the modules' cards (CustomerCards: Billing's
 * invoices and what is still to bill, the cases for it, each shown only to whoever may see its module's data); its
 * history (notes, calls, meetings, mails); its projects and subprojects with the time booked on them (all people together);
 * the month's project time (CustomerTimes, names only for whom the caller sees); the modules' tabs (customerTabs, e.g.
 * Billing's invoices) for whoever sees their object; its files and the modules' (CustomerFiles).
 */
export default function CustomerOverview({ orgId, authHeaders, customerId, permissions, onBack }: {
  orgId: string; authHeaders: () => Promise<Record<string, string>>; customerId: string; permissions: Set<string> | null; onBack: () => void;
}) {
  const t = useTermT();
  const [editing, setEditing] = useState(false);
  const [contact, setContact] = useState<number | 'new' | null>(null);
  const [tab, setTab] = useState<TabKey>(() => (sessionStorage.getItem('core.customer.tab') as TabKey | null) ?? 'overview');
  const pickTab = (v: TabKey) => { setTab(v); sessionStorage.setItem('core.customer.tab', v); };
  // `edit` grants count for `see` (grantedScopes); until the permissions have loaded, a module's API decides.
  const sees = useCallback((object: string) => !permissions || grantedScopes(permissions, object, 'see').size > 0, [permissions]);
  const pluginTabs = getCustomerTabs().filter((p) => sees(p.object));
  const known = ['overview', 'history', 'projects', 'times', 'files', ...pluginTabs.map((p) => `plugin:${p.id}`)];
  const current = known.includes(tab) ? tab : 'overview';
  const ctx = { orgId, authHeaders, customerId, permissions };
  const { data, error, errorRef, loading, reload, clearError } = useApi<Overview>(`${API}/organizations/${orgId}/customers/${customerId}/overview`, authHeaders);
  const hours = (m: number) => (m ? formatDurationMinutes(m) : '—');
  const c = data?.customer;

  return (
    <Box sx={{ p: { xs: 2, sm: 3 } }}>
      <PageHeader title={c ? [c.number, c.name].filter((x) => x != null && x !== '').join(' · ') : t('customers.overview.title')} subtitle={c ? [[c.street, c.houseNumber].filter(Boolean).join(' '), [c.zip, c.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') : undefined}
        end={
          <Stack direction="row" spacing={1}>
            <Button variant="outlined" onClick={onBack}>{t('customers.overview.back')}</Button>
            {data?.editable && c && <Button variant="contained" onClick={() => setEditing(true)}>{t('customers.overview.edit')}</Button>}
          </Stack>
        } />
      <ApiErrorAlert error={error} errorRef={errorRef} message={error ? customerErrorText(t, error) : undefined} onRetry={() => void reload()} onClose={clearError} sx={{ mb: 2 }} />
      {loading && !data && <CircularProgress size={24} />}
      {c && data && (
        <Box sx={{ display: 'grid', gap: 2 }}>
          <Tabs value={current} onChange={(_, v: TabKey) => pickTab(v)} variant="scrollable" allowScrollButtonsMobile>
            <Tab value="overview" icon={<BusinessIcon />} iconPosition="start" label={t('customers.tab.overview')} />
            <Tab value="history" icon={<HistoryIcon />} iconPosition="start" label={t('customers.tab.history')} />
            <Tab value="projects" icon={<AccountTreeIcon />} iconPosition="start" label={t('customers.tab.projects', { count: String(data.projects.length) })} />
            <Tab value="times" icon={<ScheduleIcon />} iconPosition="start" label={t('customers.tab.times')} />
            {pluginTabs.map((p) => <Tab key={p.id} value={`plugin:${p.id}`} icon={<>{p.icon}</>} iconPosition="start" label={t(p.label)} />)}
            <Tab value="files" icon={<AttachFileIcon />} iconPosition="start" label={t('customers.tab.files')} />
          </Tabs>
          {current === 'overview' && (
          <>
          <SectionPaper title={t('customers.overview.details')}>
            <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'max-content 1fr' }, columnGap: 3, rowGap: 0.75 }}>
              {([
                ['customers.category', <Stack direction="row" spacing={1} key="c">
                  <span>{t(`customers.category.${c.category ?? 'customer'}`)}</span>
                  {!c.active && <Chip size="small" label={t('customers.inactive')} />}
                </Stack>],
                ['customers.email', c.email ? <Link href={`mailto:${c.email}`}>{c.email}</Link> : null],
                ['customers.phone', c.phone ? <Link href={`tel:${c.phone.replace(/\s/g, '')}`}>{c.phone}</Link> : null],
                ['customers.website', c.website ? <Link href={c.website} target="_blank" rel="noopener noreferrer">{c.website.replace(/^https?:\/\//, '')}</Link> : null],
                ['customers.vatNumber', c.vatNumber],
                ['customers.registerNumber', c.registerNumber],
                ['customers.owner', c.ownerName],
                ['customers.language', t(`customers.language.${c.language}`)],
              ] as [string, React.ReactNode][]).filter(([, v]) => v != null && v !== '').map(([k, v]) => (
                <Fragment key={k}>
                  <Typography component="dt" variant="body2" color="text.secondary">{t(k)}</Typography>
                  <Typography component="dd" variant="body2" sx={{ m: 0 }}>{v}</Typography>
                </Fragment>
              ))}
            </Box>
            {c.notes && <Typography variant="body2" sx={{ mt: 1.5, whiteSpace: 'pre-wrap' }}>{c.notes}</Typography>}
          </SectionPaper>
          <SectionPaper title={t('customers.contacts')}>
            {c.contacts.length === 0
              ? <Typography variant="body2" color="text.secondary">{t('customers.noContacts')}</Typography>
              : (
                <Box sx={{ display: 'grid', gap: 0.5 }}>
                  {c.contacts.map((k, i) => (
                    <Stack key={k.id ?? i} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                      <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }}>
                        <Box component="span" sx={{ fontWeight: 600 }}>{k.name}</Box>{k.role ? `, ${k.role}` : ''}
                        {k.email && <> · <Link href={`mailto:${k.email}`}>{k.email}</Link></>}
                        {k.phone && <> · <Link href={`tel:${k.phone.replace(/\s/g, '')}`}>{k.phone}</Link></>}
                      </Typography>
                      {data.editable && (
                        <Tooltip title={t('customers.editContact')}>
                          <IconButton size="small" aria-label={t('customers.editContact')} onClick={() => setContact(i)}><EditIcon fontSize="small" /></IconButton>
                        </Tooltip>
                      )}
                    </Stack>
                  ))}
                </Box>
              )}
            {data.editable && (
              <Box>
                <Button size="small" variant="outlined" startIcon={<PersonAddIcon fontSize="small" />} onClick={() => setContact('new')}>{t('customers.addContact')}</Button>
              </Box>
            )}
          </SectionPaper>
          <CustomerCards orgId={orgId} authHeaders={authHeaders} customerId={customerId} />
          </>
          )}

          {current === 'history' && (
            <CustomerHistory orgId={orgId} authHeaders={authHeaders} customerId={customerId} projects={data.projects.map((p) => ({ id: p.id, name: p.name }))} />
          )}

          {current === 'projects' && (
          <SectionPaper title={t('customers.overview.projects')} subtitle={t('customers.overview.projectsHint')}>
            {data.projects.length === 0
              ? <Typography variant="body2" color="text.secondary">{t('customers.overview.noProjects')}</Typography>
              : (
                <TableContainer>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>{t('customers.overview.project')}</TableCell>
                        <TableCell>{t('customers.reference')}</TableCell>
                        <TableCell>{t('customers.overview.attention')}</TableCell>
                        <TableCell align="right">{t('customers.overview.thisMonth')}</TableCell>
                        <TableCell align="right">{t('customers.overview.thisYear')}</TableCell>
                        <TableCell align="right">{t('customers.overview.total')}</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {data.projects.map((p) => (
                        <Fragment key={p.id}>
                          <TableRow>
                            <TableCell sx={{ fontWeight: 600 }}>
                              {p.name}
                              {p.ownerName && <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{p.ownerName}</Typography>}
                            </TableCell>
                            <TableCell>{p.reference ?? ''}</TableCell>
                            <TableCell>{p.contactName ?? ''}</TableCell>
                            <TableCell align="right">{hours(p.minutes.month)}</TableCell>
                            <TableCell align="right">{hours(p.minutes.year)}</TableCell>
                            <TableCell align="right">{hours(p.minutes.total)}</TableCell>
                          </TableRow>
                          {p.subprojects.map((s) => (
                            <TableRow key={s.id}>
                              <TableCell sx={{ pl: 4 }}>{s.name}</TableCell>
                              <TableCell>{s.reference ?? ''}</TableCell>
                              <TableCell>{s.contactName ?? ''}</TableCell>
                              <TableCell align="right">{hours(s.minutes.month)}</TableCell>
                              <TableCell align="right">{hours(s.minutes.year)}</TableCell>
                              <TableCell align="right">{hours(s.minutes.total)}</TableCell>
                            </TableRow>
                          ))}
                        </Fragment>
                      ))}
                      <TableRow>
                        <TableCell colSpan={3} sx={{ fontWeight: 600 }}>{t('customers.overview.sum')}</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 600 }}>{hours(data.minutes.month)}</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 600 }}>{hours(data.minutes.year)}</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 600 }}>{hours(data.minutes.total)}</TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
          </SectionPaper>
          )}

          <Suspense fallback={<CircularProgress size={24} />}>
            {current === 'times' && <CustomerTimes orgId={orgId} authHeaders={authHeaders} customerId={customerId} />}
            {current === 'files' && <CustomerFiles {...ctx} sees={sees} />}
          </Suspense>
          {pluginTabs.map((p) => current === `plugin:${p.id}` && <Fragment key={p.id}>{p.render(ctx)}</Fragment>)}
        </Box>
      )}
      {editing && c && (
        <CustomerDialog orgId={orgId} authHeaders={authHeaders} initial={c} people={data?.people} onClose={() => setEditing(false)}
          onSaved={async () => { setEditing(false); await reload(); }} />
      )}
      {contact !== null && c && (
        <ContactDialog orgId={orgId} authHeaders={authHeaders} customer={c} index={contact === 'new' ? null : contact} onClose={() => setContact(null)}
          onSaved={async () => { setContact(null); await reload(); }} />
      )}
    </Box>
  );
}
