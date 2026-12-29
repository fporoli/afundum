/**
 * Electronic invoices after EN 16931 (docs/dev/COUNTRIES.md "E-invoices"): the Cross Industry Invoice (UN/CEFACT CII
 * D16B) a module writes, as ZUGFeRD / Factur-X (profile EN 16931, the XML inside a PDF/A-3) or as XRechnung (CII, the
 * German public sector's, with a Leitweg-ID as the buyer's reference), and the reading of a received one (CII or UBL,
 * XRechnung's two syntaxes) into what a supplier invoice needs. Pure and without an XML library, so the API, the
 * pages and the tests share it.
 */

/** The VAT category of EN 16931 (UNCL 5305): standard, zero, exempt, reverse charge, intra-EU, export, not subject. */
export type VatCategory = 'S' | 'Z' | 'E' | 'AE' | 'K' | 'G' | 'O';
export const VAT_CATEGORIES: readonly VatCategory[] = ['S', 'Z', 'E', 'AE', 'K', 'G', 'O'];

/** What the invoice says for a category without tax (BT-120), when the module gives no reason of its own. */
export const EXEMPTION_REASONS: Record<Exclude<VatCategory, 'S' | 'Z'>, string> = {
  E: 'Steuerfrei',
  AE: 'Steuerschuldnerschaft des Leistungsempfängers (Reverse Charge)',
  K: 'Steuerfreie innergemeinschaftliche Lieferung/Leistung',
  G: 'Steuerfreie Ausfuhrlieferung',
  O: 'Nicht steuerbar',
};

export interface EInvoiceParty {
  name: string; street: string; zip: string; city: string; country: string;
  /** The VAT identification number (BT-31, BT-48), e.g. DE123456789. */
  vatId?: string | null;
  /** The seller's tax number when it has no VAT id (BT-32). */
  taxNumber?: string | null;
  /** The electronic address (BT-34, BT-49): an e-mail. */
  email?: string | null;
  /** The seller's contact (BT-41 to BT-43). */
  contact?: string | null; phone?: string | null;
}

export interface EInvoiceLine {
  description: string;
  quantity: number;
  /** UN/ECE Recommendation 20: HUR hours, DAY days, C62 one (pieces), KMT kilometres, LS lump sum. */
  unitCode: string;
  /** The net price of one unit. */
  netPrice: number;
  /** The line's net amount (quantity times price, as the invoice has it). */
  netAmount: number;
  category: VatCategory;
  /** The rate in percent (0 for a category without tax). */
  rate: number;
}

export interface EInvoice {
  number: string;
  /** 380 commercial invoice, 381 credit note, 386 prepayment (deposit) invoice. */
  typeCode: '380' | '381' | '386';
  issueDate: string;
  dueDate: string | null;
  currency: string;
  /** BT-10: the Leitweg-ID for the German public sector, else the buyer's own reference. */
  buyerReference: string | null;
  periodFrom: string | null;
  periodTo: string | null;
  note: string | null;
  seller: EInvoiceParty;
  buyer: EInvoiceParty;
  lines: EInvoiceLine[];
  /** Credit transfer: the IBAN paid to, BIC, the reference (BT-83); the terms in words (BT-20). */
  payment: { iban: string | null; bic: string | null; reference: string | null; terms: string | null };
  /** The total payable when the invoice rounds it (Swiss five cents): the difference is the rounding (BT-114). */
  payable?: number | null;
  /** BT-120 per category without tax, else `EXEMPTION_REASONS`. */
  exemptionReasons?: Partial<Record<VatCategory, string>>;
}

export type EInvoiceProfile = 'en16931' | 'xrechnung';

/** The specification identifier (BT-24) of each profile. */
export const GUIDELINE: Record<EInvoiceProfile, string> = {
  en16931: 'urn:cen.eu:en16931:2017',
  xrechnung: 'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0',
};

/** A Leitweg-ID (the German public sector's routing id): coarse-fine-check, e.g. 991-01234-44 or 04011000-1234512345-06. */
export function isValidLeitwegId(id: string): boolean {
  const s = id.trim().toUpperCase();
  const m = /^(\d{2,12})(?:-([A-Z0-9]{1,30}))?-(\d{2})$/.exec(s);
  if (!m) return false;
  // The check digits: ISO 7064 MOD 97-10 over the id without dashes, letters as numbers (A = 10).
  const digits = `${m[1]}${m[2] ?? ''}`.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55)) + m[3];
  let rest = 0;
  for (const ch of digits) rest = (rest * 10 + Number(ch)) % 97;
  return rest === 1;
}

function r2(n: number): number {
  // Half a cent goes up, also where the binary number lies just below it (0.35 × 95.50 = 33.425), and down for a deduction.
  return Math.sign(n) * Math.round(Math.abs(n) * 100 + 1e-6) / 100 + 0;
}
const amt = (n: number) => r2(n).toFixed(2);
const qty = (n: number) => String(Math.round(n * 10000) / 10000);
const day102 = (d: string) => d.replace(/-/g, '');

export function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
    // Characters XML 1.0 does not allow.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

export interface VatBreakdown { category: VatCategory; rate: number; basis: number; tax: number }

/** The invoice's totals as EN 16931 sums them: the lines, the VAT per category and rate (each rounded), the total and what is due. */
export function eInvoiceTotals(inv: Pick<EInvoice, 'lines' | 'payable'>): { lineTotal: number; vat: VatBreakdown[]; taxTotal: number; grandTotal: number; rounding: number; due: number } {
  const groups = new Map<string, VatBreakdown>();
  for (const l of inv.lines) {
    const rate = l.category === 'S' ? l.rate : 0;
    const k = `${l.category}|${rate}`;
    const g = groups.get(k) ?? { category: l.category, rate, basis: 0, tax: 0 };
    g.basis = r2(g.basis + l.netAmount);
    groups.set(k, g);
  }
  const vat = [...groups.values()].map((g) => ({ ...g, tax: r2(g.basis * g.rate / 100) }));
  const lineTotal = r2(inv.lines.reduce((s, l) => s + l.netAmount, 0));
  const taxTotal = r2(vat.reduce((s, g) => s + g.tax, 0));
  const grandTotal = r2(lineTotal + taxTotal);
  const due = inv.payable != null ? r2(inv.payable) : grandTotal;
  return { lineTotal, vat, taxTotal, grandTotal, rounding: r2(due - grandTotal), due };
}

/**
 * What keeps the invoice from being a valid e-invoice of the profile, as codes: `seller-address`, `buyer-address`,
 * `seller-tax-id` (no VAT id or tax number), `seller-vat-id` (reverse charge or intra-EU with the tax number alone), `buyer-vat-id` (reverse charge or intra-EU without the buyer's VAT id),
 * `no-lines`, `buyer-reference` (XRechnung: a Leitweg-ID or reference), `invalid-leitweg-id`, `seller-contact`
 * (XRechnung: name, phone and e-mail of the seller's contact), `seller-email` and `buyer-email` (XRechnung's electronic
 * addresses), `payment` (an amount due without a due day or terms), `not-taxable-mixed` (lines not taxable here beside
 * others: EN 16931 wants an invoice of their own for them, BR-O-11 and BR-O-12).
 */
export function eInvoiceProblems(inv: EInvoice, profile: EInvoiceProfile): string[] {
  const p: string[] = [];
  const address = (x: EInvoiceParty) => x.name.trim() && x.city.trim() && x.zip.trim() && /^[A-Z]{2}$/.test(x.country);
  if (!address(inv.seller)) p.push('seller-address');
  if (!address(inv.buyer)) p.push('buyer-address');
  if (!inv.seller.vatId && !inv.seller.taxNumber) p.push('seller-tax-id');
  if (inv.lines.some((l) => l.category === 'AE' || l.category === 'K')) {
    if (!inv.seller.vatId && inv.seller.taxNumber) p.push('seller-vat-id');
    if (!inv.buyer.vatId) p.push('buyer-vat-id');
  }
  if (inv.lines.some((l) => l.category === 'O') && inv.lines.some((l) => l.category !== 'O')) p.push('not-taxable-mixed');
  if (!inv.lines.length) p.push('no-lines');
  if (eInvoiceTotals(inv).due > 0 && !inv.dueDate && !inv.payment.terms) p.push('payment');
  if (profile === 'xrechnung') {
    if (!inv.buyerReference?.trim()) p.push('buyer-reference');
    else if (/^\d{2,12}-/.test(inv.buyerReference.trim()) && !isValidLeitwegId(inv.buyerReference)) p.push('invalid-leitweg-id');
    if (!inv.seller.contact || !inv.seller.phone || !inv.seller.email) p.push('seller-contact');
    if (!inv.seller.email) p.push('seller-email');
    if (!inv.buyer.email) p.push('buyer-email');
  }
  return [...new Set(p)];
}

/** The invoice as CII XML (UN/CEFACT D16B, the order of its schema), for ZUGFeRD/Factur-X EN 16931 or XRechnung 3.0. */
export function ciiXml(inv: EInvoice, profile: EInvoiceProfile): string {
  const x = escapeXml;
  const t = eInvoiceTotals(inv);
  // XRechnung's list of types has the partial invoice for a deposit, not the prepayment invoice (BR-DE-17).
  const typeCode = profile === 'xrechnung' && inv.typeCode === '386' ? '326' : inv.typeCode;
  const ccy = x(inv.currency);
  const reason = (c: VatCategory) => (c === 'S' || c === 'Z' ? null : inv.exemptionReasons?.[c] ?? EXEMPTION_REASONS[c]);
  const date = (tag: string, d: string) => `<ram:${tag}><udt:DateTimeString format="102">${day102(d)}</udt:DateTimeString></ram:${tag}>`;
  const address = (a: EInvoiceParty) => `<ram:PostalTradeAddress><ram:PostcodeCode>${x(a.zip)}</ram:PostcodeCode>${a.street ? `<ram:LineOne>${x(a.street)}</ram:LineOne>` : ''}`
    + `<ram:CityName>${x(a.city)}</ram:CityName><ram:CountryID>${x(a.country)}</ram:CountryID></ram:PostalTradeAddress>`;
  // An invoice not taxable here names no VAT id as such and no rate on its lines (BR-O-02, BR-O-05).
  const notTaxable = inv.lines.some((l) => l.category === 'O');
  const party = (tag: string, a: EInvoiceParty, seller: boolean) => {
    const vatId = notTaxable ? null : a.vatId;
    // A seller needs an identifier (BR-CO-26): without a VAT id there, its number is the seller's id (BT-29).
    const id = seller && !vatId ? a.vatId || a.taxNumber : null;
    const contact = seller && (a.contact || a.phone || a.email)
      ? `<ram:DefinedTradeContact>${a.contact ? `<ram:PersonName>${x(a.contact)}</ram:PersonName>` : ''}`
        + `${a.phone ? `<ram:TelephoneUniversalCommunication><ram:CompleteNumber>${x(a.phone)}</ram:CompleteNumber></ram:TelephoneUniversalCommunication>` : ''}`
        + `${a.email ? `<ram:EmailURIUniversalCommunication><ram:URIID>${x(a.email)}</ram:URIID></ram:EmailURIUniversalCommunication>` : ''}</ram:DefinedTradeContact>`
      : '';
    const uri = a.email ? `<ram:URIUniversalCommunication><ram:URIID schemeID="EM">${x(a.email)}</ram:URIID></ram:URIUniversalCommunication>` : '';
    const tax = `${vatId ? `<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${x(vatId)}</ram:ID></ram:SpecifiedTaxRegistration>` : ''}`
      + `${seller && a.taxNumber ? `<ram:SpecifiedTaxRegistration><ram:ID schemeID="FC">${x(a.taxNumber)}</ram:ID></ram:SpecifiedTaxRegistration>` : ''}`;
    return `<ram:${tag}>${id ? `<ram:ID>${x(id)}</ram:ID>` : ''}<ram:Name>${x(a.name)}</ram:Name>${contact}${address(a)}${uri}${tax}</ram:${tag}>`;
  };
  const lineTax = (c: VatCategory, rate: number) => `<ram:ApplicableTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>${c}</ram:CategoryCode>`
    + `${c === 'O' ? '' : `<ram:RateApplicablePercent>${c === 'S' ? qty(rate) : '0'}</ram:RateApplicablePercent>`}</ram:ApplicableTradeTax>`;

  const lines = inv.lines.map((l, i) => {
    // The price is never negative (BR-27): a deduction is a negative quantity at a positive price.
    const negative = l.netPrice < 0;
    return `<ram:IncludedSupplyChainTradeLineItem>`
      + `<ram:AssociatedDocumentLineDocument><ram:LineID>${i + 1}</ram:LineID></ram:AssociatedDocumentLineDocument>`
      + `<ram:SpecifiedTradeProduct><ram:Name>${x(l.description || '-')}</ram:Name></ram:SpecifiedTradeProduct>`
      + `<ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>${amt(Math.abs(l.netPrice))}</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>`
      + `<ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="${x(l.unitCode)}">${qty(negative ? -l.quantity : l.quantity)}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>`
      + `<ram:SpecifiedLineTradeSettlement>${lineTax(l.category, l.rate)}`
      + `<ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${amt(l.netAmount)}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>`
      + `</ram:SpecifiedLineTradeSettlement></ram:IncludedSupplyChainTradeLineItem>`;
  }).join('');

  const vat = t.vat.map((g) => {
    const why = reason(g.category);
    return `<ram:ApplicableTradeTax><ram:CalculatedAmount>${amt(g.tax)}</ram:CalculatedAmount><ram:TypeCode>VAT</ram:TypeCode>`
      + `${why ? `<ram:ExemptionReason>${x(why)}</ram:ExemptionReason>` : ''}<ram:BasisAmount>${amt(g.basis)}</ram:BasisAmount>`
      + `<ram:CategoryCode>${g.category}</ram:CategoryCode><ram:RateApplicablePercent>${qty(g.rate)}</ram:RateApplicablePercent></ram:ApplicableTradeTax>`;
  }).join('');

  const pay = inv.payment;
  const means = pay.iban
    ? `<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>58</ram:TypeCode><ram:PayeePartyCreditorFinancialAccount><ram:IBANID>${x(pay.iban.replace(/\s/g, ''))}</ram:IBANID></ram:PayeePartyCreditorFinancialAccount>`
      + `${pay.bic ? `<ram:PayeeSpecifiedCreditorFinancialInstitution><ram:BICID>${x(pay.bic)}</ram:BICID></ram:PayeeSpecifiedCreditorFinancialInstitution>` : ''}</ram:SpecifiedTradeSettlementPaymentMeans>`
    : `<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>1</ram:TypeCode></ram:SpecifiedTradeSettlementPaymentMeans>`;
  const period = inv.periodFrom && inv.periodTo ? `<ram:BillingSpecifiedPeriod>${date('StartDateTime', inv.periodFrom)}${date('EndDateTime', inv.periodTo)}</ram:BillingSpecifiedPeriod>` : '';
  const terms = inv.dueDate || pay.terms
    ? `<ram:SpecifiedTradePaymentTerms>${pay.terms ? `<ram:Description>${x(pay.terms)}</ram:Description>` : ''}${inv.dueDate ? date('DueDateDateTime', inv.dueDate) : ''}</ram:SpecifiedTradePaymentTerms>`
    : '';
  // Without a billing period the day of delivery is the invoice's (intra-EU supplies need one of them).
  const delivery = period ? '<ram:ApplicableHeaderTradeDelivery/>'
    : `<ram:ApplicableHeaderTradeDelivery><ram:ActualDeliverySupplyChainEvent>${date('OccurrenceDateTime', inv.issueDate)}</ram:ActualDeliverySupplyChainEvent></ram:ApplicableHeaderTradeDelivery>`;

  return `<?xml version="1.0" encoding="UTF-8"?>\n`
    + `<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">`
    + `<rsm:ExchangedDocumentContext>`
    + `${profile === 'xrechnung' ? '<ram:BusinessProcessSpecifiedDocumentContextParameter><ram:ID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</ram:ID></ram:BusinessProcessSpecifiedDocumentContextParameter>' : ''}`
    + `<ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>${GUIDELINE[profile]}</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter></rsm:ExchangedDocumentContext>`
    + `<rsm:ExchangedDocument><ram:ID>${x(inv.number)}</ram:ID><ram:TypeCode>${typeCode}</ram:TypeCode>${date('IssueDateTime', inv.issueDate)}`
    + `${inv.note ? `<ram:IncludedNote><ram:Content>${x(inv.note)}</ram:Content></ram:IncludedNote>` : ''}</rsm:ExchangedDocument>`
    + `<rsm:SupplyChainTradeTransaction>${lines}`
    + `<ram:ApplicableHeaderTradeAgreement>${inv.buyerReference ? `<ram:BuyerReference>${x(inv.buyerReference)}</ram:BuyerReference>` : ''}`
    + `${party('SellerTradeParty', inv.seller, true)}${party('BuyerTradeParty', inv.buyer, false)}</ram:ApplicableHeaderTradeAgreement>`
    + delivery
    + `<ram:ApplicableHeaderTradeSettlement>${pay.reference ? `<ram:PaymentReference>${x(pay.reference)}</ram:PaymentReference>` : ''}<ram:InvoiceCurrencyCode>${ccy}</ram:InvoiceCurrencyCode>`
    + `${means}${vat}${period}${terms}`
    + `<ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:LineTotalAmount>${amt(t.lineTotal)}</ram:LineTotalAmount>`
    + `<ram:TaxBasisTotalAmount>${amt(t.lineTotal)}</ram:TaxBasisTotalAmount><ram:TaxTotalAmount currencyID="${ccy}">${amt(t.taxTotal)}</ram:TaxTotalAmount>`
    + `${t.rounding ? `<ram:RoundingAmount>${amt(t.rounding)}</ram:RoundingAmount>` : ''}<ram:GrandTotalAmount>${amt(t.grandTotal)}</ram:GrandTotalAmount>`
    + `<ram:DuePayableAmount>${amt(t.due)}</ram:DuePayableAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation>`
    + `</ram:ApplicableHeaderTradeSettlement></rsm:SupplyChainTradeTransaction></rsm:CrossIndustryInvoice>\n`;
}

/** The XMP a ZUGFeRD / Factur-X PDF/A-3 carries about its XML (the extension schema and its values). */
export function facturXXmp(fileName = 'factur-x.xml', conformance = 'EN 16931'): string {
  return `<rdf:Description xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/" xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#" rdf:about="">
  <pdfaExtension:schemas><rdf:Bag><rdf:li rdf:parseType="Resource">
    <pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema>
    <pdfaSchema:namespaceURI>urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#</pdfaSchema:namespaceURI>
    <pdfaSchema:prefix>fx</pdfaSchema:prefix>
    <pdfaSchema:property><rdf:Seq>
      <rdf:li rdf:parseType="Resource"><pdfaProperty:name>DocumentFileName</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>The name of the embedded XML document</pdfaProperty:description></rdf:li>
      <rdf:li rdf:parseType="Resource"><pdfaProperty:name>DocumentType</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>The type of the hybrid document in capital letters, e.g. INVOICE or ORDER</pdfaProperty:description></rdf:li>
      <rdf:li rdf:parseType="Resource"><pdfaProperty:name>Version</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>The actual version of the standard applying to the embedded XML document</pdfaProperty:description></rdf:li>
      <rdf:li rdf:parseType="Resource"><pdfaProperty:name>ConformanceLevel</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>The conformance level of the embedded XML document</pdfaProperty:description></rdf:li>
    </rdf:Seq></pdfaSchema:property>
  </rdf:li></rdf:Bag></pdfaExtension:schemas>
</rdf:Description>
<rdf:Description xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#" rdf:about="">
  <fx:DocumentType>INVOICE</fx:DocumentType>
  <fx:DocumentFileName>${escapeXml(fileName)}</fx:DocumentFileName>
  <fx:Version>1.0</fx:Version>
  <fx:ConformanceLevel>${escapeXml(conformance)}</fx:ConformanceLevel>
</rdf:Description>`;
}

// ------------------------------------------------------------------ reading a received e-invoice

export interface ReadEInvoice {
  syntax: 'cii' | 'ubl';
  number: string | null;
  issueDate: string | null;
  dueDate: string | null;
  currency: string | null;
  seller: { name: string; street: string | null; zip: string | null; city: string | null; country: string | null; vatId: string | null; email: string | null };
  buyerReference: string | null;
  iban: string | null;
  bic: string | null;
  reference: string | null;
  net: number | null;
  tax: number | null;
  gross: number | null;
  /** What is to be paid (after prepayments). */
  payable: number | null;
  vat: { category: string; rate: number; basis: number; tax: number }[];
  lines: { description: string; quantity: number | null; netAmount: number | null }[];
}

function decode(raw: string): string {
  return raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, '&').trim();
}

/** The blocks `<p:tag ...>...</p:tag>` (any prefix) at any depth, outermost first; nested ones of the same name are kept inside. */
function blocks(xml: string, tag: string): { attrs: string; body: string }[] {
  const out: { attrs: string; body: string }[] = [];
  const open = new RegExp(`<((?:[\\w.-]+:)?${tag})(\\s[^>]*)?(/?)>`, 'g');
  let m: RegExpExecArray | null;
  while ((m = open.exec(xml))) {
    if (m[3] === '/') { out.push({ attrs: m[2] ?? '', body: '' }); continue; }
    // The matching close tag, counting nested ones of the same name.
    const name = m[1].replace(/[.]/g, '\\.');
    const any = new RegExp(`<(/?)${name}(?:\\s[^>]*)?(/?)>`, 'g');
    any.lastIndex = open.lastIndex;
    let depth = 1, end = -1, k: RegExpExecArray | null;
    while ((k = any.exec(xml))) {
      if (k[2] === '/') continue;
      depth += k[1] ? -1 : 1;
      if (depth === 0) { end = k.index; open.lastIndex = any.lastIndex; break; }
    }
    if (end < 0) break;
    out.push({ attrs: m[2] ?? '', body: xml.slice(m.index + m[0].length, end) });
  }
  return out;
}
const first = (xml: string | null | undefined, tag: string) => (xml ? blocks(xml, tag)[0] ?? null : null);
/** The text of a path of tags (each inside the one before), or null. */
function text(xml: string | null | undefined, ...path: string[]): string | null {
  let cur: string | null | undefined = xml;
  for (const t of path) cur = first(cur, t)?.body;
  if (cur == null) return null;
  const v = decode(cur.replace(/<[^>]+>/g, ''));
  return v || null;
}
const num = (s: string | null) => (s != null && s !== '' && Number.isFinite(Number(s)) ? r2(Number(s)) : null);
/** A day as 2026-12-23 from CII's 102 (20261223) or UBL's own. */
const isoOf = (s: string | null) => {
  if (!s) return null;
  const d = s.replace(/[^0-9-]/g, '');
  if (/^\d{8}$/.test(d)) return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
  return /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : null;
};

/** A received e-invoice's XML read (CII: ZUGFeRD, Factur-X, XRechnung CII; UBL: XRechnung UBL, Peppol), or null when it is none. */
export function readEInvoice(xml: string): ReadEInvoice | null {
  if (/<(?:[\w-]+:)?CrossIndustryInvoice[\s>]/.test(xml)) return readCii(xml);
  if (/<(?:[\w-]+:)?(?:Invoice|CreditNote)[\s>]/.test(xml) && /urn:oasis:names:specification:ubl/.test(xml)) return readUbl(xml);
  return null;
}

function readCii(xml: string): ReadEInvoice {
  const doc = first(xml, 'ExchangedDocument')?.body;
  const agreement = first(xml, 'ApplicableHeaderTradeAgreement')?.body;
  const settlement = first(xml, 'ApplicableHeaderTradeSettlement')?.body;
  const seller = first(agreement, 'SellerTradeParty')?.body;
  const sums = first(settlement, 'SpecifiedTradeSettlementHeaderMonetarySummation')?.body;
  const tax = blocks(sums ?? '', 'TaxTotalAmount');
  const currency = text(settlement, 'InvoiceCurrencyCode');
  // The tax total in the invoice's currency (another may follow in the tax currency).
  const taxTotal = tax.find((t) => !currency || new RegExp(`currencyID=["']${currency}["']`).test(t.attrs)) ?? tax[0];
  const vatIdOf = (party: string | undefined) => blocks(party ?? '', 'SpecifiedTaxRegistration')
    .map((r) => first(r.body, 'ID')).find((id) => id && /schemeID=["']VA["']/.test(id.attrs))?.body ?? null;
  return {
    syntax: 'cii',
    number: text(doc, 'ID'),
    issueDate: isoOf(text(doc, 'IssueDateTime')),
    dueDate: isoOf(text(first(settlement, 'SpecifiedTradePaymentTerms')?.body, 'DueDateDateTime')),
    currency,
    seller: {
      name: text(seller, 'Name') ?? '',
      street: text(seller, 'PostalTradeAddress', 'LineOne'), zip: text(seller, 'PostalTradeAddress', 'PostcodeCode'),
      city: text(seller, 'PostalTradeAddress', 'CityName'), country: text(seller, 'PostalTradeAddress', 'CountryID'),
      vatId: vatIdOf(seller) ? decode(vatIdOf(seller)!) : null,
      email: text(seller, 'URIUniversalCommunication', 'URIID') ?? text(seller, 'EmailURIUniversalCommunication', 'URIID'),
    },
    buyerReference: text(agreement, 'BuyerReference'),
    iban: text(settlement, 'PayeePartyCreditorFinancialAccount', 'IBANID')?.replace(/\s/g, '') ?? null,
    bic: text(settlement, 'PayeeSpecifiedCreditorFinancialInstitution', 'BICID'),
    reference: text(settlement, 'PaymentReference'),
    net: num(text(sums, 'TaxBasisTotalAmount')),
    tax: num(taxTotal ? decode(taxTotal.body) : null),
    gross: num(text(sums, 'GrandTotalAmount')),
    payable: num(text(sums, 'DuePayableAmount')),
    vat: blocks(settlement ?? '', 'ApplicableTradeTax').map((b) => ({
      category: text(b.body, 'CategoryCode') ?? '', rate: num(text(b.body, 'RateApplicablePercent')) ?? 0,
      basis: num(text(b.body, 'BasisAmount')) ?? 0, tax: num(text(b.body, 'CalculatedAmount')) ?? 0,
    })),
    lines: blocks(xml, 'IncludedSupplyChainTradeLineItem').map((b) => ({
      description: text(b.body, 'SpecifiedTradeProduct', 'Name') ?? '',
      quantity: num(text(b.body, 'BilledQuantity')),
      netAmount: num(text(b.body, 'SpecifiedTradeSettlementLineMonetarySummation', 'LineTotalAmount')),
    })),
  };
}

function readUbl(xml: string): ReadEInvoice {
  const credit = /<(?:[\w-]+:)?CreditNote[\s>]/.test(xml);
  const supplier = first(first(xml, 'AccountingSupplierParty')?.body, 'Party')?.body;
  const totals = first(xml, 'LegalMonetaryTotal')?.body;
  const means = first(xml, 'PaymentMeans')?.body;
  const taxTotal = first(xml, 'TaxTotal')?.body;
  // Each direct child of the root: the header's own fields, not a line's.
  const head = xml.replace(/<(?:[\w-]+:)?(?:InvoiceLine|CreditNoteLine)[\s>][\s\S]*?<\/(?:[\w-]+:)?(?:InvoiceLine|CreditNoteLine)>/g, '')
    .replace(/<(?:[\w-]+:)?(?:AccountingSupplierParty|AccountingCustomerParty)[\s>][\s\S]*?<\/(?:[\w-]+:)?(?:AccountingSupplierParty|AccountingCustomerParty)>/g, '');
  return {
    syntax: 'ubl',
    number: text(head, 'ID'),
    issueDate: isoOf(text(head, 'IssueDate')),
    dueDate: isoOf(text(head, 'DueDate') ?? text(means, 'PaymentDueDate')),
    currency: text(head, 'DocumentCurrencyCode'),
    seller: {
      name: text(supplier, 'PartyLegalEntity', 'RegistrationName') ?? text(supplier, 'PartyName', 'Name') ?? '',
      street: text(supplier, 'PostalAddress', 'StreetName'), zip: text(supplier, 'PostalAddress', 'PostalZone'),
      city: text(supplier, 'PostalAddress', 'CityName'), country: text(supplier, 'PostalAddress', 'Country', 'IdentificationCode'),
      vatId: text(supplier, 'PartyTaxScheme', 'CompanyID'), email: text(supplier, 'EndpointID') ?? text(supplier, 'Contact', 'ElectronicMail'),
    },
    buyerReference: text(head, 'BuyerReference'),
    iban: text(means, 'PayeeFinancialAccount', 'ID')?.replace(/\s/g, '') ?? null,
    bic: text(means, 'FinancialInstitutionBranch', 'ID'),
    reference: text(means, 'PaymentID'),
    net: num(text(totals, 'TaxExclusiveAmount')),
    tax: num(text(taxTotal, 'TaxAmount')),
    gross: num(text(totals, 'TaxInclusiveAmount')),
    payable: num(text(totals, 'PayableAmount')),
    vat: blocks(taxTotal ?? '', 'TaxSubtotal').map((b) => ({
      category: text(b.body, 'TaxCategory', 'ID') ?? '', rate: num(text(b.body, 'TaxCategory', 'Percent')) ?? 0,
      basis: num(text(b.body, 'TaxableAmount')) ?? 0, tax: num(text(b.body, 'TaxAmount')) ?? 0,
    })),
    lines: blocks(xml, credit ? 'CreditNoteLine' : 'InvoiceLine').map((b) => ({
      description: text(b.body, 'Item', 'Name') ?? '',
      quantity: num(text(b.body, credit ? 'CreditedQuantity' : 'InvoicedQuantity')),
      netAmount: num(text(b.body, 'LineExtensionAmount')),
    })),
  };
}
