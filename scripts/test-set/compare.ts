/**
 * Compares an extraction with the correct values, field by field.
 *
 * Text is compared ignoring case, spaces and punctuation ("GB 482 7710 36"
 * and "GB482771036" are the same tax ID). Amounts must match to the cent.
 * An empty expected field must be extracted empty: inventing a value is a
 * mistake like any other.
 */
import type { Invoice, LineItem } from "../../src/lib/invoice/schema";

export const FIELDS = [
  "documentType",
  "supplierName",
  "supplierAddress",
  "supplierTaxId",
  "customerName",
  "documentNumber",
  "issueDate",
  "dueDate",
  "currency",
  "pricesIncludeTax",
  "subtotal",
  "taxRates",
  "zeroRateBase",
  "taxAmount",
  "otherCharges",
  "total",
  "lineItems",
] as const satisfies readonly (keyof Invoice)[];

export type Field = (typeof FIELDS)[number];

export interface Comparison {
  /** Fields whose value is right. */
  correct: Record<Field, boolean>;
  /** Line item cells (description, quantity, unit price, total) that are right, and how many there are. */
  cells: { correct: number; total: number };
}

export function normalizeText(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

const sameText = (a: string, b: string) => normalizeText(a) === normalizeText(b);

export function sameAmount(a: number | null, b: number | null): boolean {
  if (a === null || b === null) return a === b;
  return Math.abs(a - b) < 0.005;
}

/** Rates as a set: [9, 9] (CGST + SGST) and [9] describe the same document. */
function sameRates(a: number[], b: number[]): boolean {
  const set = (rates: number[]) => [...new Set(rates.map((r) => Math.round(r * 1000)))].sort((x, y) => x - y);
  return JSON.stringify(set(a)) === JSON.stringify(set(b));
}

function lineCells(expected: LineItem, actual: LineItem | undefined): boolean[] {
  if (!actual) return [false, false, false, false];
  return [
    sameText(expected.description, actual.description),
    sameAmount(expected.quantity, actual.quantity),
    sameAmount(expected.unitPrice, actual.unitPrice),
    sameAmount(expected.lineTotal, actual.lineTotal),
  ];
}

export function compareInvoice(expected: Invoice, actual: Invoice): Comparison {
  const lineCount = Math.max(expected.lineItems.length, actual.lineItems.length);
  const cells: boolean[] = [];
  for (let i = 0; i < lineCount; i++) {
    const want = expected.lineItems[i];
    // An extra line that is not on the document: all four cells are wrong.
    cells.push(...(want ? lineCells(want, actual.lineItems[i]) : [false, false, false, false]));
  }

  const correct: Record<Field, boolean> = {
    documentType: expected.documentType === actual.documentType,
    supplierName: sameText(expected.supplierName, actual.supplierName),
    supplierAddress: sameText(expected.supplierAddress, actual.supplierAddress),
    supplierTaxId: sameText(expected.supplierTaxId, actual.supplierTaxId),
    customerName: sameText(expected.customerName, actual.customerName),
    documentNumber: sameText(expected.documentNumber, actual.documentNumber),
    issueDate: expected.issueDate === actual.issueDate,
    dueDate: expected.dueDate === actual.dueDate,
    currency: expected.currency === actual.currency,
    pricesIncludeTax: expected.pricesIncludeTax === actual.pricesIncludeTax,
    subtotal: sameAmount(expected.subtotal, actual.subtotal),
    taxRates: sameRates(expected.taxRates, actual.taxRates),
    zeroRateBase: sameAmount(expected.zeroRateBase, actual.zeroRateBase),
    taxAmount: sameAmount(expected.taxAmount, actual.taxAmount),
    otherCharges: sameAmount(expected.otherCharges, actual.otherCharges),
    total: sameAmount(expected.total, actual.total),
    lineItems: cells.every(Boolean),
  };

  return { correct, cells: { correct: cells.filter(Boolean).length, total: cells.length } };
}

/** The wrong fields, with the expected and extracted values, for the report. */
export function differences(expected: Invoice, actual: Invoice, comparison: Comparison): string[] {
  return FIELDS.filter((field) => !comparison.correct[field]).map((field) => {
    if (field === "lineItems") {
      const wrong = expected.lineItems
        .map((line, i) => ({ line, got: actual.lineItems[i], i }))
        .filter(({ line, got }) => !lineCells(line, got).every(Boolean))
        .slice(0, 3)
        .map(({ line, got, i }) => `line ${i + 1}: expected ${showLine(line)}, got ${got ? showLine(got) : "nothing"}`);
      const count =
        expected.lineItems.length === actual.lineItems.length
          ? ""
          : ` (${actual.lineItems.length} lines instead of ${expected.lineItems.length})`;
      return `lineItems${count}: ${wrong.join("; ") || "extra lines"}`;
    }
    return `${field}: expected ${JSON.stringify(expected[field])}, got ${JSON.stringify(actual[field])}`;
  });
}

function showLine(line: LineItem): string {
  return `"${line.description}" ${line.quantity} × ${line.unitPrice} = ${line.lineTotal}`;
}
