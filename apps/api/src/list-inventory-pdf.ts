import PDFDocument from 'pdfkit';
import { listTotals, type ListField, type ListFunctions, type ListValue } from '@apensum/shared/lists';
import { regionalLocale } from '@apensum/shared/country';

export type InventoryLang = 'de' | 'fr' | 'it' | 'en';

/** The PDF's words; the file's name has `{{list}}`. */
export const INVENTORY_TEXTS: Record<InventoryLang, {
  title: string; asOf: string; lastCount: string; neverCounted: string; totals: string; category: string; none: string; entries: string;
  quantity: string; total: string; number: string; entry: string; place: string; timesQuantity: string; page: string; fileName: string;
}> = {
  de: {
    title: 'Inventar', asOf: 'Stand {{day}}', lastCount: 'Letzte Inventur: {{day}}', neverCounted: 'Noch keine Inventur', totals: 'Summen nach Kategorie',
    category: 'Kategorie', none: 'Ohne Kategorie', entries: 'Einträge', quantity: 'Anzahl', total: 'Total', number: 'Nr.', entry: 'Bezeichnung',
    place: 'Standort', timesQuantity: '× Anzahl', page: 'Seite {{n}} von {{of}}', fileName: 'Inventar {{list}}.pdf',
  },
  fr: {
    title: 'Inventaire', asOf: 'État au {{day}}', lastCount: 'Dernier inventaire : {{day}}', neverCounted: 'Pas encore d’inventaire', totals: 'Totaux par catégorie',
    category: 'Catégorie', none: 'Sans catégorie', entries: 'Entrées', quantity: 'Quantité', total: 'Total', number: 'N°', entry: 'Désignation',
    place: 'Emplacement', timesQuantity: '× quantité', page: 'Page {{n}} sur {{of}}', fileName: 'Inventaire {{list}}.pdf',
  },
  it: {
    title: 'Inventario', asOf: 'Situazione al {{day}}', lastCount: 'Ultimo inventario: {{day}}', neverCounted: 'Ancora nessun inventario', totals: 'Totali per categoria',
    category: 'Categoria', none: 'Senza categoria', entries: 'Voci', quantity: 'Quantità', total: 'Totale', number: 'N.', entry: 'Descrizione',
    place: 'Ubicazione', timesQuantity: '× quantità', page: 'Pagina {{n}} di {{of}}', fileName: 'Inventario {{list}}.pdf',
  },
  en: {
    title: 'Inventory', asOf: 'As of {{day}}', lastCount: 'Last stocktaking: {{day}}', neverCounted: 'No stocktaking yet', totals: 'Totals by category',
    category: 'Category', none: 'No category', entries: 'Entries', quantity: 'Quantity', total: 'Total', number: 'No.', entry: 'Item',
    place: 'Place', timesQuantity: '× quantity', page: 'Page {{n}} of {{of}}', fileName: 'Inventory {{list}}.pdf',
  },
};

export function inventoryLang(locale: string | null | undefined): InventoryLang {
  const l = (locale ?? '').slice(0, 2).toLowerCase();
  return l === 'de' || l === 'fr' || l === 'it' ? l : 'en';
}

/** At most this many of the list's number fields as columns (the first ones). */
const MAX_NUMBER_COLUMNS = 3;

export interface InventoryInput {
  organization: string;
  list: { name: string; fields: readonly ListField[]; categories: readonly string[]; functions: ListFunctions };
  /** The entries a member of the list sees, numbered ones by number. */
  entries: readonly { number: string; title: string; category: string | null; quantity: number | null; place: string | null; values: Record<string, ListValue> }[];
  /** Today and the last closed stocktaking's day (`YYYY-MM-DD`, the organization's). */
  today: string;
  lastCount: string | null;
  country?: string;
}

const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(v[k] ?? ''));

/**
 * A list's inventory as PDF (A4), e.g. for a general assembly or the insurance: the totals by category (entries, pieces,
 * the number fields; a value per piece times the quantity), then every entry by category with its number, quantity,
 * place and number fields. Never who keeps a thing.
 */
export function inventoryPdf(input: InventoryInput, lang: InventoryLang): Promise<Buffer> {
  const t = INVENTORY_TEXTS[lang];
  const loc = regionalLocale(lang, input.country);
  const num = (n: number) => new Intl.NumberFormat(loc, { maximumFractionDigits: 2 }).format(n);
  const day = (d: string) => new Intl.DateTimeFormat(loc, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
  const { list } = input;
  const numberFields = list.fields.filter((f) => f.type === 'number').slice(0, MAX_NUMBER_COLUMNS);
  const totals = listTotals(list, input.entries);
  const numbered = input.entries.some((e) => e.number);

  const doc = new PDFDocument({ size: 'A4', margin: 50, bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  doc.info.Title = `${t.title} ${list.name}`;
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const bottom = () => doc.page.height - doc.page.margins.bottom - 20;

  doc.font('Helvetica').fontSize(9).fillColor('#555').text(input.organization, left, 50);
  doc.font('Helvetica-Bold').fontSize(18).fillColor('black').text(`${t.title} ${list.name}`, left, 64, { width });
  doc.font('Helvetica').fontSize(10).fillColor('#555')
    .text(`${fill(t.asOf, { day: day(input.today) })} · ${input.lastCount ? fill(t.lastCount, { day: day(input.lastCount) }) : t.neverCounted}`, { width })
    .fillColor('black');
  doc.moveDown(1.2);

  /** One table row: cells with their widths and alignment; a bold one for headers and totals. Breaks the page first when needed. */
  type Col = { w: number; right?: boolean };
  const row = (cols: readonly Col[], cells: readonly string[], opts: { bold?: boolean; head?: boolean; shade?: boolean } = {}) => {
    doc.font(opts.bold || opts.head ? 'Helvetica-Bold' : 'Helvetica').fontSize(opts.head ? 8 : 9);
    const h = Math.max(14, ...cells.map((c, i) => doc.heightOfString(c || ' ', { width: cols[i].w - 6 }) + 5));
    if (doc.y + h > bottom()) doc.addPage();
    const y = doc.y;
    if (opts.shade) doc.save().rect(left, y - 1, width, h).fill('#f1f3f6').restore();
    let x = left;
    cells.forEach((c, i) => {
      doc.fillColor(opts.head ? '#555' : 'black').text(c, x + 3, y + 2, { width: cols[i].w - 6, align: cols[i].right ? 'right' : 'left' });
      x += cols[i].w;
    });
    doc.fillColor('black');
    doc.y = y + h;
    doc.save().moveTo(left, doc.y).lineTo(left + width, doc.y).lineWidth(opts.bold ? 0.8 : 0.3).strokeColor(opts.bold ? '#888' : '#ccc').stroke().restore();
  };
  const fieldHead = (f: ListField) => (f.perPiece && list.functions.stock ? `${f.label} (${t.timesQuantity})` : f.label);

  // The totals.
  doc.font('Helvetica-Bold').fontSize(12).text(t.totals, left, doc.y);
  doc.moveDown(0.4);
  const tNum = 70;
  const tCols: Col[] = [{ w: width - tNum * (2 + numberFields.length) }, { w: tNum, right: true }, { w: tNum, right: true }, ...numberFields.map(() => ({ w: tNum, right: true }))];
  row(tCols, [t.category, t.entries, t.quantity, ...numberFields.map(fieldHead)], { head: true });
  for (const r of totals) {
    row(tCols, [r.total ? t.total : r.category ?? t.none, num(r.entries), num(r.quantity), ...numberFields.map((f) => num(r.sums[f.key] ?? 0))], { bold: r.total });
  }

  // Every entry, by category.
  const nW = numbered ? 60 : 0;
  const qW = 50;
  const pW = 95;
  const fW = 65;
  const eCols: Col[] = [
    ...(numbered ? [{ w: nW }] : []), { w: width - nW - qW - pW - fW * numberFields.length }, { w: qW, right: true }, { w: pW }, ...numberFields.map(() => ({ w: fW, right: true })),
  ];
  const head = [...(numbered ? [t.number] : []), t.entry, t.quantity, t.place, ...numberFields.map((f) => f.label)];
  const groups = [...list.categories.map((c) => c as string | null), null];
  for (const g of groups) {
    const items = input.entries.filter((e) => (g === null ? !e.category || !list.categories.includes(e.category) : e.category === g));
    if (!items.length) continue;
    if (doc.y + 60 > bottom()) doc.addPage();
    else doc.moveDown(1);
    doc.font('Helvetica-Bold').fontSize(12).text(g ?? t.none, left, doc.y);
    doc.moveDown(0.4);
    row(eCols, head, { head: true });
    for (const e of items) {
      row(eCols, [
        ...(numbered ? [e.number] : []), e.title, e.quantity === null ? '' : num(e.quantity), e.place ?? '',
        ...numberFields.map((f) => (typeof e.values[f.key] === 'number' ? num(e.values[f.key] as number) : '')),
      ]);
    }
  }

  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    // Written in the bottom margin: without it, pdfkit would start a page for the line.
    const margin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(8).fillColor('#777')
      .text(fill(t.page, { n: i + 1, of: range.count }), left, doc.page.height - margin + 14, { width, align: 'right', lineBreak: false });
    doc.page.margins.bottom = margin;
  }
  doc.end();
  return done;
}
