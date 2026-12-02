import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COUNTRY_CODES, COUNTRY_PACKS, extraTimeRules, hasWorkingTimeChecks, DEFAULT_COUNTRY, countryOf, countryPack, isCountryCode, isRegionOf, packText, regionName } from './country/index.ts';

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
