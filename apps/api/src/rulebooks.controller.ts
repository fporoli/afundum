import { Body, Controller, Delete, Get, Param, Post, Put, Query, Req } from '@nestjs/common';
import { isIsoDate } from '@apensum/shared/worktime';
import { rulebooks, type Rulebook } from '@apensum/shared/country';
import { MAX_RULEBOOK_CONTEXT, confirmedCircumstances } from '@apensum/shared/rulebook';
import { callerUserId } from './access';
import { AuditService } from './audit.service';
import { orgCountry } from './country';
import { DbService, type Db } from './db.service';
import type { AuthenticatedRequest } from './jwt.guard';
import { RulebooksService } from './rulebooks.service';
import { VersionsService } from './versions.service';

/** A month (yyyy-mm) as [from, toExclusive), or null. */
export function monthRange(month: unknown): { from: string; toExclusive: string } | null {
  if (typeof month !== 'string' || !/^\d{4}-\d{2}$/.test(month) || !isIsoDate(`${month}-01`)) return null;
  const [y, m] = month.split('-').map(Number);
  return { from: `${month}-01`, toExclusive: m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01` };
}

/** Rare rules of the law checked against recorded times, on the Reports page (rulebooks.service.ts, docs/dev/AI.md "Rulebooks"). */
@Controller('organizations/:orgId/rulebooks')
export class RulebooksController {
  constructor(
    private readonly db: DbService,
    private readonly service: RulebooksService,
    private readonly audit: AuditService,
    private readonly versions: VersionsService,
  ) {}

  /** The rulebook, the month and the person, checked against what the caller may know. */
  private async person(db: Db, orgId: string, key: string, req: AuthenticatedRequest, userId: unknown, month: unknown) {
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    const range = monthRange(month);
    if (!range) return { ok: false as const, error: 'invalid-month' };
    const book = rulebooks(await orgCountry(db, orgId)).find((b) => b.key === key);
    if (!book) return { ok: false as const, error: 'unknown-rulebook' };
    const found = await this.service.people(db, orgId, callerId, book, range.from);
    if ('error' in found) return { ok: false as const, error: found.error };
    const person = found.people.find((p) => p.id === userId);
    if (!person) return { ok: false as const, error: 'unknown-user' };
    return { ok: true as const, book, range, callerId: found.callerId, person };
  }

  /** The audit log says what was done, of whom only where the rulebook is for everyone of an age: else the entry would tell of a pregnancy. */
  private log(orgId: string, a: { book: Rulebook; callerId: string; person: { id: string } }, action: string) {
    const [type, id] = a.book.told ? ['organization', orgId] : ['user', a.person.id];
    void this.audit.record(orgId, a.callerId, action, type, id).catch(() => {});
  }

  /** The country's rulebooks with the people each is for in the month, of those the caller may know it of. */
  @Get()
  async list(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest, @Query('month') month?: string) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true, rulebooks: [] };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    const range = monthRange(month);
    if (!range) return { ok: false, error: 'invalid-month', rulebooks: [] };
    const out: { key: string; people: { id: string; name: string; saved: boolean }[] }[] = [];
    for (const book of rulebooks(await orgCountry(db, orgId))) {
      const found = await this.service.people(db, orgId, callerId, book, range.from);
      if ('error' in found) return { ok: false, error: found.error, rulebooks: [] };
      const saved = found.people.length ? await this.service.savedIds(db, orgId, book) : new Set<string>();
      out.push({ key: book.key, people: found.people.map((p) => ({ id: p.id, name: p.name, saved: saved.has(p.id) })) });
    }
    return { ok: true, rulebooks: out };
  }

  /** `{ userId, month, context }`: the verdicts, the circumstances read out of `context` and the days they name. */
  @Post(':key/check')
  async check(@Param('orgId') orgId: string, @Param('key') key: string, @Req() req: AuthenticatedRequest, @Body() body: { userId?: unknown; month?: unknown; context?: unknown } | null) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const a = await this.person(db, orgId, key, req, body?.userId, body?.month);
    if (!a.ok) return a;
    const context = typeof body?.context === 'string' ? body.context.trim().slice(0, MAX_RULEBOOK_CONTEXT) : '';
    const result = await this.service.check(db, orgId, a.callerId, a.book, a.person, a.range.from, a.range.toExclusive, context, await this.service.saved(db, orgId, a.book, a.person.id));
    // That a check ran, never what it found or what was written.
    this.log(orgId, a, 'rulebook.check');
    return { ok: true, ...result };
  }

  /** What HR saved about a person: `saved` is null or `{ context, known, confirmedOn }`. */
  @Get(':key/people/:userId')
  async saved(@Param('orgId') orgId: string, @Param('key') key: string, @Param('userId') userId: string, @Req() req: AuthenticatedRequest, @Query('month') month?: string) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true, saved: null };
    const a = await this.person(db, orgId, key, req, userId, month);
    if (!a.ok) return a;
    return { ok: true, saved: await this.service.saved(db, orgId, a.book, a.person.id) };
  }

  /** `{ month, context, known }`: keeps the circumstances as the caller confirmed them, for this and the months to come. */
  @Put(':key/people/:userId')
  async save(@Param('orgId') orgId: string, @Param('key') key: string, @Param('userId') userId: string, @Req() req: AuthenticatedRequest, @Body() body: { month?: unknown; context?: unknown; known?: unknown } | null) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const a = await this.person(db, orgId, key, req, userId, body?.month);
    if (!a.ok) return a;
    const context = typeof body?.context === 'string' ? body.context.trim().slice(0, MAX_RULEBOOK_CONTEXT) : '';
    const known = confirmedCircumstances(body?.known, a.book, context);
    if (!Object.keys(known).length) return { ok: false, error: 'invalid-circumstances' };
    if (a.book.told && !a.book.told.dates.some((key) => known[key])) return { ok: false, error: 'rulebook-date-missing' };
    const id = await this.service.save(db, orgId, a.callerId, a.book, a.person.id, context, known);
    // That something was saved, never what.
    void this.versions.record('rulebook_circumstances', id, 'update_delta', a.callerId, { organization_id: orgId, payload: 'changed' }).catch(() => {});
    this.log(orgId, a, 'rulebook.save');
    return { ok: true };
  }

  @Delete(':key/people/:userId')
  async forget(@Param('orgId') orgId: string, @Param('key') key: string, @Param('userId') userId: string, @Req() req: AuthenticatedRequest, @Query('month') month?: string) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const a = await this.person(db, orgId, key, req, userId, month);
    if (!a.ok) return a;
    const id = await this.service.forget(db, orgId, a.book, a.person.id);
    if (id) {
      void this.versions.record('rulebook_circumstances', id, 'delete', a.callerId, { organization_id: orgId }).catch(() => {});
      this.log(orgId, a, 'rulebook.delete');
    }
    return { ok: true };
  }
}
