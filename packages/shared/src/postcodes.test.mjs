import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAX_PLACES, POSTCODE_COUNTRIES, findPlaces, onlyCity, parsePlaces, placeIndex, placeKey, placeMismatch } from './postcodes.ts';

const lists = Object.fromEntries(POSTCODE_COUNTRIES.map((c) => [c, placeIndex(parsePlaces(
  readFileSync(new URL(`../../../apps/api/templates/postcodes/${c}.tsv`, import.meta.url), 'utf8')))]));
const cities = (c, typed) => findPlaces(lists[c], typed).map((p) => `${p.zip} ${p.city}`);

test('a postcode gives its places, the towns without their districts', () => {
  assert.deepEqual(cities('CH', { zip: '8001' }), ['8001 Zürich']);
  assert.deepEqual(cities('LI', { zip: '9490' }), ['9490 Vaduz']);
  assert.deepEqual(cities('CH', { zip: '9490' }), []);
  assert.deepEqual(cities('DE', { zip: '50933' }), ['50933 Köln']);
  assert.deepEqual(cities('DE', { zip: '20095' }), ['20095 Hamburg']);
  assert.deepEqual(cities('AT', { zip: '1010' }), ['1010 Wien']);
  assert.ok(cities('DE', { zip: '01945' }).length > 1);
  assert.deepEqual(cities('CH', { zip: '0000' }), []);
});

test('the beginning of a postcode gives those that begin so, from two digits, a limited number', () => {
  assert.ok(cities('CH', { zip: '80' }).every((p) => p.startsWith('80')));
  assert.equal(cities('DE', { zip: '01' }).length, MAX_PLACES);
  assert.deepEqual(cities('CH', { zip: '8' }), []);
});

test('a name finds its places: best fit first, umlauts and "St." as people write them', () => {
  assert.match(cities('CH', { q: 'Zürich' })[0], /Zürich$/);
  assert.deepEqual(cities('CH', { q: 'Zuerich' }), cities('CH', { q: 'zürich' }));
  assert.ok(cities('DE', { q: 'Koeln' }).every((p) => p.includes('Köln')));
  assert.match(cities('DE', { q: 'Koel' })[0], / Köln$/);
  assert.match(cities('DE', { q: 'Köl' })[0], / Köln$/);
  assert.match(cities('DE', { q: 'Mün' })[0], / München$/);
  assert.ok(cities('CH', { q: 'Sankt Gallen' }).includes('9000 St. Gallen'));
  assert.ok(cities('CH', { q: 'St Gall' }).includes('9000 St. Gallen'));
  assert.deepEqual(cities('CH', { q: 'Z' }), []);
  assert.deepEqual(cities('CH', { q: '.*(' }), []);
});

test('a name with a postcode: among its places, else everywhere', () => {
  assert.deepEqual(cities('DE', { zip: '01945', q: 'Tett' }), ['01945 Tettau']);
  assert.ok(cities('CH', { zip: '8001', q: 'Bern' }).includes('3011 Bern'));
});

test('the only place of a postcode, none when it has several', () => {
  assert.equal(onlyCity(findPlaces(lists.CH, { zip: '8001' }), '8001'), 'Zürich');
  assert.equal(onlyCity(findPlaces(lists.DE, { zip: '01945' }), '01945'), null);
  // Still typing: the places that begin so are no answer to it.
  assert.equal(onlyCity([{ zip: '9490', city: 'Vaduz', region: '' }], '949'), null);
});

test('a mismatch names the postcode\'s places; unknown postcodes and longer or shorter names are none', () => {
  assert.deepEqual(placeMismatch(lists.CH, '8001', 'Bern'), ['Zürich']);
  assert.equal(placeMismatch(lists.CH, '8001', 'Zürich 1'), null);
  assert.equal(placeMismatch(lists.CH, '8001', 'ZUERICH'), null);
  assert.equal(placeMismatch(lists.DE, '60311', 'Frankfurt'), null);
  assert.equal(placeMismatch(lists.CH, '5001', 'Aarau'), null);
  assert.equal(placeKey('Sankt Gallen'), placeKey('St. Gallen'));
});
