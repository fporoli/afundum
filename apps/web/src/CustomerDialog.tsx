import { useState } from 'react';
import {
  Alert, Box, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, MenuItem, TextField, Tooltip, Typography,
} from '@mui/material';
import { CUSTOMER_CATEGORIES, CUSTOMER_LANGUAGES, type CustomerContact } from '@apensum/shared/customers';
import { Button } from './Button';
import { DeleteIcon } from './icons';
import { apiRequest } from './apiRequest';
import { RecordHistoryButton } from './RecordHistory';
import { useTermT } from './customerTerm';
import { formatPlace } from './localeFormat';
import { PlaceField } from './PlaceField';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

/** A customer as the API gives it (customers.controller.ts). */
export interface Customer {
  id: string; name: string; street: string | null; houseNumber: string | null; zip: string | null; city: string | null; country: string;
  email: string | null; phone: string | null; language: string; active: boolean; contacts: CustomerContact[];
  /** 143: its number (given on creation), category, website, VAT and register number, whom it deals with, remarks. */
  number?: number | null; category?: string; website?: string | null; vatNumber?: string | null; registerNumber?: string | null;
  ownerUserId?: string | null; ownerName?: string | null; notes?: string | null;
}

export type CustomerDraft = Omit<Customer, 'id'> & { id?: string };

/** A member of the organization a customer may deal with. */
export interface CustomerPerson { id: string; name: string }

/** A new customer; without a country the dialog starts with the organization's. */
export const EMPTY_CUSTOMER: CustomerDraft = {
  name: '', street: '', houseNumber: '', zip: '', city: '', country: '', email: '', phone: '', language: 'de', active: true, contacts: [],
  category: 'customer', website: '', vatNumber: '', registerNumber: '', ownerUserId: null, notes: '',
};

/** The text for a customers API error (`customers.error.<code>`), else the generic one. */
export function customerErrorText(t: (key: string) => string, code: string): string {
  const key = `customers.error.${code}`;
  const text = t(key);
  return text === key ? t('customers.error.generic') : text;
}

/**
 * A customer (Kunde, Auftraggeber or Mandant, as the organization calls them): its category, address, e-mail, phone,
 * website, VAT and commercial register number, the language of what goes to it, whom of the organization it deals with
 * (`people`, when given), remarks, and its contact people ("z. H."). The Customers page and the project dialog's "New…".
 */
export function CustomerDialog({ orgId, authHeaders, initial, people, onClose, onSaved }: {
  orgId: string;
  authHeaders: () => Promise<Record<string, string>>;
  initial: CustomerDraft;
  /** Whom it may deal with (the organization's members); without them the field is not shown. */
  people?: CustomerPerson[];
  onClose: () => void;
  onSaved: (customer: Customer) => void | Promise<void>;
}) {
  const t = useTermT();
  const [edit, setEdit] = useState<CustomerDraft>(() => ({ ...initial, country: initial.country || formatPlace().country }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    const r = await apiRequest<{ ok?: boolean; error?: string; customer: Customer }>(
      `${API}/organizations/${orgId}/customers${edit.id ? `/${edit.id}` : ''}`,
      { method: edit.id ? 'PUT' : 'POST', body: edit, headers: await authHeaders() },
    );
    setBusy(false);
    if (!r.ok) { setError(customerErrorText(t, r.error)); return; }
    await onSaved(r.data.customer);
  }

  const field = (k: keyof CustomerDraft, label: string, extra: Record<string, unknown> = {}) => (
    <TextField size="small" label={label} value={edit[k] == null ? '' : String(edit[k])}
      onChange={(e) => setEdit((p) => ({ ...p, [k]: e.target.value }))} {...extra} />
  );
  const setContact = (i: number, patch: Partial<CustomerContact>) => setEdit((p) => ({ ...p, contacts: p.contacts.map((c, j) => (j === i ? { ...c, ...patch } : c)) }));

  return (
    <Dialog open onClose={() => !busy && onClose()} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Box component="span" sx={{ flex: 1 }}>{edit.id ? t('customers.edit') : t('customers.add')}</Box>
        {edit.id && (
          <RecordHistoryButton orgId={orgId} authHeaders={authHeaders} table="customers" id={edit.id} title={initial.name} labels={{
            name: t('customers.name'), number: t('customers.number'), category: t('customers.category'), street: t('customers.street'),
            house_number: t('customers.houseNumber'), zip: t('customers.zip'), city: t('customers.city'), country: t('customers.country'),
            email: t('customers.email'), phone: t('customers.phone'), website: t('customers.website'), language: t('customers.language'),
            vat_number: t('customers.vatNumber'), register_number: t('customers.registerNumber'), owner_user_id: t('customers.owner'),
            active: t('customers.active'), notes: t('customers.notes'), contacts: t('customers.contacts'),
          }} format={{
            category: (v) => t(`customers.category.${String(v)}`),
            language: (v) => t(`customers.language.${String(v)}`),
          }} />
        )}
      </DialogTitle>
      <DialogContent sx={{ display: 'grid', gap: 2, pt: '8px !important' }}>
        {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '2fr 1fr' } }}>
          {field('name', t('customers.name'), { required: true, autoFocus: true, inputProps: { maxLength: 70 } })}
          <TextField select size="small" label={t('customers.category')} value={edit.category ?? 'customer'}
            onChange={(e) => setEdit((p) => ({ ...p, category: e.target.value }))}>
            {CUSTOMER_CATEGORIES.map((c) => <MenuItem key={c} value={c}>{t(`customers.category.${c}`)}</MenuItem>)}
          </TextField>
        </Box>
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: '3fr 1fr' }}>
          {field('street', t('customers.street'))}
          {field('houseNumber', t('customers.houseNumber'))}
        </Box>
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: '1fr 2fr 1fr' }}>
          {(['zip', 'city'] as const).map((part) => (
            <PlaceField key={part} part={part} size="small" label={t(`customers.${part}`)} zip={edit.zip ?? ''} city={edit.city ?? ''} country={edit.country}
              onChange={(patch) => setEdit((p) => ({ ...p, ...patch }))} />
          ))}
          {field('country', t('customers.country'), { inputProps: { maxLength: 2 } })}
        </Box>
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: '1fr 1fr' }}>
          {field('email', t('customers.email'))}
          {field('phone', t('customers.phone'))}
        </Box>
        {field('website', t('customers.website'), { inputProps: { maxLength: 200 }, placeholder: 'www.example.ch' })}
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: '1fr 1fr' }}>
          {field('vatNumber', t('customers.vatNumber'), { inputProps: { maxLength: 40 }, placeholder: 'CHE-123.456.789 MWST' })}
          {field('registerNumber', t('customers.registerNumber'), { inputProps: { maxLength: 40 }, placeholder: 'CHE-123.456.789' })}
        </Box>
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: '1fr 1fr' }}>
          <TextField select size="small" label={t('customers.language')} value={edit.language}
            onChange={(e) => setEdit((p) => ({ ...p, language: e.target.value }))}>
            {CUSTOMER_LANGUAGES.map((l) => <MenuItem key={l} value={l}>{t(`customers.language.${l}`)}</MenuItem>)}
          </TextField>
          {people && (
            <TextField select size="small" label={t('customers.owner')} value={edit.ownerUserId ?? ''} helperText={t('customers.ownerHint')}
              onChange={(e) => setEdit((p) => ({ ...p, ownerUserId: e.target.value || null }))}>
              <MenuItem value="">{t('customers.ownerNone')}</MenuItem>
              {people.map((m) => <MenuItem key={m.id} value={m.id}>{m.name}</MenuItem>)}
            </TextField>
          )}
        </Box>

        <Box sx={{ display: 'grid', gap: 1 }}>
          <Typography variant="subtitle2">{t('customers.contacts')}</Typography>
          {edit.contacts.length === 0 && <Typography variant="body2" color="text.secondary">{t('customers.noContacts')}</Typography>}
          {edit.contacts.map((c, i) => (
            <Box key={c.id ?? `new-${i}`} sx={{ display: 'grid', gap: 1, gridTemplateColumns: { xs: '1fr', sm: '1.3fr 1fr 1.3fr 1fr auto' }, alignItems: 'center' }}>
              <TextField size="small" label={t('customers.contactName')} value={c.name} required onChange={(e) => setContact(i, { name: e.target.value })} />
              <TextField size="small" label={t('customers.contactRole')} value={c.role ?? ''} onChange={(e) => setContact(i, { role: e.target.value })} />
              <TextField size="small" label={t('customers.email')} value={c.email ?? ''} onChange={(e) => setContact(i, { email: e.target.value })} />
              <TextField size="small" label={t('customers.phone')} value={c.phone ?? ''} onChange={(e) => setContact(i, { phone: e.target.value })} />
              <Tooltip title={t('customers.removeContact')}>
                <IconButton size="small" aria-label={t('customers.removeContact')} onClick={() => setEdit((p) => ({ ...p, contacts: p.contacts.filter((_, j) => j !== i) }))}>
                  <DeleteIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </Box>
          ))}
          <Box>
            <Button size="small" onClick={() => setEdit((p) => ({ ...p, contacts: [...p.contacts, { id: null, name: '', role: null, email: null, phone: null }] }))}>
              {t('customers.addContact')}
            </Button>
          </Box>
        </Box>

        {field('notes', t('customers.notes'), { multiline: true, minRows: 2, maxRows: 8, inputProps: { maxLength: 2000 } })}
        <FormControlLabel control={<Checkbox checked={edit.active} onChange={(e) => setEdit((p) => ({ ...p, active: e.target.checked }))} />} label={t('customers.active')} />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
        <Button variant="contained" onClick={() => void save()} disabled={busy || !edit.name.trim() || edit.contacts.some((c) => !c.name.trim())}>{t('common.save')}</Button>
      </DialogActions>
    </Dialog>
  );
}

/** The organization's customers (for whoever may see or pick them), whether the caller may edit them, and whom they may deal with. */
export async function loadCustomers(orgId: string, authHeaders: () => Promise<Record<string, string>>):
  Promise<{ ok: true; customers: Customer[]; editable: boolean; overview: boolean; people: CustomerPerson[] } | { ok: false; error: string }> {
  const r = await apiRequest<{ customers?: Customer[]; editable?: boolean; overview?: boolean; people?: CustomerPerson[] }>(`${API}/organizations/${orgId}/customers`, { headers: await authHeaders() });
  return r.ok ? { ok: true, customers: r.data.customers ?? [], editable: r.data.editable === true, overview: r.data.overview === true, people: r.data.people ?? [] } : r;
}


/**
 * One contact person of a customer, added or changed on its own (the overview's contact card): name, role, e-mail and
 * phone; removing it there too. It saves the customer with its contacts changed, as the customer dialog does.
 */
export function ContactDialog({ orgId, authHeaders, customer, index, onClose, onSaved }: {
  orgId: string;
  authHeaders: () => Promise<Record<string, string>>;
  customer: Customer;
  /** The contact to change; null adds one. */
  index: number | null;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const t = useTermT();
  const [k, setK] = useState<CustomerContact>(index === null ? { id: null, name: '', role: null, email: null, phone: null } : customer.contacts[index]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(remove: boolean) {
    setBusy(true);
    setError(null);
    const contacts = remove ? customer.contacts.filter((_, j) => j !== index)
      : index === null ? [...customer.contacts, k] : customer.contacts.map((c, j) => (j === index ? k : c));
    const r = await apiRequest(`${API}/organizations/${orgId}/customers/${customer.id}`, { method: 'PUT', body: { ...customer, contacts }, headers: await authHeaders() });
    setBusy(false);
    if (!r.ok) { setError(customerErrorText(t, r.error)); return; }
    await onSaved();
  }

  const set = (patch: Partial<CustomerContact>) => setK((x) => ({ ...x, ...patch }));
  return (
    <Dialog open onClose={() => !busy && onClose()} maxWidth="xs" fullWidth>
      <DialogTitle>{index === null ? t('customers.addContact') : t('customers.editContact')}</DialogTitle>
      <DialogContent sx={{ display: 'grid', gap: 2, pt: '8px !important' }}>
        {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
        <TextField size="small" autoFocus required label={t('customers.contactName')} value={k.name} onChange={(e) => set({ name: e.target.value })} />
        <TextField size="small" label={t('customers.contactRole')} value={k.role ?? ''} onChange={(e) => set({ role: e.target.value })} />
        <TextField size="small" type="email" label={t('customers.email')} value={k.email ?? ''} onChange={(e) => set({ email: e.target.value })} />
        <TextField size="small" label={t('customers.phone')} value={k.phone ?? ''} onChange={(e) => set({ phone: e.target.value })} />
      </DialogContent>
      <DialogActions>
        {index !== null && <Button color="error" onClick={() => void save(true)} disabled={busy}>{t('customers.removeContact')}</Button>}
        <Box sx={{ flex: 1 }} />
        <Button onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
        <Button variant="contained" onClick={() => void save(false)} disabled={busy || !k.name.trim()}>{t('common.save')}</Button>
      </DialogActions>
    </Dialog>
  );
}
