import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

/** A label: the entry's title, its number (if any), the list's name and the link its QR code opens. */
export interface ListLabel {
  title: string;
  number: string;
  list: string;
  url: string;
}

const mm = (v: number) => (v * 72) / 25.4;

/** A sheet of 3 × 8 labels of 70 × 37 mm on A4 (common sticker sheets, e.g. Avery L7160 / 3475 sizes). */
const COLS = 3;
const ROWS = 8;
const W = mm(70);
const H = mm(297 / 8);

function drawQr(doc: PDFKit.PDFDocument, payload: string, x: number, y: number, size: number) {
  const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size;
  const cell = size / n;
  doc.save().fillColor('black');
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      if (qr.modules.get(row, col)) doc.rect(x + col * cell, y + row * cell, cell + 0.01, cell + 0.01);
    }
  }
  doc.fill().restore();
}

/** The labels as a PDF: a QR code that opens the entry (signing in first), its number, title and list. */
export function listLabelsPdf(labels: readonly ListLabel[], title: string): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: false });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  doc.info.Title = title;
  labels.forEach((l, i) => {
    const slot = i % (COLS * ROWS);
    if (slot === 0) doc.addPage({ size: 'A4', margin: 0 });
    const x = (slot % COLS) * W;
    const y = Math.floor(slot / COLS) * H;
    const qr = mm(27);
    drawQr(doc, l.url, x + mm(4), y + (H - qr) / 2, qr);
    const tx = x + mm(4) + qr + mm(3);
    const tw = W - (tx - x) - mm(4);
    let ty = y + mm(6);
    if (l.number) {
      doc.font('Helvetica-Bold').fontSize(13).text(l.number, tx, ty, { width: tw, lineBreak: false, ellipsis: true });
      ty += mm(6.5);
    }
    doc.font('Helvetica-Bold').fontSize(9).text(l.title, tx, ty, { width: tw, height: mm(13), ellipsis: true });
    doc.font('Helvetica').fontSize(7).fillColor('#555').text(l.list, tx, y + H - mm(9), { width: tw, lineBreak: false, ellipsis: true }).fillColor('black');
  });
  if (!labels.length) doc.addPage({ size: 'A4', margin: 0 });
  doc.end();
  return done;
}
