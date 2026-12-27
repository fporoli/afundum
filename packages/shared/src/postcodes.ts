/**
 * Postcodes and their places (docs/dev/COUNTRIES.md "Postcodes"): the lists are the API's
 * (`apps/api/templates/postcodes/<country>.tsv`, made by `scripts/postcodes.mjs`), this is how they are read, searched
 * and compared. Pure; `@apensum/shared/postcodes`. Keep it erasable TypeScript.
 */

export interface Place {
  zip: string;
  city: string;
  /** The canton or state, as a code or a name; empty where the list has none. */
  region: string;
}

/** The countries with a list. */
export const POSTCODE_COUNTRIES = ['CH', 'LI', 'DE', 'AT'] as const;

/** At most this many places of a search, and of one postcode (Austria has some with over a hundred hamlets). */
export const MAX_PLACES = 50;
export const MAX_PLACES_OF_ZIP = 200;

function fold(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ß/g, 'ss')
    // Umlauts written out (Zuerich, Koeln): both ways end up the same.
    .replace(/([aou])e/g, '$1').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** A place's name for comparing: case, accents, umlauts written out, punctuation and "Sankt" / "Saint" / "St." aside. */
export function placeKey(name: string): string {
  return fold(name).replace(/\b(sankt|saint)\b/g, 'st');
}

/** The name as written, and with its umlauts written out: to put "Köln" before "Kolkwitz" for "Köl" and "Koel". */
function spellings(name: string): string[] {
  const lower = name.normalize('NFC').toLowerCase();
  return [lower, lower.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')];
}

/** A list's lines: postcode, place, region, separated by tabs; `#` starts a comment. */
export function parsePlaces(tsv: string): Place[] {
  return tsv.split(/\r?\n/).filter((l) => l && !l.startsWith('#')).map((l) => {
    const [zip, city, region = ''] = l.split('\t');
    return { zip, city, region };
  });
}

export interface PlaceIndex {
  byZip: ReadonlyMap<string, readonly Place[]>;
  /** Each place with its keys, its spellings and how many postcodes its name has (a city has many). */
  all: readonly { place: Place; keys: readonly string[]; spelled: readonly string[]; size: number }[];
}

export function placeIndex(places: readonly Place[]): PlaceIndex {
  const byZip = new Map<string, Place[]>();
  for (const p of places) {
    const same = byZip.get(p.zip);
    if (same) same.push(p); else byZip.set(p.zip, [p]);
  }
  const sizes = new Map<string, number>();
  for (const p of places) sizes.set(p.city, (sizes.get(p.city) ?? 0) + 1);
  return { byZip, all: places.map((place) => ({
    place, keys: [...new Set([placeKey(place.city), fold(place.city)])], spelled: spellings(place.city), size: sizes.get(place.city)!,
  })) };
}

/** How well a place fits what was typed: 0 its name, 1 its beginning, 2 a word's beginning; null: not at all. */
function fit(keys: readonly string[], typed: readonly string[]): number | null {
  let best: number | null = null;
  for (const k of keys) {
    for (const q of typed) {
      const n = k === q ? 0 : k.startsWith(q) ? 1 : k.includes(` ${q}`) ? 2 : null;
      if (n !== null && (best === null || n < best)) best = n;
    }
  }
  return best;
}

/**
 * The places for what was typed: a postcode's (whole, else those beginning with it, from two digits); a name's (from two
 * letters), best fit first, then as spelled, then the larger place; with both, the name among the postcode's places, and everywhere when none of them has it.
 */
export function findPlaces(index: PlaceIndex, typed: { zip?: string; q?: string }): Place[] {
  const zip = (typed.zip ?? '').replace(/\s/g, '');
  const text = typed.q ?? '';
  const q = [...new Set([placeKey(text), fold(text)])].filter((k) => k.length >= 2);
  const ofZip = zip ? index.byZip.get(zip) : undefined;
  if (q.length === 0) {
    if (ofZip) return ofZip.slice(0, MAX_PLACES_OF_ZIP);
    if (zip.length < 2 || fold(text)) return [];
    return index.all.filter((x) => x.place.zip.startsWith(zip)).slice(0, MAX_PLACES).map((x) => x.place);
  }
  const spelled = text.trim().normalize('NFC').toLowerCase();
  const search = (among: PlaceIndex['all']) => among
    .flatMap((x) => {
      const n = fit(x.keys, q);
      return n === null ? [] : [{ place: x.place, n, spelled: x.spelled.some((s) => s.startsWith(spelled)) ? 0 : 1, size: x.size }];
    })
    // Stable: a city's postcodes stay in the list's order.
    .sort((a, b) => a.n - b.n || a.spelled - b.spelled || b.size - a.size)
    .map((x) => x.place);
  if (ofZip) {
    const here = search(placeIndex(ofZip).all);
    if (here.length) return here.slice(0, MAX_PLACES);
  }
  return search(index.all).slice(0, MAX_PLACES);
}

/** The one place of a postcode, or null when it has several or `places` (an answer to it) holds none. */
export function onlyCity(places: readonly Place[], zip: string): string | null {
  const cities = new Set(places.filter((p) => p.zip === zip.replace(/\s/g, '')).map((p) => p.city));
  return cities.size === 1 ? [...cities][0] : null;
}

/**
 * The places a postcode has when the given one is none of them, else null: also for a postcode the list does not know
 * (post office boxes and large recipients have their own), and a name that begins as the place's does or the other way
 * round ("Zürich 1", "Frankfurt").
 */
export function placeMismatch(index: PlaceIndex, zip: string, city: string): string[] | null {
  const places = index.byZip.get(zip.replace(/\s/g, ''));
  const key = placeKey(city);
  if (!places || !key) return null;
  const fits = places.some((p) => {
    const k = placeKey(p.city);
    return k === key || k.startsWith(`${key} `) || key.startsWith(`${k} `);
  });
  return fits ? null : [...new Set(places.map((p) => p.city))];
}
