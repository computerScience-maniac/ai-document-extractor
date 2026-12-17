/**
 * Draws the receipt samples as images: a till receipt on thermal paper,
 * then either a clean scan (PNG) or a phone photo (JPEG) of it: tilted,
 * lying on a table, with a shadow, uneven light and sensor noise.
 */
import { existsSync } from "node:fs";

import { createCanvas, GlobalFonts, type Canvas, type SKRSContext2D } from "@napi-rs/canvas";

import type { SampleDocument } from "./data";
import { formatDate, formatNumber, formatShort } from "./format";

// --- Fonts -------------------------------------------------------------------

/** Monospace fonts that look like a till printer, by operating system. */
const FONT_CANDIDATES = [
  ["C:/Windows/Fonts/consola.ttf", "C:/Windows/Fonts/consolab.ttf"],
  ["/System/Library/Fonts/Menlo.ttc", "/System/Library/Fonts/Menlo.ttc"],
  ["/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"],
];

const fonts = (() => {
  const found = FONT_CANDIDATES.find(([regular, bold]) => existsSync(regular) && existsSync(bold));
  if (!found) return { regular: "monospace", bold: "monospace" };
  GlobalFonts.registerFromPath(found[0], "ReceiptMono");
  GlobalFonts.registerFromPath(found[1], "ReceiptMonoBold");
  return { regular: "ReceiptMono", bold: "ReceiptMonoBold" };
})();

/** Proportional fonts with Arabic letters, for right-to-left receipts, by operating system. */
const ARABIC_FONT_CANDIDATES = [
  ["C:/Windows/Fonts/arial.ttf", "C:/Windows/Fonts/arialbd.ttf"],
  ["/System/Library/Fonts/Supplemental/Arial.ttf", "/System/Library/Fonts/Supplemental/Arial Bold.ttf"],
  ["/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"],
];

const arabicFonts = (() => {
  const found = ARABIC_FONT_CANDIDATES.find(([regular, bold]) => existsSync(regular) && existsSync(bold));
  if (!found) return { regular: "sans-serif", bold: "sans-serif" };
  GlobalFonts.registerFromPath(found[0], "ReceiptArabic");
  GlobalFonts.registerFromPath(found[1], "ReceiptArabicBold");
  return { regular: "ReceiptArabic", bold: "ReceiptArabicBold" };
})();

// --- Receipt content -----------------------------------------------------------

export type Row =
  | { kind: "center"; text: string; bold?: boolean; size?: number }
  | { kind: "pair"; left: string; right: string; bold?: boolean; size?: number }
  | { kind: "text"; text: string }
  | { kind: "rule" }
  | { kind: "space" };

function receiptRows(sample: SampleDocument): Row[] {
  return sample.locale === "fr-FR" ? frenchRows(sample) : usRows(sample);
}

function frenchRows(sample: SampleDocument): Row[] {
  const inv = sample.expected;
  const num = (v: number) => formatNumber(v, "fr-FR");
  const taxRate = inv.taxRates[0];
  return [
    { kind: "center", text: inv.supplierName.toUpperCase(), bold: true, size: 1.3 },
    { kind: "center", text: "12 rue des Lilas" },
    { kind: "center", text: "35000 Rennes" },
    { kind: "center", text: "Tél. 02 99 00 00 00" },
    { kind: "center", text: "SIRET 503 218 774 00014" },
    { kind: "center", text: `TVA ${inv.supplierTaxId}` },
    { kind: "space" },
    { kind: "pair", left: `Ticket n° ${inv.documentNumber}`, right: `${formatDate(inv.issueDate, "numeric", "fr-FR")} ${sample.time}` },
    { kind: "text", text: "Caisse 2 - Vendeuse : Lucie" },
    { kind: "rule" },
    ...sample.lines.flatMap((line): Row[] => [
      { kind: "text", text: line.description },
      {
        kind: "pair",
        left: `  ${formatShort(line.quantity!, "fr-FR")} x ${num(line.unitPrice!)}`,
        right: num(line.lineTotal!),
      },
    ]),
    { kind: "rule" },
    { kind: "pair", left: "TOTAL TTC", right: `${num(inv.total!)} €`, bold: true, size: 1.3 },
    { kind: "space" },
    { kind: "pair", left: sample.notes![0], right: `${num(inv.total!)} €` },
    { kind: "space" },
    { kind: "pair", left: "Taux", right: "HT       TVA" },
    { kind: "pair", left: `${formatShort(taxRate, "fr-FR")} %`, right: `${num(inv.subtotal!)}      ${num(inv.taxAmount!)}` },
    { kind: "rule" },
    { kind: "center", text: sample.notes![1] },
    { kind: "center", text: sample.notes![2] },
  ];
}

function usRows(sample: SampleDocument): Row[] {
  const inv = sample.expected;
  const num = (v: number) => formatNumber(v, "en-US");
  return [
    { kind: "center", text: inv.supplierName.toUpperCase(), bold: true, size: 1.4 },
    { kind: "center", text: "880 MILL STREET" },
    { kind: "center", text: "BURLINGTON, VT 05401" },
    { kind: "center", text: "(802) 555-0147" },
    { kind: "space" },
    { kind: "pair", left: `RECEIPT # ${inv.documentNumber}`, right: "REG 03" },
    { kind: "pair", left: formatDate(inv.issueDate, "numeric", "en-US"), right: sample.time! },
    { kind: "rule" },
    ...sample.lines.flatMap((line): Row[] => [
      { kind: "text", text: line.description },
      {
        kind: "pair",
        left: `  ${formatShort(line.quantity!, "en-US")} @ ${num(line.unitPrice!)}`,
        right: num(line.lineTotal!),
      },
    ]),
    { kind: "rule" },
    { kind: "pair", left: "SUBTOTAL", right: num(inv.subtotal!) },
    { kind: "pair", left: `SALES TAX ${formatNumber(inv.taxRates[0], "en-US", 3)}%`, right: num(inv.taxAmount!) },
    { kind: "pair", left: "TOTAL", right: `$${num(inv.total!)}`, bold: true, size: 1.4 },
    { kind: "space" },
    { kind: "pair", left: sample.notes![0], right: num(inv.total!) },
    { kind: "text", text: sample.notes![1] },
    { kind: "rule" },
    { kind: "center", text: sample.notes![2] },
    { kind: "center", text: "THANK YOU FOR SHOPPING LOCAL" },
  ];
}

// --- Drawing the paper -----------------------------------------------------------

const PAPER_WIDTH = 600;
const PADDING = 40;
const FONT_SIZE = 22;
const LINE_HEIGHT = 32;

function rowHeight(row: Row): number {
  if (row.kind === "space") return LINE_HEIGHT * 0.6;
  if (row.kind === "rule") return LINE_HEIGHT * 0.8;
  const size = "size" in row && row.size ? row.size : 1;
  return LINE_HEIGHT * size;
}

/**
 * `rightToLeft` is for Arabic or Hebrew receipts: each text runs right to
 * left, in a font that has those letters. Put labels in `right` and amounts
 * in `left`, as they are printed on such receipts.
 */
function drawPaper(rows: Row[], rightToLeft = false): Canvas {
  const height = PADDING * 2 + rows.reduce((total, row) => total + rowHeight(row), 0);
  const canvas = createCanvas(PAPER_WIDTH, Math.ceil(height));
  const ctx = canvas.getContext("2d");

  // Thermal paper: off-white with a faint vertical shading.
  const paper = ctx.createLinearGradient(0, 0, PAPER_WIDTH, 0);
  paper.addColorStop(0, "#f3f1ea");
  paper.addColorStop(0.5, "#fbfaf5");
  paper.addColorStop(1, "#f0eee6");
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, PAPER_WIDTH, height);

  ctx.fillStyle = "#2a2a2e";
  ctx.textBaseline = "top";
  let y = PADDING;
  const right = PAPER_WIDTH - PADDING;

  for (const row of rows) {
    const scale = "size" in row && row.size ? row.size : 1;
    const bold = "bold" in row && row.bold;
    const family = rightToLeft ? arabicFonts : fonts;
    ctx.font = `${Math.round(FONT_SIZE * scale)}px ${bold ? family.bold : family.regular}`;
    ctx.direction = rightToLeft ? "rtl" : "ltr";

    switch (row.kind) {
      case "center":
        ctx.textAlign = "center";
        ctx.fillText(row.text, PAPER_WIDTH / 2, y);
        break;
      case "pair":
        ctx.textAlign = "left";
        ctx.fillText(row.left, PADDING, y);
        ctx.textAlign = "right";
        ctx.fillText(row.right, right, y);
        break;
      case "text":
        // Starts where the reading starts: the left edge, or the right one for Arabic.
        ctx.textAlign = rightToLeft ? "right" : "left";
        ctx.fillText(row.text, rightToLeft ? right : PADDING, y);
        break;
      case "rule":
        ctx.textAlign = "left";
        // As many dashes as fit between the margins, like a till printer.
        ctx.fillText("-".repeat(Math.floor((right - PADDING) / ctx.measureText("-").width)), PADDING, y);
        break;
      case "space":
        break;
    }
    y += rowHeight(row);
  }
  return canvas;
}

// --- Scan and photo ----------------------------------------------------------------

/** A clean, straight scan on a white background. */
export function renderReceiptScan(sample: SampleDocument): Buffer {
  return renderRowsScan(receiptRows(sample));
}

/** A phone photo: tilted on a table, with a shadow, uneven light and noise. */
export function renderReceiptPhoto(sample: SampleDocument): Buffer {
  return renderRowsPhoto(receiptRows(sample), sample.id);
}

/**
 * A straight scan of any receipt. `fade` (0 to 1) washes the print out, like
 * old thermal paper: 0 is a crisp scan.
 */
export function renderRowsScan(
  rows: Row[],
  { fade = 0, rightToLeft = false }: { fade?: number; rightToLeft?: boolean } = {},
): Buffer {
  const paper = drawPaper(rows, rightToLeft);
  const margin = 30;
  const canvas = createCanvas(paper.width + margin * 2, paper.height + margin * 2);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(paper, margin, margin);
  if (fade > 0) {
    ctx.fillStyle = `rgba(255, 253, 245, ${fade})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  return canvas.toBuffer("image/png");
}

export interface PhotoOptions {
  /** Rotation of the receipt on the table, in degrees. */
  angle?: number;
  /** Out-of-focus blur, in pixels of the final photo. 0 is sharp. */
  blur?: number;
}

/** A phone photo of any receipt; `seed` makes the table and noise repeatable. */
export function renderRowsPhoto(rows: Row[], seed: string, { angle = -3.2, blur = 0 }: PhotoOptions = {}): Buffer {
  const paper = drawPaper(rows);
  const random = seededRandom(seed);
  const width = 1200;
  const height = 1600;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");

  drawTable(ctx, width, height, random);

  // The receipt, scaled to fill most of the frame and slightly rotated.
  const scale = Math.min((height * 0.9) / paper.height, (width * 0.75) / paper.width);
  ctx.save();
  ctx.translate(width / 2 + 20, height / 2 + 10);
  ctx.rotate((angle * Math.PI) / 180);
  ctx.scale(scale, scale);
  ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
  ctx.shadowBlur = 40;
  ctx.shadowOffsetX = 14;
  ctx.shadowOffsetY = 20;
  ctx.drawImage(paper, -paper.width / 2, -paper.height / 2);
  ctx.restore();

  // Light from the top left, darker towards the bottom right.
  const light = ctx.createLinearGradient(0, 0, width, height);
  light.addColorStop(0, "rgba(255, 250, 235, 0.10)");
  light.addColorStop(0.6, "rgba(0, 0, 0, 0)");
  light.addColorStop(1, "rgba(0, 0, 0, 0.28)");
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, width, height);

  addNoise(ctx, width, height, random, 14);
  if (blur > 0) return toJpeg(blurred(canvas, blur));
  return toJpeg(canvas);
}

function toJpeg(canvas: Canvas): Buffer {
  return canvas.toBuffer("image/jpeg", 82);
}

/** A blurred copy, like a photo taken with the focus on the table. */
function blurred(source: Canvas, pixels: number): Canvas {
  const canvas = createCanvas(source.width, source.height);
  const ctx = canvas.getContext("2d");
  ctx.filter = `blur(${pixels}px)`;
  ctx.drawImage(source, 0, 0);
  return canvas;
}

function drawTable(ctx: SKRSContext2D, width: number, height: number, random: () => number) {
  const wood = ctx.createLinearGradient(0, 0, width, 0);
  wood.addColorStop(0, "#7b5b42");
  wood.addColorStop(0.5, "#8c6a4e");
  wood.addColorStop(1, "#6f5139");
  ctx.fillStyle = wood;
  ctx.fillRect(0, 0, width, height);

  // Wood grain: thin, slightly wavy darker lines.
  for (let i = 0; i < 90; i++) {
    const x = random() * width;
    ctx.strokeStyle = `rgba(50, 30, 15, ${0.05 + random() * 0.1})`;
    ctx.lineWidth = 1 + random() * 3;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + random() * 40 - 20, height / 3, x + random() * 40 - 20, (height * 2) / 3, x, height);
    ctx.stroke();
  }
}

function addNoise(ctx: SKRSContext2D, width: number, height: number, random: () => number, amount: number) {
  const image = ctx.getImageData(0, 0, width, height);
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    const delta = (random() - 0.5) * amount;
    data[i] += delta;
    data[i + 1] += delta;
    data[i + 2] += delta;
  }
  ctx.putImageData(image, 0, 0);
}

/** Same seed, same numbers: the photo is identical every time it is generated. */
function seededRandom(seed: string): () => number {
  let state = [...seed].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 7);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
