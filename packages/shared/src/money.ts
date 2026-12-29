/**
 * Money to the cent, for the core and the modules: one way of rounding, so that an invoice, its booking and the VAT
 * return agree. Pure, used by the API, the web and the plugins. Keep it erasable TypeScript.
 */

/** Rounded to the cent: half a cent goes up, also where the binary number lies just below it (0.35 × 95.50 = 33.425), and down for an amount below zero. */
export function cents(n: number): number {
  return Math.sign(n) * Math.round(Math.abs(n) * 100 + 1e-6) / 100 + 0;
}

/** How amounts were rounded until the end of 2026, at exactly half a cent sometimes down: only to show again what was issued or booked then (`asSettled`). */
export const centsBefore = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * What was settled (an issued invoice, a booked VAT return), worked out again from its lines so that it comes to the
 * amount it was settled with, also where that was rounded as before; `settled` null: not settled yet.
 */
export function asSettled<T>(make: (round: (n: number) => number) => T, amount: (made: T) => number, settled: number | null): T {
  const now = make(cents);
  if (settled === null || amount(now) === settled) return now;
  const before = make(centsBefore);
  return amount(before) === settled ? before : now;
}
