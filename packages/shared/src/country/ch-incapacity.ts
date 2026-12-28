// Switzerland: salary continuation in sickness (Lohnfortzahlung, CO art. 324a) and protection against dismissal
// during incapacity (Sperrfristen, CO art. 336c para. 1 lit. b), from the employment's start, the last day of
// probation and the approved sickness and accident absences. Pure functions (docs/dev/COUNTRIES.md "Incapacity").
//
// What the law leaves to practice, and this file decides:
// - a month of entitlement is 30 calendar days, a week 7;
// - incapacity is counted in calendar days (weekends included), a half-day row as 0.5;
// - sickness days are summed per service year (Dienstjahr, counted from the start date);
// - salary continuation starts once the employment has lasted three months;
// - one case of incapacity = sickness or accident rows that follow each other with gaps of at most 3 days (a
//   weekend); each case opens its own protection period, which depends on the service year in which the case starts
//   and which only runs after probation;
// - with a daily sickness allowance insurance (Krankentaggeldversicherung, KTG, CO art. 324a para. 4) the scale no
//   longer applies: the employer pays the waiting period of each sickness case, the insurer from the next day, at
//   most `maxDays` days within 900 days (the usual 720/900).
// Partial incapacity, relapses of the same illness, pregnancy and military service are not modelled yet.
//
// Erasable TypeScript; relative imports name the `.ts` file.

import type { IncapacityCase, IncapacityLaw, IncapacityRow, IncapacitySettings, IncapacityStatus, InsuranceStatus, SicknessInsurance } from './types.ts';

// ---- dates (ISO yyyy-mm-dd, computed in UTC so no time zone shifts a day) ----

const DAY = 86_400_000;
const toTime = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
const fromTime = (t: number) => new Date(t).toISOString().slice(0, 10);

export function addDays(iso: string, days: number): string {
  return fromTime(toTime(iso) + days * DAY);
}

/** `iso` plus `months` calendar months, clamped to the month's last day (31.1. + 1 = 28./29.2.). */
export function addMonths(iso: string, months: number): string {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7)) - 1 + months;
  const d = Number(iso.slice(8, 10));
  const year = y + Math.floor(m / 12);
  const month = ((m % 12) + 12) % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return fromTime(Date.UTC(year, month, Math.min(d, last)));
}

/** Days from `from` to `to` inclusive (0 when `to` is before `from`). */
export function daysBetween(from: string, to: string): number {
  return Math.max(0, Math.round((toTime(to) - toTime(from)) / DAY) + 1);
}

/** The service year (1 = the first) that `date` falls in, for an employment that started on `start`. */
export function serviceYear(start: string, date: string): number {
  let n = 1;
  while (addMonths(start, 12 * n) <= date) n++;
  return n;
}

/** First and last day of service year `n`. */
export function serviceYearRange(start: string, n: number): { from: string; to: string } {
  return { from: addMonths(start, 12 * (n - 1)), to: addDays(addMonths(start, 12 * n), -1) };
}

// ---- salary continuation (CO art. 324a) ----

export type ChScale = 'bern' | 'zurich' | 'basel';
type Span = { weeks: number } | { months: number };

/** The scale's entitlement in service year `year` (1 = the first). */
export function scaleEntitlement(scale: string, year: number): Span {
  if (year <= 1) return { weeks: 3 };
  if (scale === 'zurich') return { weeks: 8 + (year - 2) };
  if (scale === 'basel') {
    if (year <= 3) return { months: 2 };
    if (year <= 10) return { months: 3 };
    if (year <= 15) return { months: 4 };
    if (year <= 20) return { months: 5 };
    return { months: 6 };
  }
  // Bern
  if (year === 2) return { months: 1 };
  if (year <= 4) return { months: 2 };
  if (year <= 9) return { months: 3 };
  return { months: Math.min(10, 4 + Math.floor((year - 10) / 5)) };
}

export function spanDays(span: Span): number {
  return 'weeks' in span ? span.weeks * 7 : span.months * 30;
}

// ---- protection periods (CO art. 336c para. 1 lit. b) ----

/** The protection period in days for a case starting in service year `year`. */
export function protectionDays(year: number): number {
  return year <= 1 ? 30 : year <= 5 ? 90 : 180;
}

// ---- one person's situation on a day ----

/** Joins rows into cases: gaps of at most 3 days (a weekend) do not end a case. */
export function incapacityCases(rows: readonly IncapacityRow[]): { kind: IncapacityCase['kind']; from: string; to: string }[] {
  const sorted = [...rows].sort((a, b) => a.from.localeCompare(b.from));
  const out: { kind: IncapacityCase['kind']; from: string; to: string }[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && addDays(last.to, 4) >= r.from) {
      if (r.to > last.to) last.to = r.to;
      if (last.kind !== r.kind) last.kind = 'mixed';
    } else {
      out.push({ kind: r.kind, from: r.from, to: r.to });
    }
  }
  return out;
}

function rowDaysWithin(r: IncapacityRow, from: string, to: string): number {
  const a = r.from > from ? r.from : from;
  const b = r.to < to ? r.to : to;
  const n = daysBetween(a, b);
  return r.halfDay && n > 0 ? n - 0.5 : n;
}

/**
 * The days of one kind of absence from `from` to `date`, and the day they went beyond `entitled` (none: 0 entitles to
 * nothing that could run out).
 */
export function countDays(rows: readonly IncapacityRow[], kind: IncapacityRow['kind'], from: string, date: string, entitled: number): { days: number; exhaustedOn: string | null } {
  let days = 0;
  let exhaustedOn: string | null = null;
  for (const r of rows.filter((x) => x.kind === kind && x.to >= from && x.from <= date).sort((a, b) => a.from.localeCompare(b.from))) {
    const n = rowDaysWithin(r, from, date);
    if (exhaustedOn === null && entitled > 0 && days + n > entitled) exhaustedOn = addDays(r.from > from ? r.from : from, Math.ceil(entitled - days));
    days += n;
  }
  return { days, exhaustedOn };
}

export function chIncapacityStatus(start: string, rows: readonly IncapacityRow[], settings: IncapacitySettings, date: string, probationUntil: string | null): IncapacityStatus {
  const year = serviceYear(start, date);
  const range = serviceYearRange(start, year);
  // Without probation it ends the day before the start: every case is protected.
  const probationEnd = probationUntil ?? addDays(start, -1);
  const continuationFrom = addMonths(start, 3);
  const entitledDays = !settings.insurance && date >= continuationFrom ? spanDays(scaleEntitlement(settings.scale, year)) : 0;

  // Sickness days of the service year up to the day, and when the entitlement ran out.
  const { days: sicknessDays, exhaustedOn } = countDays(rows, 'sickness', range.from, date, entitledDays);
  const accidentDays = countDays(rows, 'accident', range.from, date, 0).days;

  const yearAgo = addMonths(date, -12);
  const cases: IncapacityCase[] = incapacityCases(rows)
    .filter((c) => c.to >= yearAgo && c.from <= date)
    .map((c) => {
      if (c.from <= probationEnd) return { ...c, protection: null };
      const days = protectionDays(serviceYear(start, c.from));
      const limit = addDays(c.from, days - 1);
      return { ...c, protection: { from: c.from, until: c.to < limit ? c.to : limit, days } };
    })
    .reverse();
  const active = cases.find((c) => c.protection && c.protection.from <= date && c.protection.until >= date);

  return {
    serviceYear: year,
    serviceYearFrom: range.from,
    serviceYearTo: range.to,
    probationUntil: probationEnd,
    continuationFrom,
    entitledDays,
    sicknessDays,
    remainingDays: Math.max(0, entitledDays - sicknessDays),
    exhaustedOn,
    insurance: settings.insurance ? insuranceStatus(rows, settings.insurance, date) : null,
    accidentDays,
    cases,
    protectedUntil: active?.protection?.until ?? null,
  };
}

// ---- daily sickness allowance insurance (KTG) ----

/** The window in which the insurer's days are counted. */
export const KTG_WINDOW_DAYS = 900;

/** Sickness days up to `date`, one entry per calendar day (0.5 for a half-day row's last day), in order. */
function sickDays(rows: readonly IncapacityRow[], date: string): { day: string; amount: number }[] {
  const map = new Map<string, number>();
  for (const r of rows) {
    if (r.kind !== 'sickness') continue;
    for (let d = r.from; d <= r.to && d <= date; d = addDays(d, 1)) map.set(d, r.halfDay && d === r.to ? 0.5 : 1);
  }
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([day, amount]) => ({ day, amount }));
}

/**
 * Per sickness case (sickness rows only, gaps of up to 3 days joined): the first `waitingDays` days are the
 * employer's, the rest the insurer's; the insurer's days of the last 900 days are counted against `maxDays`.
 */
export function insuranceStatus(rows: readonly IncapacityRow[], insurance: SicknessInsurance, date: string): InsuranceStatus {
  const cases = incapacityCases(rows.filter((r) => r.kind === 'sickness' && r.from <= date));
  const days = sickDays(rows, date);
  const windowFrom = addDays(date, -(KTG_WINDOW_DAYS - 1));
  let insuredDays = 0;
  let exhaustedOn: string | null = null;
  let latestCase: InsuranceStatus['latestCase'] = null;
  for (const c of cases) {
    let counted = 0;
    let insurerFrom: string | null = null;
    for (const d of days) {
      if (d.day < c.from || d.day > c.to) continue;
      counted += d.amount;
      if (counted <= insurance.waitingDays) continue;
      insurerFrom ??= d.day;
      if (d.day < windowFrom) continue;
      if (insuredDays + d.amount > insurance.maxDays) exhaustedOn ??= d.day;
      insuredDays += d.amount;
    }
    latestCase = { from: c.from, to: c.to < date ? c.to : date, insurerFrom };
  }
  return { latestCase, insuredDays, remainingDays: Math.max(0, insurance.maxDays - insuredDays), exhaustedOn };
}

export const CH_INCAPACITY: IncapacityLaw = {
  scales: [
    { key: 'bern', label: { en: 'Bern scale', de: 'Berner Skala', fr: 'Échelle bernoise', it: 'Scala bernese' } },
    { key: 'zurich', label: { en: 'Zurich scale', de: 'Zürcher Skala', fr: 'Échelle zurichoise', it: 'Scala zurighese' } },
    { key: 'basel', label: { en: 'Basel scale', de: 'Basler Skala', fr: 'Échelle bâloise', it: 'Scala basilese' } },
  ],
  insurance: {
    defaults: { waitingDays: 30, percent: 80, maxDays: 720 },
    minPercent: 50,
    maxWaitingDays: 730,
    windowDays: KTG_WINDOW_DAYS,
    label: { en: 'Daily sickness allowance insurance', de: 'Krankentaggeldversicherung', fr: 'Assurance perte de gain maladie', it: 'Assicurazione d’indennità giornaliera di malattia' },
    hint: {
      en: 'Replaces the scale (CO art. 324a para. 4): the employer pays the waiting period of each case, then the insurer.',
      de: 'Ersetzt die Skala (OR Art. 324a Abs. 4): Der Arbeitgeber zahlt die Wartefrist jedes Falls, danach die Versicherung.',
      fr: 'Remplace l’échelle (CO art. 324a al. 4) : l’employeur paie le délai d’attente de chaque cas, puis l’assurance.',
      it: 'Sostituisce la scala (CO art. 324a cpv. 4): il datore di lavoro paga il periodo d’attesa di ogni caso, poi l’assicurazione.',
    },
  },
  status: chIncapacityStatus,
  summary: {
    en: 'Salary continuation in sickness by the chosen scale or a daily allowance insurance (CO art. 324a); protection against dismissal during incapacity (CO art. 336c)',
    de: 'Lohnfortzahlung bei Krankheit nach der gewählten Skala oder einer Krankentaggeldversicherung (OR Art. 324a); Sperrfristen bei Arbeitsunfähigkeit (OR Art. 336c)',
    fr: 'Maintien du salaire en cas de maladie selon l’échelle choisie ou une assurance perte de gain (CO art. 324a) ; protection contre le licenciement pendant l’incapacité (CO art. 336c)',
    it: 'Continuazione del salario in caso di malattia secondo la scala scelta o un’assicurazione d’indennità giornaliera (CO art. 324a); periodi di protezione durante l’incapacità (CO art. 336c)',
  },
};
