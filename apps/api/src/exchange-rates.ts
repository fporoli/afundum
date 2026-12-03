import { sql } from 'drizzle-orm';
import type { ExchangeRate } from '@apensum/shared/exchangeRates';
import type { Executor } from './access';
import { FALLBACK_CURRENCY, countryCurrency } from '@apensum/shared/country';

/**
 * Reporting currency when an organization has no `settings.defaultCurrency` and its country no pack (as
 * orgs.controller.ts); with a pack, the pack's currency (`countryCurrency`).
 */
export const FALLBACK_REPORTING_CURRENCY = FALLBACK_CURRENCY;

/**
 * The exchange rates in force for an organization: its own, and the defaults for every organization
 * (organization_id NULL, from changesets) for each currency pair it keeps none of. `r` is the row alias.
 */
export function effectiveRates(orgId: string) {
  return sql`(r.organization_id = ${orgId}::uuid OR (r.organization_id IS NULL AND NOT EXISTS (
    SELECT 1 FROM exchange_rates o WHERE o.organization_id = ${orgId}::uuid AND o.currency = r.currency AND o.target_currency = r.target_currency)))`;
}

/** The organization's reporting currency (`settings.defaultCurrency`), else its country's (`countryCurrency`). */
export async function reportingCurrencyOf(db: Executor, orgId: string): Promise<string> {
  const rows = await db.execute(sql`SELECT settings->>'defaultCurrency' AS currency, country FROM organizations WHERE id = ${orgId}::uuid`);
  const row = rows.rows[0] as { currency?: string | null; country?: string | null } | undefined;
  return typeof row?.currency === 'string' && /^[A-Z]{3}$/.test(row.currency) ? row.currency : countryCurrency(row?.country);
}

/** The rates in force for an organization (`exchangeRateOn` picks the one for a date). */
export async function exchangeRatesOf(db: Executor, orgId: string): Promise<ExchangeRate[]> {
  const rows = await db.execute(sql`
    SELECT currency, target_currency, valid_from::text AS valid_from, rate::float8 AS rate
    FROM exchange_rates r WHERE ${effectiveRates(orgId)}`);
  return (rows.rows as { currency: string; target_currency: string; valid_from: string; rate: number }[]).map((r) => ({
    currency: r.currency, targetCurrency: r.target_currency, validFrom: r.valid_from, rate: Number(r.rate),
  }));
}
