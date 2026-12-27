#!/usr/bin/env node
// The postcode lists (apps/api/templates/postcodes/<country>.tsv; docs/dev/COUNTRIES.md "Postcodes") from their sources:
// Switzerland and Liechtenstein from swisstopo's official directory of towns and cities (free, also commercially, with
// the source named), Germany and Austria from GeoNames (CC BY 4.0). Run now and then, and commit what changed:
//
//   node scripts/postcodes.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../apps/api/templates/postcodes');
const SWISSTOPO = 'https://data.geo.admin.ch/ch.swisstopo-vd.ortschaftenverzeichnis_plz/ortschaftenverzeichnis_plz/ortschaftenverzeichnis_plz_4326.csv.zip';
const GEONAMES = (c) => `https://download.geonames.org/export/zip/${c}.zip`;
const AT_STATES = { '01': 'Burgenland', '02': 'Kärnten', '03': 'Niederösterreich', '04': 'Oberösterreich', '05': 'Salzburg', '06': 'Steiermark', '07': 'Tirol', '08': 'Vorarlberg', '09': 'Wien' };
/** Fewer lines than this and the source has changed: nothing is written. */
const AT_LEAST = { CH: 3500, LI: 10, DE: 10000, AT: 10000 };

/** The text of the zip's file whose name `wanted` matches. */
async function unzipped(url, wanted) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const b = Buffer.from(await r.arrayBuffer());
  const end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  for (let i = 0, at = b.readUInt32LE(end + 16); i < b.readUInt16LE(end + 10); i++) {
    const [method, size] = [b.readUInt16LE(at + 10), b.readUInt32LE(at + 20)];
    const [name, extra, comment] = [b.readUInt16LE(at + 28), b.readUInt16LE(at + 30), b.readUInt16LE(at + 32)];
    if (wanted.test(b.toString('utf8', at + 46, at + 46 + name))) {
      const local = b.readUInt32LE(at + 42);
      const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
      const data = b.subarray(start, start + size);
      return (method === 0 ? data : inflateRawSync(data)).toString('utf8').replace(/^\uFEFF/, '');
    }
    at += 46 + name + extra + comment;
  }
  throw new Error(`${url}: no file ${wanted}`);
}

function write(country, source, places) {
  const seen = new Set();
  const lines = places
    .filter(([zip, city]) => zip && city && !seen.has(`${zip}\t${city}`) && seen.add(`${zip}\t${city}`))
    .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1], 'de'))
    .map((p) => p.join('\t'));
  if (lines.length < AT_LEAST[country]) throw new Error(`${country}: only ${lines.length} places`);
  writeFileSync(join(OUT, `${country}.tsv`), `# ${source}\n# postcode, place, region\n${lines.join('\n')}\n`);
  console.log(`${country}: ${lines.length} places`);
}

mkdirSync(OUT, { recursive: true });

const [head, ...rows] = (await unzipped(SWISSTOPO, /\.csv$/i)).split(/\r?\n/).filter(Boolean).map((l) => l.split(';'));
const col = (name) => { const i = head.indexOf(name); if (i < 0) throw new Error(`swisstopo: no column ${name}`); return i; };
const [city, zip, commune, canton, share] = ['Ortschaftsname', 'PLZ4', 'BFS-Nr', 'Kantonskürzel', 'Adressenanteil'].map(col);
// A place in several communes: its canton is the one with most of its addresses.
rows.sort((a, b) => parseFloat(b[share]) - parseFloat(a[share]));
const inLiechtenstein = (r) => r[commune] >= 7000 && r[commune] < 7100;
const swisstopo = 'Bundesamt für Landestopografie swisstopo, Amtliches Ortschaftenverzeichnis (https://www.swisstopo.admin.ch)';
write('CH', swisstopo, rows.filter((r) => !inLiechtenstein(r)).map((r) => [r[zip], r[city], r[canton]]));
write('LI', swisstopo, rows.filter(inLiechtenstein).map((r) => [r[zip], r[city], '']));

/** Companies and offices with a postcode of their own that the list places exactly. */
const COMPANY = /\b(GmbH|AG|e\.\s?V\.?|Amtsgericht|Finanzamt)(\s|$)/;

/**
 * GeoNames' rows as postal places. City districts ("Hamburg Altstadt", "Wien, Innere Stadt") go where the town itself has
 * the postcode: a letter names the town. Germany's list also has companies' own postcodes under the company's name; those
 * rows have no accuracy, as have a few municipalities, kept when the postcode has their parts too ("Oderaue Altreetz").
 */
function postalPlaces(rows) {
  const byZip = Map.groupBy(rows.map((r) => ({ zip: r[1], city: r[2].split(',')[0].trim(), state: r[4], sure: !!r[11]?.trim() })), (r) => r.zip);
  return [...byZip.values()].flatMap((all) => {
    const partOf = (r, town) => r.city.startsWith(`${town.city} `);
    const kept = all.filter((r) => !COMPANY.test(r.city)).filter((r) => r.sure || r.state.match(/^\d/) || all.some((x) => partOf(x, r)));
    return kept.filter((r) => !kept.some((town) => partOf(r, town)));
  });
}

for (const c of ['DE', 'AT']) {
  const list = (await unzipped(GEONAMES(c), new RegExp(`^${c}\\.txt$`))).split(/\r?\n/).filter(Boolean).map((l) => l.split('\t'));
  write(c, 'GeoNames (https://www.geonames.org), CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), changed: reduced to postal places',
    postalPlaces(list).map((r) => [r.zip, r.city, c === 'AT' ? AT_STATES[r.state] ?? '' : r.state]));
}
