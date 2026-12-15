import { Body, Controller, Delete, Get, Param, Post, Put, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { sql } from 'drizzle-orm';
import { cleanContacts, cleanCustomer, cleanCustomerNote, CUSTOMER_FILE_COLUMNS, CUSTOMER_LANGUAGES, CUSTOMER_TERMS, MAX_CUSTOMER_IMPORT, type CustomerContact, type CustomerInput } from '@apensum/shared/customers';
import { callerUserId, can, isOrgMember, listableUserIds } from './access';
import { AuditService } from './audit.service';
import { monthRange, splitCustomerTimes, validMonth, type CustomerTimeRow } from './customer-times';
import { DocumentsService, MAX_DOCUMENT_BYTES } from './documents.service';
import { DbService, runInOrg, type Db } from './db.service';
import type { AuthenticatedRequest } from './jwt.guard';
import { VersionsService } from './versions.service';
import { customerTerm } from './customers.service';
import { sqlOrgZone, sqlToday, todayIn } from './clock';
import { orgTimeZone } from './country';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface CustomerRow {
  id: string; name: string; street: string | null; house_number: string | null; zip: string | null; city: string | null;
  country: string; email: string | null; phone: string | null; language: string; active: boolean;
  number: number | null; category: string; website: string | null; vat_number: string | null; register_number: string | null;
  owner_user_id: string | null; owner_name: string | null; notes: string | null;
}

/** A customer's columns as `CustomerRow` reads them (`c` the customers table, its owner's name joined). */
const CUSTOMER_COLUMNS = sql`c.id, c.name, c.street, c.house_number, c.zip, c.city, c.country, c.email, c.phone, c.language, c.active,
  c.number, c.category, c.website, c.vat_number, c.register_number, c.owner_user_id, COALESCE(o.display_name, o.email::text) AS owner_name, c.notes`;
const CUSTOMER_FROM = sql`customers c LEFT JOIN users o ON o.id = c.owner_user_id`;

interface NoteRow {
  id: string; customer_id: string; project_id: string | null; project_name: string | null; kind: string; happened_on: string; happened_time: string | null;
  subject: string; body: string | null; author_user_id: string | null; author_name: string | null;
}

interface ContactRow { id: string; customer_id: string; name: string; role: string | null; email: string | null; phone: string | null }

/** A contact of another customer in a request: the transaction is rolled back. */
class ContactError extends Error {}

export function customerJson(c: CustomerRow, contacts: ContactRow[] = []) {
  return {
    id: c.id, name: c.name, street: c.street, houseNumber: c.house_number, zip: c.zip, city: c.city, country: c.country,
    email: c.email, phone: c.phone, language: c.language, active: c.active,
    number: c.number, category: c.category, website: c.website, vatNumber: c.vat_number, registerNumber: c.register_number,
    ownerUserId: c.owner_user_id, ownerName: c.owner_name, notes: c.notes,
    contacts: contacts.filter((k) => k.customer_id === c.id).map((k) => ({ id: k.id, name: k.name, role: k.role, email: k.email, phone: k.phone })),
  };
}


/**
 * Customers (127, docs/dev/FEATURES.md): whom the organization works for, with address and contact people, and what it
 * calls them (its term). `nav.customers` sees and edits them; whoever edits projects (`nav.management`) sees them too,
 * to pick a project's customer. A plugin (billing) reads them directly and keeps its own data per customer.
 */
@Controller('organizations/:orgId')
export class CustomersController {
  constructor(
    private readonly dbService: DbService,
    private readonly versions: VersionsService,
    private readonly documents: DocumentsService,
    private readonly audit: AuditService,
  ) {}

  /** The database and the caller when they may `see` (or pick) or `edit` customers; null otherwise. */
  private async checkCustomerAccess(db: Db, orgId: string, req: AuthenticatedRequest, action: 'see' | 'edit'): Promise<string | null> {
    if (!UUID.test(orgId)) return null;
    const userId = req.user ? await callerUserId(db, req.user) : null;
    if (!userId) return null;
    const allowed = action === 'edit'
      ? await can(db, orgId, userId, 'nav.customers', 'edit')
      : (await can(db, orgId, userId, 'nav.customers', 'see')) || (await can(db, orgId, userId, 'nav.management', 'edit'));
    return allowed ? userId : null;
  }

  private async access(orgId: string, req: AuthenticatedRequest, action: 'see' | 'edit'): Promise<{ db: Db; userId: string } | null> {
    const db = this.dbService.getDb();
    if (!db) return null;
    const userId = await this.checkCustomerAccess(db, orgId, req, action);
    return userId ? { db, userId } : null;
  }

  private async contactsOf(db: Db, orgId: string, customerId?: string): Promise<ContactRow[]> {
    const one = customerId ? sql`AND customer_id = ${customerId}::uuid` : sql``;
    return (await db.execute(sql`SELECT id, customer_id, name, role, email, phone FROM customer_contacts
      WHERE organization_id = ${orgId}::uuid ${one} ORDER BY sort, lower(name)`)).rows as unknown as ContactRow[];
  }

  /** A customer's contacts as the request lists them: those left out go, an `id` keeps one (of this customer only). */
  private async saveContacts(db: Db, orgId: string, customerId: string, contacts: CustomerContact[]): Promise<string | null> {
    const existing = await this.contactsOf(db, orgId, customerId);
    if (contacts.some((c) => c.id && !existing.some((e) => e.id === c.id))) return 'unknown-contact';
    const keep = new Set(contacts.map((c) => c.id).filter(Boolean));
    for (const e of existing) if (!keep.has(e.id)) await db.execute(sql`DELETE FROM customer_contacts WHERE id = ${e.id}::uuid`);
    let sort = 0;
    for (const c of contacts) {
      if (c.id) {
        await db.execute(sql`UPDATE customer_contacts SET name = ${c.name}, role = ${c.role}, email = ${c.email}, phone = ${c.phone}, sort = ${sort++}
          WHERE id = ${c.id}::uuid AND customer_id = ${customerId}::uuid`);
      } else {
        await db.execute(sql`INSERT INTO customer_contacts (organization_id, customer_id, name, role, email, phone, sort)
          VALUES (${orgId}::uuid, ${customerId}::uuid, ${c.name}, ${c.role}, ${c.email}, ${c.phone}, ${sort++})`);
      }
    }
    return null;
  }

  @Get('customers')
  async list(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    if (!UUID.test(orgId)) return { ok: true, customers: [], term: 'customer', editable: false };
    return (await runInOrg(this.dbService, orgId, async (tx) => {
      const userId = await this.checkCustomerAccess(tx, orgId, req, 'see');
      if (!userId) return { ok: true, customers: [], term: 'customer', editable: false };
      const [rows, contacts, term] = await Promise.all([
        tx.execute(sql`SELECT ${CUSTOMER_COLUMNS} FROM ${CUSTOMER_FROM} WHERE c.organization_id = ${orgId}::uuid ORDER BY c.active DESC, lower(c.name)`),
        this.contactsOf(tx, orgId),
        customerTerm(tx, orgId),
      ]);
      const editable = await can(tx, orgId, userId, 'nav.customers', 'edit');
      return {
        ok: true, term, editable,
        // Whom of the organization a customer may deal with (its active members), for whoever edits customers.
        people: editable ? await this.people(tx, orgId) : [],
        // Whether a customer's overview opens (not for whoever only picks customers for projects).
        overview: await can(tx, orgId, userId, 'nav.customers', 'see'),
        customers: (rows.rows as unknown as CustomerRow[]).map((c) => customerJson(c, contacts)),
      };
    })) ?? { ok: true, customers: [], term: 'customer', editable: false };
  }

  @Post('customers')
  async create(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest, @Body() body: unknown) {
    if (!UUID.test(orgId)) return { ok: false, error: 'forbidden' };
    const result = await runInOrg(this.dbService, orgId, async (tx) => {
      const userId = await this.checkCustomerAccess(tx, orgId, req, 'edit');
      if (!userId) return { ok: false as const, error: 'forbidden' };
      const c = cleanCustomer(body);
      if (!c.ok) return c;
      const contacts = cleanContacts((body as { contacts?: unknown } | null)?.contacts);
      if (!contacts.ok) return contacts;
      const v: CustomerInput = c.value;
      if (v.ownerUserId && !(await isOrgMember(tx, orgId, v.ownerUserId))) return { ok: false as const, error: 'unknown-user' };
      // The next free number of the organization (one at a time).
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`customer-number:${orgId}`}))`);
      const rows = await tx.execute(sql`
        INSERT INTO customers (organization_id, name, street, house_number, zip, city, country, email, phone, language, active,
          number, category, website, vat_number, register_number, owner_user_id, notes)
        VALUES (${orgId}::uuid, ${v.name}, ${v.street}, ${v.houseNumber}, ${v.zip}, ${v.city}, ${v.country}, ${v.email}, ${v.phone}, ${v.language}, ${v.active},
          (SELECT COALESCE(max(number), 0) + 1 FROM customers WHERE organization_id = ${orgId}::uuid),
          ${v.category}, ${v.website}, ${v.vatNumber}, ${v.registerNumber}, ${v.ownerUserId}, ${v.notes})
        RETURNING id`);
      const id = (rows.rows[0] as { id: string }).id;
      await this.saveContacts(tx, orgId, id, contacts.value.map((k) => ({ ...k, id: null })));
      const row = (await this.customerRow(tx, orgId, id))!;
      return { ok: true as const, userId, row, savedContacts: await this.contactsOf(tx, orgId, row.id), contactCount: contacts.value.length };
    });
    if (!result) return { ok: false, error: 'forbidden' };
    if (!result.ok) return result;
    void this.versions.record('customers', result.row.id, 'insert', result.userId, { ...result.row, contacts: result.contactCount }).catch(() => {});
    return { ok: true, customer: customerJson(result.row, result.savedContacts) };
  }

  @Put('customers/:id')
  async update(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest, @Body() body: unknown) {
    if (!UUID.test(orgId)) return { ok: false, error: 'forbidden' };
    if (!UUID.test(id)) return { ok: false, error: 'not-found' };
    const result = await runInOrg(this.dbService, orgId, async (tx) => {
      const userId = await this.checkCustomerAccess(tx, orgId, req, 'edit');
      if (!userId) return { ok: false as const, error: 'forbidden' };
      const c = cleanCustomer(body);
      if (!c.ok) return c;
      // Contacts only when the request lists them (else they stay as they are).
      const raw = (body as { contacts?: unknown } | null)?.contacts;
      const contacts = raw === undefined ? null : cleanContacts(raw);
      if (contacts && !contacts.ok) return contacts;
      const v = c.value;
      if (v.ownerUserId && !(await isOrgMember(tx, orgId, v.ownerUserId))) return { ok: false as const, error: 'unknown-user' };
      const rows = await tx.execute(sql`
        UPDATE customers SET name = ${v.name}, street = ${v.street}, house_number = ${v.houseNumber}, zip = ${v.zip}, city = ${v.city},
          country = ${v.country}, email = ${v.email}, phone = ${v.phone}, language = ${v.language}, active = ${v.active},
          category = ${v.category}, website = ${v.website}, vat_number = ${v.vatNumber}, register_number = ${v.registerNumber},
          owner_user_id = ${v.ownerUserId}, notes = ${v.notes}
        WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid
        RETURNING id`);
      if (!rows.rows.length) return { ok: false as const, error: 'not-found' };
      if (contacts?.ok) {
        const bad = await this.saveContacts(tx, orgId, id, contacts.value);
        if (bad) throw new ContactError(bad);
      }
      const row = (await this.customerRow(tx, orgId, id))!;
      return { ok: true as const, userId, row, savedContacts: await this.contactsOf(tx, orgId, id), contactCount: contacts?.ok ? contacts.value.length : undefined };
    }).catch((e) => { if (e instanceof ContactError) return { ok: false as const, error: e.message }; throw e; });
    if (!result) return { ok: false, error: 'forbidden' };
    if (!result.ok) return result;
    void this.versions.record('customers', id, 'update', result.userId, { ...result.row, ...(result.contactCount !== undefined ? { contacts: result.contactCount } : {}) }).catch(() => {});
    return { ok: true, customer: customerJson(result.row, result.savedContacts) };
  }

  /**
   * Imports customers from a file's records (`readCustomerRecords`, docs/dev/FEATURES.md "Customers"): a record whose
   * number is a customer's changes that customer, one without a number changes the only customer of that name (any
   * case), the others are new (with the file's number when it is free, else the next one); only the file's columns
   * change, contacts and the person in charge stay. Every row is checked; `dryRun` answers what would happen and the
   * refused rows (`ok: true`, so they reach the page), else all are written in one transaction or none (`import-rows`).
   */
  @Post('customers/import')
  async importCustomers(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest, @Body() body: { records?: unknown; dryRun?: unknown } | null) {
    if (!UUID.test(orgId)) return { ok: false, error: 'forbidden' };
    const records = Array.isArray(body?.records) ? (body.records as unknown[]) : null;
    if (!records?.length) return { ok: false, error: 'import-empty' };
    if (records.length > MAX_CUSTOMER_IMPORT) return { ok: false, error: 'import-too-many' };
    const dryRun = body?.dryRun === true;
    const result = await runInOrg(this.dbService, orgId, async (tx) => {
      const userId = await this.checkCustomerAccess(tx, orgId, req, 'edit');
      if (!userId) return { ok: false as const, error: 'forbidden' };
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`customer-number:${orgId}`}))`);
      const existing = (await tx.execute(sql`SELECT ${CUSTOMER_COLUMNS} FROM ${CUSTOMER_FROM} WHERE c.organization_id = ${orgId}::uuid`)).rows as unknown as CustomerRow[];
      const byNumber = new Map(existing.filter((c) => c.number !== null).map((c) => [Number(c.number), c]));
      const errors: { row: number; error: string; column?: string }[] = [];
      const plans: { id: string | null; number: number | null; value: CustomerInput; before: CustomerRow | null }[] = [];
      const seenIds = new Set<string>();
      const seenNumbers = new Set<number>();
      for (const raw of records) {
        const r = (raw && typeof raw === 'object' ? raw : {}) as { row?: unknown; values?: unknown };
        const row = typeof r.row === 'number' ? r.row : 0;
        const v = (r.values && typeof r.values === 'object' ? r.values : {}) as Record<string, unknown>;
        let number: number | null = null;
        if (v.number !== undefined && v.number !== null && v.number !== '') {
          if (typeof v.number !== 'number' || !Number.isInteger(v.number) || v.number < 1 || v.number > 999_999_999) { errors.push({ row, error: 'invalid-number', column: 'number' }); continue; }
          number = v.number;
        }
        let before: CustomerRow | null = number !== null ? byNumber.get(number) ?? null : null;
        if (number === null && typeof v.name === 'string') {
          const same = existing.filter((c) => c.name.trim().toLowerCase() === (v.name as string).trim().toLowerCase());
          if (same.length > 1) { errors.push({ row, error: 'customer-ambiguous', column: 'name' }); continue; }
          before = same[0] ?? null;
        }
        if (before && seenIds.has(before.id)) { errors.push({ row, error: 'duplicate-row', column: number !== null ? 'number' : 'name' }); continue; }
        if (!before && number !== null && seenNumbers.has(number)) { errors.push({ row, error: 'duplicate-row', column: 'number' }); continue; }
        if (v.language !== undefined && !(CUSTOMER_LANGUAGES as readonly unknown[]).includes(v.language)) { errors.push({ row, error: 'invalid-language', column: 'language' }); continue; }
        if (v.active !== undefined && typeof v.active !== 'boolean') { errors.push({ row, error: 'invalid-active', column: 'active' }); continue; }
        const merged = {
          ...(before ? customerJson(before) : {}),
          ...Object.fromEntries(CUSTOMER_FILE_COLUMNS.filter((c) => c.key !== 'number' && v[c.key] !== undefined).map((c) => [c.key, v[c.key]])),
        };
        const c = cleanCustomer(merged);
        if (!c.ok) {
          const column = { 'customer-name-missing': 'name', 'invalid-country': 'country', 'invalid-email': 'email', 'invalid-category': 'category', 'invalid-website': 'website' }[c.error];
          errors.push({ row, error: c.error, ...(column ? { column } : {}) });
          continue;
        }
        if (before) seenIds.add(before.id);
        if (number !== null) seenNumbers.add(number);
        plans.push({ id: before?.id ?? null, number: before ? null : number, value: c.value, before });
      }
      const created = plans.filter((p) => !p.id).length;
      const updated = plans.length - created;
      if (dryRun) return { ok: true as const, dryRun: true, created, updated, refused: errors.length, rows: errors.slice(0, 50) };
      if (errors.length) return { ok: false as const, error: 'import-rows' };
      const written: { id: string; action: 'insert' | 'update' }[] = [];
      for (const p of plans) {
        const v = p.value;
        if (p.id) {
          await tx.execute(sql`
            UPDATE customers SET name = ${v.name}, street = ${v.street}, house_number = ${v.houseNumber}, zip = ${v.zip}, city = ${v.city},
              country = ${v.country}, email = ${v.email}, phone = ${v.phone}, language = ${v.language}, active = ${v.active},
              category = ${v.category}, website = ${v.website}, vat_number = ${v.vatNumber}, register_number = ${v.registerNumber}, notes = ${v.notes}
            WHERE id = ${p.id}::uuid AND organization_id = ${orgId}::uuid`);
          written.push({ id: p.id, action: 'update' });
        } else {
          const number = p.number !== null ? sql`${p.number}` : sql`(SELECT COALESCE(max(number), 0) + 1 FROM customers WHERE organization_id = ${orgId}::uuid)`;
          const rows = await tx.execute(sql`
            INSERT INTO customers (organization_id, name, street, house_number, zip, city, country, email, phone, language, active,
              number, category, website, vat_number, register_number, notes)
            VALUES (${orgId}::uuid, ${v.name}, ${v.street}, ${v.houseNumber}, ${v.zip}, ${v.city}, ${v.country}, ${v.email}, ${v.phone}, ${v.language}, ${v.active},
              ${number}, ${v.category}, ${v.website}, ${v.vatNumber}, ${v.registerNumber}, ${v.notes})
            RETURNING id`);
          written.push({ id: (rows.rows[0] as { id: string }).id, action: 'insert' });
        }
      }
      const after = new Map(((await tx.execute(sql`SELECT ${CUSTOMER_COLUMNS} FROM ${CUSTOMER_FROM} WHERE c.organization_id = ${orgId}::uuid`)).rows as unknown as CustomerRow[]).map((c) => [c.id, c]));
      return { ok: true as const, userId, created, updated, written: written.map((w) => ({ ...w, row: after.get(w.id)! })) };
    });
    if (!result) return { ok: false, error: 'forbidden' };
    if (!result.ok || 'dryRun' in result) return result;
    for (const w of result.written) void this.versions.record('customers', w.id, w.action, result.userId, { ...w.row }).catch(() => {});
    return { ok: true, created: result.created, updated: result.updated };
  }

  /** Deletes a customer no project names and nothing else keeps (a plugin's invoice); else `customer-in-use` (set it inactive). */
  @Delete('customers/:id')
  async remove(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    if (!UUID.test(orgId)) return { ok: false, error: 'forbidden' };
    if (!UUID.test(id)) return { ok: false, error: 'not-found' };
    const result = await runInOrg(this.dbService, orgId, async (tx) => {
      const userId = await this.checkCustomerAccess(tx, orgId, req, 'edit');
      if (!userId) return { ok: false as const, error: 'forbidden' };
      const used = await tx.execute(sql`SELECT 1 FROM projects WHERE customer_id = ${id}::uuid LIMIT 1`);
      if (used.rows.length) return { ok: false as const, error: 'customer-in-use' };
      // Its own files go with it (the link rows by the foreign key, the documents and their files here).
      const files = (await tx.execute(sql`SELECT document_id FROM customer_documents WHERE customer_id = ${id}::uuid AND organization_id = ${orgId}::uuid`)).rows as { document_id: string }[];
      try {
        // In a savepoint: a failed statement would otherwise end the whole transaction.
        const rows = await tx.transaction((sp) => sp.execute(sql`DELETE FROM customers WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid RETURNING id`));
        if (!rows.rows.length) return { ok: false as const, error: 'not-found' };
      } catch (e) {
        // A plugin's row still refers to it (a foreign key, e.g. billing's invoices).
        if ((e as { code?: string; cause?: { code?: string } }).code === '23503' || (e as { cause?: { code?: string } }).cause?.code === '23503') return { ok: false as const, error: 'customer-in-use' };
        throw e;
      }
      return { ok: true as const, userId, files: files.map((f) => f.document_id) };
    });
    if (!result) return { ok: false, error: 'forbidden' };
    if (!result.ok) return result;
    // The files once the customer is gone (after the commit: a failed removal must not undo the delete).
    const db = this.dbService.getDb();
    if (db) for (const documentId of result.files) void this.documents.remove(db, documentId).catch(() => {});
    void this.versions.record('customers', id, 'delete', result.userId, { id }).catch(() => {});
    return { ok: true };
  }

  /**
   * One customer's overview (its dashboard, docs/dev/FEATURES.md): the customer with its contacts, its projects and their
   * subprojects with reference and "z. H.", and the project time booked on each (this month, this year, in all; all
   * people together, never per person). For `nav.customers` see only, not for whoever just picks customers for
   * projects. Modules add their own cards on the page (billing's invoices, the cases on it), each checking its own right.
   */
  @Get('customers/:id/overview')
  async overview(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    if (!UUID.test(orgId)) return { ok: true, customer: null };
    return (await runInOrg(this.dbService, orgId, async (tx) => {
      const userId = req.user ? await callerUserId(tx, req.user) : null;
      if (!userId || !(await can(tx, orgId, userId, 'nav.customers', 'see'))) return { ok: false, error: 'forbidden' };
      if (!UUID.test(id)) return { ok: false, error: 'not-found' };
      const row = await this.customerRow(tx, orgId, id);
      if (!row) return { ok: false, error: 'not-found' };
      const [contacts, projectRows, term] = await Promise.all([
        this.contactsOf(tx, orgId, id),
        tx.execute(sql`SELECT p.id, p.name, p.type::text AS type, p.customer_reference AS reference, k.name AS contact_name, COALESCE(u.display_name, u.email) AS owner_name
          FROM projects p LEFT JOIN customer_contacts k ON k.id = p.customer_contact_id LEFT JOIN users u ON u.id = p.owner_user_id
          WHERE p.organization_id = ${orgId}::uuid AND p.customer_id = ${id}::uuid ORDER BY lower(p.name)`),
        customerTerm(tx, orgId),
      ]);
      const projects = projectRows.rows as { id: string; name: string; type: string; reference: string | null; contact_name: string | null; owner_name: string | null }[];
      const ids = `{${projects.map((p) => p.id).join(',')}}`;
      const [subRows, timeRows] = projects.length ? await Promise.all([
        tx.execute(sql`SELECT s.id, s.project_id, s.name, s.customer_reference AS reference, k.name AS contact_name
          FROM subprojects s LEFT JOIN customer_contacts k ON k.id = s.customer_contact_id
          WHERE s.organization_id = ${orgId}::uuid AND s.project_id = ANY(${ids}::uuid[]) ORDER BY lower(s.name)`),
        // Each entry's day in its person's time zone, against today's (the business clock's).
        tx.execute(sql`
          WITH t AS (
            SELECT pt.project_id, pt.subproject_id, EXTRACT(EPOCH FROM (pt.end_time - pt.start_time)) / 60 AS minutes,
              (pt.start_time AT TIME ZONE COALESCE(NULLIF(u.timezone, ''), ${sqlOrgZone(orgId)}))::date AS day
            FROM project_times pt JOIN users u ON u.id = pt.user_id
            WHERE pt.organization_id = ${orgId}::uuid AND pt.project_id = ANY(${ids}::uuid[]))
          SELECT project_id, subproject_id,
            COALESCE(sum(minutes) FILTER (WHERE day >= date_trunc('month', ${sqlToday(orgId)})::date), 0) AS month,
            COALESCE(sum(minutes) FILTER (WHERE day >= date_trunc('year', ${sqlToday(orgId)})::date), 0) AS year,
            COALESCE(sum(minutes), 0) AS total
          FROM t GROUP BY project_id, subproject_id`),
      ]) : [{ rows: [] }, { rows: [] }];
      const time = timeRows.rows as { project_id: string; subproject_id: string | null; month: string; year: string; total: string }[];
      const minutesOf = (rows: typeof time) => ({
        month: Math.round(rows.reduce((s, r) => s + Number(r.month), 0)),
        year: Math.round(rows.reduce((s, r) => s + Number(r.year), 0)),
        total: Math.round(rows.reduce((s, r) => s + Number(r.total), 0)),
      });
      const subs = subRows.rows as { id: string; project_id: string; name: string; reference: string | null; contact_name: string | null }[];
      const editable = await can(tx, orgId, userId, 'nav.customers', 'edit');
      return {
        ok: true, term, editable, people: editable ? await this.people(tx, orgId) : [],
        customer: customerJson(row, contacts),
        projects: projects.map((p) => ({
          id: p.id, name: p.name, type: p.type, reference: p.reference, contactName: p.contact_name, ownerName: p.owner_name,
          minutes: minutesOf(time.filter((r) => r.project_id === p.id)),
          subprojects: subs.filter((s) => s.project_id === p.id).map((s) => ({
            id: s.id, name: s.name, reference: s.reference, contactName: s.contact_name,
            minutes: minutesOf(time.filter((r) => r.subproject_id === s.id)),
          })),
        })),
        minutes: minutesOf(time),
      };
    })) ?? { ok: true, customer: null };
  }

  private async customerRow(db: Db, orgId: string, id: string): Promise<CustomerRow | null> {
    if (!UUID.test(id)) return null;
    const rows = await db.execute(sql`SELECT ${CUSTOMER_COLUMNS} FROM ${CUSTOMER_FROM} WHERE c.id = ${id}::uuid AND c.organization_id = ${orgId}::uuid`);
    return (rows.rows[0] as unknown as CustomerRow | undefined) ?? null;
  }

  /** The organization's active members by name: whom a customer may deal with. */
  private async people(db: Db, orgId: string): Promise<{ id: string; name: string }[]> {
    const rows = await db.execute(sql`SELECT u.id, COALESCE(u.display_name, u.email::text) AS name FROM organization_memberships m JOIN users u ON u.id = m.user_id
      WHERE m.organization_id = ${orgId}::uuid AND m.status = 'active' AND u.status = 'active' ORDER BY lower(COALESCE(u.display_name, u.email::text))`);
    return rows.rows as { id: string; name: string }[];
  }

  // ------------------------------------------------------------------ a customer's times

  /**
   * The project time on a customer's projects in a month (`YYYY-MM`, default the current one), optionally of one
   * project: each entry with its person for whoever may see that person's project time (one's own, `nav.time` see by
   * grant or reporting line, a project's or subproject's lead), the others' time summed per project without names or
   * texts. For `nav.customers` see, as the overview.
   */
  @Get('customers/:id/times')
  async times(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest,
    @Query('month') monthParam?: string, @Query('projectId') projectParam?: string) {
    const a = await this.noteAccess(orgId, req, id);
    if (!a) return { ok: false, error: 'forbidden', entries: [], others: [], minutes: 0 };
    const month = validMonth(monthParam) ?? todayIn(await orgTimeZone(a.db, orgId)).slice(0, 7);
    const projectId = projectParam && UUID.test(projectParam) ? projectParam : null;
    const { from, to } = monthRange(month);
    const rows = (await a.db.execute(sql`
      WITH t AS (
        SELECT pt.id, pt.user_id, COALESCE(u.display_name, u.email::text) AS user_name, p.id AS project_id, p.name AS project_name,
          p.owner_user_id AS project_owner_id, s.id AS subproject_id, s.name AS subproject_name, s.owner_user_id AS subproject_owner_id,
          (pt.start_time AT TIME ZONE COALESCE(NULLIF(u.timezone, ''), ${sqlOrgZone(orgId)}))::date AS day,
          to_char(pt.start_time AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS start_time,
          to_char(pt.end_time AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS end_time,
          EXTRACT(EPOCH FROM (pt.end_time - pt.start_time)) / 60 AS minutes, pt.description, pt.comment, pt.start_time AS sort_time
        FROM project_times pt
        JOIN projects p ON p.id = pt.project_id AND p.customer_id = ${id}::uuid AND p.organization_id = ${orgId}::uuid
        JOIN users u ON u.id = pt.user_id
        LEFT JOIN subprojects s ON s.id = pt.subproject_id
        WHERE pt.organization_id = ${orgId}::uuid ${projectId ? sql`AND pt.project_id = ${projectId}::uuid` : sql``})
      SELECT id, user_id, user_name, project_id, project_name, project_owner_id, subproject_id, subproject_name, subproject_owner_id,
        day::text AS day, start_time, end_time, minutes, description, comment
      FROM t WHERE day >= ${from}::date AND day < ${to}::date ORDER BY day, sort_time LIMIT 5000`)).rows as unknown as CustomerTimeRow[];
    const visible = await listableUserIds(a.db, orgId, a.userId, 'nav.time');
    const projects = (await a.db.execute(sql`SELECT id, name FROM projects WHERE organization_id = ${orgId}::uuid AND customer_id = ${id}::uuid ORDER BY lower(name)`)).rows as { id: string; name: string }[];
    return { ok: true, month, projectId, projects, ...splitCustomerTimes(rows, a.userId, visible) };
  }

  // ------------------------------------------------------------------ a customer's files (158)

  /**
   * A customer's own files (a contract, an offer, a letter), newest first. Whoever sees customers reads and adds them;
   * one's own, or with `nav.customers` edit any, are deleted. The file is a document (encrypted at rest).
   */
  @Get('customers/:id/documents')
  async customerDocuments(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    if (!UUID.test(orgId) || !UUID.test(id)) return { ok: false, error: 'forbidden', documents: [] };
    return (await runInOrg(this.dbService, orgId, async (tx) => {
      const a = await this.checkNoteAccess(tx, orgId, req, id);
      if (!a) return { ok: false, error: 'forbidden', documents: [] };
      const rows = (await tx.execute(sql`SELECT cd.id, cd.title, cd.uploaded_by_user_id, COALESCE(u.display_name, u.email::text) AS uploaded_by,
          d.file_name, d.mime_type, d.size_bytes, to_char(d.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS added_at
        FROM customer_documents cd JOIN documents d ON d.id = cd.document_id LEFT JOIN users u ON u.id = cd.uploaded_by_user_id
        WHERE cd.organization_id = ${orgId}::uuid AND cd.customer_id = ${id}::uuid
        ORDER BY d.created_at DESC, d.file_name LIMIT 500`)).rows as {
          id: string; title: string | null; uploaded_by_user_id: string | null; uploaded_by: string | null; file_name: string; mime_type: string; size_bytes: number; added_at: string;
        }[];
      return {
        ok: true,
        documents: rows.map((r) => ({
          id: r.id, title: r.title, fileName: r.file_name, mimeType: r.mime_type, sizeBytes: Number(r.size_bytes), addedAt: r.added_at,
          uploadedBy: r.uploaded_by, deletable: a.editsAll || r.uploaded_by_user_id === a.userId,
        })),
      };
    })) ?? { ok: false, error: 'forbidden', documents: [] };
  }

  @Post('customers/:id/documents')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_DOCUMENT_BYTES } }))
  async addCustomerDocument(@Param('orgId') orgId: string, @Param('id') id: string, @Body() body: Record<string, unknown>,
    @UploadedFile() file: Express.Multer.File | undefined, @Req() req: AuthenticatedRequest) {
    if (!UUID.test(orgId) || !UUID.test(id)) return { ok: false, error: 'forbidden' };
    const result = await runInOrg(this.dbService, orgId, async (tx) => {
      const a = await this.checkNoteAccess(tx, orgId, req, id);
      if (!a) return { ok: false as const, error: 'forbidden' };
      if (!file) return { ok: false as const, error: 'file-required' };
      const raw = typeof body?.title === 'string' ? body.title.trim() : '';
      if (raw.length > 200) return { ok: false as const, error: 'title-too-long' };
      const rowId = (await tx.execute(sql`SELECT uuid_generate_v4() AS id`)).rows[0].id as string;
      const documentId = await this.documents.upload(tx, orgId, a.userId, file, { table: 'customer_documents', id: rowId });
      await tx.execute(sql`INSERT INTO customer_documents (id, organization_id, customer_id, document_id, title, uploaded_by_user_id)
        VALUES (${rowId}::uuid, ${orgId}::uuid, ${id}::uuid, ${documentId}::uuid, ${raw || null}, ${a.userId}::uuid)`);
      return { ok: true as const, rowId, documentId, title: raw || null, userId: a.userId };
    });
    if (!result) return { ok: false, error: 'forbidden' };
    if (!result.ok) return result;
    void this.versions.record('customer_documents', result.rowId, 'insert', result.userId, { customerId: id, documentId: result.documentId, title: result.title, fileName: file!.originalname }).catch(() => {});
    // The audit log says that a file was added, not which.
    void this.audit.record(orgId, result.userId, 'customer-document.upload', 'customer', id).catch(() => {});
    return { ok: true, id: result.rowId };
  }

  @Get('customers/:id/documents/:docId/download')
  async downloadCustomerDocument(@Param('orgId') orgId: string, @Param('id') id: string, @Param('docId') docId: string,
    @Req() req: AuthenticatedRequest, @Res() res: Response): Promise<void> {
    const doc = UUID.test(orgId) && UUID.test(id) && UUID.test(docId)
      ? await runInOrg(this.dbService, orgId, async (tx) => {
          const a = await this.checkNoteAccess(tx, orgId, req, id);
          const row = a ? await this.customerDocumentOf(tx, orgId, id, docId) : null;
          return row ? this.documents.get(tx, row.document_id) : undefined;
        })
      : undefined;
    if (!doc) {
      res.status(404).json({ ok: false, error: 'not-found' });
      return;
    }
    await this.documents.send(res, doc);
  }

  @Delete('customers/:id/documents/:docId')
  async removeCustomerDocument(@Param('orgId') orgId: string, @Param('id') id: string, @Param('docId') docId: string, @Req() req: AuthenticatedRequest) {
    if (!UUID.test(orgId) || !UUID.test(id)) return { ok: false, error: 'forbidden' };
    const result = await runInOrg(this.dbService, orgId, async (tx) => {
      const a = await this.checkNoteAccess(tx, orgId, req, id);
      if (!a) return { ok: false as const, error: 'forbidden' };
      const row = UUID.test(docId) ? await this.customerDocumentOf(tx, orgId, id, docId) : null;
      if (!row) return { ok: false as const, error: 'not-found' };
      if (!a.editsAll && row.uploaded_by_user_id !== a.userId) return { ok: false as const, error: 'forbidden' };
      // The document's removal deletes the link row too (its foreign key).
      await this.documents.remove(tx, row.document_id);
      return { ok: true as const, userId: a.userId };
    });
    if (!result) return { ok: false, error: 'forbidden' };
    if (!result.ok) return result;
    void this.versions.record('customer_documents', docId, 'delete', result.userId, { customerId: id }).catch(() => {});
    void this.audit.record(orgId, result.userId, 'customer-document.delete', 'customer', id).catch(() => {});
    return { ok: true };
  }

  private async customerDocumentOf(db: Db, orgId: string, customerId: string, id: string): Promise<{ document_id: string; uploaded_by_user_id: string | null } | null> {
    const rows = await db.execute(sql`SELECT document_id, uploaded_by_user_id FROM customer_documents
      WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid AND customer_id = ${customerId}::uuid`);
    return (rows.rows[0] as { document_id: string; uploaded_by_user_id: string | null } | undefined) ?? null;
  }

  // ------------------------------------------------------------------ a customer's history (143)

  /**
   * A customer's history, newest first: notes, calls, meetings and mails, each on a day, optionally about one of its
   * projects, with who wrote it. Whoever sees customers reads and adds; one's own entries, or with `nav.customers`
   * edit any, are changed and removed.
   */
  @Get('customers/:id/notes')
  async notes(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    if (!UUID.test(orgId) || !UUID.test(id)) return { ok: true, notes: [], editable: false };
    return (await runInOrg(this.dbService, orgId, async (tx) => {
      const a = await this.checkNoteAccess(tx, orgId, req, id);
      if (!a) return { ok: true, notes: [], editable: false };
      const rows = (await tx.execute(sql`SELECT n.id, n.customer_id, n.project_id, p.name AS project_name, n.kind, n.happened_on::text AS happened_on, to_char(n.happened_time, 'HH24:MI') AS happened_time,
          n.subject, n.body, n.author_user_id, COALESCE(u.display_name, u.email::text) AS author_name
        FROM customer_notes n LEFT JOIN projects p ON p.id = n.project_id LEFT JOIN users u ON u.id = n.author_user_id
        WHERE n.organization_id = ${orgId}::uuid AND n.customer_id = ${id}::uuid
        ORDER BY n.happened_on DESC, n.happened_time DESC NULLS LAST, n.subject LIMIT 500`)).rows as unknown as NoteRow[];
      return {
        ok: true, editsAll: a.editsAll, userId: a.userId,
        notes: rows.map((n) => ({
          id: n.id, projectId: n.project_id, projectName: n.project_name, kind: n.kind, happenedOn: n.happened_on, happenedTime: n.happened_time, subject: n.subject, body: n.body,
          authorName: n.author_name, mine: n.author_user_id === a.userId,
        })),
      };
    })) ?? { ok: true, notes: [], editable: false };
  }

  @Post('customers/:id/notes')
  async addNote(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest, @Body() body: unknown) {
    if (!UUID.test(orgId) || !UUID.test(id)) return { ok: false, error: 'forbidden' };
    const result = await runInOrg(this.dbService, orgId, async (tx) => {
      const a = await this.checkNoteAccess(tx, orgId, req, id);
      if (!a) return { ok: false as const, error: 'forbidden' };
      const n = cleanCustomerNote(body, todayIn(await orgTimeZone(tx, orgId)));
      if (!n.ok) return n;
      if (n.value.projectId && !(await this.projectOf(tx, orgId, id, n.value.projectId))) return { ok: false as const, error: 'unknown-project' };
      const v = n.value;
      const [row] = (await tx.execute(sql`INSERT INTO customer_notes (organization_id, customer_id, project_id, kind, happened_on, happened_time, subject, body, author_user_id)
        VALUES (${orgId}::uuid, ${id}::uuid, ${v.projectId}, ${v.kind}, ${v.happenedOn}::date, ${v.happenedTime}::time, ${v.subject}, ${v.body}, ${a.userId}::uuid) RETURNING id`)).rows as { id: string }[];
      return { ok: true as const, id: row.id, userId: a.userId, value: v };
    });
    if (!result) return { ok: false, error: 'forbidden' };
    if (!result.ok) return result;
    void this.versions.record('customer_notes', result.id, 'insert', result.userId, { customer_id: id, ...result.value }).catch(() => {});
    return { ok: true, id: result.id };
  }

  @Put('customers/:id/notes/:noteId')
  async updateNote(@Param('orgId') orgId: string, @Param('id') id: string, @Param('noteId') noteId: string, @Req() req: AuthenticatedRequest, @Body() body: unknown) {
    if (!UUID.test(orgId) || !UUID.test(id)) return { ok: false, error: 'forbidden' };
    const result = await runInOrg(this.dbService, orgId, async (tx) => {
      const a = await this.checkNoteAccess(tx, orgId, req, id);
      if (!a) return { ok: false as const, error: 'forbidden' };
      const own = await this.noteOf(tx, orgId, id, noteId);
      if (!own) return { ok: false as const, error: 'not-found' };
      if (!a.editsAll && own.author_user_id !== a.userId) return { ok: false as const, error: 'forbidden' };
      const n = cleanCustomerNote(body, todayIn(await orgTimeZone(tx, orgId)));
      if (!n.ok) return n;
      if (n.value.projectId && !(await this.projectOf(tx, orgId, id, n.value.projectId))) return { ok: false as const, error: 'unknown-project' };
      const v = n.value;
      await tx.execute(sql`UPDATE customer_notes SET project_id = ${v.projectId}, kind = ${v.kind}, happened_on = ${v.happenedOn}::date, happened_time = ${v.happenedTime}::time, subject = ${v.subject}, body = ${v.body}
        WHERE id = ${noteId}::uuid`);
      return { ok: true as const, userId: a.userId, value: v };
    });
    if (!result) return { ok: false, error: 'forbidden' };
    if (!result.ok) return result;
    void this.versions.record('customer_notes', noteId, 'update', result.userId, { customer_id: id, ...result.value }).catch(() => {});
    return { ok: true };
  }

  @Delete('customers/:id/notes/:noteId')
  async removeNote(@Param('orgId') orgId: string, @Param('id') id: string, @Param('noteId') noteId: string, @Req() req: AuthenticatedRequest) {
    if (!UUID.test(orgId) || !UUID.test(id)) return { ok: false, error: 'forbidden' };
    const result = await runInOrg(this.dbService, orgId, async (tx) => {
      const a = await this.checkNoteAccess(tx, orgId, req, id);
      if (!a) return { ok: false as const, error: 'forbidden' };
      const own = await this.noteOf(tx, orgId, id, noteId);
      if (!own) return { ok: false as const, error: 'not-found' };
      if (!a.editsAll && own.author_user_id !== a.userId) return { ok: false as const, error: 'forbidden' };
      await tx.execute(sql`DELETE FROM customer_notes WHERE id = ${noteId}::uuid`);
      return { ok: true as const, userId: a.userId };
    });
    if (!result) return { ok: false, error: 'forbidden' };
    if (!result.ok) return result;
    void this.versions.record('customer_notes', noteId, 'delete', result.userId, { customer_id: id }).catch(() => {});
    return { ok: true };
  }

  /** Whoever sees customers (the overview's right), for a customer of the organization; whether they edit every entry. */
  private async checkNoteAccess(db: Db, orgId: string, req: AuthenticatedRequest, customerId: string): Promise<{ userId: string; editsAll: boolean } | null> {
    if (!UUID.test(orgId) || !UUID.test(customerId)) return null;
    const userId = req.user ? await callerUserId(db, req.user) : null;
    if (!userId || !(await can(db, orgId, userId, 'nav.customers', 'see'))) return null;
    const exists = (await db.execute(sql`SELECT 1 FROM customers WHERE id = ${customerId}::uuid AND organization_id = ${orgId}::uuid`)).rows.length > 0;
    if (!exists) return null;
    return { userId, editsAll: await can(db, orgId, userId, 'nav.customers', 'edit') };
  }

  private async noteAccess(orgId: string, req: AuthenticatedRequest, customerId: string): Promise<{ db: Db; userId: string; editsAll: boolean } | null> {
    const db = this.dbService.getDb();
    if (!db) return null;
    const access = await this.checkNoteAccess(db, orgId, req, customerId);
    return access ? { db, ...access } : null;
  }

  private async noteOf(db: Db, orgId: string, customerId: string, noteId: string): Promise<{ author_user_id: string | null } | null> {
    if (!UUID.test(noteId)) return null;
    const rows = await db.execute(sql`SELECT author_user_id FROM customer_notes WHERE id = ${noteId}::uuid AND organization_id = ${orgId}::uuid AND customer_id = ${customerId}::uuid`);
    return (rows.rows[0] as { author_user_id: string | null } | undefined) ?? null;
  }

  /** Whether a project is one of the customer's. */
  private async projectOf(db: Db, orgId: string, customerId: string, projectId: string): Promise<boolean> {
    return (await db.execute(sql`SELECT 1 FROM projects WHERE id = ${projectId}::uuid AND organization_id = ${orgId}::uuid AND customer_id = ${customerId}::uuid`)).rows.length > 0;
  }

  /** What the organization calls its customers, for every member (the navbar and texts name them so). */
  @Get('customers-term')
  async getTerm(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db || !UUID.test(orgId)) return { ok: true, term: 'customer' };
    const userId = req.user ? await callerUserId(db, req.user) : null;
    if (!userId || !(await isOrgMember(db, orgId, userId))) return { ok: true, term: 'customer' };
    return { ok: true, term: await customerTerm(db, orgId) };
  }

  /** What the organization calls its customers: Kunde, Auftraggeber or Mandant. */
  @Put('customers-term')
  async putTerm(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest, @Body() body: { term?: unknown }) {
    const a = await this.access(orgId, req, 'edit');
    if (!a) return { ok: false, error: 'forbidden' };
    if (!(CUSTOMER_TERMS as readonly unknown[]).includes(body?.term)) return { ok: false, error: 'invalid-term' };
    await a.db.execute(sql`
      UPDATE organizations
      SET settings = jsonb_set(COALESCE(settings, '{}'::jsonb), '{customers}', COALESCE(settings->'customers', '{}'::jsonb) || jsonb_build_object('term', ${body.term}::text))
      WHERE id = ${orgId}::uuid`);
    void this.versions.record('organizations', orgId, 'update_delta', a.userId, { settings: { customers: { term: body.term } } }).catch(() => {});
    return { ok: true, term: body.term };
  }
}
