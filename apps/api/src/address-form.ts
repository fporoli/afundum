import { sql } from 'drizzle-orm';
import { parseAddressForm, type AddressForm } from '@apensum/shared/addressForm';
import type { Db } from './db.service';

/** How an organization addresses its people (`settings.addressForm`; a club informal by default), for mails and documents. */
export async function orgAddressForm(db: Db, orgId: string): Promise<AddressForm> {
  const [row] = (await db.execute(sql`SELECT settings FROM organizations WHERE id = ${orgId}::uuid`)).rows as { settings: unknown }[];
  return parseAddressForm(row?.settings);
}

/**
 * Texts in the organization's form of address: where it is informal, the informal texts (those that differ; German
 * only so far) overlay the formal ones. Mails to the organization's own people go through this; what goes to
 * outsiders (customers, website visitors, a forwarded mail's recipient) stays formal.
 */
export function addressed<T extends object>(form: AddressForm, formal: T, informal?: Partial<T>): T {
  return form === 'informal' && informal ? { ...formal, ...informal } : formal;
}
