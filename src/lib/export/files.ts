import { runChecks } from "@/lib/invoice/checks";

import { toCsv, type CsvStyle } from "./csv";
import { invoicesTable, lineItemsTable, type ExportDocument } from "./table";
import { toXlsx } from "./xlsx";

/** What the visitor can export, from the review screen or for all documents. */
export type ExportFormat = "xlsx" | "csv-invoices" | "csv-lines";

export interface ExportFile {
  name: string;
  type: string;
  data: Uint8Array | string;
}

/**
 * `csvStyle` is the visitor's (see csvStyleFor), so the CSV opens in their
 * Excel with one value per column.
 */
export function buildExport(
  documents: ExportDocument[],
  format: ExportFormat,
  { today = new Date(), csvStyle }: { today?: Date; csvStyle?: CsvStyle } = {},
): ExportFile {
  const base = baseName(documents, today);
  switch (format) {
    case "xlsx":
      return {
        name: `${base}.xlsx`,
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        data: toXlsx([invoicesTable(documents), lineItemsTable(documents)]),
      };
    case "csv-invoices":
      return { name: `${base}-invoices.csv`, type: "text/csv;charset=utf-8", data: toCsv(invoicesTable(documents), csvStyle) };
    case "csv-lines":
      return { name: `${base}-line-items.csv`, type: "text/csv;charset=utf-8", data: toCsv(lineItemsTable(documents), csvStyle) };
  }
}

/**
 * The data as JSON, for developers: one object for one document, a list
 * for several. Each carries its file name and the result of the checks.
 */
export function toJson(documents: ExportDocument[]): string {
  const objects = documents.map(({ name, fileName, invoice }) => {
    const issues = runChecks(invoice);
    return {
      name,
      fileName,
      ...invoice,
      checks: { passed: issues.length === 0, issues },
    };
  });
  return JSON.stringify(objects.length === 1 ? objects[0] : objects, null, 2);
}

/**
 * The document's name for one document ("Marché-Atlas-2026-12-14"),
 * "invoices-2026-12-13" for several.
 */
function baseName(documents: ExportDocument[], today: Date): string {
  if (documents.length === 1) {
    const name = documents[0].name.replace(/\.(pdf|jpe?g|png)$/i, "");
    const safe = name.replace(/[^\p{L}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "");
    if (safe) return safe;
  }
  return `invoices-${today.toISOString().slice(0, 10)}`;
}

/** Saves a file through the browser's normal download. */
export function downloadFile(file: ExportFile): void {
  const blob = new Blob([file.data as BlobPart], { type: file.type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  // Give the browser a moment to start the download before releasing it.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
