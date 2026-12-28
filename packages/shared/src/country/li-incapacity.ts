// Liechtenstein: pay in sickness and protection against dismissal during incapacity (docs/dev/COUNTRIES.md "Incapacity").
//
// - The daily sickness allowance insurance is compulsory (KVG Art. 14): 80 % of the wage at least from the second day
//   after the day of falling ill, for 720 days within 900; its start may be put off by up to 360 days while the
//   employer pays. So it always applies here, by default after two days (the day of falling ill and the next one).
// - The employer's own duty (§ 1173a Art. 18 ABGB: three weeks in the first year, then "for an appropriate longer time")
//   falls away while the insurance covers four fifths of the wage (Art. 19): no scale is worked out.
// - Protection against dismissal (§ 1173a Art. 49 ABGB) after probation: 30 days in the first year of service, 90 from the
//   second, 180 from the sixth, the same as Switzerland's, whose calculation is used.
// Not modelled: a waiting time that falls away for a relapse within a year (Art. 14 Abs. 2), the end at pension age, the
// half incapacity the insurance asks for at least, pregnancy.
//
// Erasable TypeScript; relative imports name the `.ts` file.

import { KTG_WINDOW_DAYS, chIncapacityStatus } from './ch-incapacity.ts';
import type { IncapacityLaw } from './types.ts';

export const LI_INCAPACITY: IncapacityLaw = {
  scales: [{ key: 'statutory', label: { en: 'By law (ABGB)', de: 'Nach Gesetz (ABGB)', fr: 'Selon la loi (ABGB)', it: 'Secondo la legge (ABGB)' } }],
  insurance: {
    defaults: { waitingDays: 2, percent: 80, maxDays: 720 },
    minPercent: 80,
    maxWaitingDays: 360,
    windowDays: KTG_WINDOW_DAYS,
    compulsory: true,
    label: { en: 'Daily sickness allowance (compulsory)', de: 'Krankengeld (obligatorisch)', fr: 'Indemnité journalière de maladie (obligatoire)', it: 'Indennità giornaliera di malattia (obbligatoria)' },
    hint: {
      en: 'KVG art. 14: from the second day after the day of falling ill; later, by up to 360 days, where the employer keeps paying.',
      de: 'KVG Art. 14: ab dem 2. Tag nach dem Tag der Erkrankung; bis zu 360 Tage später, wo der Arbeitgeber den Lohn weiterzahlt.',
      fr: 'KVG art. 14 : dès le 2e jour après celui du début de la maladie ; jusqu’à 360 jours plus tard, si l’employeur continue de payer le salaire.',
      it: 'KVG art. 14: dal 2° giorno dopo quello dell’inizio della malattia; fino a 360 giorni più tardi, se il datore di lavoro continua a pagare il salario.',
    },
  },
  status: chIncapacityStatus,
  summary: {
    en: 'The compulsory daily sickness allowance pays in sickness (KVG art. 14); protection against dismissal during incapacity: 30 days in the first year of service, 90 from the second, 180 from the sixth (§ 1173a art. 49 ABGB)',
    de: 'Bei Krankheit zahlt das obligatorische Krankengeld (KVG Art. 14); Sperrfristen bei Arbeitsunfähigkeit: 30 Tage im ersten Dienstjahr, 90 ab dem zweiten, 180 ab dem sechsten (§ 1173a Art. 49 ABGB)',
    fr: 'En cas de maladie, l’indemnité journalière obligatoire paie (KVG art. 14) ; protection contre le licenciement pendant l’incapacité : 30 jours la première année de service, 90 dès la deuxième, 180 dès la sixième (§ 1173a art. 49 ABGB)',
    it: 'In caso di malattia paga l’indennità giornaliera obbligatoria (KVG art. 14); periodi di protezione durante l’incapacità: 30 giorni nel primo anno di servizio, 90 dal secondo, 180 dal sesto (§ 1173a art. 49 ABGB)',
  },
};
