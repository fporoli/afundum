import QRCode from 'qrcode';
import { formatIban, formatReference } from '@apensum/shared/qrBill';
import { giroCodePayload, type GiroCodeData } from '@apensum/shared/sepa';
import type { QrBillLanguage } from './qr-bill-pdf';

/**
 * The payment details of a bill paid to an account outside Switzerland, on a PDFKit page (A4, at its bottom from
 * 232 mm; keep that space free): to whom, the IBAN and BIC, the amount and the reference to give, and for a SEPA account
 * in euro the GiroCode (EPC QR code, `@apensum/shared/sepa`) that banking apps scan. The Swiss counterpart is the QR bill
 * (`drawQrBill`); which one a bill gets is `paymentSlip` of `@apensum/shared/sepa`. Modules that bill draw it through
 * the plugin contract (`drawTransferSlip`).
 */

export interface TransferSlipTexts { title: string; payee: string; iban: string; bic: string; amount: string; reference: string; scan: string }

export const TRANSFER_SLIP_TEXTS: Record<QrBillLanguage, TransferSlipTexts> = {
  de: { title: 'Zahlungsinformationen', payee: 'Empfänger', iban: 'IBAN', bic: 'BIC', amount: 'Betrag', reference: 'Verwendungszweck', scan: 'GiroCode: mit der Banking-App scannen' },
  fr: { title: 'Informations de paiement', payee: 'Bénéficiaire', iban: 'IBAN', bic: 'BIC', amount: 'Montant', reference: 'Communication', scan: 'GiroCode : à scanner avec l’app bancaire' },
  it: { title: 'Informazioni di pagamento', payee: 'Beneficiario', iban: 'IBAN', bic: 'BIC', amount: 'Importo', reference: 'Causale', scan: 'GiroCode: da scansionare con l’app bancaria' },
  en: { title: 'Payment details', payee: 'Payee', iban: 'IBAN', bic: 'BIC', amount: 'Amount', reference: 'Reference', scan: 'GiroCode: scan with your banking app' },
};

const mm = (v: number) => (v * 72) / 25.4;

/** The transfer's details; `amountText` as the bill writes it (`1.234,50 EUR`); `giroCode` only for a SEPA account in euro. */
export interface TransferSlip extends GiroCodeData { amountText: string; giroCode: boolean }

/** Draws the box at the bottom of the current page. */
export function drawTransferSlip(doc: PDFKit.PDFDocument, slip: TransferSlip, lang: QrBillLanguage) {
  const t = TRANSFER_SLIP_TEXTS[lang];
  const top = mm(232);
  const left = mm(20);
  const width = mm(170);
  const qrSize = mm(38);
  doc.save().lineWidth(0.5).strokeColor('#999999').roundedRect(left, top, width, mm(50), 4).stroke().restore();
  doc.font('Helvetica-Bold').fontSize(10).fillColor('black').text(t.title, left + mm(5), top + mm(4));
  const rows: [string, string][] = [
    [t.payee, slip.name],
    [t.iban, formatIban(slip.iban)],
    ...(slip.bic ? [[t.bic, slip.bic] as [string, string]] : []),
    [t.amount, slip.amountText],
    [t.reference, slip.reference ? formatReference(slip.reference) : slip.text ?? ''],
  ];
  let y = top + mm(11);
  const textWidth = width - mm(10) - (slip.giroCode ? qrSize + mm(5) : 0);
  for (const [k, v] of rows) {
    if (!v) continue;
    doc.font('Helvetica').fontSize(8).fillColor('#555555').text(k, left + mm(5), y, { width: mm(30) });
    doc.font('Helvetica').fontSize(9).fillColor('black').text(v, left + mm(37), y, { width: textWidth - mm(32), lineBreak: false, ellipsis: true });
    y += mm(6);
  }
  if (slip.giroCode) {
    const x = left + width - mm(5) - qrSize;
    const qr = QRCode.create(giroCodePayload(slip), { errorCorrectionLevel: 'M' });
    const n = qr.modules.size;
    const cell = qrSize / n;
    const qy = top + mm(3);
    doc.save().fillColor('black');
    for (let row = 0; row < n; row++) for (let col = 0; col < n; col++) if (qr.modules.get(row, col)) doc.rect(x + col * cell, qy + row * cell, cell + 0.01, cell + 0.01);
    doc.fill().restore();
    doc.font('Helvetica').fontSize(6.5).fillColor('#555555').text(t.scan, x - mm(4), qy + qrSize + mm(1.5), { width: qrSize + mm(8), align: 'center' }).fillColor('black');
  }
}
