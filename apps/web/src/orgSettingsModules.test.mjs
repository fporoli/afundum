import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sectionModules, sectionShown } from './orgSettingsModules.ts';

test('a section serving some modules shows while one is on; the others always; unknown modules show all', () => {
  const needs = sectionModules([
    { module: 'expenses', sections: ['org.expenseAllowances'], uses: ['org.exchangeRates'] },
    { module: null, sections: ['org.notesThing'], uses: ['org.exchangeRates'] },
  ]);
  const club = new Set(['club', 'events', 'website']);
  const company = new Set(['workTime', 'absences', 'expenses']);
  assert.equal(sectionShown('org.workTime', needs, club), false);
  assert.equal(sectionShown('org.workTime', needs, company), true);
  assert.equal(sectionShown('org.exchangeRates', needs, club), false);
  assert.equal(sectionShown('org.exchangeRates', needs, company), true);
  assert.equal(sectionShown('org.expenseAllowances', needs, club), false);
  assert.equal(sectionShown('org.notesThing', needs, club), true);
  assert.equal(sectionShown('org.branding', needs, club), true);
  assert.equal(sectionShown('org.workTime', needs, null), true);
});
