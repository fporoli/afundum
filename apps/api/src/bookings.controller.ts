import { Controller, Get, Param, Query, Req } from '@nestjs/common';
import { bookingPeriodError, bookingTotals } from '@apensum/shared/bookings';
import { callerUserId, isOrgMember } from './access';
import { BOOKING_LANGS, BookingsService, type BookingLang } from './bookings.service';
import { DbService } from './db.service';
import { reportingCurrencyOf } from './exchange-rates';
import type { AuthenticatedRequest } from './jwt.guard';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The booking export (docs/dev/FEATURES.md "Booking export", bookings.service.ts): what the modules hand over to the
 * organization's accounting for a period. Each source's lines only for who holds its objects (billing's for
 * `nav.billing`, ...); the browser writes the file (CSV or Banana, packages/shared/src/bookings.ts). Read only.
 */
@Controller()
export class BookingsController {
  constructor(private readonly dbService: DbService, private readonly bookings: BookingsService) {}

  /** The sources the caller sees (for the page: whether to offer the export at all). */
  @Get('organizations/:orgId/bookings/sources')
  async sources(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true, sources: [] };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !UUID.test(orgId) || !(await isOrgMember(db, orgId, callerId))) return { ok: true, sources: [] };
    const sources = await this.bookings.sources(db, orgId, callerId);
    return { ok: true, sources: sources.map((s) => ({ key: s.key, caption: s.caption })), baseCurrency: await reportingCurrencyOf(db, orgId) };
  }

  /**
   * `?from=YYYY-MM-DD&to=YYYY-MM-DD&lang=de`: the lines of the period, sorted by date, with each source's count or
   * why it has none, the totals per currency and the base currency (Banana's file takes only that one).
   */
  @Get('organizations/:orgId/bookings')
  async list(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest,
    @Query('from') from?: string, @Query('to') to?: string, @Query('lang') lang?: string) {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, offline: true, parts: [], lines: [], totals: [] };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !UUID.test(orgId) || !(await isOrgMember(db, orgId, callerId))) return { ok: false, error: 'forbidden' };
    const bad = bookingPeriodError(from, to);
    if (bad) return { ok: false, error: bad };
    const language: BookingLang = (BOOKING_LANGS as readonly string[]).includes(lang ?? '') ? (lang as BookingLang) : 'de';
    const { parts, lines } = await this.bookings.export(db, { orgId, callerId, from: from!, to: to!, lang: language });
    if (!parts.length) return { ok: false, error: 'forbidden' };
    return { ok: true, from, to, parts, lines, totals: bookingTotals(lines), baseCurrency: await reportingCurrencyOf(db, orgId) };
  }
}
