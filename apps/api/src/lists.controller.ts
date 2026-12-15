import { Body, Controller, Delete, Get, Param, Post, Put, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { sql } from 'drizzle-orm';
import type { Response } from 'express';
import {
  cleanCategories, cleanEntry, cleanListSettings, entryNumber, mayAddEntries, mayChangeEntry, mayChangeList, maySeeList, mayShowInterest,
  LIST_TEMPLATES, MAX_KEEPER_NAME, MAX_ENTRIES, MAX_ENTRY_PHOTOS, MAX_IMPORT_ROWS, MAX_INTEREST_MESSAGE, MAX_LIST_CATEGORIES, MAX_LIST_PLACES, MAX_LISTS, MAX_QUANTITY,
  KEEPER_REF, stockOf, type CountLine, type EntryInput, type EntryStock,
  type ListAccessRow, type ListEntriesBy, type ListField, type ListFunctions, type ListRights, type ListValue,
} from '@apensum/shared/lists';
import { grantedScopes } from '@apensum/shared/permissions';
import { DbService, runInOrg, type Db } from './db.service';
import { DocumentsService, MAX_DOCUMENT_BYTES } from './documents.service';
import { callerUserId, isOrgMember, permissionIdsOf } from './access';
import type { AuthenticatedRequest } from './jwt.guard';
import { VersionsService } from './versions.service';
import { AuditService } from './audit.service';
import { NotificationsService } from './notifications.service';
import { NEWS_IMAGE_TYPES } from './news.controller';
import { clock, sqlNow, sqlOrgZone, sqlToday } from './clock';
import { appBaseUrl } from './app-url';
import { listLabelsPdf } from './list-labels-pdf';
import { listKeeperGroups, listKeeperNames } from './list-keepers';
import { INVENTORY_TEXTS, inventoryLang, inventoryPdf } from './list-inventory-pdf';
import { PeopleService } from './people.service';
import { orgCountry } from './country';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The rights of these permission ids (nav.lists). */
export function listRights(held: ReadonlySet<string>): ListRights {
  return {
    see: grantedScopes(held, 'nav.lists', 'see').size > 0,
    use: grantedScopes(held, 'nav.lists', 'edit').size > 0,
    manage: grantedScopes(held, 'nav.lists', 'edit').has('all'),
  };
}

/** Whether a list's audience (its departments; none = everyone) takes in one who is in or leads `mine`. */
export function inListAudience(departmentIds: readonly string[], mine: ReadonlySet<string>): boolean {
  return departmentIds.length === 0 || departmentIds.some((d) => mine.has(d));
}

export interface ListRow {
  id: string; owner_user_id: string | null; name: string; description: string; icon: string; department_ids: string[];
  entries_by: ListEntriesBy; fields: ListField[]; categories: string[]; functions: ListFunctions; template: string | null;
}
interface EntryRow {
  id: string; title: string; body: string; category: string | null; values: Record<string, ListValue>; done: boolean;
  added_by: string | null; added_by_name: string | null; added_at: string; photos: string[] | null;
  status: string | null; expires_at: string | null; expired: boolean; interests: number; my_interest: boolean;
  number: number | null; stock: EntryStock | null; keeper: string | null; counted_by: string | null;
}

/** The import dialog's column of an entry's check error: `f.<key>` for a field, the entry's own part, else none. */
function importColumnOf(error: string, field?: string): string | undefined {
  if (field) return `f.${field}`;
  return ({
    'list-title-required': 'title', 'invalid-list-category': 'category', 'invalid-list-status': 'status',
    'invalid-list-quantity': 'quantity', 'invalid-list-place': 'place', 'invalid-list-keeper': 'keeper',
  } as Record<string, string>)[error];
}

/**
 * An import's rows checked against a list (no database): the categories and places to add (only when the caller may
 * change the list), each row like a new entry; `errors` are the first 50 refused rows (`row` counting from 1, `field`
 * the field's key, `column` the import dialog's column), `refused` how many there are.
 */
export function checkListImport(
  row: ListRow, raw: readonly unknown[], opts: { newCategories?: unknown; newPlaces?: unknown; canChange: boolean },
): { ok: false; error: string } | {
  ok: true; list: ListRow; clean: EntryInput[]; changesList: boolean; refused: number;
  errors: { row: number; error: string; field?: string; column?: string }[];
} {
  const addCategories = cleanCategories(opts.newCategories ?? []) ?? [];
  const addPlaces = row.functions?.stock ? cleanCategories(opts.newPlaces ?? [], MAX_LIST_PLACES) ?? [] : [];
  const categories = [...row.categories];
  const places = [...(row.functions?.places ?? [])];
  if (addCategories.length || addPlaces.length) {
    if (!opts.canChange) return { ok: false, error: 'list-import-new-names' };
    for (const c of addCategories) if (!categories.some((x) => x.toLowerCase() === c.toLowerCase())) categories.push(c);
    for (const p of addPlaces) if (!places.some((x) => x.toLowerCase() === p.toLowerCase())) places.push(p);
    if (categories.length > MAX_LIST_CATEGORIES) return { ok: false, error: 'invalid-list-categories' };
    if (places.length > MAX_LIST_PLACES) return { ok: false, error: 'invalid-list-places' };
  }
  const list = { ...row, categories, functions: { ...row.functions, ...(row.functions?.stock ? { places } : {}) } };
  const clean: EntryInput[] = [];
  const errors: { row: number; error: string; field?: string; column?: string }[] = [];
  let refused = 0;
  raw.forEach((r, i) => {
    const c = cleanEntry(list, r);
    if (c.ok) { clean.push(c.value); return; }
    refused++;
    const column = importColumnOf(c.error, c.field);
    if (errors.length < 50) errors.push({ row: i + 1, error: c.error, ...(c.field ? { field: c.field } : {}), ...(column ? { column } : {}) });
  });
  const changesList = categories.length !== row.categories.length || places.length !== (row.functions?.places ?? []).length;
  return { ok: true, list, clean, changesList, refused, errors };
}

/** The name SQL gives a user row (`u`): their display name, else first and last name, else their address. */
const USER_NAME = (u: 'u' | 'k' | 'c') =>
  u === 'u' ? sql`COALESCE(NULLIF(u.display_name, ''), NULLIF(trim(concat_ws(' ', u.first_name, u.last_name)), ''), u.email)`
    : u === 'k' ? sql`COALESCE(NULLIF(k.display_name, ''), NULLIF(trim(concat_ws(' ', k.first_name, k.last_name)), ''), k.email)`
      : sql`COALESCE(NULLIF(c.display_name, ''), NULLIF(trim(concat_ws(' ', c.first_name, c.last_name)), ''), c.email)`;

const LIST_COLUMNS = sql`id, owner_user_id, name, description, icon, department_ids, entries_by, fields, categories, functions, template`;

const access = (l: ListRow): ListAccessRow & { functions: ListFunctions } => ({
  ownerUserId: l.owner_user_id, departmentIds: l.department_ids ?? [], entriesBy: l.entries_by, functions: l.functions ?? {},
});

/**
 * Lists (module "lists", changesets 190/191, docs/dev/FEATURES.md "Lists"): shared lists for everyone or some
 * departments, managed by who holds `nav.lists:edit:all`, and private lists of one person. The rules are in
 * packages/shared/src/lists.ts; every handler finds the caller and their rights itself. An entry's photos are core
 * documents (encrypted at rest) of the entry.
 */
/** A private list is never on the website. */
function offWebsite(functions: ListFunctions): void {
  delete functions.website;
  delete functions.websiteShows;
}

/** A member's rights in lists and the departments they are in or lead; null when not a member. */
export async function listCaller(db: Db, orgId: string, callerId: string | null): Promise<{ callerId: string; r: ListRights; mine: Set<string> } | null> {
  if (!UUID.test(orgId) || !callerId || !(await isOrgMember(db, orgId, callerId))) return null;
  const r = listRights(await permissionIdsOf(db, orgId, callerId));
  const rows = (await db.execute(sql`
    SELECT id FROM departments WHERE organization_id = ${orgId}::uuid AND leader_user_id = ${callerId}::uuid
    UNION
    SELECT department_id FROM (
      SELECT DISTINCT ON (user_id) department_id FROM employee_assignments
      WHERE organization_id = ${orgId}::uuid AND user_id = ${callerId}::uuid AND valid_from <= ${sqlToday(orgId)}
      ORDER BY user_id, valid_from DESC) a WHERE department_id IS NOT NULL`)).rows as { id: string }[];
  return { callerId, r, mine: new Set(rows.map((x) => x.id)) };
}

async function listRow(db: Db, orgId: string, id: unknown): Promise<ListRow | null> {
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  const [row] = (await db.execute(sql`SELECT ${LIST_COLUMNS} FROM lists WHERE organization_id = ${orgId}::uuid AND id = ${id}::uuid`)).rows as unknown as ListRow[];
  return row ?? null;
}

/** A list this member sees, with what they may do in it; null when they do not see it. */
export async function listSeenBy(db: Db, orgId: string, callerId: string | null, id: unknown) {
  const a = await listCaller(db, orgId, callerId);
  const row = a ? await listRow(db, orgId, id) : null;
  if (!a || !row) return null;
  const l = access(row);
  const aud = inListAudience(l.departmentIds, a.mine);
  if (!maySeeList(a.r, l, a.callerId, aud)) return null;
  return {
    ...a, row, aud,
    canChange: mayChangeList(a.r, l, a.callerId),
    canAdd: mayAddEntries(a.r, l, a.callerId, aud),
    mayChangeEntry: (addedBy: string | null) => mayChangeEntry(a.r, l, a.callerId, aud, addedBy),
    mayInterest: (addedBy: string | null) => mayShowInterest(a.r, l, a.callerId, aud, addedBy),
  };
}
type Seen = NonNullable<Awaited<ReturnType<typeof listSeenBy>>>;

/** The caller's language for a PDF (their profile's). */
async function pdfLanguageOf(db: Db, orgId: string, userId: string) {
  return inventoryLang((await new PeopleService().profiles(db, orgId, [userId])).get(userId)?.locale);
}

/**
 * A list's inventory as PDF (`inventoryPdf`) for a member who sees it (a list with stock): the entries they see; null
 * when there is none to give. ListsReadService gives it to modules (a club's general assembly).
 */
export async function listInventoryPdf(db: Db, orgId: string, s: Seen, lang: ReturnType<typeof inventoryLang>): Promise<{ buffer: Buffer; fileName: string } | null> {
  if (!s.row.functions?.stock) return null;
  const rows = (await db.execute(sql`
    SELECT title, category, "values", number, stock, added_by, (expires_at IS NOT NULL AND expires_at <= ${sqlNow()}) AS expired
    FROM list_entries WHERE list_id = ${s.row.id}::uuid
    ORDER BY number NULLS LAST, lower(title)`)).rows as { title: string; category: string | null; values: Record<string, ListValue> | null; number: number | null; stock: EntryStock | null; added_by: string | null; expired: boolean }[];
  const [meta] = (await db.execute(sql`
    SELECT o.name AS organization, to_char(${sqlToday(orgId)}, 'YYYY-MM-DD') AS today,
           (SELECT to_char(max(c.closed_at) AT TIME ZONE ${sqlOrgZone(orgId)}, 'YYYY-MM-DD') FROM list_counts c WHERE c.list_id = ${s.row.id}::uuid AND c.closed_at IS NOT NULL) AS "lastCount"
    FROM organizations o WHERE o.id = ${orgId}::uuid`)).rows as { organization: string; today: string; lastCount: string | null }[];
  const l = s.row;
  const buffer = await inventoryPdf({
    organization: meta?.organization ?? '', today: meta?.today ?? '', lastCount: meta?.lastCount ?? null, country: await orgCountry(db, orgId),
    list: { name: l.name, fields: l.fields, categories: l.categories, functions: l.functions ?? {} },
    entries: rows.filter((e) => !e.expired || s.mayChangeEntry(e.added_by)).map((e) => ({
      number: entryNumber(l.functions, e.number), title: e.title, category: e.category, values: e.values ?? {},
      quantity: e.stock?.quantity ?? null, place: e.stock?.place ?? null,
    })),
  }, lang);
  return { buffer, fileName: INVENTORY_TEXTS[lang].fileName.replace('{{list}}', l.name.replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 80)) };
}

@Controller('organizations/:orgId/lists')
export class ListsController {
  constructor(
    private readonly db: DbService,
    private readonly documents: DocumentsService,
    private readonly versions: VersionsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  /** The audit log's line: what happened to which list or entry, never a name or a value. */
  private log(orgId: string, callerId: string, action: string, targetType: string, targetId: string): void {
    void this.audit.record(orgId, callerId, action, targetType, targetId, {}).catch(() => {});
  }

  /** The caller, their rights and the departments they are in or lead; null when not a member. */
  private async caller(db: Db, orgId: string, req: AuthenticatedRequest): Promise<{ callerId: string; r: ListRights; mine: Set<string> } | null> {
    if (!UUID.test(orgId)) return null;
    return listCaller(db, orgId, req.user ? await callerUserId(db, req.user) : null);
  }

  /** A list the caller sees, with what they may do in it; null when they do not see it. */
  private async seen(db: Db, orgId: string, req: AuthenticatedRequest, id: unknown) {
    if (!UUID.test(orgId)) return null;
    return listSeenBy(db, orgId, req.user ? await callerUserId(db, req.user) : null, id);
  }

  /** An entry of the list; an expired one only for who may change it (`mayChange`), as if it were not there for others. */
  private async entry(db: Db, listId: string, id: string, mayChange?: (addedBy: string | null) => boolean): Promise<{ id: string; added_by: string | null; title: string } | null> {
    if (!UUID.test(id)) return null;
    const [row] = (await db.execute(sql`
      SELECT id, added_by, title, (expires_at IS NOT NULL AND expires_at <= ${sqlNow()}) AS expired
      FROM list_entries WHERE list_id = ${listId}::uuid AND id = ${id}::uuid`)).rows as { id: string; added_by: string | null; title: string; expired: boolean }[];
    if (!row || (row.expired && mayChange && !mayChange(row.added_by))) return null;
    return row;
  }

  /** Those whose open lists load again: the owner of a private list, else the organization's people. */
  private async changed(orgId: string, list: { owner_user_id: string | null }, table: 'lists' | 'list_entries', id: string): Promise<void> {
    if (list.owner_user_id) {
      this.notifications.changed([list.owner_user_id], table, id);
      return;
    }
    const db = this.db.getDb();
    if (!db) return;
    const rows = (await db.execute(sql`SELECT user_id FROM organization_memberships WHERE organization_id = ${orgId}::uuid AND status = 'active'`)).rows as { user_id: string }[];
    this.notifications.changed(rows.map((r) => r.user_id), table, id);
  }

  /** The lists the caller sees (shared first, then their private ones), with counts, and what they may do. */
  @Get()
  async lists(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const empty = { ok: true as const, lists: [], canManage: false, canPrivate: false, templates: LIST_TEMPLATES };
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const a = await this.caller(tx, orgId, req);
      if (!a || (!a.r.see && !a.r.use)) return empty;
      const rows = (await tx.execute(sql`
        SELECT ${LIST_COLUMNS},
               (SELECT count(*)::int FROM list_entries e WHERE e.list_id = l.id AND (e.expires_at IS NULL OR e.expires_at > ${sqlNow()})) AS entries,
               (SELECT count(*)::int FROM list_entries e WHERE e.list_id = l.id AND NOT e.done AND (e.expires_at IS NULL OR e.expires_at > ${sqlNow()})) AS open
        FROM lists l
        WHERE l.organization_id = ${orgId}::uuid AND (l.owner_user_id IS NULL OR l.owner_user_id = ${a.callerId}::uuid)
        ORDER BY l.owner_user_id NULLS FIRST, lower(l.name)`)).rows as unknown as (ListRow & { entries: number; open: number })[];
      const lists = rows
        .filter((l) => maySeeList(a.r, access(l), a.callerId, inListAudience(l.department_ids ?? [], a.mine)))
        .map((l) => ({
          id: l.id, name: l.name, description: l.description, icon: l.icon, private: l.owner_user_id !== null,
          departmentIds: l.department_ids ?? [], entriesBy: l.entries_by, functions: l.functions, template: l.template,
          entries: l.entries, open: l.open, canChange: mayChangeList(a.r, access(l), a.callerId),
        }));
      return { ok: true as const, lists, canManage: a.r.manage, canPrivate: a.r.use, templates: LIST_TEMPLATES };
    });
    return result ?? { ...empty, offline: true };
  }

  /** A list with its entries (each with its photos and who added it), and what the caller may do. */
  @Get(':id')
  async one(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      if (!s) return { ok: false as const, error: 'not-found' };
      const rows = (await tx.execute(sql`
        SELECT e.id, e.title, e.body, e.category, e."values", e.done, e.added_by, e.status,
               to_char(e.added_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS added_at,
               to_char(e.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS expires_at,
               (e.expires_at IS NOT NULL AND e.expires_at <= ${sqlNow()}) AS expired,
               COALESCE(NULLIF(u.display_name, ''), NULLIF(trim(concat_ws(' ', u.first_name, u.last_name)), ''), u.email) AS added_by_name,
               (SELECT array_agg(d.id ORDER BY d.id) FROM documents d
                 WHERE d.organization_id = e.organization_id AND d.source_table = 'list_entries' AND d.source_table_id = e.id) AS photos,
               (SELECT count(*)::int FROM list_entry_interests i WHERE i.entry_id = e.id) AS interests,
               EXISTS (SELECT 1 FROM list_entry_interests i WHERE i.entry_id = e.id AND i.user_id = ${s.callerId}::uuid) AS my_interest,
               e.number, e.stock, COALESCE(${USER_NAME('k')}, e.stock ->> 'keeperName') AS keeper, ${USER_NAME('c')} AS counted_by
        FROM list_entries e LEFT JOIN users u ON u.id = e.added_by
          LEFT JOIN users k ON k.id = (e.stock ->> 'keeperUserId')::uuid LEFT JOIN users c ON c.id = (e.stock ->> 'countedBy')::uuid
        WHERE e.list_id = ${s.row.id}::uuid
        ORDER BY e.added_at DESC`)).rows as unknown as EntryRow[];
      // An expired entry is gone for everyone but who may change it (they extend it or delete it).
      const entries = rows.filter((e) => !e.expired || s.mayChangeEntry(e.added_by));
      // Keepers a module knows (a club's register): their name now, else as it was when set.
      const keeperNames = await listKeeperNames(tx, orgId, entries.flatMap((e) => (e.stock?.keeperRef ? [e.stock.keeperRef] : [])));
      const keeperOf = (e: EntryRow) => (e.stock?.keeperRef ? keeperNames.get(e.stock.keeperRef) ?? e.stock.keeperName ?? null : e.keeper);
      const l = s.row;
      return {
        ok: true as const,
        list: {
          id: l.id, name: l.name, description: l.description, icon: l.icon, private: l.owner_user_id !== null, departmentIds: l.department_ids ?? [],
          entriesBy: l.entries_by, fields: l.fields, categories: l.categories, functions: l.functions, template: l.template,
        },
        openCount: l.functions?.stock ? await this.openCount(tx, l.id) : null,
        canChange: s.canChange,
        canAdd: s.canAdd,
        entries: entries.map((e) => ({
          id: e.id, title: e.title, body: e.body, category: e.category, values: e.values ?? {}, done: e.done,
          addedBy: e.added_by_name, addedAt: e.added_at, photos: e.photos ?? [], canChange: s.mayChangeEntry(e.added_by),
          status: e.status, expiresAt: e.expires_at, expired: e.expired,
          interests: e.interests, myInterest: e.my_interest, canInterest: s.mayInterest(e.added_by), mine: e.added_by === s.callerId,
          number: e.number, numberText: entryNumber(l.functions, e.number), quantity: e.stock?.quantity ?? null, place: e.stock?.place ?? null,
          keeperUserId: e.stock?.keeperUserId ?? null, keeperRef: e.stock?.keeperRef ?? null, keeper: keeperOf(e), countedOn: e.stock?.countedOn ?? null, countedBy: e.stock?.countedOn ? e.counted_by : null,
        })),
      };
    });
    return result ?? { ok: true, offline: true, list: null, entries: [] };
  }

  /** Departments of this organization only; null when one is not. */
  private async departments(db: Db, orgId: string, raw: unknown): Promise<string[] | null> {
    if (raw === undefined || raw === null) return [];
    if (!Array.isArray(raw) || raw.length > 100 || raw.some((d) => typeof d !== 'string' || !UUID.test(d))) return null;
    const ids = [...new Set((raw as string[]).map((d) => d.toLowerCase()))];
    if (!ids.length) return [];
    const [n] = (await db.execute(sql`SELECT count(*)::int AS n FROM departments WHERE organization_id = ${orgId}::uuid AND id = ANY(${`{${ids.join(',')}}`}::uuid[])`)).rows as { n: number }[];
    return n.n === ids.length ? ids : null;
  }

  /** A new list: a private one (`private: true`, whoever uses lists) or a shared one (who manages lists). */
  @Post()
  async create(@Param('orgId') orgId: string, @Body() body: Record<string, unknown>, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const a = await this.caller(tx, orgId, req);
      if (!a) return { ok: false as const, error: 'forbidden' };
      const priv = body?.private === true;
      if (priv ? !a.r.use : !a.r.manage) return { ok: false as const, error: 'forbidden' };
      const c = cleanListSettings(body);
      if (!c.ok) return c;
      if (priv) offWebsite(c.value.functions);
      const departments = priv ? [] : await this.departments(tx, orgId, body?.departmentIds);
      if (!departments) return { ok: false as const, error: 'invalid-departments' };
      const [count] = (await tx.execute(sql`SELECT count(*)::int AS n FROM lists WHERE organization_id = ${orgId}::uuid`)).rows as { n: number }[];
      if (count.n >= MAX_LISTS) return { ok: false as const, error: 'too-many-lists' };
      const template = typeof body?.template === 'string' && LIST_TEMPLATES.some((t) => t.id === body.template) ? body.template : null;
      const v = c.value;
      const [row] = (await tx.execute(sql`
        INSERT INTO lists (organization_id, owner_user_id, name, description, icon, department_ids, entries_by, fields, categories, functions, template)
        VALUES (${orgId}::uuid, ${priv ? a.callerId : null}::uuid, ${v.name}, ${v.description}, ${v.icon}, ${`{${departments.join(',')}}`}::uuid[],
                ${v.entriesBy}, ${JSON.stringify(v.fields)}::jsonb, ${JSON.stringify(v.categories)}::jsonb, ${JSON.stringify(v.functions)}::jsonb, ${template})
        RETURNING id, owner_user_id`)).rows as { id: string; owner_user_id: string | null }[];
      return { ok: true as const, row, callerId: a.callerId, v: { ...v, departmentIds: departments, private: priv, template } };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('lists', result.row.id, 'insert', result.callerId, result.v).catch(() => {});
    this.log(orgId, result.callerId, 'list.create', 'list', result.row.id);
    void this.changed(orgId, result.row, 'lists', result.row.id).catch(() => {});
    return { ok: true, id: result.row.id };
  }

  /** Changes a list's settings; a field taken away keeps its values in the entries (they show again when it is back). */
  @Put(':id')
  async update(@Param('orgId') orgId: string, @Param('id') id: string, @Body() body: Record<string, unknown>, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      if (!s || !s.canChange) return { ok: false as const, error: 'not-found' };
      const c = cleanListSettings(body);
      if (!c.ok) return c;
      if (s.row.owner_user_id) offWebsite(c.value.functions);
      const departments = s.row.owner_user_id ? [] : await this.departments(tx, orgId, body?.departmentIds);
      if (!departments) return { ok: false as const, error: 'invalid-departments' };
      const v = c.value;
      await tx.execute(sql`
        UPDATE lists SET name = ${v.name}, description = ${v.description}, icon = ${v.icon}, department_ids = ${`{${departments.join(',')}}`}::uuid[],
          entries_by = ${v.entriesBy}, fields = ${JSON.stringify(v.fields)}::jsonb, categories = ${JSON.stringify(v.categories)}::jsonb,
          functions = ${JSON.stringify(v.functions)}::jsonb
        WHERE id = ${s.row.id}::uuid`);
      if (v.functions.numbering) await this.numberMissing(tx, s.row.id);
      return { ok: true as const, row: s.row, callerId: s.callerId, v: { ...v, departmentIds: departments } };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('lists', id, 'update', result.callerId, result.v).catch(() => {});
    this.log(orgId, result.callerId, 'list.update', 'list', id);
    void this.changed(orgId, result.row, 'lists', id).catch(() => {});
    return { ok: true };
  }

  /** Deletes a list with its entries and their photos. */
  @Delete(':id')
  async remove(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      if (!s || !s.canChange) return { ok: false as const, error: 'not-found' };
      const photos = (await tx.execute(sql`
        SELECT d.id FROM documents d JOIN list_entries e ON e.id = d.source_table_id
        WHERE d.organization_id = ${orgId}::uuid AND d.source_table = 'list_entries' AND e.list_id = ${s.row.id}::uuid`)).rows as { id: string }[];
      await tx.execute(sql`DELETE FROM list_entries WHERE list_id = ${s.row.id}::uuid`);
      await tx.execute(sql`DELETE FROM lists WHERE id = ${s.row.id}::uuid`);
      for (const p of photos) await this.documents.remove(tx, p.id);
      return { ok: true as const, row: s.row, callerId: s.callerId };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('lists', id, 'delete', result.callerId, { name: result.row.name }).catch(() => {});
    this.log(orgId, result.callerId, 'list.delete', 'list', id);
    void this.changed(orgId, result.row, 'lists', id).catch(() => {});
    return { ok: true };
  }

  /** A new entry in a list the caller may add to. */
  @Post(':id/entries')
  async addEntry(@Param('orgId') orgId: string, @Param('id') id: string, @Body() body: unknown, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      if (!s) return { ok: false as const, error: 'not-found' };
      if (!s.canAdd) return { ok: false as const, error: 'forbidden' };
      const c = cleanEntry(s.row, body);
      if (!c.ok) return c;
      const [count] = (await tx.execute(sql`SELECT count(*)::int AS n FROM list_entries WHERE list_id = ${s.row.id}::uuid`)).rows as { n: number }[];
      if (count.n >= MAX_ENTRIES) return { ok: false as const, error: 'too-many-entries' };
      const v = c.value;
      if (!(await this.keeperOk(tx, orgId, v, null))) return { ok: false as const, error: 'invalid-list-keeper' };
      const [row] = await this.insertEntries(tx, orgId, s.row, s.callerId, [v]);
      return { ok: true as const, id: row.id, list: s.row, callerId: s.callerId, v };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('list_entries', result.id, 'insert', result.callerId, { listId: id, ...result.v }).catch(() => {});
    this.log(orgId, result.callerId, 'list.entry.create', 'list_entry', result.id);
    void this.changed(orgId, result.list, 'list_entries', result.id).catch(() => {});
    return { ok: true, id: result.id };
  }

  /** Changes an entry (whoever may change the list, or its author). */
  @Put(':id/entries/:entryId')
  async updateEntry(@Param('orgId') orgId: string, @Param('id') id: string, @Param('entryId') entryId: string, @Body() body: unknown, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      const e = s ? await this.entry(tx, s.row.id, entryId, s.mayChangeEntry) : null;
      if (!s || !e) return { ok: false as const, error: 'not-found' };
      if (!s.mayChangeEntry(e.added_by)) return { ok: false as const, error: 'forbidden' };
      const c = cleanEntry(s.row, body);
      if (!c.ok) return c;
      const v = c.value;
      const [cur] = (await tx.execute(sql`SELECT stock FROM list_entries WHERE id = ${e.id}::uuid`)).rows as { stock: EntryStock | null }[];
      if (!(await this.keeperOk(tx, orgId, v, cur?.stock ?? null))) return { ok: false as const, error: 'invalid-list-keeper' };
      // Stock stays as it was in a list without it (switched off for a while).
      // The stock's own parts are replaced; when it was last counted stays.
      const stock = s.row.functions?.stock
        ? sql`, stock = NULLIF((COALESCE(stock, '{}'::jsonb) - 'quantity' - 'place' - 'keeperUserId' - 'keeperRef' - 'keeperName') || ${JSON.stringify(stockOf(v) ?? {})}::jsonb, '{}'::jsonb)`
        : sql``;
      await tx.execute(sql`UPDATE list_entries SET title = ${v.title}, body = ${v.body}, category = ${v.category}, "values" = ${JSON.stringify(v.values)}::jsonb,
          status = ${v.status} ${stock}
        WHERE id = ${e.id}::uuid`);
      return { ok: true as const, list: s.row, callerId: s.callerId, v };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('list_entries', entryId, 'update', result.callerId, { listId: id, ...result.v }).catch(() => {});
    this.log(orgId, result.callerId, 'list.entry.update', 'list_entry', entryId);
    void this.changed(orgId, result.list, 'list_entries', entryId).catch(() => {});
    return { ok: true };
  }

  /** Checks an entry off or on again (a list with the function `check`; whoever may add entries). */
  @Put(':id/entries/:entryId/done')
  async done(@Param('orgId') orgId: string, @Param('id') id: string, @Param('entryId') entryId: string, @Body() body: { done?: unknown }, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      const e = s ? await this.entry(tx, s.row.id, entryId, s.mayChangeEntry) : null;
      if (!s || !e) return { ok: false as const, error: 'not-found' };
      if (!s.row.functions?.check) return { ok: false as const, error: 'list-no-check' };
      if (!s.canAdd) return { ok: false as const, error: 'forbidden' };
      const done = body?.done === true;
      await tx.execute(sql`UPDATE list_entries SET done = ${done} WHERE id = ${e.id}::uuid`);
      return { ok: true as const, list: s.row, callerId: s.callerId, done };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('list_entries', entryId, 'update', result.callerId, { done: result.done }).catch(() => {});
    void this.changed(orgId, result.list, 'list_entries', entryId).catch(() => {});
    return { ok: true };
  }

  /** Deletes an entry with its photos. */
  @Delete(':id/entries/:entryId')
  async removeEntry(@Param('orgId') orgId: string, @Param('id') id: string, @Param('entryId') entryId: string, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      const e = s ? await this.entry(tx, s.row.id, entryId, s.mayChangeEntry) : null;
      if (!s || !e) return { ok: false as const, error: 'not-found' };
      if (!s.mayChangeEntry(e.added_by)) return { ok: false as const, error: 'forbidden' };
      const photos = (await tx.execute(sql`SELECT id FROM documents WHERE organization_id = ${orgId}::uuid AND source_table = 'list_entries' AND source_table_id = ${e.id}`)).rows as { id: string }[];
      await tx.execute(sql`DELETE FROM list_entries WHERE id = ${e.id}::uuid`);
      for (const p of photos) await this.documents.remove(tx, p.id);
      return { ok: true as const, list: s.row, callerId: s.callerId, title: e.title };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('list_entries', entryId, 'delete', result.callerId, { listId: id, title: result.title }).catch(() => {});
    this.log(orgId, result.callerId, 'list.entry.delete', 'list_entry', entryId);
    void this.changed(orgId, result.list, 'list_entries', entryId).catch(() => {});
    return { ok: true };
  }

  /** A photo for an entry (png, jpeg, gif, webp; at most MAX_ENTRY_PHOTOS). */
  @Post(':id/entries/:entryId/photos')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1 } }))
  async addPhoto(@Param('orgId') orgId: string, @Param('id') id: string, @Param('entryId') entryId: string, @UploadedFile() file: Express.Multer.File | undefined, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      const e = s ? await this.entry(tx, s.row.id, entryId, s.mayChangeEntry) : null;
      if (!s || !e) return { ok: false as const, error: 'not-found' };
      if (!s.mayChangeEntry(e.added_by)) return { ok: false as const, error: 'forbidden' };
      if (!file?.buffer?.length) return { ok: false as const, error: 'file-required' };
      if (!NEWS_IMAGE_TYPES.includes(file.mimetype)) return { ok: false as const, error: 'list-image-type' };
      const [n] = (await tx.execute(sql`SELECT count(*)::int AS n FROM documents WHERE organization_id = ${orgId}::uuid AND source_table = 'list_entries' AND source_table_id = ${e.id}`)).rows as { n: number }[];
      if (n.n >= MAX_ENTRY_PHOTOS) return { ok: false as const, error: 'list-too-many-photos' };
      const documentId = await this.documents.upload(tx, orgId, s.callerId, file, { table: 'list_entries', id: e.id });
      return { ok: true as const, documentId, list: s.row, callerId: s.callerId };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    this.log(orgId, result.callerId, 'list.photo.add', 'list_entry', entryId);
    void this.changed(orgId, result.list, 'list_entries', entryId).catch(() => {});
    return { ok: true, documentId: result.documentId };
  }

  private async photoOf(db: Db, orgId: string, entryId: string, documentId: string): Promise<boolean> {
    return UUID.test(documentId)
      && (await db.execute(sql`SELECT 1 FROM documents WHERE organization_id = ${orgId}::uuid AND source_table = 'list_entries' AND source_table_id = ${entryId} AND id = ${documentId}::uuid`)).rows.length > 0;
  }

  /** Removes a photo from an entry. */
  @Delete(':id/entries/:entryId/photos/:documentId')
  async removePhoto(@Param('orgId') orgId: string, @Param('id') id: string, @Param('entryId') entryId: string, @Param('documentId') documentId: string, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      const e = s ? await this.entry(tx, s.row.id, entryId, s.mayChangeEntry) : null;
      if (!s || !e || !(await this.photoOf(tx, orgId, e.id, documentId))) return { ok: false as const, error: 'not-found' };
      if (!s.mayChangeEntry(e.added_by)) return { ok: false as const, error: 'forbidden' };
      await this.documents.remove(tx, documentId);
      return { ok: true as const, list: s.row, callerId: s.callerId };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    this.log(orgId, result.callerId, 'list.photo.remove', 'list_entry', entryId);
    void this.changed(orgId, result.list, 'list_entries', entryId).catch(() => {});
    return { ok: true };
  }

  /** An entry's photo, for whoever sees the list. */
  @Get(':id/entries/:entryId/photos/:documentId')
  async photo(@Param('orgId') orgId: string, @Param('id') id: string, @Param('entryId') entryId: string, @Param('documentId') documentId: string, @Req() req: AuthenticatedRequest, @Res() res: Response): Promise<void> {
    const doc = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      const e = s ? await this.entry(tx, s.row.id, entryId, s.mayChangeEntry) : null;
      return s && e && (await this.photoOf(tx, orgId, e.id, documentId)) ? this.documents.get(tx, documentId) : undefined;
    });
    if (!doc) {
      res.status(404).json({ ok: false, error: 'not-found' });
      return;
    }
    await this.documents.send(res, doc);
  }

  /** A name of a user, or null. */
  private async nameOf(db: Db, userId: string): Promise<string | null> {
    const [u] = (await db.execute(sql`
      SELECT COALESCE(NULLIF(display_name, ''), NULLIF(trim(concat_ws(' ', first_name, last_name)), ''), email) AS name
      FROM users WHERE id = ${userId}::uuid`)).rows as { name: string }[];
    return u?.name ?? null;
  }

  /** Lets an entry run another `expiryDays` from now (a list with expiry; whoever may change the entry). */
  @Put(':id/entries/:entryId/extend')
  async extend(@Param('orgId') orgId: string, @Param('id') id: string, @Param('entryId') entryId: string, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      const e = s ? await this.entry(tx, s.row.id, entryId, s.mayChangeEntry) : null;
      if (!s || !e) return { ok: false as const, error: 'not-found' };
      const days = s.row.functions?.expiryDays;
      if (!days) return { ok: false as const, error: 'list-no-expiry' };
      if (!s.mayChangeEntry(e.added_by)) return { ok: false as const, error: 'forbidden' };
      await tx.execute(sql`UPDATE list_entries SET expires_at = ${sqlNow()} + make_interval(days => ${days}::int) WHERE id = ${e.id}::uuid`);
      return { ok: true as const, list: s.row, callerId: s.callerId };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('list_entries', entryId, 'update', result.callerId, { extended: true }).catch(() => {});
    this.log(orgId, result.callerId, 'list.entry.extend', 'list_entry', entryId);
    void this.changed(orgId, result.list, 'list_entries', entryId).catch(() => {});
    return { ok: true };
  }

  /**
   * "I am interested": tells the one who added the entry, with a short message (a shared list with `contact`). Once
   * per person and entry; a second time changes the message without telling again.
   */
  @Post(':id/entries/:entryId/interest')
  async interest(@Param('orgId') orgId: string, @Param('id') id: string, @Param('entryId') entryId: string, @Body() body: { message?: unknown }, @Req() req: AuthenticatedRequest) {
    const message = typeof body?.message === 'string' ? body.message.trim() : '';
    if (message.length > MAX_INTEREST_MESSAGE) return { ok: false, error: 'list-text-too-long' };
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      const e = s ? await this.entry(tx, s.row.id, entryId, s.mayChangeEntry) : null;
      if (!s || !e) return { ok: false as const, error: 'not-found' };
      if (!s.row.functions?.contact) return { ok: false as const, error: 'list-no-contact' };
      if (!s.mayInterest(e.added_by)) return { ok: false as const, error: 'forbidden' };
      const [row] = (await tx.execute(sql`
        INSERT INTO list_entry_interests (organization_id, entry_id, user_id, message, at)
        VALUES (${orgId}::uuid, ${e.id}::uuid, ${s.callerId}::uuid, ${message}, ${sqlNow()})
        ON CONFLICT (entry_id, user_id) DO UPDATE SET message = EXCLUDED.message
        RETURNING (xmax = 0) AS fresh`)).rows as { fresh: boolean }[];
      // Taken back and shown again: the author is told once a day at most.
      const toldLately = row.fresh && (await tx.execute(sql`
        SELECT 1 FROM notifications
        WHERE organization_id = ${orgId}::uuid AND type = 'list.interest' AND source_table = 'list_entries' AND source_table_uuid = ${e.id}::uuid
          AND data ->> 'from' = ${s.callerId} AND created_at > ${sqlNow()} - interval '1 day'
        LIMIT 1`)).rows.length > 0;
      return { ok: true as const, list: s.row, callerId: s.callerId, entry: e, tell: row.fresh && !toldLately, who: await this.nameOf(tx, s.callerId) };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    this.log(orgId, result.callerId, 'list.entry.interest', 'list_entry', entryId);
    if (result.tell && result.entry.added_by) {
      const who = result.who ?? '—';
      void this.notifications.notifyMany({
        organizationId: orgId, recipientUserIds: [result.entry.added_by], type: 'list.interest',
        title: `${who} is interested in "${result.entry.title}"`, body: message || undefined,
        sourceTable: 'list_entries', sourceTableUuid: entryId, data: { listId: id, from: result.callerId },
        text: { key: 'notice.list.interest', vars: { who, title: result.entry.title } },
      }).catch(() => {});
    }
    void this.changed(orgId, result.list, 'list_entries', entryId).catch(() => {});
    return { ok: true };
  }

  /** Takes one's interest in an entry back. */
  @Delete(':id/entries/:entryId/interest')
  async withdrawInterest(@Param('orgId') orgId: string, @Param('id') id: string, @Param('entryId') entryId: string, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      const e = s ? await this.entry(tx, s.row.id, entryId, s.mayChangeEntry) : null;
      if (!s || !e) return { ok: false as const, error: 'not-found' };
      await tx.execute(sql`DELETE FROM list_entry_interests WHERE entry_id = ${e.id}::uuid AND user_id = ${s.callerId}::uuid`);
      return { ok: true as const, list: s.row, callerId: s.callerId };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.changed(orgId, result.list, 'list_entries', entryId).catch(() => {});
    return { ok: true };
  }

  /** Who is interested in an entry, with their messages: for the one who added it. */
  @Get(':id/entries/:entryId/interests')
  async interests(@Param('orgId') orgId: string, @Param('id') id: string, @Param('entryId') entryId: string, @Req() req: AuthenticatedRequest) {
    const empty = { ok: true as const, interests: [] };
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      const e = s ? await this.entry(tx, s.row.id, entryId, s.mayChangeEntry) : null;
      if (!s || !e) return { ok: false as const, error: 'not-found' };
      const interests = e.added_by === s.callerId ? (await tx.execute(sql`
        SELECT COALESCE(NULLIF(u.display_name, ''), NULLIF(trim(concat_ws(' ', u.first_name, u.last_name)), ''), u.email) AS name, u.email, i.message,
               to_char(i.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at
        FROM list_entry_interests i JOIN users u ON u.id = i.user_id
        WHERE i.entry_id = ${e.id}::uuid ORDER BY i.at`)).rows : [];
      return { ok: true as const, interests };
    });
    return result ?? { ...empty, offline: true };
  }

  /**
   * A keeper who is a person must be one of the organization's (active) people; one a module knows (`keeperRef`) one it
   * knows now, whose name it gives (`keeperName`). The entry's keeper as it was stays even when the module no longer knows them.
   */
  private async keeperOk(db: Db, orgId: string, v: EntryInput, current: EntryStock | null): Promise<boolean> {
    if (v.keeperRef) {
      if (!KEEPER_REF.test(v.keeperRef)) return false;
      const name = (await listKeeperNames(db, orgId, [v.keeperRef])).get(v.keeperRef);
      if (name) v.keeperName = name.slice(0, MAX_KEEPER_NAME);
      else if (current?.keeperRef === v.keeperRef) v.keeperName = current.keeperName ?? null;
      else return false;
      return true;
    }
    if (!v.keeperUserId) return true;
    return (await db.execute(sql`
      SELECT 1 FROM organization_memberships WHERE organization_id = ${orgId}::uuid AND user_id = ${v.keeperUserId}::uuid AND status = 'active'`)).rows.length > 0;
  }

  /** Gives the entries without a number the next ones, oldest first (a list that numbers its entries). */
  private async numberMissing(db: Db, listId: string): Promise<void> {
    await db.execute(sql`SELECT id FROM lists WHERE id = ${listId}::uuid FOR UPDATE`);
    await db.execute(sql`
      UPDATE list_entries e SET number = n.base + n.rn
      FROM (SELECT x.id, row_number() OVER (ORDER BY x.added_at, x.id) AS rn,
                   (SELECT COALESCE(max(y.number), 0) FROM list_entries y WHERE y.list_id = ${listId}::uuid) AS base
            FROM list_entries x WHERE x.list_id = ${listId}::uuid AND x.number IS NULL) n
      WHERE e.id = n.id`);
  }

  /** Adds checked entries to a list (their end with expiry, their numbers with numbering); returns their ids. */
  private async insertEntries(db: Db, orgId: string, list: ListRow, callerId: string, entries: readonly EntryInput[]): Promise<{ id: string }[]> {
    const days = list.functions?.expiryDays ?? null;
    const numbering = list.functions?.numbering === true;
    let next = 0;
    if (numbering) {
      await db.execute(sql`SELECT id FROM lists WHERE id = ${list.id}::uuid FOR UPDATE`);
      const [m] = (await db.execute(sql`SELECT COALESCE(max(number), 0)::int AS n FROM list_entries WHERE list_id = ${list.id}::uuid`)).rows as { n: number }[];
      next = m.n;
    }
    const out: { id: string }[] = [];
    for (const v of entries) {
      const [row] = (await db.execute(sql`
        INSERT INTO list_entries (organization_id, list_id, title, body, category, "values", status, added_by, added_at, expires_at,
                                  number, stock)
        VALUES (${orgId}::uuid, ${list.id}::uuid, ${v.title}, ${v.body}, ${v.category}, ${JSON.stringify(v.values)}::jsonb, ${v.status}, ${callerId}::uuid,
                ${sqlNow()}, ${days ? sql`${sqlNow()} + make_interval(days => ${days}::int)` : null},
                ${numbering ? ++next : null}, ${list.functions?.stock && stockOf(v) ? JSON.stringify(stockOf(v)) : null}::jsonb)
        RETURNING id`)).rows as { id: string }[];
      out.push(row);
    }
    return out;
  }

  /** The list's open stocktaking: when and by whom it started, how many entries are counted. */
  private async openCount(db: Db, listId: string) {
    const [c] = (await db.execute(sql`
      SELECT c.id, to_char(c.started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "startedAt", ${USER_NAME('u')} AS "startedBy",
             (SELECT count(*)::int FROM jsonb_object_keys(c.lines)) AS counted
      FROM list_counts c LEFT JOIN users u ON u.id = c.started_by
      WHERE c.list_id = ${listId}::uuid AND c.closed_at IS NULL`)).rows as { id: string; startedAt: string; startedBy: string | null; counted: number }[];
    return c ?? null;
  }

  /**
   * Imports entries (a CSV or Excel file the page read and mapped, `importEntries`): all or none. Categories and places
   * the list lacks are added when the caller may change the list; each row is checked like a new entry, the failures
   * named by row. With `dryRun` it only checks (`checkListImport`, nothing written, nothing logged) and answers what
   * would come in (`created`) and the rows refused, as the import dialog shows them.
   */
  @Post(':id/entries/import')
  async importRows(@Param('orgId') orgId: string, @Param('id') id: string, @Body() body: { entries?: unknown; newCategories?: unknown; newPlaces?: unknown; dryRun?: unknown }, @Req() req: AuthenticatedRequest) {
    const raw = Array.isArray(body?.entries) ? body.entries : null;
    if (!raw || !raw.length) return { ok: false, error: 'list-import-empty' };
    if (raw.length > MAX_IMPORT_ROWS) return { ok: false, error: 'list-import-too-many' };
    const dryRun = body?.dryRun === true;
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      if (!s) return { ok: false as const, error: 'not-found' };
      if (!s.canAdd) return { ok: false as const, error: 'forbidden' };
      const checked = checkListImport(s.row, raw, { newCategories: body?.newCategories, newPlaces: body?.newPlaces, canChange: s.canChange });
      if (!checked.ok) return checked;
      const { list, clean } = checked;
      if (dryRun || checked.refused) {
        if (!checked.refused) {
          const [count] = (await tx.execute(sql`SELECT count(*)::int AS n FROM list_entries WHERE list_id = ${s.row.id}::uuid`)).rows as { n: number }[];
          if (count.n + clean.length > MAX_ENTRIES) return { ok: false as const, error: 'too-many-entries' };
        }
        if (!dryRun) return { ok: false as const, error: 'list-import-rows', rows: checked.errors.map(({ row, error, field }) => ({ row, error, ...(field ? { field } : {}) })) };
        return { ok: true as const, dryRun: true as const, created: clean.length, updated: 0, refused: checked.refused, rows: checked.errors };
      }
      const [count] = (await tx.execute(sql`SELECT count(*)::int AS n FROM list_entries WHERE list_id = ${s.row.id}::uuid`)).rows as { n: number }[];
      if (count.n + clean.length > MAX_ENTRIES) return { ok: false as const, error: 'too-many-entries' };
      if (checked.changesList) {
        await tx.execute(sql`UPDATE lists SET categories = ${JSON.stringify(list.categories)}::jsonb, functions = ${JSON.stringify(list.functions)}::jsonb WHERE id = ${s.row.id}::uuid`);
      }
      const rows = await this.insertEntries(tx, orgId, list, s.callerId, clean);
      return { ok: true as const, n: rows.length, list: s.row, callerId: s.callerId };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    if ('dryRun' in result) return { ok: true, created: result.created, updated: 0, refused: result.refused, rows: result.rows };
    void this.versions.record('lists', id, 'update', result.callerId, { imported: result.n }).catch(() => {});
    this.log(orgId, result.callerId, 'list.import', 'list', id);
    void this.changed(orgId, result.list, 'list_entries', id).catch(() => {});
    return { ok: true, imported: result.n, created: result.n, updated: 0 };
  }

  /** The organization's people (id and name only), as who keeps a thing, for who adds to a list with stock. */
  @Get(':id/people')
  async people(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      if (!s || !s.row.functions?.stock || !s.canAdd) return { ok: true as const, people: [], groups: [] };
      const groups = await listKeeperGroups(tx, { orgId, callerId: s.callerId, language: await pdfLanguageOf(tx, orgId, s.callerId) });
      const people = (await tx.execute(sql`
        SELECT u.id, ${USER_NAME('u')} AS name
        FROM organization_memberships m JOIN users u ON u.id = m.user_id
        WHERE m.organization_id = ${orgId}::uuid AND m.status = 'active'
        ORDER BY 2`)).rows as { id: string; name: string }[];
      return { ok: true as const, people, groups };
    });
    return result ?? { ok: true, offline: true, people: [], groups: [] };
  }

  /** The list's inventory as PDF (a list with stock), for who sees it: totals by category, then every entry (`listInventoryPdf`). */
  @Get(':id/inventory.pdf')
  async inventory(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response): Promise<void> {
    const pdf = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      return s ? listInventoryPdf(tx, orgId, s, await pdfLanguageOf(tx, orgId, s.callerId)) : null;
    });
    if (!pdf) {
      res.status(404).json({ ok: false, error: 'not-found' });
      return;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(pdf.fileName)}`);
    res.send(pdf.buffer);
  }

  /** Labels with QR codes (A4, 3 × 8) for these entries (`entries`: ids, comma-separated; none: all), for who sees the list. */
  @Get(':id/labels')
  async labels(@Param('orgId') orgId: string, @Param('id') id: string, @Query('entries') entries: string | undefined, @Req() req: AuthenticatedRequest, @Res() res: Response): Promise<void> {
    const ids = (entries ?? '').split(',').map((x) => x.trim()).filter((x) => UUID.test(x)).slice(0, MAX_ENTRIES);
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      if (!s) return null;
      const rows = (await tx.execute(sql`
        SELECT id, title, number, added_by, (expires_at IS NOT NULL AND expires_at <= ${sqlNow()}) AS expired FROM list_entries
        WHERE list_id = ${s.row.id}::uuid ${ids.length ? sql`AND id = ANY(${`{${ids.join(',')}}`}::uuid[])` : sql``}
        ORDER BY number NULLS LAST, lower(title)`)).rows as { id: string; title: string; number: number | null; added_by: string | null; expired: boolean }[];
      return { s, rows: rows.filter((r) => !r.expired || s.mayChangeEntry(r.added_by)) };
    });
    if (!result) {
      res.status(404).json({ ok: false, error: 'not-found' });
      return;
    }
    const { s, rows } = result;
    const base = appBaseUrl();
    const pdf = await listLabelsPdf(rows.map((r) => ({
      title: r.title, number: entryNumber(s.row.functions, r.number), list: s.row.name, url: `${base}/#/lists?list=${s.row.id}&entry=${r.id}`,
    })), s.row.name);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="labels.pdf"`);
    res.send(pdf);
  }

  /** A list's stocktakings, newest first: when, by whom, how many entries counted, not found, changed. */
  @Get(':id/counts')
  async counts(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      if (!s || !s.row.functions?.stock) return { ok: true as const, counts: [] };
      const counts = (await tx.execute(sql`
        SELECT c.id, to_char(c.started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "startedAt",
               to_char(c.closed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "closedAt", ${USER_NAME('u')} AS "startedBy",
               (SELECT count(*)::int FROM jsonb_each(c.lines)) AS counted,
               (SELECT count(*)::int FROM jsonb_each(c.lines) l WHERE (l.value ->> 'found') = 'false') AS missing,
               (SELECT count(*)::int FROM jsonb_each(c.lines) l WHERE (l.value ->> 'found') = 'true' AND (l.value -> 'quantity') IS DISTINCT FROM (l.value -> 'before')) AS changed
        FROM list_counts c LEFT JOIN users u ON u.id = c.started_by
        WHERE c.list_id = ${s.row.id}::uuid ORDER BY c.started_at DESC LIMIT 50`)).rows;
      return { ok: true as const, counts };
    });
    return result ?? { ok: true, offline: true, counts: [] };
  }

  /** A stocktaking's lines: each counted entry with its count, whether it was found, the quantity before, who counted. */
  @Get(':id/counts/:countId')
  async countLines(@Param('orgId') orgId: string, @Param('id') id: string, @Param('countId') countId: string, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      if (!s || !UUID.test(countId)) return { ok: false as const, error: 'not-found' };
      const lines = (await tx.execute(sql`
        SELECT l.key AS "entryId", (l.value ->> 'quantity')::float8 AS quantity, (l.value ->> 'found') = 'true' AS found,
               (l.value ->> 'before')::float8 AS before, ${USER_NAME('u')} AS "countedBy", l.value ->> 'at' AS "countedAt"
        FROM list_counts c CROSS JOIN LATERAL jsonb_each(c.lines) l LEFT JOIN users u ON u.id = (l.value ->> 'by')::uuid
        WHERE c.id = ${countId}::uuid AND c.list_id = ${s.row.id}::uuid`)).rows;
      return { ok: true as const, lines };
    });
    return result ?? { ok: true, offline: true, lines: [] };
  }

  /** Starts a stocktaking (a list with stock; who may change the list; one open at a time). */
  @Post(':id/counts')
  async startCount(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      if (!s) return { ok: false as const, error: 'not-found' };
      if (!s.row.functions?.stock) return { ok: false as const, error: 'list-no-stock' };
      if (!s.canChange) return { ok: false as const, error: 'forbidden' };
      if (await this.openCount(tx, s.row.id)) return { ok: false as const, error: 'list-count-open' };
      const [row] = (await tx.execute(sql`
        INSERT INTO list_counts (organization_id, list_id, started_at, started_by) VALUES (${orgId}::uuid, ${s.row.id}::uuid, ${sqlNow()}, ${s.callerId}::uuid)
        RETURNING id`)).rows as { id: string }[];
      return { ok: true as const, id: row.id, list: s.row, callerId: s.callerId };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    this.log(orgId, result.callerId, 'list.count.start', 'list', id);
    void this.changed(orgId, result.list, 'lists', id).catch(() => {});
    return { ok: true, id: result.id };
  }

  /** Counts one entry in the open stocktaking: its quantity, or not found (`found: false`); whoever may add entries. */
  @Put(':id/counts/:countId/lines/:entryId')
  async countLine(@Param('orgId') orgId: string, @Param('id') id: string, @Param('countId') countId: string, @Param('entryId') entryId: string,
    @Body() body: { quantity?: unknown; found?: unknown }, @Req() req: AuthenticatedRequest) {
    const found = body?.found !== false;
    const q = found ? (typeof body?.quantity === 'number' ? body.quantity : NaN) : null;
    if (found && (q === null || !Number.isFinite(q) || q < 0 || q > MAX_QUANTITY)) return { ok: false, error: 'invalid-list-quantity' };
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      const e = s ? await this.entry(tx, s.row.id, entryId, s.mayChangeEntry) : null;
      if (!s || !e || !UUID.test(countId)) return { ok: false as const, error: 'not-found' };
      if (!s.canAdd) return { ok: false as const, error: 'forbidden' };
      const open = await this.openCount(tx, s.row.id);
      if (!open || open.id !== countId) return { ok: false as const, error: 'list-count-closed' };
      // One key per entry: two people counting at once each write only their entry's line; the quantity before stays the first one seen.
      const [before] = (await tx.execute(sql`SELECT (stock ->> 'quantity')::float8 AS q FROM list_entries WHERE id = ${e.id}::uuid`)).rows as { q: number | null }[];
      const line: CountLine = { quantity: q, found, before: before?.q ?? null, by: s.callerId, at: clock.now().toISOString() };
      await tx.execute(sql`
        UPDATE list_counts SET lines = jsonb_set(lines, ARRAY[${e.id}::text],
          ${JSON.stringify(line)}::jsonb || jsonb_build_object('before', COALESCE(lines -> ${e.id}::text -> 'before', ${JSON.stringify(line.before)}::jsonb)))
        WHERE id = ${countId}::uuid`);
      return { ok: true as const, list: s.row };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.changed(orgId, result.list, 'lists', id).catch(() => {});
    return { ok: true };
  }

  /** Closes the open stocktaking: every counted entry takes its count (one not found: 0) and the day and who counted it. */
  @Put(':id/counts/:countId/close')
  async closeCount(@Param('orgId') orgId: string, @Param('id') id: string, @Param('countId') countId: string, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      if (!s || !UUID.test(countId)) return { ok: false as const, error: 'not-found' };
      if (!s.canChange) return { ok: false as const, error: 'forbidden' };
      const open = await this.openCount(tx, s.row.id);
      if (!open || open.id !== countId) return { ok: false as const, error: 'list-count-closed' };
      await tx.execute(sql`
        UPDATE list_entries e SET stock = COALESCE(e.stock, '{}'::jsonb) || jsonb_build_object(
               'quantity', CASE WHEN (l.value ->> 'found') = 'true' THEN l.value -> 'quantity' ELSE to_jsonb(0) END,
               'countedOn', ${sqlToday(orgId)}::text, 'countedBy', l.value ->> 'by')
        FROM list_counts c CROSS JOIN LATERAL jsonb_each(c.lines) l
        WHERE c.id = ${countId}::uuid AND e.list_id = c.list_id AND e.id = l.key::uuid`);
      await tx.execute(sql`UPDATE list_counts SET closed_at = ${sqlNow()}, closed_by = ${s.callerId}::uuid WHERE id = ${countId}::uuid`);
      return { ok: true as const, list: s.row, callerId: s.callerId, counted: open.counted };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    void this.versions.record('lists', id, 'update', result.callerId, { stocktaking: countId, counted: result.counted }).catch(() => {});
    this.log(orgId, result.callerId, 'list.count.close', 'list', id);
    void this.changed(orgId, result.list, 'list_entries', id).catch(() => {});
    return { ok: true };
  }

  /** Drops the open stocktaking without changing any entry. */
  @Delete(':id/counts/:countId')
  async cancelCount(@Param('orgId') orgId: string, @Param('id') id: string, @Param('countId') countId: string, @Req() req: AuthenticatedRequest) {
    const result = await runInOrg(this.db, orgId, async (tx) => {
      const s = await this.seen(tx, orgId, req, id);
      if (!s || !UUID.test(countId)) return { ok: false as const, error: 'not-found' };
      if (!s.canChange) return { ok: false as const, error: 'forbidden' };
      const open = await this.openCount(tx, s.row.id);
      if (!open || open.id !== countId) return { ok: false as const, error: 'list-count-closed' };
      await tx.execute(sql`DELETE FROM list_counts WHERE id = ${countId}::uuid`);
      return { ok: true as const, list: s.row, callerId: s.callerId };
    });
    if (!result) return { ok: true, offline: true };
    if (!result.ok) return result;
    this.log(orgId, result.callerId, 'list.count.cancel', 'list', id);
    void this.changed(orgId, result.list, 'lists', id).catch(() => {});
    return { ok: true };
  }
}
