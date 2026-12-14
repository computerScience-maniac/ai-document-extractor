import { runChecks, summarize } from "@/lib/invoice/checks";
import { formatTaxRates } from "@/lib/invoice/edit";
import type { Invoice } from "@/lib/invoice/schema";

/**
 * The exported data as plain tables, shared by the CSV and Excel writers:
 * one table of documents, one of line items, linked by file and number.
 */

/** A reviewed document as it is exported, with the reviewer's corrections. */
export interface ExportDocument {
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

export function invoicesTable(documents: ExportDocument[]): Table {
  return {
    name: "Invoices",
    columns: [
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
      column("Tax amount", "amount"),
      column("Total", "amount"),
      column("Prices include tax", "boolean"),
      column("Line items", "number"),
      column("Checks"),
      column("Issues"),
    ],
    rows: documents.map(({ fileName, invoice }) => {
      const issues = runChecks(invoice);
      return [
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
        invoice.taxAmount,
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
      column("File"),
      column("Number"),
      column("Supplier"),
      column("Line", "number"),
      column("Description"),
      column("Quantity", "number"),
      column("Unit price", "amount"),
      column("Line total", "amount"),
      column("Currency"),
    ],
    rows: documents.flatMap(({ fileName, invoice }) =>
      invoice.lineItems.map((line, index) => [
        fileName,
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
