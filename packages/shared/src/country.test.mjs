import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COUNTRY_CODES, countryCodeOf, COUNTRY_PACKS, FALLBACK_CURRENCY, FALLBACK_TIME_ZONE, countryCurrency, countryTimeZone, countryValidator, countryValidators, payrollExports, regionalLocale, residencePermits, vacationLaw, workingTimeChecks, exemptionReasons, extraTimeRules, hasWorkingTimeChecks, isLateEntry, recordKeeping, DEFAULT_COUNTRY, countryOf, countryPack, isCountryCode, isRegionOf, packText, regionName } from './country/index.ts';
import { applyValidator } from './fields.ts';

test('an organization\'s country picks its pack; none set = the default, unknown = no pack', () => {
  assert.equal(DEFAULT_COUNTRY, 'CH');
  assert.equal(countryOf(null), 'CH');
  assert.equal(countryOf('ch'), 'CH', 'stored upper case only');
  assert.equal(countryOf('DE'), 'DE');
  assert.equal(countryPack(undefined)?.code, 'CH');
  assert.equal(countryPack('US'), null);
  assert.equal(isCountryCode('CH'), true);
  assert.equal(isCountryCode('CHE'), false);
  assert.equal(isCountryCode('YU'), false, 'withdrawn');
  assert.equal(COUNTRY_CODES.length, 249);
  for (const code of Object.keys(COUNTRY_PACKS)) assert.ok(COUNTRY_CODES.includes(code), code);
});

test('regions belong to their country only', () => {
  assert.equal(isRegionOf('CH', 'ZH'), true);
  assert.equal(isRegionOf(null, 'GE'), true);
  assert.equal(isRegionOf('CH', 'XX'), false);
  assert.equal(isRegionOf('US', 'ZH'), false);
});

test('every pack is complete: names, region label, holiday names in every language, holidays in its regions', () => {
  for (const [code, pack] of Object.entries(COUNTRY_PACKS)) {
    assert.equal(pack.code, code);
    for (const lang of ['en', 'de', 'fr', 'it']) {
      assert.ok(pack.name[lang] && pack.regionLabel[lang], `${code} ${lang}`);
      for (const [key, names] of Object.entries(pack.holidayNames)) assert.ok(names[lang], `${code} ${key} ${lang}`);
    }
    assert.ok(pack.regions.length > 0, code);
    for (const region of pack.regions) {
      const days = pack.holidays(2026, region);
      assert.ok(days.length > 0, `${code}-${region}`);
      for (const h of days) assert.ok(pack.holidayNames[h.key], `${code}-${region} ${h.key} has a name`);
      assert.deepEqual(days.map((h) => h.date), [...days.map((h) => h.date)].sort(), `${code}-${region} by date`);
    }
    assert.deepEqual(pack.holidays(2026, 'nope'), []);
    assert.equal(regionName(pack, pack.regions[0], 'de'), pack.regionNames?.[pack.regions[0]]?.de ?? pack.regions[0]);
  }
  assert.equal(packText(COUNTRY_PACKS.CH.regionLabel, 'de'), 'Kanton');
  assert.equal(packText(COUNTRY_PACKS.CH.regionLabel, 'es'), 'Canton', 'English for a language the pack lacks');
});

test("labour law: Switzerland's Überzeit and checks; nothing for a country without a pack", () => {
  const ch = extraTimeRules('CH');
  assert.deepEqual(ch.weeklyMaximums.map((m) => m.minutes), [2700, 3000], 'the first is the default');
  assert.equal(ch.yearlyLimit(2700), 170 * 60);
  assert.equal(hasWorkingTimeChecks(null), true, 'the default country');
  assert.equal(extraTimeRules('US'), null);
  assert.equal(hasWorkingTimeChecks('US'), false);
  for (const pack of Object.values(COUNTRY_PACKS)) {
    const x = pack.laborLaw?.extraTime;
    if (!x) continue;
    for (const lang of ['en', 'de', 'fr', 'it']) {
      for (const t of Object.values(x.texts)) assert.ok(t[lang], `${pack.code} ${lang}`);
      for (const m of x.weeklyMaximums) assert.ok(m.label[lang], `${pack.code} ${m.minutes} ${lang}`);
    }
  }
});

test("Germany: the Länder's holidays (2026), the newer ones from their year, Buss- und Bettag the Wednesday before 23 November", async () => {
  const { DE, landHolidays } = await import('./country/de.ts');
  const keys = (land, y = 2026) => landHolidays(y, land).map((h) => h.key);
  // Nine for everyone, then each Land's own.
  const counts = { BW: 12, BY: 12, BE: 10, BB: 12, HB: 10, HH: 10, HE: 10, MV: 11, NI: 10, NW: 11, RP: 11, SL: 12, SN: 11, ST: 11, SH: 10, TH: 11 };
  for (const [land, n] of Object.entries(counts)) assert.equal(landHolidays(2026, land).length, n, land);
  assert.deepEqual(landHolidays(2026, 'SN').find((h) => h.key === 'repentanceDay')?.date, '2026-11-18');
  assert.deepEqual(landHolidays(2025, 'SN').find((h) => h.key === 'repentanceDay')?.date, '2025-11-19');
  assert.deepEqual(landHolidays(2027, 'SN').find((h) => h.key === 'repentanceDay')?.date, '2027-11-17');
  assert.equal(landHolidays(2026, 'BY').find((h) => h.key === 'corpusChristi')?.date, '2026-06-04');
  assert.equal(landHolidays(2026, 'HE').find((h) => h.key === 'ascension')?.date, '2026-05-14');
  // Municipal holidays are the organization's own: no Mariä Himmelfahrt in Bavaria, no Fronleichnam in Saxony.
  assert.ok(!keys('BY').includes('assumption'));
  assert.ok(!keys('SN').includes('corpusChristi'));
  // From their year on.
  assert.ok(keys('BE', 2018).every((k) => k !== 'womensDay') && keys('BE', 2019).includes('womensDay'));
  assert.ok(!keys('MV', 2022).includes('womensDay') && keys('MV', 2023).includes('womensDay'));
  assert.ok(!keys('NI', 2017).includes('reformationDay') && keys('NI', 2018).includes('reformationDay'));
  assert.ok(!keys('TH', 2018).includes('childrensDay') && keys('TH', 2019).includes('childrensDay'));
  // No statutory extra time, its own checks (ArbZG); names for every Land.
  assert.equal(extraTimeRules('DE'), null);
  assert.equal(hasWorkingTimeChecks('DE'), true);
  for (const land of DE.regions) assert.ok(DE.regionNames[land].de, land);
  assert.equal(isRegionOf('DE', 'BY'), true);
  assert.equal(isRegionOf('DE', 'ZH'), false);
});

test('record keeping: retention, late entries and exemptions by country', () => {
  assert.equal(recordKeeping('CH').retentionYears, 5);
  assert.equal(recordKeeping('DE').retentionYears, 2);
  assert.equal(recordKeeping('US'), null);
  assert.deepEqual(exemptionReasons('CH'), ['senior_executive', 'waiver']);
  assert.deepEqual(exemptionReasons('DE'), ['senior_executive']);
  assert.deepEqual(exemptionReasons('US'), [], 'without a pack everyone records');
  // Germany: more than seven days after the day; Switzerland and a country without a pack: never.
  assert.equal(isLateEntry('DE', '2026-11-20', '2026-11-27'), false, 'seven days after: in time');
  assert.equal(isLateEntry('DE', '2026-11-20', '2026-11-28'), true);
  assert.equal(isLateEntry('CH', '2025-01-01', '2026-11-28'), false);
  assert.equal(isLateEntry('US', '2025-01-01', '2026-11-28'), false);
  for (const pack of Object.values(COUNTRY_PACKS)) {
    const r = pack.laborLaw?.recordKeeping;
    if (!r) continue;
    for (const lang of ['en', 'de', 'fr', 'it']) {
      assert.ok(r.source[lang], `${pack.code} source ${lang}`);
      for (const e of r.exemptions) assert.ok(e.label[lang] && e.help[lang], `${pack.code} ${e.key} ${lang}`);
    }
  }
});

test('the pack sets the locale, currency and time zone; no pack = the fallbacks', () => {
  assert.equal(regionalLocale('de'), 'de-CH');
  assert.equal(regionalLocale('de', 'DE'), 'de-DE');
  assert.equal(regionalLocale('fr', 'US'), 'fr-US');
  assert.equal(regionalLocale('de-AT', 'CH'), 'de-AT', 'a full tag stays');
  assert.equal(countryCurrency('CH'), 'CHF');
  assert.equal(countryCurrency('DE'), 'EUR');
  assert.equal(countryCurrency('US'), FALLBACK_CURRENCY);
  assert.equal(countryTimeZone('CH'), 'Europe/Zurich');
  assert.equal(countryTimeZone('DE'), 'Europe/Berlin');
  assert.equal(countryTimeZone('US'), FALLBACK_TIME_ZONE);
});

test('payroll exports, working-time checks and residence permits come from the pack', () => {
  assert.deepEqual([...payrollExports('CH')], ['abacus', 'bexio']);
  assert.deepEqual([...payrollExports('DE')], []);
  assert.deepEqual([...payrollExports('US')], []);
  assert.ok(workingTimeChecks('CH')?.checks.length);
  assert.equal(workingTimeChecks('US'), null);
  assert.equal(residencePermits('CH')?.C.de !== undefined, true);
  assert.equal(residencePermits('US'), null);
  assert.equal(vacationLaw('US'), null);
});

test('each pack\'s personal numbers: postcode and social security number, the old name ahv too', () => {
  const v = countryValidators();
  assert.ok(v['postcode:CH'] && v['postcode:DE'] && v['ssn:CH'] && v['ssn:DE']);
  assert.equal(applyValidator('postcode:CH', ' 8001 '), '8001');
  assert.equal(applyValidator('postcode:CH', '80011'), null);
  assert.equal(applyValidator('postcode:DE', '10115'), '10115');
  assert.equal(applyValidator('postcode:DE', '8001'), null);
  assert.equal(applyValidator('ssn:DE', '15070649C103'), '15 070649 C 103');
  assert.equal(applyValidator('ssn:DE', '15 070649 C 104'), null, 'wrong check digit');
  assert.equal(applyValidator('ssn:DE', '15 073249 C 103'), null, 'no such month');
  assert.equal(applyValidator('ssn:CH', '756.9217.0769.85'), applyValidator('ahv', '756.9217.0769.85'));
  assert.notEqual(applyValidator('ahv', '756.9217.0769.85'), null);
  assert.equal(countryValidator('ssn:US'), null);
});

test('countryCodeOf: a code or a name in four languages, else null', () => {
  for (const s of ['CH', 'ch', 'Schweiz', 'Suisse', 'svizzera', 'Switzerland']) assert.equal(countryCodeOf(s), 'CH', s);
  assert.equal(countryCodeOf('Österreich'), 'AT');
  assert.equal(countryCodeOf('Liechtenstein'), 'LI');
  assert.equal(countryCodeOf('XX'), null);
  assert.equal(countryCodeOf('Atlantis'), null);
  assert.equal(countryCodeOf(''), null);
});

test('Austria: thirteen holidays, the same in every Bundesland; vacation, recording and the social security number', async () => {
  const { AT, austrianHolidays } = await import('./country/at.ts');
  assert.deepEqual(austrianHolidays(2026).map((h) => h.date), ['2026-01-01', '2026-01-06', '2026-04-06', '2026-05-01', '2026-05-14', '2026-05-25',
    '2026-06-04', '2026-08-15', '2026-10-26', '2026-11-01', '2026-12-08', '2026-12-25', '2026-12-26']);
  assert.equal(AT.regions.length, 9);
  for (const land of AT.regions) assert.equal(AT.holidays(2027, land).length, 13, land);
  assert.ok(!austrianHolidays(2026).some((h) => h.key === 'goodFriday'), 'no public holiday since 2019');
  assert.equal(isRegionOf('AT', '9'), true);
  assert.equal(isRegionOf('AT', 'ZH'), false);
  assert.equal(regionName(AT, '9', 'de'), 'Wien');
  assert.equal(countryCurrency('AT'), 'EUR');
  assert.equal(countryTimeZone('AT'), 'Europe/Vienna');
  assert.equal(regionalLocale('de', 'AT'), 'de-AT');
  assert.equal(recordKeeping('AT').retentionYears, 1);
  assert.deepEqual(exemptionReasons('AT'), ['senior_executive']);
  assert.equal(isLateEntry('AT', '2025-01-01', '2026-11-28'), false, 'no deadline for an entry');
  assert.equal(extraTimeRules('AT'), null);
  assert.equal(vacationLaw('AT').minimumDays(null, null), 25);
  assert.deepEqual(vacationLaw('AT').probation, { defaultMonths: 1, maxMonths: 1 });
  assert.equal(applyValidator('postcode:AT', ' 1010 '), '1010');
  assert.equal(applyValidator('postcode:AT', '0101'), null);
  assert.equal(applyValidator('ssn:AT', '1237010180'), '1237 010180');
  assert.equal(applyValidator('ssn:AT', '1238 010180'), null, 'wrong check digit');
  assert.equal(applyValidator('ssn:AT', '0007 010180'), null, 'serials start at 100');
  // Month 13 stands for a date whose serials are used up, checked like any other.
  const digits = [1, 2, 3, 0, 0, 1, 1, 3, 8, 0];
  const check = [3, 7, 9, 0, 5, 8, 4, 2, 1, 6].reduce((s, w, i) => s + w * digits[i], 0) % 11;
  assert.ok(check < 10);
  assert.equal(applyValidator('ssn:AT', `123${check}011380`), `123${check} 011380`);
});

test("Liechtenstein: its own thirteen holidays, Switzerland's money and VAT, its own AHV number", async () => {
  const { LI, liechtensteinHolidays } = await import('./country/li.ts');
  assert.deepEqual(liechtensteinHolidays(2026).map((h) => h.date), ['2026-01-01', '2026-01-06', '2026-04-06', '2026-05-01', '2026-05-14', '2026-05-25',
    '2026-06-04', '2026-08-15', '2026-09-08', '2026-11-01', '2026-12-08', '2026-12-25', '2026-12-26']);
  assert.ok(!liechtensteinHolidays(2026).some((h) => h.date === '2026-04-03' || h.date === '2026-08-01'), 'neither Good Friday nor the Swiss National Day');
  assert.equal(LI.holidayNames.nationalDay.de, 'Staatsfeiertag (Mariä Himmelfahrt)');
  assert.equal(countryCurrency('LI'), 'CHF');
  assert.equal(countryTimeZone('LI'), 'Europe/Vaduz');
  assert.equal((2848.77).toLocaleString(regionalLocale('de', 'LI')), (2848.77).toLocaleString('de-CH'));
  assert.equal(recordKeeping('LI').retentionYears, 5);
  assert.deepEqual([vacationLaw('LI').minimumDays(19, 18), vacationLaw('LI').minimumDays(20, 19), vacationLaw('LI').minimumDays(null, null)], [25, 20, 20]);
  assert.equal(extraTimeRules('LI'), null, 'not the Swiss Überzeit');
  assert.deepEqual([...payrollExports('LI')], [...payrollExports('CH')]);
  assert.equal(applyValidator('postcode:LI', '9490'), '9490');
  assert.equal(applyValidator('postcode:LI', '9470'), null, 'Buchs is in Switzerland');
  assert.equal(applyValidator('ssn:LI', '123 456'), '123456');
  assert.equal(applyValidator('ssn:LI', '756.9217.0769.85'), null, 'a Swiss number');
});
