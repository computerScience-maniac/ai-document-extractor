import { fitCell, type Cell, type Table } from "./table";

/**
 * Writes a table as CSV that Excel, Numbers and Google Sheets open correctly:
 * UTF-8 with a byte order mark (without it Excel shows "entrÃ©e"), commas,
 * Windows line endings, and numbers with a dot for decimals. Long text is
 * cut to what one Excel cell can hold.
 */
export function toCsv(table: Table): string {
  const lines = [table.columns.map((column) => column.header), ...table.rows].map((row) =>
    row.map(csvField).join(","),
  );
  return "﻿" + lines.join("\r\n") + "\r\n";
}

function csvField(cell: Cell): string {
  if (cell === null) return "";
  if (typeof cell === "boolean") return cell ? "TRUE" : "FALSE";
  if (typeof cell === "number") return String(cell);
  const text = fitCell(neutralizeFormula(cell));
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/**
 * Text starting with = + - @ is run as a formula when the CSV is opened in a
 * spreadsheet. Text read from an uploaded document must never run, so it is
 * prefixed with an apostrophe, the spreadsheet convention for "this is text".
 */
export function neutralizeFormula(text: string): string {
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}
