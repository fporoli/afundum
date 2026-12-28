// Austria: continued pay in sickness (Entgeltfortzahlung, § 2 EFZG for workers, § 8 AngG for employees, the same
// since 2018), from the employment's start and the approved sickness and accident absences. Pure functions
// (docs/dev/COUNTRIES.md "Incapacity").
//
// - Per year of employment (Arbeitsjahr) six weeks of full pay, eight once the employment has lasted one year, ten after
//   15 and twelve after 25; then four more weeks at half pay. From the first day, without a waiting time.
// - An accident at work or occupational disease has days of its own: eight weeks, ten after 15 years. The app's absence
//   "accident" is taken for one; an accident at leisure counts as sickness and is to be recorded as such.
// - The days are calendar days, a week 7, a half-day row 0.5. A new year of employment gives new days, also within a case.
// - No protection against dismissal: a dismissal in sickness is valid, the pay goes on (§ 5 EFZG, § 9 AngG).
// Not modelled: the calendar year in place of the year of employment (by agreement), the sickness allowance of the health
// insurance after or beside the half pay, relapses of an accident at work.
//
// Erasable TypeScript; relative imports name the `.ts` file.

import { addMonths, countDays, incapacityCases, serviceYear, serviceYearRange } from './ch-incapacity.ts';
import { addDays } from '../dates.ts';
import type { IncapacityLaw, IncapacityRow, IncapacitySettings, IncapacityStatus } from './types.ts';

const HALF_PAY_DAYS = 4 * 7;

/** Days of full pay in year of employment `year` (1 = the first). */
export const fullPayDays = (year: number): number => 7 * (year <= 1 ? 6 : year <= 15 ? 8 : year <= 25 ? 10 : 12);
/** Days of full pay after an accident at work. */
export const accidentPayDays = (year: number): number => 7 * (year <= 15 ? 8 : 10);

export function atIncapacityStatus(start: string, rows: readonly IncapacityRow[], _settings: IncapacitySettings, date: string, probationUntil: string | null): IncapacityStatus {
  const year = serviceYear(start, date);
  const range = serviceYearRange(start, year);
  const entitledDays = fullPayDays(year);
  const sickness = countDays(rows, 'sickness', range.from, date, entitledDays);
  const withHalf = countDays(rows, 'sickness', range.from, date, entitledDays + HALF_PAY_DAYS);
  const yearAgo = addMonths(date, -12);
  return {
    serviceYear: year,
    serviceYearFrom: range.from,
    serviceYearTo: range.to,
    probationUntil: probationUntil ?? addDays(start, -1),
    insurance: null,
    continuationFrom: start,
    entitledDays,
    sicknessDays: sickness.days,
    remainingDays: Math.max(0, entitledDays - sickness.days),
    exhaustedOn: sickness.exhaustedOn,
    halfPay: {
      entitledDays: HALF_PAY_DAYS,
      remainingDays: Math.min(HALF_PAY_DAYS, Math.max(0, entitledDays + HALF_PAY_DAYS - sickness.days)),
      exhaustedOn: withHalf.exhaustedOn,
    },
    accidentDays: countDays(rows, 'accident', range.from, date, 0).days,
    accidentEntitledDays: accidentPayDays(year),
    cases: incapacityCases(rows).filter((c) => c.to >= yearAgo && c.from <= date).map((c) => ({ ...c, protection: null })).reverse(),
    protectedUntil: null,
  };
}

export const AT_INCAPACITY: IncapacityLaw = {
  scales: [{ key: 'statutory', label: { en: 'By law (EFZG, AngG)', de: 'Nach Gesetz (EFZG, AngG)', fr: 'Selon la loi (EFZG, AngG)', it: 'Secondo la legge (EFZG, AngG)' } }],
  insurance: null,
  protection: false,
  status: atIncapacityStatus,
  summary: {
    en: 'Continued pay in sickness per year of employment: 6 weeks in full, 8 after one year, 10 after 15 and 12 after 25, then 4 weeks at half pay (§ 2 EFZG, § 8 AngG). Accidents at work have 8 weeks of their own, 10 after 15 years: record these as an accident and one at leisure as sickness. The law knows no protection against dismissal in sickness, but the pay goes on',
    de: 'Entgeltfortzahlung im Krankenstand pro Arbeitsjahr: 6 Wochen voll, 8 nach einem Jahr, 10 nach 15 und 12 nach 25 Jahren, danach 4 Wochen zur Hälfte (§ 2 EFZG, § 8 AngG). Arbeitsunfälle haben eigene 8 Wochen, 10 nach 15 Jahren: diese als Unfall erfassen, einen Freizeitunfall als Krankheit. Einen Kündigungsschutz bei Krankheit kennt das Gesetz nicht, das Entgelt läuft aber weiter',
    fr: 'Maintien du salaire en cas de maladie par année de travail : 6 semaines en entier, 8 après un an, 10 après 15 et 12 après 25 ans, puis 4 semaines à moitié (§ 2 EFZG, § 8 AngG). Les accidents du travail ont 8 semaines à part, 10 après 15 ans : les saisir comme accident, un accident de loisirs comme maladie. La loi ne prévoit pas de protection contre le licenciement en cas de maladie, mais le salaire continue',
    it: 'Continuazione della retribuzione in malattia per anno di lavoro: 6 settimane intere, 8 dopo un anno, 10 dopo 15 e 12 dopo 25 anni, poi 4 settimane a metà (§ 2 EFZG, § 8 AngG). Gli infortuni sul lavoro hanno 8 settimane proprie, 10 dopo 15 anni: registrarli come infortunio, quelli nel tempo libero come malattia. La legge non prevede una protezione dal licenziamento in malattia, ma la retribuzione continua',
  },
};
