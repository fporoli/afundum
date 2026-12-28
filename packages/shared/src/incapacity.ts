// An organization's choice among its country's incapacity rules (`organizations.settings.incapacity`): the scale of
// salary continuation and a daily sickness allowance insurance that replaces it (docs/dev/COUNTRIES.md "Incapacity").
// Erasable TypeScript; relative imports name the `.ts` file.

import { incapacityLaw } from './country/index.ts';
import type { IncapacityLaw, IncapacitySettings, SicknessInsurance } from './country/types.ts';

const intIn = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

/** An insurance as stored or sent: undefined when invalid, null when none. */
function insuranceOf(v: unknown, law: IncapacityLaw): SicknessInsurance | null | undefined {
  if (v === null || v === undefined) return null;
  if (!law.insurance || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const k = v as Record<string, unknown>;
  const { minPercent, maxWaitingDays, windowDays } = law.insurance;
  if (!intIn(k.waitingDays, 0, maxWaitingDays) || !intIn(k.percent, minPercent, 100) || !intIn(k.maxDays, 1, windowDays)) return undefined;
  return { waitingDays: k.waitingDays, percent: k.percent, maxDays: k.maxDays };
}

/** The organization's settings, defaults where unset or invalid; null where the country has no such rules. */
export function resolveIncapacitySettings(stored: unknown, country: unknown): IncapacitySettings | null {
  const law = incapacityLaw(country);
  if (!law) return null;
  const s = stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {};
  const scale = law.scales.some((x) => x.key === s.scale) ? (s.scale as string) : law.scales[0].key;
  // One the law asks for always applies: its defaults where none is set.
  return { scale, insurance: insuranceOf(s.insurance, law) ?? (law.insurance?.compulsory ? law.insurance.defaults : null) };
}

/** A sent settings object, checked against the country's rules. */
export function validateIncapacitySettings(body: unknown, country: unknown): { ok: true; value: IncapacitySettings } | { ok: false; error: string } {
  const law = incapacityLaw(country);
  if (!law) return { ok: false, error: 'unsupported-country' };
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'invalid-incapacity-settings' };
  const b = body as Record<string, unknown>;
  if (!law.scales.some((x) => x.key === b.scale)) return { ok: false, error: 'invalid-scale' };
  const insurance = insuranceOf(b.insurance, law);
  if (insurance === undefined || (insurance === null && law.insurance?.compulsory)) return { ok: false, error: 'invalid-insurance' };
  return { ok: true, value: { scale: b.scale as string, insurance } };
}
