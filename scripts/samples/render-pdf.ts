/**
 * Draws the invoice samples as PDFs, in three different layouts, so the
 * extractor is tested on more than one way of presenting the same data.
 */
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, PDFFont, PDFPage, rgb, type RGB } from "pdf-lib";

import type { SampleDocument } from "./data";
import { formatDate, formatMoney, formatNumber, formatShort } from "./format";

export const A4 = { width: 595, height: 842 };
export const BLACK = rgb(0.1, 0.1, 0.12);
export const GREY = rgb(0.42, 0.44, 0.48);
export const LIGHT = rgb(0.85, 0.86, 0.88);

type Align = "left" | "right" | "center";

interface TextOptions {
  size?: number;
  font?: PDFFont;
  color?: RGB;
  align?: Align;
}

/** A thin wrapper around a pdf-lib page with y measured from the top. */
export class Canvas {
  constructor(
    readonly page: PDFPage,
    readonly regular: PDFFont,
    readonly bold: PDFFont,
  ) {}

  text(value: string, x: number, top: number, options: TextOptions = {}) {
    const { size = 9.5, font = this.regular, color = BLACK, align = "left" } = options;
    const width = font.widthOfTextAtSize(value, size);
    const left = align === "right" ? x - width : align === "center" ? x - width / 2 : x;
    this.page.drawText(value, { x: left, y: A4.height - top - size, size, font, color });
  }

  line(x1: number, top: number, x2: number, color = LIGHT, thickness = 0.75) {
    const y = A4.height - top;
    this.page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, color, thickness });
  }

  rect(x: number, top: number, width: number, height: number, fill?: RGB, border?: RGB) {
    this.page.drawRectangle({
      x,
      y: A4.height - top - height,
      width,
      height,
      color: fill,
      borderColor: border,
      borderWidth: border ? 0.75 : 0,
    });
  }
}

/**
 * Open-licensed Noto fonts (OFL), embedded in the PDFs.
 *
 * The 14 standard PDF fonts (Helvetica, Times...) are not embedded and carry
 * no map from glyphs back to Unicode, so some text extractors read "entrée"
 * as "entr\uFFFDe". An embedded font comes with that map (a ToUnicode CMap),
 * so accented text reads back exactly as printed.
 */
const require = createRequire(path.join(process.cwd(), "package.json"));
const FONT_FILES = {
  sans: [
    "@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf",
    "@expo-google-fonts/noto-sans/700Bold/NotoSans_700Bold.ttf",
  ],
  serif: [
    "@expo-google-fonts/noto-serif/400Regular/NotoSerif_400Regular.ttf",
    "@expo-google-fonts/noto-serif/700Bold/NotoSerif_700Bold.ttf",
  ],
} as const;

export type FontFamily = keyof typeof FONT_FILES;

async function embedFont(pdf: PDFDocument, file: string): Promise<PDFFont> {
  const bytes = await readFile(require.resolve(file));
  // The whole font is embedded: pdf-lib's subsetting drops most glyphs of
  // these fonts. It costs about 0.5 MB per PDF, well under the 4 MB limit.
  return pdf.embedFont(bytes, { subset: false });
}

export async function newDocument(family: FontFamily) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  // Fixed metadata keeps the generated files identical from one run to the next.
  pdf.setCreationDate(new Date("2026-01-01T00:00:00Z"));
  pdf.setModificationDate(new Date("2026-01-01T00:00:00Z"));
  pdf.setProducer("sample generator");
  pdf.setCreator("sample generator");
  const page = pdf.addPage([A4.width, A4.height]);
  const [regular, bold] = FONT_FILES[family];
  const canvas = new Canvas(page, await embedFont(pdf, regular), await embedFont(pdf, bold));
  return { pdf, canvas };
}

export async function renderInvoicePdf(sample: SampleDocument): Promise<Uint8Array> {
  switch (sample.layout) {
    case "modern":
      return renderModern(sample);
    case "classic":
      return renderClassic(sample);
    case "minimal":
      return renderMinimal(sample);
    default:
      throw new Error(`${sample.id}: layout "${sample.layout}" is not a PDF layout`);
  }
}

// --- Modern: coloured header band, zebra table (UK) ---------------------------

async function renderModern(sample: SampleDocument) {
  const { pdf, canvas: c } = await newDocument("sans");
  const { expected: inv, locale } = sample;
  const accent = rgb(0.06, 0.46, 0.43);
  const white = rgb(1, 1, 1);
  const money = (v: number) => formatMoney(v, locale);

  c.rect(0, 0, A4.width, 118, accent);
  c.rect(48, 34, 34, 34, rgb(1, 1, 1));
  c.text("HL", 65, 45, { size: 13, font: c.bold, color: accent, align: "center" });
  c.text(inv.supplierName, 94, 34, { size: 16, font: c.bold, color: white });
  c.text(inv.supplierAddress, 94, 56, { size: 9, color: white });
  c.text("hello@harbourlane.example  ·  0117 496 0321", 94, 70, { size: 9, color: white });
  c.text("INVOICE", 547, 40, { size: 26, font: c.bold, color: white, align: "right" });

  c.text("BILL TO", 48, 150, { size: 8, font: c.bold, color: GREY });
  c.text(inv.customerName, 48, 164, { size: 11, font: c.bold });
  c.text(sample.customerAddress ?? "", 48, 180, { size: 9.5, color: GREY });

  const meta: [string, string][] = [
    ["Invoice number", inv.documentNumber],
    ["Issue date", formatDate(inv.issueDate, "short-month", locale)],
    ["Due date", formatDate(inv.dueDate, "short-month", locale)],
    ["VAT registration", inv.supplierTaxId],
  ];
  meta.forEach(([label, value], i) => {
    c.text(label, 360, 150 + i * 16, { size: 9, color: GREY });
    c.text(value, 547, 150 + i * 16, { size: 9, font: c.bold, align: "right" });
  });

  const cols = { desc: 56, qty: 360, unit: 450, amount: 539 };
  let top = 240;
  c.rect(48, top, 499, 24, rgb(0.9, 0.96, 0.95));
  c.text("Description", cols.desc, top + 8, { size: 9, font: c.bold });
  c.text("Qty", cols.qty, top + 8, { size: 9, font: c.bold, align: "right" });
  c.text("Unit price", cols.unit, top + 8, { size: 9, font: c.bold, align: "right" });
  c.text("Amount", cols.amount, top + 8, { size: 9, font: c.bold, align: "right" });
  top += 24;

  sample.lines.forEach((line, i) => {
    if (i % 2 === 1) c.rect(48, top, 499, 22, rgb(0.97, 0.97, 0.98));
    c.text(line.description, cols.desc, top + 7);
    c.text(formatShort(line.quantity!, locale), cols.qty, top + 7, { align: "right" });
    c.text(money(line.unitPrice!), cols.unit, top + 7, { align: "right" });
    c.text(money(line.lineTotal!), cols.amount, top + 7, { align: "right" });
    top += 22;
  });
  c.line(48, top, 547, LIGHT);

  top += 18;
  const totals: [string, number][] = [
    ["Subtotal", inv.subtotal!],
    [`VAT ${inv.taxRates[0]}%`, inv.taxAmount!],
  ];
  totals.forEach(([label, value]) => {
    c.text(label, 400, top);
    c.text(money(value), cols.amount, top, { align: "right" });
    top += 18;
  });
  c.rect(390, top, 157, 28, accent);
  c.text("Total due", 400, top + 9, { size: 11, font: c.bold, color: white });
  c.text(money(inv.total!), cols.amount, top + 9, { size: 11, font: c.bold, color: white, align: "right" });

  top = 740;
  (sample.notes ?? []).forEach((note, i) => c.text(note, 48, top + i * 14, { size: 8.5, color: GREY }));
  c.line(48, 790, 547, LIGHT);
  c.text(
    "Harbour Lane Stationers Ltd  ·  Registered in England and Wales No. 09876543",
    A4.width / 2,
    800,
    { size: 7.5, color: GREY, align: "center" },
  );

  return pdf.save();
}

// --- Classic: serif, bordered table, VAT breakdown (France) ------------------

async function renderClassic(sample: SampleDocument) {
  const { pdf, canvas: c } = await newDocument("serif");
  const { expected: inv, locale } = sample;
  const money = (v: number) => formatMoney(v, locale);
  const num = (v: number) => formatNumber(v, locale);
  const burgundy = rgb(0.45, 0.1, 0.16);

  c.text(inv.supplierName, 48, 48, { size: 18, font: c.bold, color: burgundy });
  c.text("Traiteur · Réceptions · Plateaux repas", 48, 70, { size: 10, color: GREY });
  ["8 rue des Tanneurs", "69002 Lyon, France", "Tél. 04 72 00 00 00"].forEach((l, i) =>
    c.text(l, 48, 92 + i * 13, { size: 10 }),
  );
  c.text("SARL au capital de 10 000 € · SIRET 812 455 903 00021", 48, 136, { size: 9, color: GREY });
  c.text(`TVA intracommunautaire : ${inv.supplierTaxId}`, 48, 149, { size: 9, color: GREY });

  c.text("FACTURE", 547, 48, { size: 22, font: c.bold, color: burgundy, align: "right" });
  c.text(`N° ${inv.documentNumber}`, 547, 76, { size: 11, font: c.bold, align: "right" });
  c.text(`Date : ${formatDate(inv.issueDate, "numeric", locale)}`, 547, 93, { size: 10, align: "right" });
  c.text(`Échéance : ${formatDate(inv.dueDate, "numeric", locale)}`, 547, 107, { size: 10, align: "right" });

  c.rect(330, 132, 217, 62, undefined, BLACK);
  c.text("Client", 340, 140, { size: 9, color: GREY });
  c.text(inv.customerName, 340, 153, { size: 11, font: c.bold });
  (sample.customerAddress ?? "").split(", ").forEach((part, i) => c.text(part, 340, 168 + i * 12, { size: 10 }));

  c.text("Objet : buffet pour le séminaire du 24 octobre 2026", 48, 214, { size: 10 });

  const x = [48, 300, 345, 425, 470, 547]; // column edges
  let top = 236;
  const header = ["Désignation", "Qté", "P.U. HT", "TVA", "Total HT"];
  c.rect(48, top, 499, 20, rgb(0.95, 0.93, 0.92), BLACK);
  header.forEach((h, i) =>
    i === 0
      ? c.text(h, x[0] + 6, top + 6, { size: 10, font: c.bold })
      : c.text(h, x[i + 1] - 6, top + 6, { size: 10, font: c.bold, align: "right" }),
  );
  top += 20;
  sample.lines.forEach((line) => {
    c.rect(48, top, 499, 20, undefined, BLACK);
    c.text(line.description, x[0] + 6, top + 6, { size: 10 });
    c.text(formatShort(line.quantity!, locale), x[2] - 6, top + 6, { size: 10, align: "right" });
    c.text(num(line.unitPrice!), x[3] - 6, top + 6, { size: 10, align: "right" });
    c.text(`${formatShort(line.taxRate!, locale)} %`, x[4] - 6, top + 6, { size: 10, align: "right" });
    c.text(num(line.lineTotal!), x[5] - 6, top + 6, { size: 10, align: "right" });
    top += 20;
  });
  // Vertical column separators
  for (const edge of x.slice(1, -1)) {
    c.page.drawLine({
      start: { x: edge, y: A4.height - 236 },
      end: { x: edge, y: A4.height - top },
      thickness: 0.75,
      color: BLACK,
    });
  }

  top += 22;
  c.text("Taux", 56, top, { size: 9.5, font: c.bold });
  c.text("Base HT", 180, top, { size: 9.5, font: c.bold, align: "right" });
  c.text("Montant TVA", 270, top, { size: 9.5, font: c.bold, align: "right" });
  c.line(48, top + 14, 280, BLACK, 0.5);
  (sample.taxBreakdown ?? []).forEach((t, i) => {
    const row = top + 20 + i * 15;
    c.text(`${formatShort(t.rate, locale)} %`, 56, row, { size: 9.5 });
    c.text(money(t.base), 180, row, { size: 9.5, align: "right" });
    c.text(money(t.amount), 270, row, { size: 9.5, align: "right" });
  });

  const totals: [string, number, boolean][] = [
    ["Total HT", inv.subtotal!, false],
    ["Total TVA", inv.taxAmount!, false],
    ["Total TTC", inv.total!, true],
  ];
  totals.forEach(([label, value, strong], i) => {
    const row = top + i * 18;
    const font = strong ? c.bold : c.regular;
    c.text(label, 380, row, { size: 11, font });
    c.text(money(value), 541, row, { size: 11, font, align: "right" });
  });
  c.rect(372, top + 58, 175, 24, burgundy);
  c.text("Net à payer", 380, top + 64, { size: 11, font: c.bold, color: rgb(1, 1, 1) });
  c.text(money(inv.total!), 541, top + 64, { size: 11, font: c.bold, color: rgb(1, 1, 1), align: "right" });

  top = 720;
  (sample.notes ?? []).forEach((note, i) => c.text(note, 48, top + i * 13, { size: 9 }));
  c.text(
    "En cas de retard de paiement, une pénalité de 3 fois le taux d'intérêt légal sera appliquée,",
    48,
    top + 36,
    { size: 8, color: GREY },
  );
  c.text("ainsi qu'une indemnité forfaitaire de 40 € pour frais de recouvrement.", 48, top + 46, {
    size: 8,
    color: GREY,
  });

  return pdf.save();
}

// --- Minimal: lots of white space, hours-based services (US) ------------------

async function renderMinimal(sample: SampleDocument) {
  const { pdf, canvas: c } = await newDocument("sans");
  const { expected: inv, locale } = sample;
  const money = (v: number) => formatMoney(v, locale);
  const copper = rgb(0.72, 0.42, 0.2);

  c.rect(56, 60, 10, 10, copper);
  c.text(inv.supplierName, 74, 60, { size: 11, font: c.bold });
  ["2210 Alder Avenue, Suite 4", "Portland, OR 97205, USA", `EIN ${inv.supplierTaxId}`].forEach((l, i) =>
    c.text(l, 74, 78 + i * 13, { size: 9, color: GREY }),
  );

  c.text(`Invoice #${inv.documentNumber}`, 539, 60, { size: 20, font: c.bold, align: "right" });
  c.text(`Issued ${formatDate(inv.issueDate, "long-us", locale)}`, 539, 90, { size: 9.5, color: GREY, align: "right" });
  c.text(`Due ${formatDate(inv.dueDate, "long-us", locale)}`, 539, 104, { size: 9.5, color: GREY, align: "right" });

  c.text("Billed to", 56, 160, { size: 8.5, color: GREY });
  c.text(inv.customerName, 56, 174, { size: 11, font: c.bold });
  c.text(sample.customerAddress ?? "", 56, 190, { size: 9.5, color: GREY });

  const cols = { desc: 56, qty: 360, rate: 450, amount: 539 };
  let top = 250;
  c.text("DESCRIPTION", cols.desc, top, { size: 8, font: c.bold, color: GREY });
  c.text("QTY / HOURS", cols.qty, top, { size: 8, font: c.bold, color: GREY, align: "right" });
  c.text("RATE", cols.rate, top, { size: 8, font: c.bold, color: GREY, align: "right" });
  c.text("AMOUNT", cols.amount, top, { size: 8, font: c.bold, color: GREY, align: "right" });
  top += 16;
  c.line(56, top, 539, BLACK, 0.5);

  sample.lines.forEach((line) => {
    top += 12;
    c.text(line.description, cols.desc, top, { size: 10 });
    c.text(formatShort(line.quantity!, locale), cols.qty, top, { size: 10, align: "right" });
    c.text(money(line.unitPrice!), cols.rate, top, { size: 10, align: "right" });
    c.text(money(line.lineTotal!), cols.amount, top, { size: 10, align: "right" });
    top += 18;
    c.line(56, top, 539, LIGHT, 0.5);
  });

  top += 20;
  c.text("Subtotal", 330, top, { size: 10, color: GREY });
  c.text(money(inv.subtotal!), cols.amount, top, { size: 10, align: "right" });
  top += 26;
  c.line(320, top - 8, 539, BLACK, 0.5);
  c.text("Amount due (USD)", 330, top + 2, { size: 11, font: c.bold });
  c.text(money(inv.total!), cols.amount, top - 2, { size: 16, font: c.bold, color: copper, align: "right" });

  (sample.notes ?? []).forEach((note, i) => c.text(note, 56, 730 + i * 14, { size: 9, color: GREY }));

  return pdf.save();
}
