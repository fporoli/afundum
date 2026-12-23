import QRCode from 'qrcode';
import { formatIban, formatQrAmount, formatReference, qrPayload, type QrAddress, type QrBillData } from '@apensum/shared/qrBill';

/**
 * The Swiss QR bill's payment part on a PDFKit page (A4, at its bottom: 105 mm high; receipt 62 mm left, payment part
 * right, QR code 46 mm with the Swiss cross; Swiss Payment Standards, "Implementation Guidelines for the QR-bill").
 * The caller checks the data first (`qrBillProblems` of `@apensum/shared/qrBill`) and leaves the part out when it is
 * not a valid bill. Modules that bill draw it through the plugin contract (`drawQrBill`); the headings are the
 * standard's own wording in each language.
 */

export type QrBillLanguage = 'de' | 'fr' | 'it' | 'en';

export interface QrBillTexts {
  receipt: string; paymentPart: string; account: string; reference: string; additional: string;
  payableBy: string; payableByBlank: string; currency: string; amount: string; acceptance: string; separate: string;
}

export const QR_BILL_TEXTS: Record<QrBillLanguage, QrBillTexts> = {
  de: {
    receipt: 'Empfangsschein', paymentPart: 'Zahlteil', account: 'Konto / Zahlbar an', reference: 'Referenz',
    additional: 'Zusätzliche Informationen', payableBy: 'Zahlbar durch', payableByBlank: 'Zahlbar durch (Name/Adresse)',
    currency: 'Währung', amount: 'Betrag', acceptance: 'Annahmestelle', separate: 'Vor der Einzahlung abzutrennen',
  },
  fr: {
    receipt: 'Récépissé', paymentPart: 'Section paiement', account: 'Compte / Payable à', reference: 'Référence',
    additional: 'Informations supplémentaires', payableBy: 'Payable par', payableByBlank: 'Payable par (nom/adresse)',
    currency: 'Monnaie', amount: 'Montant', acceptance: 'Point de dépôt', separate: 'A détacher avant le versement',
  },
  it: {
    receipt: 'Ricevuta', paymentPart: 'Sezione pagamento', account: 'Conto / Pagabile a', reference: 'Riferimento',
    additional: 'Informazioni supplementari', payableBy: 'Pagabile da', payableByBlank: 'Pagabile da (nome/indirizzo)',
    currency: 'Valuta', amount: 'Importo', acceptance: 'Punto di accettazione', separate: 'Da staccare prima del versamento',
  },
  en: {
    receipt: 'Receipt', paymentPart: 'Payment part', account: 'Account / Payable to', reference: 'Reference',
    additional: 'Additional information', payableBy: 'Payable by', payableByBlank: 'Payable by (name/address)',
    currency: 'Currency', amount: 'Amount', acceptance: 'Acceptance point', separate: 'Separate before paying in',
  },
};

const mm = (v: number) => (v * 72) / 25.4;

/**
 * An address as lines: name, the contact, street and number, the place (with the country before it abroad, seen from
 * `home`: Switzerland for the QR bill, the sender's country on a letter).
 */
export function qrAddressLines(a: QrAddress, contact?: string | null, home = 'CH'): string[] {
  return [a.name, contact ?? '', [a.street, a.houseNumber].filter(Boolean).join(' '), [a.country !== home ? `${a.country}-` : '', a.zip, ' ', a.city].join('').trim()]
    .filter((l) => l.trim());
}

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
  doc.fill();
  // The Swiss cross: 7 mm, white border, black square, white cross.
  const c = mm(7);
  const cx = x + size / 2 - c / 2;
  const cy = y + size / 2 - c / 2;
  doc.rect(cx - mm(0.5), cy - mm(0.5), c + mm(1), c + mm(1)).fill('white');
  doc.rect(cx, cy, c, c).fill('black');
  const arm = c * 0.56;
  const bar = c * 0.17;
  doc.rect(cx + (c - bar) / 2, cy + (c - arm) / 2, bar, arm).fill('white');
  doc.rect(cx + (c - arm) / 2, cy + (c - bar) / 2, arm, bar).fill('white');
  doc.restore();
}

/** The corner marks of an empty field (the payer fills in the amount or their address). */
function emptyField(doc: PDFKit.PDFDocument, x: number, y: number, w: number, h: number) {
  const l = mm(3);
  doc.save().lineWidth(0.75).strokeColor('black');
  doc.moveTo(x, y + l).lineTo(x, y).lineTo(x + l, y).stroke();
  doc.moveTo(x + w - l, y).lineTo(x + w, y).lineTo(x + w, y + l).stroke();
  doc.moveTo(x, y + h - l).lineTo(x, y + h).lineTo(x + l, y + h).stroke();
  doc.moveTo(x + w - l, y + h).lineTo(x + w, y + h).lineTo(x + w, y + h - l).stroke();
  doc.restore();
}

/** Draws the receipt and the payment part at the bottom of the current page (from 192 mm; keep that space free). */
export function drawQrBill(doc: PDFKit.PDFDocument, data: QrBillData, lang: QrBillLanguage) {
  const t = QR_BILL_TEXTS[lang];
  const top = mm(192);
  // Perforation lines with the note above.
  doc.save().lineWidth(0.5).dash(2, { space: 2 }).strokeColor('black');
  doc.moveTo(0, top).lineTo(mm(210), top).stroke();
  doc.moveTo(mm(62), top).lineTo(mm(62), mm(297)).stroke();
  doc.undash().restore();
  doc.font('Helvetica').fontSize(7).text(t.separate, 0, top - mm(4), { width: mm(210), align: 'center' });

  const creditorLines = [formatIban(data.iban), ...qrAddressLines(data.creditor)];
  const debtorLines = data.debtor ? qrAddressLines(data.debtor) : null;
  const ref = data.referenceType !== 'NON' && data.reference ? formatReference(data.reference) : null;

  // Receipt (left, 62 mm).
  let x = mm(5);
  let y = top + mm(5);
  const rw = mm(52);
  doc.font('Helvetica-Bold').fontSize(11).text(t.receipt, x, y);
  y += mm(7);
  const block = (heading: string, lines: string[], hs: number, vs: number, width: number, bx: number) => {
    doc.font('Helvetica-Bold').fontSize(hs).text(heading, bx, y, { width });
    y += hs * 1.2;
    doc.font('Helvetica').fontSize(vs);
    for (const l of lines) { doc.text(l, bx, y, { width, lineBreak: false, ellipsis: true }); y += vs * 1.15; }
    y += mm(2.5);
  };
  block(t.account, creditorLines, 6, 8, rw, x);
  if (ref) block(t.reference, [ref], 6, 8, rw, x);
  if (debtorLines) block(t.payableBy, debtorLines, 6, 8, rw, x);
  else {
    doc.font('Helvetica-Bold').fontSize(6).text(t.payableByBlank, x, y);
    emptyField(doc, x, y + mm(3), mm(52), mm(20));
  }
  y = top + mm(68);
  doc.font('Helvetica-Bold').fontSize(6).text(t.currency, x, y).text(t.amount, x + mm(13), y);
  doc.font('Helvetica').fontSize(8).text(data.currency, x, y + mm(3.5));
  if (data.amount != null) doc.text(formatQrAmount(data.amount), x + mm(13), y + mm(3.5));
  else emptyField(doc, x + mm(25), y, mm(30), mm(10));
  doc.font('Helvetica-Bold').fontSize(6).text(t.acceptance, x, top + mm(82), { width: rw, align: 'right' });

  // Payment part (right, 148 mm): QR code, amount; the details beside it.
  x = mm(67);
  y = top + mm(5);
  doc.font('Helvetica-Bold').fontSize(11).text(t.paymentPart, x, y);
  drawQr(doc, qrPayload(data), x, top + mm(17), mm(46));
  y = top + mm(68);
  doc.font('Helvetica-Bold').fontSize(8).text(t.currency, x, y).text(t.amount, x + mm(15), y);
  doc.font('Helvetica').fontSize(10).text(data.currency, x, y + mm(4));
  if (data.amount != null) doc.text(formatQrAmount(data.amount), x + mm(15), y + mm(4));
  else emptyField(doc, x + mm(15), y + mm(4), mm(40), mm(15));

  x = mm(118);
  y = top + mm(5);
  const pw = mm(87);
  block(t.account, creditorLines, 8, 10, pw, x);
  if (ref) block(t.reference, [ref], 8, 10, pw, x);
  if (data.message) block(t.additional, [data.message], 8, 10, pw, x);
  if (debtorLines) block(t.payableBy, debtorLines, 8, 10, pw, x);
  else {
    doc.font('Helvetica-Bold').fontSize(8).text(t.payableByBlank, x, y);
    emptyField(doc, x, y + mm(4), mm(65), mm(25));
  }
}
