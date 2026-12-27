/**
 * Value added tax rates by country and day, from the country packs (`vatRates`; Switzerland's MWST in `country/ch.ts`),
 * and the VAT a booking line carries (`@apensum/shared/bookings`): what a module that bills or pays hands to the books.
 * Pure, used by the API, the web and the plugins. Keep it erasable TypeScript.
 */
import { countryPack } from './country/index.ts';
import type { VatKind } from './country/types.ts';

export type { VatKind } from './country/types.ts';
export const VAT_KINDS: readonly VatKind[] = ['standard', 'reduced', 'accommodation', 'reduced2', 'superReduced'];

const cents = (n: number) => Math.round(n * 100) / 100;

/** The country's rate in percent of a kind on a day (YYYY-MM-DD); null when its pack knows no VAT rates or no such kind then. */
export function vatRateOn(country: unknown, kind: VatKind, day: string): number | null {
  const rates = countryPack(country)?.vatRates;
  if (!rates?.length) return null;
  return (rates.find((r) => day >= r.from) ?? rates[rates.length - 1])[kind] ?? null;
}

/** The kinds of rate the country has on a day, in the order of `VAT_KINDS`; none when its pack knows no VAT rates. */
export const vatKindsOn = (country: unknown, day: string): VatKind[] => VAT_KINDS.filter((k) => vatRateOn(country, k, day) !== null);

/**
 * The kind of a rate in percent (e.g. 8.1) on a day: `exempt` for 0, null when it is none of the country's rates
 * then (or its pack knows none).
 */
export function vatKindOfRate(country: unknown, rate: number, day: string): VatKind | 'exempt' | null {
  if (rate === 0) return 'exempt';
  return VAT_KINDS.find((k) => { const r = vatRateOn(country, k, day); return r !== null && Math.abs(r - rate) < 0.05; }) ?? null;
}

/** The VAT contained in a gross amount at a rate in percent, to the cent. */
export const vatIn = (gross: number, rate: number): number => (rate ? cents((gross * rate) / (100 + rate)) : 0);

/** The prefixes of the member states' VAT numbers (Greece's is EL; XI: Northern Ireland, for goods). */
const EU_VAT = /^(AT|BE|BG|CY|CZ|DE|DK|EE|EL|ES|FI|FR|HR|HU|IE|IT|LT|LU|LV|MT|NL|PL|PT|RO|SE|SI|SK|XI)[0-9A-Z+*]{2,12}$/;

/** A VAT number of a member state as the authorities take it (no spaces, dots or dashes, capitals, EL for Greece); null when it is none. */
export function euVatId(v: unknown): string | null {
  const id = typeof v === 'string' ? v.toUpperCase().replace(/[\s.\-/]/g, '').replace(/^GR/, 'EL') : '';
  return EU_VAT.test(id) ? id : null;
}
