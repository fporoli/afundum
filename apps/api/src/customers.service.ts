import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { CustomerContact, CustomerNoteKind } from '@apensum/shared/customers';
import type { Db } from './db.service';
import { CUSTOMER_NOTE_KINDS, TIME_OF_DAY, parseCustomerTerm } from '@apensum/shared/customers';

/** The organization's term for its customers (organizations.settings.customers.term). */
export async function customerTerm(db: Db, orgId: string) {
  const rows = await db.execute(sql`SELECT settings->'customers'->'term' AS term FROM organizations WHERE id = ${orgId}::uuid`);
  return parseCustomerTerm((rows.rows[0] as { term?: unknown } | undefined)?.term);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An entry a module adds to a customer's history (`addNote`). */
export interface CustomerNoteInput {
  kind: CustomerNoteKind;
  /** The day it happened (YYYY-MM-DD, the organization's). */
  happenedOn: string;
  /** Its time of day (HH:MM, the organization's), e.g. when a mail went out; none: the day only. */
  happenedTime?: string | null;
  subject: string;
  body?: string | null;
  authorUserId: string | null;
}
const NOTE_KINDS = new Set<string>(CUSTOMER_NOTE_KINDS);

/** A customer as plugins read it (127). */
export interface CustomerRecord {
  id: string; name: string; street: string | null; houseNumber: string | null; zip: string | null; city: string | null; country: string;
  email: string | null; phone: string | null; language: string; active: boolean; contacts: CustomerContact[];
  /** 143: its number in the organization, category (customer, prospect, supplier, partner) and VAT number. */
  number: number | null; category: string; vatNumber: string | null;
  /** Its website (http or https), if known. */
  website: string | null;
}

/**
 * The organization's customers for plugins (the plugin contract), instead of their tables: the list, one, their
 * names, and what the organization calls them. Plugins keep their own data per customer by its id.
 */
@Injectable()
export class CustomersService {
  async list(db: Db, orgId: string, ids?: readonly string[]): Promise<CustomerRecord[]> {
    const only = ids ? sql`AND c.id = ANY(${`{${ids.filter((id) => UUID.test(id)).join(',')}}`}::uuid[])` : sql``;
    const [rows, contacts] = await Promise.all([
      db.execute(sql`SELECT c.id, c.name, c.street, c.house_number, c.zip, c.city, c.country, c.email, c.phone, c.language, c.active,
          c.number, c.category, c.vat_number, c.website
        FROM customers c WHERE c.organization_id = ${orgId}::uuid ${only} ORDER BY c.active DESC, lower(c.name)`),
      db.execute(sql`SELECT k.id, k.customer_id, k.name, k.role, k.email, k.phone FROM customer_contacts k
        WHERE k.organization_id = ${orgId}::uuid ORDER BY k.sort, lower(k.name)`),
    ]);
    const k = contacts.rows as { id: string; customer_id: string; name: string; role: string | null; email: string | null; phone: string | null }[];
    return (rows.rows as { id: string; name: string; street: string | null; house_number: string | null; zip: string | null; city: string | null; country: string; email: string | null; phone: string | null; language: string; active: boolean; number: number | null; category: string; vat_number: string | null; website: string | null }[])
      .map((c) => ({
        id: c.id, name: c.name, street: c.street, houseNumber: c.house_number, zip: c.zip, city: c.city, country: c.country,
        email: c.email, phone: c.phone, language: c.language, active: c.active,
        number: c.number == null ? null : Number(c.number), category: c.category, vatNumber: c.vat_number, website: c.website,
        contacts: k.filter((x) => x.customer_id === c.id).map((x) => ({ id: x.id, name: x.name, role: x.role, email: x.email, phone: x.phone })),
      }));
  }

  async get(db: Db, orgId: string, id: string): Promise<CustomerRecord | null> {
    if (!UUID.test(id)) return null;
    return (await this.list(db, orgId, [id]))[0] ?? null;
  }

  /**
   * Adds an entry to a customer's history (`customer_notes`) for a module, e.g. a mail it sent or a reply it received:
   * the module has checked the caller (or runs as a job) and gives the author (null: none). Only for a customer of the
   * organization; the subject is cut to 200 characters, the body to 5000. Answers the entry's id, or null.
   */
  async addNote(db: Db, orgId: string, customerId: string, note: CustomerNoteInput): Promise<string | null> {
    if (!UUID.test(customerId) || !UUID.test(orgId) || !NOTE_KINDS.has(note.kind) || !/^\d{4}-\d{2}-\d{2}$/.test(note.happenedOn)) return null;
    const subject = note.subject.replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!subject) return null;
    const body = note.body?.trim().slice(0, 5000) || null;
    const author = note.authorUserId && UUID.test(note.authorUserId) ? note.authorUserId : null;
    const time = note.happenedTime && TIME_OF_DAY.test(note.happenedTime) ? note.happenedTime : null;
    const rows = (await db.execute(sql`INSERT INTO customer_notes (organization_id, customer_id, kind, happened_on, happened_time, subject, body, author_user_id)
      SELECT ${orgId}::uuid, c.id, ${note.kind}, ${note.happenedOn}::date, ${time}::time, ${subject}, ${body}, ${author}::uuid
      FROM customers c WHERE c.id = ${customerId}::uuid AND c.organization_id = ${orgId}::uuid
      RETURNING id`)).rows as { id: string }[];
    return rows[0]?.id ?? null;
  }

  /** What the organization calls its customers (Kunde, Auftraggeber, Mandant). */
  term(db: Db, orgId: string) {
    return customerTerm(db, orgId);
  }
}
