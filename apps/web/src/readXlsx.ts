/**
 * Reads the first sheet of an .xlsx file in the browser, without a library: an .xlsx is a ZIP of XML files, which the
 * browser inflates (`DecompressionStream('deflate-raw')`) and parses (`DOMParser`). Enough for a list to import:
 * text, numbers and dates as Excel stores them (a date is a day number: `excelDayIso` reads it). Nothing leaves the
 * browser. Used by ImportDialog; in the plugin contract.
 */

interface ZipEntry { name: string; method: number; offset: number; size: number }

function entries(buf: ArrayBuffer): ZipEntry[] {
  const v = new DataView(buf);
  // The end of central directory record: its signature within the last 64 KB.
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65_557); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not-xlsx');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out: ZipEntry[] = [];
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('not-xlsx');
    const method = v.getUint16(p + 10, true);
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), commentLen = v.getUint16(p + 32, true);
    const offset = v.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(buf, p + 46, nameLen));
    out.push({ name, method, offset, size });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

async function read(buf: ArrayBuffer, e: ZipEntry): Promise<string> {
  const v = new DataView(buf);
  const start = e.offset + 30 + v.getUint16(e.offset + 26, true) + v.getUint16(e.offset + 28, true);
  const data = new Uint8Array(buf, start, e.size);
  if (e.method === 0) return new TextDecoder().decode(data);
  if (e.method !== 8) throw new Error('not-xlsx');
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).text();
}

/** A cell reference's column (A = 0, Z = 25, AA = 26). */
function column(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** The first sheet's rows as text cells (empty rows left out). */
export async function readXlsx(buf: ArrayBuffer): Promise<string[][]> {
  const all = entries(buf);
  const byName = new Map(all.map((e) => [e.name, e]));
  const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
  const shared: string[] = [];
  const sst = byName.get('xl/sharedStrings.xml');
  if (sst) {
    for (const si of Array.from(xml(await read(buf, sst)).getElementsByTagName('si'))) {
      shared.push(Array.from(si.getElementsByTagName('t')).map((t) => t.textContent ?? '').join(''));
    }
  }
  // The first sheet in the workbook's order (its relationship), else sheet1.
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const wb = byName.get('xl/workbook.xml'), rels = byName.get('xl/_rels/workbook.xml.rels');
  if (wb && rels) {
    const first = xml(await read(buf, wb)).getElementsByTagName('sheet')[0];
    const rid = first?.getAttribute('r:id') ?? first?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const target = Array.from(xml(await read(buf, rels)).getElementsByTagName('Relationship')).find((r) => r.getAttribute('Id') === rid)?.getAttribute('Target');
    if (target) sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
  }
  const sheet = byName.get(sheetPath);
  if (!sheet) throw new Error('not-xlsx');
  const rows: string[][] = [];
  for (const r of Array.from(xml(await read(buf, sheet)).getElementsByTagName('row'))) {
    const cells: string[] = [];
    for (const c of Array.from(r.getElementsByTagName('c'))) {
      const t = c.getAttribute('t');
      const raw = t === 'inlineStr' ? (c.getElementsByTagName('t')[0]?.textContent ?? '') : (c.getElementsByTagName('v')[0]?.textContent ?? '');
      const value = t === 's' ? (shared[Number(raw)] ?? '') : raw;
      const ref = c.getAttribute('r');
      cells[ref ? column(ref) : cells.length] = value;
    }
    const filled = Array.from(cells, (x) => x ?? '');
    if (filled.some((x) => x.trim() !== '')) rows.push(filled);
  }
  return rows;
}

/**
 * A cell that is an Excel day number (a date as Excel stores it) as an ISO date, else the cell unchanged. Only from
 * day 10000 (1927-05-18): a smaller number is more likely a year ("1985" in a column of birth years) than a date.
 */
export function excelDayIso(cell: string): string {
  if (!/^\d{5}(\.\d+)?$/.test(cell.trim())) return cell;
  const day = Math.floor(Number(cell));
  if (day < 10_000 || day > 2_958_465) return cell;
  return new Date(Date.UTC(1899, 11, 30) + day * 86_400_000).toISOString().slice(0, 10);
}
