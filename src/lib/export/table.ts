import { runChecks, summarize } from "@/lib/invoice/checks";
import { formatTaxRates } from "@/lib/invoice/edit";
import type { Invoice } from "@/lib/invoice/schema";

/**
 * The exported data as plain tables, shared by the CSV and Excel writers:
 * one table of documents, one of line items, linked by document name.
 */

/** A reviewed document as it is exported, with the reviewer's corrections. */
export interface ExportDocument {
  /** The name shown in the app (unique among the exported documents). */
  name: string;
  fileName: string;
  invoice: Invoice;
}

/** How a column's values are written: Excel gets real numbers and dates. */
export type ColumnType = "text" | "date" | "amount" | "number" | "boolean";

export interface Column {
  header: string;
  type: ColumnType;
}

export type Cell = string | number | boolean | null;

export interface Table {
  name: string;
  columns: Column[];
  rows: Cell[][];
}

const column = (header: string, type: ColumnType = "text"): Column => ({ header, type });

/** Excel holds at most this many characters in a cell, and refuses a file with more. */
export const MAX_CELL_TEXT = 32_767;

/** Text cut to fit one spreadsheet cell, ending with "…" when it was cut. */
export function fitCell(text: string): string {
  if (text.length <= MAX_CELL_TEXT) return text;
  let end = MAX_CELL_TEXT - 1;
  // Don't split a character stored as two UTF-16 units, like an emoji.
  if (/[\uD800-\uDBFF]/.test(text[end - 1])) end -= 1;
  return text.slice(0, end) + "…";
}

export function invoicesTable(documents: ExportDocument[]): Table {
  return {
    name: "Invoices",
    columns: [
      column("Document"),
      column("File"),
      column("Type"),
      column("Number"),
      column("Issue date", "date"),
      column("Due date", "date"),
      column("Supplier"),
      column("Supplier address"),
      column("Supplier tax ID"),
      column("Customer"),
      column("Currency"),
      column("Subtotal", "amount"),
      column("Tax rates (%)"),
      column("Base at 0%", "amount"),
      column("Tax amount", "amount"),
      column("Other charges", "amount"),
      column("Total", "amount"),
      column("Prices include tax", "boolean"),
      column("Line items", "number"),
      column("Checks"),
      column("Issues"),
    ],
    rows: documents.map(({ name, fileName, invoice }) => {
      const issues = runChecks(invoice);
      return [
        name,
        fileName,
        invoice.documentType,
        invoice.documentNumber,
        invoice.issueDate,
        invoice.dueDate,
        invoice.supplierName,
        invoice.supplierAddress,
        invoice.supplierTaxId,
        invoice.customerName,
        invoice.currency,
        invoice.subtotal,
        formatTaxRates(invoice.taxRates),
        invoice.zeroRateBase,
        invoice.taxAmount,
        invoice.otherCharges,
        invoice.total,
        invoice.pricesIncludeTax,
        invoice.lineItems.length,
        summarize(issues).label,
        issues.map((issue) => issue.message).join(" "),
      ];
    }),
  };
}

export function lineItemsTable(documents: ExportDocument[]): Table {
  return {
    name: "Line items",
    columns: [
      column("Document"),
      column("Number"),
      column("Supplier"),
      column("Line", "number"),
      column("Description"),
      column("Quantity", "number"),
      column("Unit price", "amount"),
      column("Line total", "amount"),
      column("Currency"),
    ],
    rows: documents.flatMap(({ name, invoice }) =>
      invoice.lineItems.map((line, index) => [
        name,
        invoice.documentNumber,
        invoice.supplierName,
        index + 1,
        line.description,
        line.quantity,
        line.unitPrice,
        line.lineTotal,
        invoice.currency,
      ]),
    ),
  };
}
