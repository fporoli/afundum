import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import type { ExchangeRate } from '@apensum/shared/exchangeRates';
import type { Executor } from './access';
import { FALLBACK_CURRENCY, countryCurrency } from '@apensum/shared/country';

/**
 * Reporting currency when an organization has no `settings.defaultCurrency` and its country no pack (as
 * orgs.controller.ts); with a pack, the pack's currency (`countryCurrency`).
 */
export const FALLBACK_REPORTING_CURRENCY = FALLBACK_CURRENCY;

const TEMPLATE_PATH = join(__dirname, '..', 'templates', 'exchange-rates.csv');
let cachedTemplateRates: readonly ExchangeRate[] | null = null;

/** Parses `currency,target_currency,valid_from,rate` CSV lines into validated ExchangeRate rows. */
export function parseExchangeRatesCsv(csv: string): ExchangeRate[] {
  const lines = csv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  if (lines.length === 0) return [];
  const start = lines[0].toLowerCase().startsWith('currency,') ? 1 : 0;
  const out: ExchangeRate[] = [];
  for (let i = start; i < lines.length; i++) {
    const parts = lines[i].split(',').map((s) => s.trim());
    if (parts.length !== 4) throw new Error(`exchange-rates.csv line ${i + 1}: expected 4 columns`);
    const [currencyRaw, targetRaw, validFrom, rateRaw] = parts;
    const currency = currencyRaw.toUpperCase();
    const targetCurrency = targetRaw.toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency) || !/^[A-Z]{3}$/.test(targetCurrency) || currency === targetCurrency) {
      throw new Error(`exchange-rates.csv line ${i + 1}: invalid currency pair ${currency}->${targetCurrency}`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(validFrom) || Number.isNaN(Date.parse(`${validFrom}T00:00:00Z`))) {
      throw new Error(`exchange-rates.csv line ${i + 1}: invalid date ${validFrom}`);
    }
    const rate = Number(rateRaw);
    if (!Number.isFinite(rate) || rate <= 0) {
      throw new Error(`exchange-rates.csv line ${i + 1}: invalid rate ${rateRaw}`);
    }
    out.push({ currency, targetCurrency, validFrom, rate: Math.round(rate * 1e8) / 1e8 });
  }
  return out;
}

/** Git-managed template exchange rates from `apps/api/templates/exchange-rates.csv`. */
export function defaultExchangeRates(): readonly ExchangeRate[] {
  if (!cachedTemplateRates) {
    cachedTemplateRates = parseExchangeRatesCsv(readFileSync(TEMPLATE_PATH, 'utf8'));
  }
  return cachedTemplateRates;
}

/** Stable identifier for a template exchange rate entry tracked in `organizations.settings.knownExchangeRates`. */
export function exchangeRateTemplateKey(r: Pick<ExchangeRate, 'currency' | 'targetCurrency' | 'validFrom'>): string {
  return `${r.currency}->${r.targetCurrency}@${r.validFrom}`;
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
    FROM exchange_rates WHERE organization_id = ${orgId}::uuid`);
  return (rows.rows as { currency: string; target_currency: string; valid_from: string; rate: number }[]).map((r) => ({
    currency: r.currency, targetCurrency: r.target_currency, validFrom: r.valid_from, rate: Number(r.rate),
  }));
}

export async function knownExchangeRatesOf(db: Executor, orgId: string): Promise<Set<string>> {
  const rows = await db.execute(sql`SELECT settings->'knownExchangeRates' AS known FROM organizations WHERE id = ${orgId}::uuid`);
  const raw = (rows.rows[0] as { known?: unknown } | undefined)?.known;
  if (!Array.isArray(raw)) return new Set();
  return new Set(raw.filter((x): x is string => typeof x === 'string'));
}

/** Marks template rate keys as known/seen for the organization so dismissed/deleted rates are not re-offered. */
export async function markKnownExchangeRates(db: Executor, orgId: string, keys: readonly string[]): Promise<void> {
  if (keys.length === 0) return;
  const known = await knownExchangeRatesOf(db, orgId);
  for (const k of keys) known.add(k);
  const merged = JSON.stringify({ knownExchangeRates: [...known].sort() });
  await db.execute(sql`UPDATE organizations SET settings = COALESCE(settings, '{}'::jsonb) || ${merged}::jsonb WHERE id = ${orgId}::uuid`);
}

/** Template rates matching the org's reporting currency that are neither present nor dismissed/known yet. */
export async function pendingExchangeRateDefaults(
  db: Executor,
  orgId: string,
  reportingCurrency: string,
  existing: readonly ExchangeRate[],
): Promise<ExchangeRate[]> {
  const known = await knownExchangeRatesOf(db, orgId);
  const present = new Set(existing.map((r) => exchangeRateTemplateKey(r)));
  return defaultExchangeRates().filter(
    (r) => r.targetCurrency === reportingCurrency && !present.has(exchangeRateTemplateKey(r)) && !known.has(exchangeRateTemplateKey(r)),
  );
}

/** Seeds matching Git CSV template rates into an organization (at initial setup or when admin applies defaults). */
export async function seedDefaultExchangeRates(db: Executor, orgId: string, reportingCurrency?: string): Promise<number> {
  const cur = reportingCurrency ?? (await reportingCurrencyOf(db, orgId));
  const candidates = defaultExchangeRates().filter((r) => r.targetCurrency === cur);
  if (candidates.length === 0) return 0;
  for (const r of candidates) {
    await db.execute(sql`
      INSERT INTO exchange_rates (organization_id, currency, target_currency, valid_from, rate)
      VALUES (${orgId}::uuid, ${r.currency}, ${r.targetCurrency}, ${r.validFrom}::date, ${r.rate})
      ON CONFLICT (organization_id, currency, target_currency, valid_from) DO NOTHING`);
  }
  await markKnownExchangeRates(db, orgId, candidates.map((r) => exchangeRateTemplateKey(r)));
  return candidates.length;
}

/**
 * Seeds CSV default rates once when an organization configures a currency for the first time
 * (neither existing rates for that target currency nor previously seen/dismissed template keys).
 */
export async function seedDefaultExchangeRatesOnSetup(db: Executor, orgId: string): Promise<number> {
  const cur = await reportingCurrencyOf(db, orgId);
  const candidates = defaultExchangeRates().filter((r) => r.targetCurrency === cur);
  if (candidates.length === 0) return 0;
  const known = await knownExchangeRatesOf(db, orgId);
  if (candidates.some((r) => known.has(exchangeRateTemplateKey(r)))) return 0;
  const existing = await db.execute(sql`
    SELECT 1 FROM exchange_rates WHERE organization_id = ${orgId}::uuid AND target_currency = ${cur} LIMIT 1`);
  if (existing.rows.length > 0) return 0;
  return seedDefaultExchangeRates(db, orgId, cur);
}
