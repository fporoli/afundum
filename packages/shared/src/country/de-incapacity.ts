// Germany: continued pay in sickness (Entgeltfortzahlung, § 3 EntgFG), from the employment's start and the approved
// sickness and accident absences. Pure functions (docs/dev/COUNTRIES.md "Incapacity").
//
// - Six weeks (42 calendar days) per case, first after the employment has lasted four weeks (§ 3 Abs. 3): days before
//   that are not paid and do not count towards the six weeks.
// - A new illness gives new six weeks. The same illness again does so only if the person was not unable to work because
//   of it for six months, or if twelve months have passed since its first case began (§ 3 Abs. 1 Satz 2); else its days
//   add up. The app does not know what someone is ill with, and must not: it shows the case's own days, and beside
//   them what were left if the earlier cases had been the same illness (`perCase.sameIllness`).
// - Accidents count as sickness. No protection against dismissal in sickness; a dismissal because of it leaves the pay
//   as it is (§ 8 EntgFG).
// - A case = absences with gaps of at most 3 days (a weekend), as in Switzerland: an illness that joins another without
//   work between them opens no new six weeks. A half-day row counts 0.5.
// Not modelled: the health insurance's sickness benefit afterwards (Krankengeld, §§ 44-49 SGB V), collective agreements
// that pay longer, the accident insurance's benefit, pay after a dismissal.
//
// Erasable TypeScript; relative imports name the `.ts` file.

import { addMonths, countDays, incapacityCases, serviceYear, serviceYearRange } from './ch-incapacity.ts';
import { addDays } from '../dates.ts';
import type { IncapacityLaw, IncapacityRow, IncapacitySettings, IncapacityStatus } from './types.ts';

/** Six weeks. */
export const CONTINUED_PAY_DAYS = 42;
/** The employment's first four weeks give nothing. */
export const WAITING_DAYS = 28;

/** Where the same illness's case that began a period of six weeks began, if every one of `cases` (by date) was the same illness. */
function sameIllnessFrom(cases: readonly { from: string; to: string }[]): string {
  let start = cases[0].from;
  for (let i = 1; i < cases.length; i++) {
    const free = addMonths(addDays(cases[i - 1].to, 1), 6) <= cases[i].from;
    if (free || addMonths(start, 12) <= cases[i].from) start = cases[i].from;
  }
  return start;
}

export function deIncapacityStatus(start: string, rows: readonly IncapacityRow[], _settings: IncapacitySettings, date: string, probationUntil: string | null): IncapacityStatus {
  const year = serviceYear(start, date);
  const range = serviceYearRange(start, year);
  const continuationFrom = addDays(start, WAITING_DAYS);
  const entitledDays = date >= continuationFrom ? CONTINUED_PAY_DAYS : 0;
  const paid = (from: string) => countDays(rows.map((r) => ({ ...r, kind: 'sickness' as const })), 'sickness', from > continuationFrom ? from : continuationFrom, date, entitledDays);
  // The case the day belongs to, or would if the person fell ill on it.
  const cases = incapacityCases([...rows.filter((r) => r.from <= date).map((r) => ({ ...r, to: r.to < date ? r.to : date })), { kind: 'sickness', from: date, to: date, halfDay: false }]);
  const current = cases[cases.length - 1];
  const own = paid(current.from);
  const sameFrom = sameIllnessFrom(cases);
  const same = paid(sameFrom);
  const left = (days: number) => Math.max(0, entitledDays - days);
  const yearAgo = addMonths(date, -12);
  return {
    serviceYear: year,
    serviceYearFrom: range.from,
    serviceYearTo: range.to,
    probationUntil: probationUntil ?? addDays(start, -1),
    insurance: null,
    continuationFrom,
    entitledDays,
    sicknessDays: countDays(rows, 'sickness', range.from, date, 0).days,
    remainingDays: left(own.days),
    exhaustedOn: own.exhaustedOn,
    perCase: {
      from: rows.some((r) => r.from <= date && r.to >= current.from) ? current.from : null,
      usedDays: own.days,
      sameIllness: same.days > own.days ? { from: sameFrom, usedDays: same.days, remainingDays: left(same.days), exhaustedOn: same.exhaustedOn } : null,
    },
    accidentDays: countDays(rows, 'accident', range.from, date, 0).days,
    cases: incapacityCases(rows).filter((c) => c.to >= yearAgo && c.from <= date).map((c) => ({ ...c, protection: null })).reverse(),
    protectedUntil: null,
  };
}

export const DE_INCAPACITY: IncapacityLaw = {
  scales: [{ key: 'statutory', label: { en: 'By law (EntgFG)', de: 'Nach Gesetz (EntgFG)', fr: 'Selon la loi (EntgFG)', it: 'Secondo la legge (EntgFG)' } }],
  insurance: null,
  protection: false,
  status: deIncapacityStatus,
  summary: {
    en: 'Continued pay for six weeks (42 days) per illness, once the employment has lasted four weeks (§ 3 EntgFG); afterwards the health insurance pays sickness benefit. The same illness again gives new six weeks only after six months without it, or twelve months after it first began. The app does not know the illness: it also shows the days left if it were the same one. The law knows no protection against dismissal in sickness',
    de: 'Entgeltfortzahlung für sechs Wochen (42 Tage) pro Krankheit, sobald das Arbeitsverhältnis vier Wochen gedauert hat (§ 3 EntgFG); danach zahlt die Krankenkasse Krankengeld. Dieselbe Krankheit gibt erst nach sechs Monaten ohne sie oder zwölf Monate nach ihrem ersten Beginn neue sechs Wochen. Die App kennt die Krankheit nicht: Sie zeigt auch, wie viele Tage übrig wären, wenn es dieselbe ist. Eine Sperrfrist bei Krankheit kennt das Gesetz nicht',
    fr: 'Maintien du salaire pendant six semaines (42 jours) par maladie, dès que le contrat a duré quatre semaines (§ 3 EntgFG) ; ensuite la caisse maladie verse des indemnités. La même maladie ne donne six nouvelles semaines qu’après six mois sans elle, ou douze mois après son premier début. L’application ne connaît pas la maladie : elle indique aussi les jours restants s’il s’agissait de la même. La loi ne prévoit pas de protection contre le licenciement en cas de maladie',
    it: 'Continuazione della retribuzione per sei settimane (42 giorni) per malattia, quando il rapporto di lavoro è durato quattro settimane (§ 3 EntgFG); poi la cassa malati versa un’indennità. La stessa malattia dà altre sei settimane solo dopo sei mesi senza di essa o dodici mesi dopo il suo primo inizio. L’app non conosce la malattia: indica anche i giorni rimasti se fosse la stessa. La legge non prevede una protezione dal licenziamento in malattia',
  },
};
