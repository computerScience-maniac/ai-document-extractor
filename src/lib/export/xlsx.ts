import { strToU8, zipSync } from "fflate";

import { isValidDate } from "@/lib/invoice/checks";

import { fitCell, type Cell, type Column, type Table } from "./table";

/**
 * Writes tables as an Excel workbook (.xlsx), one sheet per table.
 *
 * An .xlsx file is a zip of a few XML files (the Office Open XML format).
 * Writing them directly keeps the app free of a large spreadsheet library,
 * and lets amounts be real numbers and dates real dates, so the sheet can be
 * summed and sorted straight away.
 */

const MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE_REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** Indexes into the cellXfs list in styles.xml. */
const STYLE = { default: 0, header: 1, date: 2, amount: 3 } as const;

export function toXlsx(tables: Table[]): Uint8Array {
  const files: Record<string, string> = {
    "[Content_Types].xml": contentTypes(tables.length),
    "_rels/.rels": rootRelationships(),
    "xl/workbook.xml": workbook(tables),
    "xl/_rels/workbook.xml.rels": workbookRelationships(tables.length),
    "xl/styles.xml": styles(),
  };
  tables.forEach((table, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = worksheet(table);
  });

  const entries = Object.fromEntries(
    Object.entries(files).map(([path, xml]) => [path, strToU8(XML_HEADER + xml)]),
  );
  return zipSync(entries, { level: 6, mtime: new Date("2026-01-01T00:00:00Z") });
}

// --- Package parts -----------------------------------------------------------

function contentTypes(sheetCount: number): string {
  const sheets = range(sheetCount)
    .map(
      (i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join("");
  return (
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    sheets +
    `</Types>`
  );
}

function rootRelationships(): string {
  return (
    `<Relationships xmlns="${PACKAGE_REL_NS}">` +
    `<Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`
  );
}

function workbook(tables: Table[]): string {
  const sheets = tables
    .map((table, i) => `<sheet name="${escapeXml(sheetName(table.name))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join("");
  return `<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}"><sheets>${sheets}</sheets></workbook>`;
}

function workbookRelationships(sheetCount: number): string {
  const sheets = range(sheetCount)
    .map((i) => `<Relationship Id="rId${i + 1}" Type="${REL_NS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
    .join("");
  return (
    `<Relationships xmlns="${PACKAGE_REL_NS}">${sheets}` +
    `<Relationship Id="rId${sheetCount + 1}" Type="${REL_NS}/styles" Target="styles.xml"/>` +
    `</Relationships>`
  );
}

/** Bold headers, dates shown as 2026-11-03, amounts as 1,234.50. */
function styles(): string {
  return (
    `<styleSheet xmlns="${MAIN_NS}">` +
    `<numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts>` +
    `<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
    `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
    `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="4">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
    `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
    `<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
    `<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
    `</cellXfs>` +
    `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
    `</styleSheet>`
  );
}

function worksheet(table: Table): string {
  const lastColumn = columnLetter(table.columns.length - 1);
  const lastRow = table.rows.length + 1;

  const header = row(
    1,
    table.columns.map((column, i) => textCell(`${columnLetter(i)}1`, column.header, STYLE.header)),
  );
  const body = table.rows.map((cells, r) =>
    row(
      r + 2,
      cells.map((cell, i) => valueCell(`${columnLetter(i)}${r + 2}`, cell, table.columns[i])),
    ),
  );
  const widths = table.columns
    .map((column, i) => {
      const width = columnWidth(column, table.rows.map((cells) => cells[i]));
      return `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`;
    })
    .join("");

  return (
    `<worksheet xmlns="${MAIN_NS}">` +
    // The header row stays visible while scrolling.
    `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<cols>${widths}</cols>` +
    `<sheetData>${header}${body.join("")}</sheetData>` +
    // Filter buttons on the header row.
    `<autoFilter ref="A1:${lastColumn}${lastRow}"/>` +
    `</worksheet>`
  );
}

// --- Cells -------------------------------------------------------------------

function row(number: number, cells: string[]): string {
  return `<row r="${number}">${cells.join("")}</row>`;
}

function valueCell(ref: string, value: Cell, column: Column): string {
  if (value === null || value === "") return "";
  if (typeof value === "boolean") return `<c r="${ref}" t="b"><v>${value ? 1 : 0}</v></c>`;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "";
    const style = column.type === "amount" ? STYLE.amount : STYLE.default;
    return `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
  }
  // A real date, so it sorts and filters as one; anything else stays text.
  // Excel's calendar starts in 1900 (and gets its first two months wrong).
  if (column.type === "date" && isValidDate(value) && value >= "1900-03-01") {
    return `<c r="${ref}" s="${STYLE.date}"><v>${excelDate(value)}</v></c>`;
  }
  return textCell(ref, value, STYLE.default);
}

/**
 * Text is stored in the cell itself; it is never read as a formula.
 * Characters XML forbids are dropped first, then the text is cut to fit a cell.
 */
function textCell(ref: string, text: string, style: number): string {
  const fitted = fitCell(text.replace(FORBIDDEN_IN_XML, ""));
  return `<c r="${ref}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${escapeXml(fitted)}</t></is></c>`;
}

/** Excel counts days from 1899-12-30. */
export function excelDate(isoDate: string): number {
  const [year, month, day] = isoDate.split("-").map(Number);
  return Date.UTC(year, month - 1, day) / 86_400_000 + 25_569;
}

/** 0 -> A, 25 -> Z, 26 -> AA. */
export function columnLetter(index: number): string {
  let letters = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  }
  return letters;
}

function columnWidth(column: Column, values: Cell[]): number {
  const longest = Math.max(
    column.header.length,
    ...values.map((value) => (value === null ? 0 : String(value).length)),
  );
  const minimum = column.type === "date" ? 11 : column.type === "amount" ? 12 : 6;
  return Math.min(Math.max(longest + 2, minimum), 60);
}

/** Excel limits sheet names to 31 characters and forbids : \ / ? * [ ]. */
function sheetName(name: string): string {
  return name.replace(/[:\\/?*[\]]/g, " ").slice(0, 31);
}

/**
 * Characters that are not allowed in XML at all: control characters, U+FFFE
 * and U+FFFF, and halves of an emoji-style pair that lost their other half.
 */
const FORBIDDEN_IN_XML =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

function escapeXml(text: string): string {
  return (
    text
      .replace(FORBIDDEN_IN_XML, "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
  );
}

function range(count: number): number[] {
  return Array.from({ length: count }, (_, i) => i);
}
