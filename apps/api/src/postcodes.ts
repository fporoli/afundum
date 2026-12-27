import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { POSTCODE_COUNTRIES, parsePlaces, placeIndex, type PlaceIndex } from '@apensum/shared/postcodes';

const cached = new Map<string, PlaceIndex>();

/** A country's postcodes (`apps/api/templates/postcodes/<country>.tsv`, scripts/postcodes.mjs), read once; null without a list. */
export function postcodesOf(country: unknown): PlaceIndex | null {
  const code = POSTCODE_COUNTRIES.find((c) => c === country);
  if (!code) return null;
  let index = cached.get(code);
  if (!index) {
    index = placeIndex(parsePlaces(readFileSync(join(__dirname, '..', 'templates', 'postcodes', `${code}.tsv`), 'utf8')));
    cached.set(code, index);
  }
  return index;
}
