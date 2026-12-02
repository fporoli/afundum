import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COUNTRY_CODES, COUNTRY_PACKS, exemptionReasons, extraTimeRules, hasWorkingTimeChecks, isLateEntry, recordKeeping, DEFAULT_COUNTRY, countryOf, countryPack, isCountryCode, isRegionOf, packText, regionName } from './country/index.ts';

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
  // No statutory extra time, no Swiss checks; names for every Land.
  assert.equal(extraTimeRules('DE'), null);
  assert.equal(hasWorkingTimeChecks('DE'), false);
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
