import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonths, chIncapacityStatus, incapacityCases, insuranceStatus, protectionDays, scaleEntitlement, serviceYear, spanDays,
} from './country/ch-incapacity.ts';
import { incapacityLaw } from './country/index.ts';
import { resolveIncapacitySettings, validateIncapacitySettings } from './incapacity.ts';
import { probationEnd } from './vacation.ts';

// Switzerland's salary continuation (CO art. 324a) and protection against dismissal (art. 336c), docs/dev/COUNTRIES.md "Incapacity".
const bern = { scale: 'bern', insurance: null };
const sick = (from, to, halfDay = false) => ({ kind: 'sickness', from, to, halfDay });
// Probation of one month, as the organization's default gives it.
const status = (start, rows, settings, date) => chIncapacityStatus(start, rows, settings, date, probationEnd(start, 1));

test('service years count from the start date; months clamp to the month end', () => {
  assert.equal(serviceYear('2024-03-15', '2025-03-14'), 1);
  assert.equal(serviceYear('2024-03-15', '2025-03-15'), 2);
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
});

test('the scales', () => {
  assert.equal(spanDays(scaleEntitlement('bern', 1)), 21);
  assert.equal(spanDays(scaleEntitlement('bern', 2)), 30);
  assert.equal(spanDays(scaleEntitlement('bern', 4)), 60);
  assert.equal(spanDays(scaleEntitlement('bern', 10)), 120);
  assert.equal(spanDays(scaleEntitlement('bern', 40)), 300);
  assert.equal(spanDays(scaleEntitlement('zurich', 2)), 56);
  assert.equal(spanDays(scaleEntitlement('zurich', 5)), 77);
  assert.equal(spanDays(scaleEntitlement('basel', 3)), 60);
  assert.equal(spanDays(scaleEntitlement('basel', 11)), 120);
  assert.equal(spanDays(scaleEntitlement('basel', 30)), 180);
});

test('protection periods: 30, 90, 180 days', () => {
  assert.deepEqual([1, 2, 5, 6, 20].map(protectionDays), [30, 90, 90, 180, 180]);
});

test('no salary continuation in the first three months', () => {
  const s = status('2026-09-01', [sick('2026-10-05', '2026-10-09')], bern, '2026-10-20');
  assert.equal(s.entitledDays, 0);
  assert.equal(s.continuationFrom, '2026-12-01');
  assert.equal(s.sicknessDays, 5);
});

test('sickness days add up per service year and run out', () => {
  // 2nd service year (Bern: 1 month = 30 days): 20 + 15 days.
  const rows = [sick('2025-05-01', '2025-05-20'), sick('2025-08-01', '2025-08-15'), sick('2025-01-10', '2025-01-12')];
  const s = status('2024-03-01', rows, bern, '2025-09-01');
  assert.equal(s.serviceYear, 2);
  assert.equal(s.sicknessDays, 35);
  assert.equal(s.remainingDays, 0);
  assert.equal(s.exhaustedOn, '2025-08-11');
  assert.equal(status('2024-03-01', [sick('2025-06-02', '2025-06-02', true)], bern, '2025-09-01').sicknessDays, 0.5, 'a half day counts 0.5');
});

test('a weekend does not end a case; protection by the service year the case starts in, none in probation', () => {
  assert.equal(incapacityCases([sick('2026-03-02', '2026-03-06'), sick('2026-03-09', '2026-03-13')]).length, 1);
  assert.equal(incapacityCases([sick('2026-03-02', '2026-03-06'), sick('2026-03-11', '2026-03-13')]).length, 2);

  const long = status('2020-01-01', [sick('2026-01-05', '2026-12-31')], bern, '2026-03-01');
  assert.equal(long.cases[0].protection?.days, 180);
  assert.equal(long.protectedUntil, '2026-07-03');

  const probation = status('2026-02-01', [sick('2026-02-10', '2026-02-20')], bern, '2026-02-15');
  assert.equal(probation.cases[0].protection, null);
  assert.equal(probation.protectedUntil, null);
  // Without probation every case is protected.
  assert.equal(chIncapacityStatus('2026-02-01', [sick('2026-02-10', '2026-02-20')], bern, '2026-02-15', null).protectedUntil, '2026-02-20');
});

test('with a daily sickness allowance insurance the scale gives way to waiting period and insurer days', () => {
  const insurance = { waitingDays: 30, percent: 80, maxDays: 720 };
  // 2 cases: 10 days (all waiting), then 45 days (30 waiting, 15 insured).
  const rows = [sick('2026-02-02', '2026-02-11'), sick('2026-05-01', '2026-06-14')];
  const s = status('2020-01-01', rows, { scale: 'bern', insurance }, '2026-07-01');
  assert.equal(s.entitledDays, 0);
  assert.equal(s.insurance?.insuredDays, 15);
  assert.equal(s.insurance?.remainingDays, 705);
  assert.deepEqual(s.insurance?.latestCase, { from: '2026-05-01', to: '2026-06-14', insurerFrom: '2026-05-31' });
  assert.equal(insuranceStatus([sick('2026-06-20', '2026-07-20')], insurance, '2026-07-01').latestCase?.insurerFrom, null, 'still waiting');
  // The insurer's days run out (short maximum to keep it small); old days fall out of the 900-day window.
  const short = { ...insurance, waitingDays: 0, maxDays: 10 };
  assert.equal(insuranceStatus([sick('2026-03-01', '2026-03-20')], short, '2026-04-01').exhaustedOn, '2026-03-11');
  assert.equal(insuranceStatus([sick('2023-01-01', '2023-01-20')], short, '2026-04-01').insuredDays, 0);
  assert.equal(status('2020-01-01', rows, bern, '2026-07-01').insurance, null);
});

test('settings: by the country\'s rules, defaults where unset or invalid, none without rules', () => {
  assert.ok(incapacityLaw('CH'));
  assert.equal(incapacityLaw('US'), null);
  assert.deepEqual(resolveIncapacitySettings(undefined, 'CH'), { scale: 'bern', insurance: null });
  assert.deepEqual(resolveIncapacitySettings({ scale: 'zurich', insurance: { waitingDays: -1 } }, 'CH'), { scale: 'zurich', insurance: null });
  assert.equal(resolveIncapacitySettings({ scale: 'bern' }, 'US'), null);
  const insurance = { waitingDays: 30, percent: 80, maxDays: 720 };
  assert.deepEqual(validateIncapacitySettings({ scale: 'basel' }, 'CH'), { ok: true, value: { scale: 'basel', insurance: null } });
  assert.deepEqual(validateIncapacitySettings({ scale: 'bern', insurance }, 'CH'), { ok: true, value: { scale: 'bern', insurance } });
  assert.deepEqual(validateIncapacitySettings({ scale: 'bern', insurance: { ...insurance, percent: 40 } }, 'CH'), { ok: false, error: 'invalid-insurance' });
  assert.deepEqual(validateIncapacitySettings({ scale: 'bern', insurance: { ...insurance, maxDays: 901 } }, 'CH'), { ok: false, error: 'invalid-insurance' });
  assert.deepEqual(validateIncapacitySettings({ scale: 'geneva' }, 'CH'), { ok: false, error: 'invalid-scale' });
  assert.deepEqual(validateIncapacitySettings({ scale: 'bern' }, 'DE'), { ok: false, error: 'unsupported-country' });
});

// Austria (§ 2 EFZG, § 8 AngG) and Liechtenstein (KVG Art. 14, § 1173a Art. 49 ABGB).
const at = (start, rows, date) => incapacityLaw('AT').status(start, rows, resolveIncapacitySettings(null, 'AT'), date, null);

test('AT: 6, 8, 10 and 12 weeks of full pay by the year of employment, then 4 at half pay; from the first day', () => {
  const start = '2000-01-01';
  assert.deepEqual(['2000-06-01', '2001-01-01', '2014-12-31', '2015-01-01', '2024-12-31', '2025-01-01'].map((d) => at(start, [], d).entitledDays), [42, 56, 56, 70, 70, 84]);
  const s = at('2026-01-01', [sick('2026-01-05', '2026-03-31')], '2026-03-31');
  assert.equal(s.sicknessDays, 86);
  assert.equal(s.exhaustedOn, '2026-02-16', 'the 43rd day');
  assert.deepEqual(s.halfPay, { entitledDays: 28, remainingDays: 0, exhaustedOn: '2026-03-16' });
  assert.deepEqual(at('2026-01-01', [sick('2026-01-05', '2026-02-20')], '2026-02-20').halfPay, { entitledDays: 28, remainingDays: 23, exhaustedOn: null });
});

test('AT: a new year of employment gives new days, accidents at work count apart, no protection against dismissal', () => {
  const rows = [sick('2025-12-01', '2026-01-10'), { kind: 'accident', from: '2026-02-01', to: '2026-02-10', halfDay: false }];
  const s = at('2025-01-01', rows, '2026-02-10');
  assert.deepEqual([s.sicknessDays, s.remainingDays, s.accidentDays, s.accidentEntitledDays], [10, 46, 10, 56]);
  assert.equal(s.protectedUntil, null);
  assert.ok(s.cases.length === 2 && s.cases.every((c) => c.protection === null));
});

test('AT has nothing to choose; LI\'s insurance is compulsory: always there, at least 80 %, put off by 360 days at most', () => {
  assert.deepEqual(resolveIncapacitySettings({ scale: 'bern', insurance: { waitingDays: 30, percent: 80, maxDays: 720 } }, 'AT'), { scale: 'statutory', insurance: null });
  const legal = { waitingDays: 2, percent: 80, maxDays: 720 };
  assert.deepEqual(resolveIncapacitySettings(null, 'LI'), { scale: 'statutory', insurance: legal });
  assert.equal(validateIncapacitySettings({ scale: 'statutory', insurance: null }, 'LI').error, 'invalid-insurance');
  assert.equal(validateIncapacitySettings({ scale: 'statutory', insurance: { ...legal, percent: 70 } }, 'LI').error, 'invalid-insurance');
  assert.equal(validateIncapacitySettings({ scale: 'statutory', insurance: { ...legal, waitingDays: 361 } }, 'LI').error, 'invalid-insurance');
  assert.ok(validateIncapacitySettings({ scale: 'statutory', insurance: { ...legal, waitingDays: 360 } }, 'LI').ok);
});

test('LI: the allowance from the second day after falling ill; protection 30, 90 and 180 days', () => {
  const li = (start, from, date) => incapacityLaw('LI').status(start, [sick(from, '2026-12-31')], resolveIncapacitySettings(null, 'LI'), date, probationEnd(start, 1));
  assert.equal(li('2026-01-01', '2026-06-01', '2026-06-10').insurance.latestCase.insurerFrom, '2026-06-03');
  assert.equal(li('2026-01-01', '2026-06-01', '2026-06-10').protectedUntil, '2026-06-30');
  assert.equal(li('2025-01-01', '2026-06-01', '2026-06-10').protectedUntil, '2026-08-29');
  assert.equal(li('2021-01-01', '2026-06-01', '2026-06-10').protectedUntil, '2026-11-27');
});
