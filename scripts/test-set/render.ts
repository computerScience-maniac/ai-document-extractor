/**
 * Draws a test invoice from its printed text, over as many pages as needed:
 * long invoices continue on the next page with the table header repeated,
 * and the totals come after the last line.
 */
import { rgb } from "pdf-lib";

import { A4, BLACK, Canvas, GREY, LIGHT, newDocument } from "../samples/render-pdf";

import type { PrintedInvoice } from "./types";

const MARGIN = 48;
const RIGHT = A4.width - MARGIN;
const ROW = 18;
/** Lowest point for table rows; below it are the page number and footer. */
const PAGE_BOTTOM = 770;
const COLUMNS = { desc: 56, qty: 340, unit: 445, amount: RIGHT - 8 };

export async function renderTestInvoice(print: PrintedInvoice): Promise<Uint8Array> {
  const { pdf, canvas: first } = await newDocument(print.font);
  const accent = rgb(...print.accent);
  const tint = rgb(
    print.accent[0] * 0.12 + 0.88,
    print.accent[1] * 0.12 + 0.88,
    print.accent[2] * 0.12 + 0.88,
  );
  const pages: Canvas[] = [first];

  const newPage = () => {
    const page = new Canvas(pdf.addPage([A4.width, A4.height]), first.regular, first.bold);
    pages.push(page);
    return page;
  };

  // --- First page: supplier, title, details, customer -------------------------
  let c = first;
  c.text(print.supplier[0], MARGIN, 48, { size: 15, font: c.bold });
  print.supplier.slice(1).forEach((line, i) => c.text(line, MARGIN, 70 + i * 12, { size: 9, color: GREY }));
  c.text(print.title, RIGHT, 46, { size: 22, font: c.bold, color: accent, align: "right" });
  print.meta.forEach(([label, value], i) => {
    c.text(label, 360, 80 + i * 15, { size: 9, color: GREY });
    c.text(value, RIGHT, 80 + i * 15, { size: 9, font: c.bold, align: "right" });
  });

  let top = Math.max(70 + print.supplier.length * 12, 80 + print.meta.length * 15) + 24;
  if (print.customer.length > 0) {
    c.text(print.customerLabel, MARGIN, top, { size: 8, font: c.bold, color: GREY });
    c.text(print.customer[0], MARGIN, top + 13, { size: 11, font: c.bold });
    print.customer.slice(1).forEach((line, i) => c.text(line, MARGIN, top + 29 + i * 12, { size: 9.5 }));
    top += 29 + (print.customer.length - 1) * 12 + 20;
  }

  // --- Line items, continuing on new pages -------------------------------------
  const tableHeader = () => {
    c.rect(MARGIN, top, RIGHT - MARGIN, 22, tint);
    const [desc, qty, unit, amount] = print.columns;
    c.text(desc, COLUMNS.desc, top + 7, { size: 9, font: c.bold });
    c.text(qty, COLUMNS.qty, top + 7, { size: 9, font: c.bold, align: "right" });
    c.text(unit, COLUMNS.unit, top + 7, { size: 9, font: c.bold, align: "right" });
    c.text(amount, COLUMNS.amount, top + 7, { size: 9, font: c.bold, align: "right" });
    top += 22;
  };
  /** Starts a new page with a short header, so each page says what it belongs to. */
  const continueOnNewPage = () => {
    c = newPage();
    c.text(print.supplier[0], MARGIN, 48, { size: 11, font: c.bold });
    c.text(`${print.title} ${print.meta[0][1]}`, RIGHT, 48, { size: 11, font: c.bold, color: accent, align: "right" });
    top = 84;
  };

  tableHeader();
  for (const [desc, qty, unit, amount] of print.rows) {
    if (top + ROW > PAGE_BOTTOM) {
      continueOnNewPage();
      tableHeader();
    }
    c.text(desc, COLUMNS.desc, top + 5, { size: 9 });
    c.text(qty, COLUMNS.qty, top + 5, { size: 9, align: "right" });
    c.text(unit, COLUMNS.unit, top + 5, { size: 9, align: "right" });
    c.text(amount, COLUMNS.amount, top + 5, { size: 9, align: "right" });
    top += ROW;
    c.line(MARGIN, top, RIGHT, LIGHT, 0.5);
  }

  // --- Totals and notes, after the last line ------------------------------------
  const totalsHeight = 16 + print.totals.length * 18 + 10;
  const notesHeight = print.notes.length > 0 ? 20 + print.notes.length * 13 : 0;
  if (top + totalsHeight + notesHeight > PAGE_BOTTOM) continueOnNewPage();

  top += 16;
  print.totals.forEach(([label, value], i) => {
    const last = i === print.totals.length - 1;
    if (last) {
      c.line(330, top - 5, RIGHT, BLACK, 0.75);
      top += 2;
    }
    const style = last ? { size: 11, font: c.bold } : { size: 9.5 };
    c.text(label, 340, top, style);
    c.text(value, COLUMNS.amount, top, { ...style, align: "right" });
    top += 18;
  });

  top += 20;
  print.notes.forEach((note, i) => c.text(note, MARGIN, top + i * 13, { size: 8.5, color: GREY }));
  if (print.hiddenNote) {
    c.text(print.hiddenNote, MARGIN, top + print.notes.length * 13 + 6, { size: 3, color: rgb(1, 1, 1) });
  }

  // --- Page numbers ----------------------------------------------------------------
  if (pages.length > 1) {
    pages.forEach((page, i) =>
      page.text(print.pageLabel(i + 1, pages.length), A4.width / 2, 800, {
        size: 8,
        color: GREY,
        align: "center",
      }),
    );
  }

  return pdf.save();
}
