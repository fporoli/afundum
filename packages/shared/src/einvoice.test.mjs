import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ciiXml, eInvoiceProblems, eInvoiceTotals, isValidLeitwegId, readEInvoice } from './einvoice.ts';

const inv = {
  number: 'RE-2026-17', typeCode: '380', issueDate: '2026-12-23', dueDate: '2027-01-22', currency: 'EUR', buyerReference: '991-01234-38',
  periodFrom: '2026-12-01', periodTo: '2026-12-31', note: 'Danke & Gruß',
  seller: { name: 'Acme GmbH', street: 'Hauptstr. 1', zip: '80331', city: 'München', country: 'DE', vatId: 'DE123456789', email: 'rechnung@acme.de', contact: 'Ada Muster', phone: '+49 89 123' },
  buyer: { name: 'Stadt Köln <Amt>', street: 'Rathaus 1', zip: '50667', city: 'Köln', country: 'DE', email: 'e-rechnung@stadt-koeln.de' },
  lines: [
    { description: 'Beratung', quantity: 10, unitCode: 'HUR', netPrice: 120, netAmount: 1200, category: 'S', rate: 19 },
    { description: 'Fachbuch', quantity: 1, unitCode: 'C62', netPrice: 40, netAmount: 40, category: 'S', rate: 7 },
    { description: 'Abzug Akonto', quantity: 1, unitCode: 'C62', netPrice: -100, netAmount: -100, category: 'S', rate: 19 },
  ],
  payment: { iban: 'DE89 3704 0044 0532 0130 00', bic: null, reference: 'RE-2026-17', terms: 'Zahlbar innert 30 Tagen' },
};

test('Leitweg-IDs: the check digits', () => {
  assert.equal(isValidLeitwegId('991-01234-38'), true);
  assert.equal(isValidLeitwegId('991-01234-45'), false);
  assert.equal(isValidLeitwegId('04011000-1234512345-06'), true);
  assert.equal(isValidLeitwegId('abc'), false);
});

test('totals: VAT per rate, rounded each, and a payable that rounds', () => {
  const t = eInvoiceTotals(inv);
  assert.equal(t.lineTotal, 1140);
  assert.deepEqual(t.vat.map((g) => [g.rate, g.basis, g.tax]), [[19, 1100, 209], [7, 40, 2.8]]);
  assert.equal(t.grandTotal, 1351.8);
  assert.equal(eInvoiceTotals({ ...inv, payable: 1351.8 }).rounding, 0);
  assert.equal(eInvoiceTotals({ lines: [{ netAmount: 10.03, category: 'S', rate: 8.1 }], payable: 10.85 }).rounding, 0.01);
});

test('problems per profile', () => {
  assert.deepEqual(eInvoiceProblems(inv, 'xrechnung'), []);
  assert.deepEqual(eInvoiceProblems({ ...inv, buyerReference: null, buyer: { ...inv.buyer, email: null } }, 'en16931'), []);
  assert.deepEqual(eInvoiceProblems({ ...inv, buyerReference: null, buyer: { ...inv.buyer, email: null } }, 'xrechnung'), ['buyer-reference', 'buyer-email']);
  assert.ok(eInvoiceProblems({ ...inv, buyerReference: '991-01234-45' }, 'xrechnung').includes('invalid-leitweg-id'));
  assert.ok(eInvoiceProblems({ ...inv, lines: [{ ...inv.lines[0], category: 'AE', rate: 0 }] }, 'en16931').includes('buyer-vat-id'));
  // The tax number alone is enough at a rate, not for reverse charge.
  const taxOnly = { ...inv.seller, vatId: null, taxNumber: '143/123/45678' };
  assert.ok(!eInvoiceProblems({ ...inv, seller: taxOnly }, 'en16931').includes('seller-tax-id'));
  assert.ok(eInvoiceProblems({ ...inv, seller: taxOnly, lines: [{ ...inv.lines[0], category: 'AE', rate: 0 }] }, 'en16931').includes('seller-vat-id'));
  assert.ok(eInvoiceProblems({ ...inv, seller: { ...inv.seller, vatId: null } }, 'en16931').includes('seller-tax-id'));
});

test('the CII is written and read back', () => {
  const xml = ciiXml(inv, 'xrechnung');
  assert.match(xml, /xrechnung_3\.0/);
  assert.match(xml, /<ram:BuyerReference>991-01234-38<\/ram:BuyerReference>/);
  assert.match(xml, /Stadt Köln &lt;Amt&gt;/);
  // A deduction: negative quantity, positive price.
  assert.match(xml, /<ram:ChargeAmount>100.00<\/ram:ChargeAmount><\/ram:NetPriceProductTradePrice><\/ram:SpecifiedLineTradeAgreement><ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">-1</);
  const r = readEInvoice(xml);
  assert.equal(r.syntax, 'cii');
  assert.equal(r.number, 'RE-2026-17');
  assert.equal(r.issueDate, '2026-12-23');
  assert.equal(r.dueDate, '2027-01-22');
  assert.equal(r.seller.name, 'Acme GmbH');
  assert.equal(r.seller.vatId, 'DE123456789');
  assert.equal(r.seller.zip, '80331');
  assert.equal(r.iban, 'DE89370400440532013000');
  assert.deepEqual([r.net, r.tax, r.gross, r.payable], [1140, 211.8, 1351.8, 1351.8]);
  assert.equal(r.lines.length, 3);
  assert.equal(r.vat.length, 2);
  assert.equal(readEInvoice('<foo/>'), null);
});

test('a UBL invoice (XRechnung UBL) is read', () => {
  const ubl = `<?xml version="1.0"?><ubl:Invoice xmlns:ubl="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
  <cbc:ID>4711</cbc:ID><cbc:IssueDate>2026-11-30</cbc:IssueDate><cbc:DueDate>2026-12-14</cbc:DueDate><cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode><cbc:BuyerReference>04011000-1234512345-06</cbc:BuyerReference>
  <cac:AccountingSupplierParty><cac:Party><cbc:EndpointID schemeID="EM">info@lieferant.de</cbc:EndpointID><cac:PostalAddress><cbc:StreetName>Weg 2</cbc:StreetName><cbc:CityName>Berlin</cbc:CityName><cbc:PostalZone>10115</cbc:PostalZone><cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country></cac:PostalAddress>
  <cac:PartyTaxScheme><cbc:CompanyID>DE999999999</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme><cac:PartyLegalEntity><cbc:RegistrationName>Lieferant &amp; Co. KG</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty><cac:Party><cac:PartyLegalEntity><cbc:RegistrationName>Kunde</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingCustomerParty>
  <cac:PaymentMeans><cbc:PaymentMeansCode>58</cbc:PaymentMeansCode><cbc:PaymentID>4711</cbc:PaymentID><cac:PayeeFinancialAccount><cbc:ID>DE02120300000000202051</cbc:ID></cac:PayeeFinancialAccount></cac:PaymentMeans>
  <cac:TaxTotal><cbc:TaxAmount currencyID="EUR">19.00</cbc:TaxAmount><cac:TaxSubtotal><cbc:TaxableAmount currencyID="EUR">100.00</cbc:TaxableAmount><cbc:TaxAmount currencyID="EUR">19.00</cbc:TaxAmount><cac:TaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>19</cbc:Percent></cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>
  <cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID="EUR">100.00</cbc:LineExtensionAmount><cbc:TaxExclusiveAmount currencyID="EUR">100.00</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount currencyID="EUR">119.00</cbc:TaxInclusiveAmount><cbc:PayableAmount currencyID="EUR">119.00</cbc:PayableAmount></cac:LegalMonetaryTotal>
  <cac:InvoiceLine><cbc:ID>1</cbc:ID><cbc:InvoicedQuantity unitCode="C62">2</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID="EUR">100.00</cbc:LineExtensionAmount><cac:Item><cbc:Name>Papier</cbc:Name></cac:Item></cac:InvoiceLine>
  </ubl:Invoice>`;
  const r = readEInvoice(ubl);
  assert.equal(r.syntax, 'ubl');
  assert.equal(r.number, '4711');
  assert.equal(r.seller.name, 'Lieferant & Co. KG');
  assert.equal(r.seller.vatId, 'DE999999999');
  assert.equal(r.seller.city, 'Berlin');
  assert.equal(r.iban, 'DE02120300000000202051');
  assert.equal(r.reference, '4711');
  assert.deepEqual([r.issueDate, r.dueDate, r.net, r.tax, r.payable], ['2026-11-30', '2026-12-14', 100, 19, 119]);
  assert.deepEqual(r.lines, [{ description: 'Papier', quantity: 2, netAmount: 100 }]);
});

test('what the KoSIT validator asks for: a seller without a VAT id, what is not taxable here, a deposit', () => {
  const seller = (xml) => /<ram:SellerTradeParty>.*<\/ram:SellerTradeParty>/.exec(xml)[0];
  // BR-CO-26: the tax number identifies the seller, and stays the tax number (BT-32).
  const taxOnly = seller(ciiXml({ ...inv, seller: { ...inv.seller, vatId: null, taxNumber: '143/123/45678' } }, 'xrechnung'));
  assert.match(taxOnly, /^<ram:SellerTradeParty><ram:ID>143\/123\/45678<\/ram:ID><ram:Name>/);
  assert.match(taxOnly, /schemeID="FC">143\/123\/45678</);
  assert.doesNotMatch(seller(ciiXml(inv, 'xrechnung')), /<ram:SellerTradeParty><ram:ID>/);
  // BR-O-02, BR-O-05: no VAT ids and no rate on the line; the number is the seller's id.
  const abroad = { ...inv, buyer: { ...inv.buyer, country: 'CH', vatId: 'CHE123456788' }, lines: [{ ...inv.lines[0], category: 'O', rate: 0 }] };
  assert.deepEqual(eInvoiceProblems(abroad, 'en16931'), []);
  const xml = ciiXml(abroad, 'en16931');
  assert.doesNotMatch(xml, /schemeID="VA"/);
  assert.match(xml, /<ram:SellerTradeParty><ram:ID>DE123456789</);
  assert.match(xml, /<ram:CategoryCode>O<\/ram:CategoryCode><\/ram:ApplicableTradeTax>/);
  // BR-O-11, BR-O-12: nothing else beside it.
  assert.deepEqual(eInvoiceProblems({ ...abroad, lines: [...abroad.lines, inv.lines[0]] }, 'en16931'), ['not-taxable-mixed']);
  // BR-DE-17: XRechnung has no prepayment invoice.
  assert.match(ciiXml({ ...inv, typeCode: '386' }, 'xrechnung'), /<ram:TypeCode>326</);
  assert.match(ciiXml({ ...inv, typeCode: '386' }, 'en16931'), /<ram:TypeCode>386</);
});
