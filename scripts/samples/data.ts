/**
 * The demo documents, defined as data. The generator draws each one from
 * these values, so we know exactly what a correct extraction looks like.
 *
 * All companies, people, addresses and tax numbers are fictional.
 */
import type { CheckId } from "../../src/lib/invoice/checks";
import type { Invoice, LineItem } from "../../src/lib/invoice/schema";

export type Layout = "modern" | "classic" | "minimal" | "receipt-photo" | "receipt-scan";
export type Locale = "en-GB" | "en-US" | "fr-FR";

/** A line as drawn on the document; `taxRate` is only printed, not extracted. */
export interface DrawnLine extends LineItem {
  taxRate?: number;
}

export interface SampleDocument {
  id: string;
  /** File written to public/samples/. */
  file: string;
  layout: Layout;
  locale: Locale;
  /** Checks that should fail on this document (deliberate mistakes). */
  expectedIssues: CheckId[];
  /** The correct extraction: exactly what is printed on the document. */
  expected: Invoice;
  /** Line items with their printed tax rate (same order as expected.lineItems). */
  lines: DrawnLine[];
  /** Tax amount printed for each rate, when the document shows a breakdown. */
  taxBreakdown?: { rate: number; base: number; amount: number }[];
  /** Customer address: printed, but not part of the extracted fields. */
  customerAddress?: string;
  /** Extra printed text that is not extracted (payment terms, bank details...). */
  notes?: string[];
  /** Time of day printed on receipts. */
  time?: string;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

function line(description: string, quantity: number, unitPrice: number, taxRate?: number): DrawnLine {
  return { description, quantity, unitPrice, lineTotal: round2(quantity * unitPrice), taxRate };
}

const sum = (values: number[]) => round2(values.reduce((a, b) => a + b, 0));

const toLineItems = (lines: DrawnLine[]): LineItem[] =>
  lines.map(({ description, quantity, unitPrice, lineTotal }) => ({
    description,
    quantity,
    unitPrice,
    lineTotal,
  }));

// --- 1. Multi-line invoice, UK, modern layout ---------------------------------

const stationeryLines = [
  line("A4 copier paper, 80gsm (box of 5 reams)", 6, 21.5),
  line("Recycled A4 notebooks, ruled", 24, 2.85),
  line("Gel pens, black (pack of 12)", 5, 7.2),
  line("Highlighters, assorted (pack of 6)", 4, 4.6),
  line("Lever arch files, A4", 15, 3.1),
  line("Desk organiser, bamboo", 3, 18.95),
  line("Whiteboard markers (pack of 8)", 6, 6.4),
  line("Sticky notes 76x76mm (pack of 12)", 8, 5.75),
  line("Stapler, heavy duty", 2, 24.99),
  line("Staples 26/6 (box of 5000)", 5, 2.3),
  line("Laminating pouches A4 (pack of 100)", 2, 12.8),
  line("Next-day delivery", 1, 7.5),
];
const stationerySubtotal = sum(stationeryLines.map((l) => l.lineTotal!));
const stationeryTax = round2(stationerySubtotal * 0.2);

const stationery: SampleDocument = {
  id: "stationery-invoice",
  expectedIssues: [],
  file: "stationery-invoice.pdf",
  layout: "modern",
  locale: "en-GB",
  lines: stationeryLines,
  customerAddress: "Unit 3, Old Mill Yard, Bath BA1 2JQ",
  notes: [
    "Payment terms: 30 days. Please quote the invoice number with your payment.",
    "Bank: Westmoor Bank  ·  Sort code 12-34-56  ·  Account 12345678",
  ],
  expected: {
    documentType: "invoice",
    supplierName: "Harbour Lane Stationers Ltd",
    supplierAddress: "14 Quayside Road, Bristol BS1 6QA, United Kingdom",
    supplierTaxId: "GB 482 7710 36",
    customerName: "Bluebell Design Studio",
    documentNumber: "INV-2026-0187",
    issueDate: "2026-11-03",
    dueDate: "2026-12-03",
    currency: "GBP",
    lineItems: toLineItems(stationeryLines),
    pricesIncludeTax: false,
    subtotal: stationerySubtotal,
    taxRates: [20],
    taxAmount: stationeryTax,
    zeroRateBase: null,
    otherCharges: null,
    total: round2(stationerySubtotal + stationeryTax),
  },
};

// --- 2. French catering invoice, two VAT rates, classic layout ------------------

const cateringLines = [
  line("Plateau repas « Saison » (entrée, plat, dessert)", 18, 19.5, 10),
  line("Assortiment de mignardises (36 pièces)", 2, 42, 10),
  line("Jus de pommes artisanal 1 L", 6, 4.2, 10),
  line("Vin rouge Côtes-du-Rhône 75 cl", 4, 12.9, 20),
  line("Service et mise en place", 1, 95, 20),
];
const cateringBreakdown = [10, 20].map((rate) => {
  const base = sum(cateringLines.filter((l) => l.taxRate === rate).map((l) => l.lineTotal!));
  return { rate, base, amount: round2((base * rate) / 100) };
});
const cateringSubtotal = sum(cateringLines.map((l) => l.lineTotal!));
const cateringTax = sum(cateringBreakdown.map((t) => t.amount));

const catering: SampleDocument = {
  id: "catering-invoice",
  expectedIssues: [],
  file: "catering-invoice.pdf",
  layout: "classic",
  locale: "fr-FR",
  lines: cateringLines,
  customerAddress: "25 avenue Jean Jaurès, 69007 Lyon",
  taxBreakdown: cateringBreakdown,
  notes: [
    "Règlement par virement à réception de facture, au plus tard à l'échéance.",
    "IBAN FR76 1234 5678 9012 3456 7890 123  (coordonnées fictives)",
  ],
  expected: {
    documentType: "invoice",
    supplierName: "Maison Fournier Traiteur",
    supplierAddress: "8 rue des Tanneurs, 69002 Lyon, France",
    supplierTaxId: "FR 27 812455903",
    customerName: "Agence Colibri",
    documentNumber: "F-2026-0412",
    issueDate: "2026-10-28",
    dueDate: "2026-11-27",
    currency: "EUR",
    lineItems: toLineItems(cateringLines),
    pricesIncludeTax: false,
    subtotal: cateringSubtotal,
    taxRates: [10, 20],
    taxAmount: cateringTax,
    zeroRateBase: null,
    otherCharges: null,
    total: round2(cateringSubtotal + cateringTax),
  },
};

// --- 3. US services invoice with a deliberate typo in the subtotal -----------
//
// The subtotal is printed as 3,242.50 instead of 3,422.50 (two digits swapped),
// so the checks flag it. Correcting that one field clears both warnings.

const webLines = [
  line("Homepage redesign (hours)", 18, 95),
  line("Online ordering setup (hours)", 12, 95),
  line("Hosting and maintenance, 12 months", 1, 240),
  line("Content updates (hours)", 3.5, 95),
];
const webTotal = sum(webLines.map((l) => l.lineTotal!));

const webStudio: SampleDocument = {
  id: "web-studio-invoice",
  expectedIssues: ["lines-sum"],
  file: "web-studio-invoice.pdf",
  layout: "minimal",
  locale: "en-US",
  lines: webLines,
  customerAddress: "41 Orchard Lane, Portland, OR 97214",
  notes: ["Net 14. Thank you for your business!", "Pay online at pay.copperline.example/1043"],
  expected: {
    documentType: "invoice",
    supplierName: "Copperline Web Studio LLC",
    supplierAddress: "2210 Alder Avenue, Suite 4, Portland, OR 97205, USA",
    supplierTaxId: "93-4417285",
    customerName: "Greenfield Bakery Co.",
    documentNumber: "1043",
    issueDate: "2026-11-14",
    dueDate: "2026-11-28",
    currency: "USD",
    lineItems: toLineItems(webLines),
    pricesIncludeTax: false,
    subtotal: 3242.5, // the deliberate typo: should be 3,422.50
    taxRates: [],
    taxAmount: null,
    zeroRateBase: null,
    otherCharges: null,
    total: webTotal,
  },
};

// --- 4. French bakery receipt, photographed, prices include VAT -----------------

const bakeryLines = [
  line("BAGUETTE TRADITION", 2, 1.3),
  line("CROISSANT", 3, 1.25),
  line("PAIN AU CHOCOLAT", 2, 1.4),
  line("TARTE AUX POMMES", 1, 4.5),
  line("CAFE", 1, 2.2),
];
const bakeryTotal = sum(bakeryLines.map((l) => l.lineTotal!));
const bakeryNet = round2(bakeryTotal / 1.055);

const bakery: SampleDocument = {
  id: "bakery-receipt",
  expectedIssues: [],
  file: "bakery-receipt.jpg",
  layout: "receipt-photo",
  locale: "fr-FR",
  lines: bakeryLines,
  time: "09:42",
  notes: ["CB SANS CONTACT", "MERCI DE VOTRE VISITE", "A BIENTOT !"],
  expected: {
    documentType: "receipt",
    supplierName: "Boulangerie du Canal",
    supplierAddress: "12 rue des Lilas, 35000 Rennes",
    supplierTaxId: "FR 64 503218774",
    customerName: "",
    documentNumber: "0458",
    issueDate: "2026-12-05",
    dueDate: "",
    currency: "EUR",
    lineItems: toLineItems(bakeryLines),
    pricesIncludeTax: true,
    subtotal: bakeryNet,
    taxRates: [5.5],
    taxAmount: round2(bakeryTotal - bakeryNet),
    zeroRateBase: null,
    otherCharges: null,
    total: bakeryTotal,
  },
};

// --- 5. US hardware store receipt, scanned, sales tax added -----------------

const hardwareLines = [
  line('WOOD SCREWS #8 X 1-1/4"', 2, 6.49),
  line("PAINT ROLLER 9IN", 1, 8.99),
  line("PAINTERS TAPE 1.88IN", 3, 4.29),
  line("SANDPAPER ASSORTED", 1, 5.49),
  line("DROP CLOTH 9X12", 1, 11.99),
];
const hardwareSubtotal = sum(hardwareLines.map((l) => l.lineTotal!));
const hardwareTax = round2(hardwareSubtotal * 0.06);

const hardware: SampleDocument = {
  id: "hardware-receipt",
  expectedIssues: [],
  file: "hardware-receipt.png",
  layout: "receipt-scan",
  locale: "en-US",
  lines: hardwareLines,
  time: "2:15 PM",
  notes: ["VISA ************4417", "ITEMS SOLD: 8", "RETURNS WITHIN 30 DAYS WITH RECEIPT"],
  expected: {
    documentType: "receipt",
    supplierName: "Pinecrest Hardware",
    supplierAddress: "880 Mill Street, Burlington, VT 05401",
    supplierTaxId: "",
    customerName: "",
    documentNumber: "20431-07",
    issueDate: "2026-11-21",
    dueDate: "",
    currency: "USD",
    lineItems: toLineItems(hardwareLines),
    pricesIncludeTax: false,
    subtotal: hardwareSubtotal,
    taxRates: [6],
    taxAmount: hardwareTax,
    zeroRateBase: null,
    otherCharges: null,
    total: round2(hardwareSubtotal + hardwareTax),
  },
};

export const sampleDocuments: SampleDocument[] = [stationery, catering, webStudio, bakery, hardware];
