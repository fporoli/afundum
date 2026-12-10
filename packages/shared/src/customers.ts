// Customers (127): whom an organization works for, with address and contact people; a project names its customer,
// the customer's reference (an authority's file number) and the contact it goes to ("z. H."), a subproject may have
// its own. What the organization calls them is its term (organizations.settings.customers.term): Kunde (`customer`),
// Auftraggeber (`client`) or Mandant (`principal`); a text that names them has a variant per term (`<key>.client`,
// `<key>.principal`, termKey). Used by the API, the web app and plugins (billing).
//
// Keep this file erasable TypeScript (no enums, no imports) so Node tests can load it directly.

export const CUSTOMER_TERMS = ['customer', 'client', 'principal'] as const;
export type CustomerTerm = (typeof CUSTOMER_TERMS)[number];

export function parseCustomerTerm(raw: unknown): CustomerTerm {
  return (CUSTOMER_TERMS as readonly unknown[]).includes(raw) ? (raw as CustomerTerm) : 'customer';
}

/** The text key for a term: its variant where the dictionary has one (`has`), else the key itself. */
export function termKey(key: string, term: CustomerTerm, has: (key: string) => boolean): string {
  if (term === 'customer') return key;
  const variant = `${key}.${term}`;
  return has(variant) ? variant : key;
}

export const CUSTOMER_LANGUAGES = ['de', 'fr', 'it', 'en'] as const;
export type CustomerLanguage = (typeof CUSTOMER_LANGUAGES)[number];

/** A customer's contact person: whom something goes to ("z. H."), with role, e-mail and phone. */
export interface CustomerContact { id: string | null; name: string; role: string | null; email: string | null; phone: string | null }

/** What a customer is to the organization (143): a customer, a prospect, a supplier or a partner. */
export const CUSTOMER_CATEGORIES = ['customer', 'prospect', 'supplier', 'partner'] as const;
export type CustomerCategory = (typeof CUSTOMER_CATEGORIES)[number];

/** A customer as the API takes and gives it (contacts in order). */
export interface CustomerInput {
  name: string; street: string | null; houseNumber: string | null; zip: string | null; city: string | null; country: string;
  email: string | null; phone: string | null; language: CustomerLanguage; active: boolean;
  /** 143: its category, website, VAT number (UID), commercial register number, whom of the organization it deals with, remarks. */
  category: CustomerCategory; website: string | null; vatNumber: string | null; registerNumber: string | null;
  ownerUserId: string | null; notes: string | null;
}

export const MAX_CONTACTS = 30;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COUNTRY = /^[A-Z]{2}$/;

const text = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const nullable = (v: unknown, max: number) => text(v, max) || null;

/** A customer from a request, or what is wrong with it. */
export function cleanCustomer(body: unknown): { ok: true; value: CustomerInput } | { ok: false; error: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const name = text(b.name, 70);
  if (!name) return { ok: false, error: 'customer-name-missing' };
  const country = text(b.country || 'CH', 10).toUpperCase();
  if (!COUNTRY.test(country)) return { ok: false, error: 'invalid-country' };
  const email = text(b.email, 200);
  if (email && !EMAIL.test(email)) return { ok: false, error: 'invalid-email' };
  const language = (CUSTOMER_LANGUAGES as readonly unknown[]).includes(b.language) ? (b.language as CustomerLanguage) : 'de';
  const category = b.category === undefined || b.category === null || b.category === '' ? 'customer' : b.category;
  if (!(CUSTOMER_CATEGORIES as readonly unknown[]).includes(category)) return { ok: false, error: 'invalid-category' };
  const website = cleanWebsite(b.website);
  if (website === false) return { ok: false, error: 'invalid-website' };
  const owner = b.ownerUserId === undefined || b.ownerUserId === null || b.ownerUserId === '' ? null : b.ownerUserId;
  if (owner !== null && (typeof owner !== 'string' || !ID.test(owner))) return { ok: false, error: 'unknown-user' };
  return {
    ok: true,
    value: {
      name, street: nullable(b.street, 70), houseNumber: nullable(b.houseNumber, 16), zip: nullable(b.zip, 16), city: nullable(b.city, 35),
      country, email: email || null, phone: nullable(b.phone, 40), language, active: b.active !== false,
      category: category as CustomerCategory, website, vatNumber: nullable(b.vatNumber, 40), registerNumber: nullable(b.registerNumber, 40),
      ownerUserId: owner as string | null, notes: nullable(b.notes, 2000),
    },
  };
}

/** A website as typed: `https://` added when missing; only http(s); empty = none, false = not a web address. */
export function cleanWebsite(raw: unknown): string | null | false {
  const t = text(raw, 200);
  if (!t) return null;
  const withScheme = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  return /^https?:\/\/[^\s/$.?#][^\s]*\.[^\s]{2,}$/i.test(withScheme) && !/[<>"']/.test(withScheme) ? withScheme : false;
}

/** What a history entry of a customer is (143). */
export const CUSTOMER_NOTE_KINDS = ['note', 'call', 'meeting', 'mail', 'chat'] as const;
export type CustomerNoteKind = (typeof CUSTOMER_NOTE_KINDS)[number];

export interface CustomerNoteInput { kind: CustomerNoteKind; happenedOn: string; happenedTime: string | null; subject: string; body: string | null; projectId: string | null }

/** A time of day as the history keeps it (HH:MM, 00:00–23:59). */
export const TIME_OF_DAY = /^([01]\d|2[0-3]):[0-5]\d$/;

/** A history entry from a request (`today`: the day it defaults to), or what is wrong with it. */
export function cleanCustomerNote(body: unknown, today: string): { ok: true; value: CustomerNoteInput } | { ok: false; error: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const kind = b.kind === undefined ? 'note' : b.kind;
  if (!(CUSTOMER_NOTE_KINDS as readonly unknown[]).includes(kind)) return { ok: false, error: 'invalid-note-kind' };
  const subject = text(b.subject, 200);
  if (!subject) return { ok: false, error: 'note-subject-missing' };
  const day = b.happenedOn === undefined || b.happenedOn === '' || b.happenedOn === null ? today : b.happenedOn;
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) return { ok: false, error: 'invalid-date' };
  const time = b.happenedTime === undefined || b.happenedTime === null || b.happenedTime === '' ? null : b.happenedTime;
  if (time !== null && (typeof time !== 'string' || !TIME_OF_DAY.test(time))) return { ok: false, error: 'invalid-time' };
  const project = b.projectId === undefined || b.projectId === null || b.projectId === '' ? null : b.projectId;
  if (project !== null && (typeof project !== 'string' || !ID.test(project))) return { ok: false, error: 'unknown-project' };
  const longText = typeof b.body === 'string' ? b.body.trim().slice(0, 5000) : '';
  return { ok: true, value: { kind: kind as CustomerNoteKind, happenedOn: day, happenedTime: time as string | null, subject, body: longText || null, projectId: project as string | null } };
}

/** A customer's contacts from a request (the complete list, in order; an `id` keeps that contact), or what is wrong. */
export function cleanContacts(raw: unknown): { ok: true; value: CustomerContact[] } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: [] };
  if (!Array.isArray(raw) || raw.length > MAX_CONTACTS) return { ok: false, error: 'invalid-contacts' };
  const out: CustomerContact[] = [];
  for (const c of raw) {
    const r = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
    const name = text(r.name, 70);
    if (!name) return { ok: false, error: 'contact-name-missing' };
    const email = text(r.email, 200);
    if (email && !EMAIL.test(email)) return { ok: false, error: 'invalid-email' };
    const id = typeof r.id === 'string' && ID.test(r.id) ? r.id : null;
    out.push({ id, name, role: text(r.role, 70) || null, email: email || null, phone: text(r.phone, 40) || null });
  }
  if (new Set(out.map((c) => c.id).filter(Boolean)).size !== out.filter((c) => c.id).length) return { ok: false, error: 'invalid-contacts' };
  return { ok: true, value: out };
}

/** A reference (an authority's file number) from a request: trimmed, at most 70 characters; empty = none. */
export const cleanReference = (v: unknown): string | null => text(v, 70) || null;

/**
 * What goes to a customer for a project or subproject ("Ihre Referenz", "z. H."): the subproject's where it has them,
 * else its project's.
 */
export function addressee(
  project: { reference: string | null; contactName: string | null } | null,
  subproject: { reference: string | null; contactName: string | null } | null,
): { theirReference: string | null; attention: string | null } {
  return {
    theirReference: subproject?.reference ?? project?.reference ?? null,
    attention: subproject?.contactName ?? project?.contactName ?? null,
  };
}
