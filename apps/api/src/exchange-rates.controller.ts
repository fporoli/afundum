import { Body, Controller, Delete, Get, Param, Post, Req } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { validateExchangeRate } from '@apensum/shared/exchangeRates';
import { callerUserId, can, isOrgMember } from './access';
import { DbService, runInOrg } from './db.service';
import {
  defaultExchangeRates,
  exchangeRateTemplateKey,
  markKnownExchangeRates,
  pendingExchangeRateDefaults,
  reportingCurrencyOf,
} from './exchange-rates';
import type { AuthenticatedRequest } from './jwt.guard';
import { VersionsService } from './versions.service';

/**
 * Exchange rates an organization owns (`exchange_rates`, organization_id NOT NULL), with Git CSV defaults
 * (`templates/exchange-rates.csv`) seeded on org setup and offered to admins when new defaults arrive.
 * Whatever was converted keeps the rate it was converted with. Modules use `exchangeRatesOf` (`exchange-rates.ts`).
 */
@Controller('organizations/:orgId/exchange-rates')
export class ExchangeRatesController {
  constructor(
    private readonly db: DbService,
    private readonly versions: VersionsService,
  ) {}

  @Get()
  async list(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId || !(await isOrgMember(tx, orgId, callerId))) {
        return { ok: true, rates: [], reportingCurrency: null, editable: false, pendingDefaults: [] };
      }
      const rows = await tx.execute(sql`
        SELECT id, currency, target_currency, valid_from::text AS valid_from, rate::float8 AS rate
        FROM exchange_rates WHERE organization_id = ${orgId}::uuid
        ORDER BY currency, valid_from DESC`);
      const reportingCurrency = await reportingCurrencyOf(tx, orgId);
      const editable = await can(tx, orgId, callerId, 'nav.orgSettings', 'edit');
      const rates = (rows.rows as { id: string; currency: string; target_currency: string; valid_from: string; rate: number }[]).map((r) => ({
        id: r.id, currency: r.currency, targetCurrency: r.target_currency, validFrom: r.valid_from, rate: Number(r.rate),
      }));
      const pendingDefaults = editable ? await pendingExchangeRateDefaults(tx, orgId, reportingCurrency, rates) : [];
      return { ok: true, reportingCurrency, editable, rates, pendingDefaults };
    });
    return out ?? { ok: true, offline: true, rates: [], reportingCurrency: null, editable: false, pendingDefaults: [] };
  }

  /** Adds a rate, or replaces the one of the same currency and date. */
  @Post()
  async upsert(@Param('orgId') orgId: string, @Body() body: unknown, @Req() req: AuthenticatedRequest) {
    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId || !(await can(tx, orgId, callerId, 'nav.orgSettings', 'edit'))) return { ok: false as const, error: 'forbidden' };
      const reportingCurrency = await reportingCurrencyOf(tx, orgId);
      const checked = validateExchangeRate(body, reportingCurrency);
      if (!checked.ok) return checked as { ok: false; error: string };
      const { currency, validFrom, rate } = checked.value;
      const rows = await tx.execute(sql`
        INSERT INTO exchange_rates (organization_id, currency, target_currency, valid_from, rate)
        VALUES (${orgId}::uuid, ${currency}, ${reportingCurrency}, ${validFrom}::date, ${rate})
        ON CONFLICT (organization_id, currency, target_currency, valid_from) DO UPDATE SET rate = EXCLUDED.rate
        RETURNING id`);
      const id = String((rows.rows[0] as { id: string }).id);
      return { ok: true as const, id, callerId, record: { organization_id: orgId, currency, target_currency: reportingCurrency, valid_from: validFrom, rate } };
    });
    if (!out) return { ok: true, offline: true };
    if (!out.ok) return out;
    void this.versions.record('exchange_rates', out.id, 'update_delta', out.callerId, out.record).catch(() => {});
    return { ok: true, id: out.id };
  }

  /** Copies pending Git CSV template rates for the organization's reporting currency into `exchange_rates`. */
  @Post('apply-defaults')
  async applyDefaults(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId || !(await can(tx, orgId, callerId, 'nav.orgSettings', 'edit'))) return { ok: false as const, error: 'forbidden' };
      const reportingCurrency = await reportingCurrencyOf(tx, orgId);
      const existingRows = await tx.execute(sql`
        SELECT currency, target_currency, valid_from::text AS valid_from, rate::float8 AS rate
        FROM exchange_rates WHERE organization_id = ${orgId}::uuid`);
      const existing = (existingRows.rows as { currency: string; target_currency: string; valid_from: string; rate: number }[]).map((r) => ({
        currency: r.currency, targetCurrency: r.target_currency, validFrom: r.valid_from, rate: Number(r.rate),
      }));
      const pending = await pendingExchangeRateDefaults(tx, orgId, reportingCurrency, existing);
      const inserted: { id: string; record: Record<string, unknown> }[] = [];
      for (const r of pending) {
        const res = await tx.execute(sql`
          INSERT INTO exchange_rates (organization_id, currency, target_currency, valid_from, rate)
          VALUES (${orgId}::uuid, ${r.currency}, ${r.targetCurrency}, ${r.validFrom}::date, ${r.rate})
          ON CONFLICT (organization_id, currency, target_currency, valid_from) DO NOTHING
          RETURNING id`);
        if (res.rows[0]) {
          inserted.push({
            id: String((res.rows[0] as { id: string }).id),
            record: { organization_id: orgId, currency: r.currency, target_currency: r.targetCurrency, valid_from: r.validFrom, rate: r.rate },
          });
        }
      }
      await markKnownExchangeRates(tx, orgId, pending.map((r) => exchangeRateTemplateKey(r)));
      return { ok: true as const, callerId, inserted };
    });
    if (!out) return { ok: true, offline: true, applied: 0 };
    if (!out.ok) return out;
    for (const item of out.inserted) {
      void this.versions.record('exchange_rates', item.id, 'insert', out.callerId, item.record).catch(() => {});
    }
    return { ok: true, applied: out.inserted.length };
  }

  /** Marks pending Git CSV template rates as dismissed so they are not offered again. */
  @Post('dismiss-defaults')
  async dismissDefaults(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId || !(await can(tx, orgId, callerId, 'nav.orgSettings', 'edit'))) return { ok: false as const, error: 'forbidden' };
      const reportingCurrency = await reportingCurrencyOf(tx, orgId);
      const existingRows = await tx.execute(sql`
        SELECT currency, target_currency, valid_from::text AS valid_from, rate::float8 AS rate
        FROM exchange_rates WHERE organization_id = ${orgId}::uuid`);
      const existing = (existingRows.rows as { currency: string; target_currency: string; valid_from: string; rate: number }[]).map((r) => ({
        currency: r.currency, targetCurrency: r.target_currency, validFrom: r.valid_from, rate: Number(r.rate),
      }));
      const pending = await pendingExchangeRateDefaults(tx, orgId, reportingCurrency, existing);
      await markKnownExchangeRates(tx, orgId, pending.map((r) => exchangeRateTemplateKey(r)));
      return { ok: true as const };
    });
    return out ?? { ok: true, offline: true };
  }

  @Delete(':id')
  async remove(@Param('orgId') orgId: string, @Param('id') id: string, @Req() req: AuthenticatedRequest) {
    if (!/^[0-9a-f-]{36}$/.test(id)) return { ok: false, error: 'not-found' };
    const out = await runInOrg(this.db, orgId, async (tx) => {
      const callerId = req.user ? await callerUserId(tx, req.user) : null;
      if (!callerId || !(await can(tx, orgId, callerId, 'nav.orgSettings', 'edit'))) return { ok: false as const, error: 'forbidden' };
      const rows = await tx.execute(sql`DELETE FROM exchange_rates WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid RETURNING *, valid_from::text AS valid_from_text`);
      if (rows.rows.length === 0) return { ok: false as const, error: 'not-found' };
      const deleted = rows.rows[0] as { currency: string; target_currency: string; valid_from_text: string };
      const tplKey = exchangeRateTemplateKey({
        currency: deleted.currency, targetCurrency: deleted.target_currency, validFrom: deleted.valid_from_text,
      });
      if (defaultExchangeRates().some((r) => exchangeRateTemplateKey(r) === tplKey)) {
        await markKnownExchangeRates(tx, orgId, [tplKey]);
      }
      return { ok: true as const, callerId, row: rows.rows[0] };
    });
    if (!out) return { ok: true, offline: true };
    if (!out.ok) return out;
    void this.versions.record('exchange_rates', id, 'delete', out.callerId, out.row).catch(() => {});
    return { ok: true };
  }
}
