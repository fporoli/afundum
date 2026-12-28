import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { isIsoDate } from '@apensum/shared/worktime';
import { rulebooks } from '@apensum/shared/country';
import { MAX_RULEBOOK_CONTEXT } from '@apensum/shared/rulebook';
import { callerUserId } from './access';
import { AuditService } from './audit.service';
import { orgCountry } from './country';
import { DbService } from './db.service';
import type { AuthenticatedRequest } from './jwt.guard';
import { RulebooksService } from './rulebooks.service';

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
  ) {}

  /** The country's rulebooks with the people each is for in the month, of those the caller may know it of. */
  @Get()
  async list(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest, @Query('month') month?: string) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true, rulebooks: [] };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    const range = monthRange(month);
    if (!range) return { ok: false, error: 'invalid-month', rulebooks: [] };
    const out: { key: string; people: { id: string; name: string }[] }[] = [];
    for (const book of rulebooks(await orgCountry(db, orgId))) {
      const found = await this.service.people(db, orgId, callerId, book, range.from);
      if ('error' in found) return { ok: false, error: found.error, rulebooks: [] };
      out.push({ key: book.key, people: found.people.map((p) => ({ id: p.id, name: p.name })) });
    }
    return { ok: true, rulebooks: out };
  }

  /** `{ userId, month, context }`: the verdicts, the circumstances read out of `context` and the days they name. */
  @Post(':key/check')
  async check(@Param('orgId') orgId: string, @Param('key') key: string, @Req() req: AuthenticatedRequest, @Body() body: { userId?: unknown; month?: unknown; context?: unknown } | null) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    const range = monthRange(body?.month);
    if (!range) return { ok: false, error: 'invalid-month' };
    const book = rulebooks(await orgCountry(db, orgId)).find((b) => b.key === key);
    if (!book) return { ok: false, error: 'unknown-rulebook' };
    const found = await this.service.people(db, orgId, callerId, book, range.from);
    if ('error' in found) return { ok: false, error: found.error };
    const person = found.people.find((p) => p.id === body?.userId);
    if (!person) return { ok: false, error: 'unknown-user' };
    const context = typeof body?.context === 'string' ? body.context.trim().slice(0, MAX_RULEBOOK_CONTEXT) : '';
    const result = await this.service.check(db, orgId, found.callerId, book, person, range.from, range.toExclusive, context);
    // That a check ran, never what it found or what was written.
    void this.audit.record(orgId, found.callerId, 'rulebook.check', 'user', person.id).catch(() => {});
    return { ok: true, ...result };
  }
}
