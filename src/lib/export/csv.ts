import { fitCell, type Cell, type Table } from "./table";

/** How columns and decimals are separated. */
export interface CsvStyle {
  separator: "," | ";";
  decimal: "." | ",";
}

const STANDARD: CsvStyle = { separator: ",", decimal: "." };
const DECIMAL_COMMA: CsvStyle = { separator: ";", decimal: "," };

/**
 * The style Excel expects in the visitor's locale. Where numbers are written
 * with a decimal comma (France, Germany, Spain...), Excel splits columns on
 * semicolons and puts a comma-separated file in one single column; there,
 * amounts also need a decimal comma to be read as numbers.
 */
export function csvStyleFor(locale?: string): CsvStyle {
  if (!locale) return STANDARD; // not the server's own locale: same file everywhere
  try {
    const parts = new Intl.NumberFormat(locale).formatToParts(1.5);
    return parts.find((part) => part.type === "decimal")?.value === "," ? DECIMAL_COMMA : STANDARD;
  } catch {
    return STANDARD; // not a valid locale
  }
}

/**
 * Writes a table as CSV that Excel, Numbers and Google Sheets open correctly:
 * UTF-8 with a byte order mark (without it Excel shows "entrÃ©e"), Windows
 * line endings, and the separators of the given style. Long text is cut to
 * what one Excel cell can hold. (Excel also splits a CSV line longer than about
 * 32,700 characters, which only text far longer than any invoice reaches;
 * the .xlsx export has no such limit.)
 */
export function toCsv(table: Table, style: CsvStyle = STANDARD): string {
  const lines = [table.columns.map((column) => column.header), ...table.rows].map((row) =>
    row.map((cell) => csvField(cell, style)).join(style.separator),
  );
  return "﻿" + lines.join("\r\n") + "\r\n";
}

function csvField(cell: Cell, style: CsvStyle): string {
  if (cell === null) return "";
  if (typeof cell === "boolean") return cell ? "TRUE" : "FALSE";
  if (typeof cell === "number") return String(cell).replace(".", style.decimal);
  const text = fitCell(neutralizeFormula(cell));
  const needsQuotes = text.includes(style.separator) || /["\r\n]/.test(text);
  return needsQuotes ? `"${text.replaceAll('"', '""')}"` : text;
}

/**
 * Text starting with = + - @ is run as a formula when the CSV is opened in a
 * spreadsheet. Text read from an uploaded document must never run, so it is
 * prefixed with an apostrophe, the spreadsheet convention for "this is text".
 */
export function neutralizeFormula(text: string): string {
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}
