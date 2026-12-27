import { Body, Controller, Get, Post, Query, Req } from '@nestjs/common';
import { findPlaces, placeMismatch, type Place } from '@apensum/shared/postcodes';
import { clientIp } from './client-ip';
import { Public } from './jwt.guard';
import { HourlyLimiter } from './password-reset';
import { postcodesOf } from './postcodes';

/** Per address and hour; an office behind one address types many (the web keeps the answers). */
const LOOKUPS_PER_IP = 5000;
const CHECKS_PER_IP = 200;
/** Different postcode and place pairs of one check. */
const MAX_PAIRS = 10_000;

type Caller = { headers?: Record<string, string | string[] | undefined>; socket?: { remoteAddress?: string } };
const text = (v: unknown): string => (typeof v === 'string' ? v.trim().slice(0, 100) : '');

/**
 * Postcodes and places (docs/dev/COUNTRIES.md "Postcodes"): public reference data, nothing of anyone's, so without
 * signing in (a public form's address has the suggestions too); limited per address. Without a database as well.
 */
@Controller('postcodes')
export class PostcodesController {
  private readonly lookups = new HourlyLimiter(LOOKUPS_PER_IP);
  private readonly checks = new HourlyLimiter(CHECKS_PER_IP);

  /** The places for a postcode (`zip`, whole or its beginning), a name (`q`) or both; none for a country without a list. */
  @Public()
  @Get()
  find(@Req() req: Caller, @Query('country') country?: string, @Query('zip') zip?: string, @Query('q') q?: string): { ok: true; places: Place[] } | { ok: false; error: string } {
    if (!this.lookups.allow(clientIp(req), Date.now())) return { ok: false, error: 'too-many-attempts' }; // real time: rate limits
    const index = postcodesOf(text(country).toUpperCase());
    return { ok: true, places: index ? findPlaces(index, { zip: text(zip), q: text(q) }) : [] };
  }

  /** Which pairs (`[country, zip, city]`) do not belong together: their position and the postcode's places. */
  @Public()
  @Post('check')
  check(@Req() req: Caller, @Body() body: { pairs?: unknown }): { ok: true; mismatches: { index: number; places: string[] }[] } | { ok: false; error: string } {
    if (!this.checks.allow(clientIp(req), Date.now())) return { ok: false, error: 'too-many-attempts' }; // real time: rate limits
    const pairs = Array.isArray(body?.pairs) ? body.pairs.slice(0, MAX_PAIRS) : [];
    const mismatches = pairs.flatMap((p: unknown, i) => {
      const [country, zip, city] = Array.isArray(p) ? p.map(text) : [];
      const index = postcodesOf(country);
      const places = index && zip && city ? placeMismatch(index, zip, city) : null;
      return places ? [{ index: i, places: places.slice(0, 5) }] : [];
    });
    return { ok: true, mismatches };
  }
}
