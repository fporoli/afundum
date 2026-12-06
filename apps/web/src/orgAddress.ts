// The organization's form of address (@apensum/shared/addressForm: organizations.settings.addressForm, formal or
// informal; a club informal by default). App.tsx loads it with the kind when the organization changes (orgKind.ts);
// the Organization settings set it; a public page of a plugin sets what its endpoint says. `t()` (i18n.tsx) reads a
// key's informal text from `INFORMAL` first while it is informal.
import { useSyncExternalStore } from 'react';
import type { AddressForm } from '@apensum/shared/addressForm';

let form: AddressForm = 'formal';
const listeners = new Set<() => void>();

export function setAddressForm(next: AddressForm) {
  if (next === form) return;
  form = next;
  for (const l of listeners) l();
}

export function getAddressForm(): AddressForm {
  return form;
}

export function useAddressForm(): AddressForm {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => form);
}
